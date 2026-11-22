import { useRef, useState } from "react";
import type { Change, ChangeInspection, UndoChangeResult } from "../contract";
import { summarizeDiff, visibleDiff } from "./diffSummary";

const changeLabels: Record<string, string> = {
  applied: "Applied", as_written: "Applied", changed_since: "File changed since this edit",
  missing: "File missing", undone: "Undone", writing: "Outcome unconfirmed",
  failed: "Failed", not_applied: "Not applied", not_attempted: "Not attempted", outside: "Path changed",
};

const undoLabels: Record<UndoChangeResult, string> = {
  undone: "File edit undone.", cancelled: "", conflict: "The file changed before undo. Refresh the file to check its current state.",
  unavailable: "Undo is unavailable for this edit.", unconfirmed: "Tomverse could not confirm the undo. Check the file before retrying.",
};

export function DiffPanel({ changes }: { changes: Change[] }) {
  const revision = useRef(0);
  const [selected, setSelected] = useState("");
  const [diff, setDiff] = useState<{ id: string; inspection: ChangeInspection | null } | null>(null);
  const [showFull, setShowFull] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undoResult, setUndoResult] = useState<UndoChangeResult | null>(null);
  const inspection = diff && diff.id === selected ? diff.inspection : undefined;
  const selectedDiff = inspection?.text;
  const stat = selectedDiff ? summarizeDiff(selectedDiff) : null;
  const preview = selectedDiff ? visibleDiff(selectedDiff) : null;

  function inspect(id: string) {
    setSelected(id);
    setDiff(null);
    setShowFull(false);
    setUndoResult(null);
    const current = ++revision.current;
    const received = (inspection: ChangeInspection | null) => { if (revision.current === current) setDiff({ id, inspection }); };
    void window.desktop.readChange(id).then(received, () => received(null));
  }

  async function undo(id: string) {
    setUndoing(true);
    const result = await window.desktop.undoChange(id).catch((): UndoChangeResult => "unconfirmed");
    if (result !== "cancelled") inspect(id);
    setUndoResult(result);
    setUndoing(false);
  }

  return <details><summary>Changes · {changes.length}</summary>
    <ul>{changes.map((file) => <li key={file.id}>
      {["applied", "undone"].includes(file.current) ? <button className="soft" type="button" disabled={undoing}
        aria-pressed={selected === file.id} onClick={() => inspect(file.id)}><code>{file.path}</code></button> : <code>{file.path}</code>}
      <span> · {file.kind} · {changeLabels[selected === file.id && inspection ? inspection.current : file.current] ?? file.current}</span>
    </li>)}</ul>
    {undoResult && undoLabels[undoResult] && <p role="status">{undoLabels[undoResult]}</p>}
    {selected && (inspection === undefined ? <p role="status">Loading change…</p> :
      !selectedDiff ? <p role="status">The recorded diff is unavailable.</p> :
      <div>
        {stat && <p>+{stat.added} / −{stat.removed}</p>}
        <pre aria-label="Recorded file diff">{showFull ? selectedDiff : preview?.text}</pre>
        {preview && preview.hidden > 0 && !showFull && <button className="soft" type="button" onClick={() => setShowFull(true)}>
          Show all lines ({preview.hidden} more)
        </button>}
      </div>)}
    {inspection?.canUndo && <button className="soft" type="button" disabled={undoing} onClick={() => void undo(selected)}>
      {undoing ? "Undoing file edit…" : "Undo file edit"}
    </button>}
  </details>;
}
