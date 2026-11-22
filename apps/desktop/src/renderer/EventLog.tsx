import { useState } from "react";

export function EventEntry({ text }: { text: string }) {
  return <details><summary>{text.split("\n")[0]?.slice(0, 100)}</summary><pre>{text}</pre></details>;
}

export function EventLogExport() {
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);

  async function share(action: "save" | "copy") {
    setBusy(true);
    setState("");
    try {
      const done = action === "save" ? await window.desktop.exportDiagnostics() : await window.desktop.copyDiagnostics();
      if (done) setState(action === "save" ? "Diagnostics saved." : "Diagnostics copied.");
    } catch {
      setState(action === "save" ? "The diagnostics could not be saved." : "The diagnostics could not be copied.");
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <button className="soft" type="button" disabled={busy} onClick={() => void share("save")}>Export diagnostics</button>
    <button className="soft" type="button" disabled={busy} onClick={() => void share("copy")}>Copy diagnostics</button>
    {state && <p role="status">{state}</p>}
  </div>;
}
