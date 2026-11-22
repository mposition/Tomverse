import { useState } from "react";
import type { RecoveryResult, RunStatus, Task } from "../contract";

const guidance: Partial<Record<RunStatus, string>> = {
  blocked: "The Code runtime paused the task. Open its recorded events to see the reported limit or approval.",
  failed: "Open the recorded events to see the failure reported by the Code runtime.",
  unknown: "Review the workspace and recorded API requests before retrying. The run may have had an effect.",
};

export function BlockedPanel({ task }: { task: Task }) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<RecoveryResult | null>(null);
  const message = guidance[task.status];
  const id = task.id;
  if (!message) return null;

  async function check(id: string) {
    setChecking(true);
    try { setResult(await window.desktop.checkRecovery(id)); }
    catch { setResult({ status: "unavailable" }); }
    finally { setChecking(false); }
  }

  return <div className="notice">
    <p>{message}</p>
    {id && task.status === "unknown" && task.canCheckRecovery && <button type="button" disabled={checking}
      onClick={() => void check(id)}>{checking ? "Checking…" : "Check recovery"}</button>}
    {result && <div role="status">
      {result.status === "checked" ? <>
        <p>Review the recorded API requests and any file or command evidence above.</p>
        {result.notes.length > 0 && <ul>{result.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
      </> : <p>{result.status === "locked" ? "This task is open in another Code process. Try again once it closes." : "Recovery evidence is unavailable."}</p>}
    </div>}
  </div>;
}
