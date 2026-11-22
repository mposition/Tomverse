import { useState } from "react";
import type { Language } from "../../../../lib/language";
import { desktopEvidenceCopy } from "../../../../locales/desktopEvidence";
import type { RecoveryResult, RunStatus, Task } from "../contract";

const guidance: Partial<Record<RunStatus, keyof typeof desktopEvidenceCopy.en>> = {
  blocked: "blockedGuide", failed: "failedGuide", unknown: "unknownGuide",
};

export function BlockedPanel({ task, language }: { task: Task; language: Language }) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<RecoveryResult | null>(null);
  const [resuming, setResuming] = useState(false);
  const [resumeFailed, setResumeFailed] = useState(false);
  const message = guidance[task.status];
  const copy = desktopEvidenceCopy[language];
  const id = task.id;
  if (id && task.status === "stopped" && task.canResume) {
    const resume = async () => {
      setResumeFailed(false);
      setResuming(true);
      try { setResumeFailed(!await window.desktop.resume(id)); }
      catch { setResumeFailed(true); }
      finally { setResuming(false); }
    };
    return <div className="notice">
      {task.execution?.executionMode !== "provider_cli" && <p>{copy.resumeGuide}</p>}
      <button type="button" disabled={resuming} onClick={() => void resume()}>{copy.resumeTask}</button>
      {resumeFailed && <p role="status">{copy.resumeUnavailable}</p>}
    </div>;
  }
  if (!message) return null;

  async function check(id: string) {
    setChecking(true);
    try { setResult(await window.desktop.checkRecovery(id)); }
    catch { setResult({ status: "unavailable" }); }
    finally { setChecking(false); }
  }

  return <div className="notice">
    <p>{copy[message]}</p>
    {id && task.status === "unknown" && task.canCheckRecovery && <button type="button" disabled={checking}
      onClick={() => void check(id)}>{checking ? copy.checking : copy.checkRecovery}</button>}
    {result && <div role="status">
      {result.status === "checked" ? <>
        <p>{copy.reviewEvidence}</p>
        {result.notes.length > 0 && <ul>{result.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
      </> : <p>{result.status === "locked" ? copy.recoveryLocked : copy.recoveryUnavailable}</p>}
    </div>}
  </div>;
}
