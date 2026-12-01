import { useState } from "react";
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

export function ToolActivityGroup({ tools, language }: { tools: CodeEventEntry[]; language: Language }) {
  const copy = desktopEvidenceCopy[language];
  const failed = tools.filter(entry => entry.toolActivity === "failed").length;
  return <details className="tool-activity-group">
    <summary>{copy.toolActivity.replace("{count}", String(tools.length))}
      {failed > 0 && <> · {copy.toolActivityFailed.replace("{count}", String(failed))}</>}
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
