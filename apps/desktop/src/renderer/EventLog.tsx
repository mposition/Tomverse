import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { CodeEventEntry, Entry } from "../contract";
import type { Language } from "../../../../lib/language";
import { desktopEvidenceCopy } from "../../../../locales/desktopEvidence";

export function EventEntry({ text }: { text: string }) {
  return <details><summary>{text.split("\n")[0]?.slice(0, 100)}</summary><pre>{text}</pre></details>;
}

/** The first original index anchors the disclosure while the CLI streams more activity into it. */
export function groupCodeEntries(entries: readonly Entry[]) {
  const rows: { index: number; entry: Entry; tools?: CodeEventEntry[] }[] = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.role === "event" && entry.toolActivity && !entry.notice) {
      const last = rows.at(-1);
      if (last?.tools) last.tools.push(entry);
      else rows.push({ index, entry, tools: [entry] });
    } else rows.push({ index, entry });
  }
  return rows;
}

/**
 * Consecutive commands and tool calls as one disclosure, as in Claude Code: the summary counts commands and other tools and,
 * while collapsed, shows the latest line. The group the run is working in (`live`) stays open and collapses once the run moves
 * on, unless the person opened or closed it themselves.
 */
export function ToolActivityGroup({ tools, language, live = false }: { tools: CodeEventEntry[]; language: Language; live?: boolean }) {
  const copy = desktopEvidenceCopy[language];
  const [chosen, setChosen] = useState<boolean>();
  const open = chosen ?? live;
  const commands = tools.filter(entry => entry.text.startsWith("$ ")).length;
  const failed = tools.filter(entry => entry.toolActivity === "failed").length;
  const counts = [commands > 0 && copy.toolCommands.replace("{count}", String(commands)),
    tools.length > commands && copy.toolCalls.replace("{count}", String(tools.length - commands)),
    failed > 0 && copy.toolActivityFailed.replace("{count}", String(failed))].filter(Boolean).join(" · ");
  const latest = tools.at(-1)?.text.split("\n")[0]?.slice(0, 100);
  return <details className="tool-activity-group" open={open} data-live={live || undefined}
    onToggle={(event) => { if (event.currentTarget.open !== open) setChosen(event.currentTarget.open); }}>
    <summary><ChevronRight className="tool-activity-chevron" size={14} aria-hidden="true" />
      <span className="tool-activity-count">{counts}</span>
      {!open && latest && <small className="tool-activity-latest">{latest}</small>}
    </summary>
    <ol>{tools.map((tool, index) => <li key={index}><EventEntry text={tool.text} /></li>)}</ol>
  </details>;
}

type LogResult = "diagnosticsSaved" | "diagnosticsCopied" | "diagnosticsSaveFailed" | "diagnosticsCopyFailed";

export function EventLogExport({ language }: { language: Language }) {
  const copy = desktopEvidenceCopy[language];
  const [state, setState] = useState<LogResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function share(action: "save" | "copy") {
    setBusy(true);
    setState(null);
    try {
      const done = action === "save" ? await window.desktop.exportDiagnostics() : await window.desktop.copyDiagnostics();
      if (done) setState(action === "save" ? "diagnosticsSaved" : "diagnosticsCopied");
    } catch {
      setState(action === "save" ? "diagnosticsSaveFailed" : "diagnosticsCopyFailed");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <button className="soft" type="button" disabled={busy} onClick={() => void share("save")}>{copy.exportDiagnostics}</button>
    <button className="soft" type="button" disabled={busy} onClick={() => void share("copy")}>{copy.copyDiagnostics}</button>
    {state && <p role="status">{copy[state]}</p>}
  </div>;
}
