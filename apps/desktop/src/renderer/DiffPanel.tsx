import { useRef, useState } from "react";
import type { Change } from "../contract";
import { summarizeDiff, visibleDiff } from "./diffSummary";

export function DiffPanel({ changes }: { changes: Change[] }) {
  const revision = useRef(0);
  const [selected, setSelected] = useState("");
  const [diff, setDiff] = useState<{ id: string; text: string | null } | null>(null);
  const [showFull, setShowFull] = useState(false);
  const selectedDiff = diff && diff.id === selected ? diff.text : undefined;
  const stat = selectedDiff ? summarizeDiff(selectedDiff) : null;
  const preview = selectedDiff ? visibleDiff(selectedDiff) : null;

  function inspect(id: string) {
    setSelected(id);
    setDiff(null);
    setShowFull(false);
    const current = ++revision.current;
    const received = (text: string | null) => { if (revision.current === current) setDiff({ id, text }); };
    void window.desktop.readChange(id).then(received, () => received(null));
  }

  return <details><summary>Changes · {changes.length}</summary>
    <ul>{changes.map((file) => <li key={file.id}>
      <button className="soft" type="button" aria-pressed={selected === file.id} onClick={() => inspect(file.id)}><code>{file.path}</code></button>
      <span> · {file.kind} · {file.current}</span>
    </li>)}</ul>
    {selected && (selectedDiff === undefined ? <p role="status">Loading change…</p> :
      selectedDiff === null ? <p role="status">The recorded change is unavailable. Check whether the file changed after this task.</p> :
      <div>
        {stat && <p>+{stat.added} / −{stat.removed}</p>}
        <pre aria-label="Recorded file diff">{showFull ? selectedDiff : preview?.text}</pre>
        {preview && preview.hidden > 0 && !showFull && <button className="soft" type="button" onClick={() => setShowFull(true)}>
          Show all lines ({preview.hidden} more)
        </button>}
      </div>)}
  </details>;
}
