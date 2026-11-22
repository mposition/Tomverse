import { useState } from "react";

export function EventEntry({ text }: { text: string }) {
  return <details><summary>{text.split("\n")[0]?.slice(0, 100)}</summary><pre>{text}</pre></details>;
}

export function EventLogExport() {
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setState("");
    try {
      if (await window.desktop.exportDiagnostics()) setState("Diagnostics saved.");
    } catch {
      setState("The diagnostics could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <button className="soft" type="button" disabled={busy} onClick={() => void save()}>Export diagnostics</button>
    {state && <p role="status">{state}</p>}
  </div>;
}
