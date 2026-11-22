import { useState } from "react";
import type { CommandInspection, Verification } from "../contract";
import { verificationBasis } from "./verificationBasis";

function CommandResult({ check }: { check: Verification }) {
  const [detail, setDetail] = useState<CommandInspection | null>();
  const [reading, setReading] = useState(false);
  async function load() {
    if (reading) return;
    setReading(true);
    try { setDetail(await window.desktop.readCommand(check.id)); }
    catch { setDetail(null); }
    finally { setReading(false); }
  }

  return <details onToggle={(event) => {
    if (event.currentTarget.open && !detail) void load();
  }}>
    <summary>{check.tool} · {check.state === "ok" ? "exited" : check.state}{check.exitCode === undefined ? "" : ` · exit ${check.exitCode}`}</summary>
    {reading && <p role="status">Loading command record…</p>}
    {detail === null && !reading && <button className="soft" type="button" onClick={() => void load()}>Reload command record</button>}
    {detail && <>
      {detail.command ? <dl className="command-record">
        <dt>Mode</dt><dd>{detail.command.mode === "shell" ? "Shell" : "Direct program"}</dd>
        <dt>Executable</dt><dd><code>{detail.command.file}</code></dd>
        <dt>Arguments</dt><dd><pre>{JSON.stringify(detail.command.args, null, 2)}</pre></dd>
        <dt>Working directory</dt><dd><code>{detail.command.cwd}</code></dd>
        <dt>Environment names</dt><dd><code>{detail.command.envNames.join(", ") || "None"}</code></dd>
        <dt>Timeout</dt><dd>{detail.command.timeoutMs} ms</dd>
      </dl> : <p>The execution details are unavailable in this record.</p>}
      {(detail.elapsedMs !== undefined || detail.signal) && <p>
        {detail.elapsedMs !== undefined && `Elapsed ${detail.elapsedMs} ms`}{detail.signal && ` · Signal ${detail.signal}`}
      </p>}
      {detail.error && <p role="status">{detail.error}</p>}
      {detail.stdout && <><h4>Standard output</h4><pre aria-label="Standard output">{detail.stdout}</pre></>}
      {detail.stdoutOmitted > 0 && <p>{detail.stdoutOmitted} standard output bytes omitted</p>}
      {detail.stderr && <><h4>Standard error</h4><pre aria-label="Standard error">{detail.stderr}</pre></>}
      {detail.stderrOmitted > 0 && <p>{detail.stderrOmitted} standard error bytes omitted</p>}
    </>}
  </details>;
}

export function VerificationPanel({ checks }: { checks: Verification[] }) {
  if (!checks.length) return null;
  const basis = verificationBasis(checks);
  return <details><summary>Command results · {checks.length}</summary>
    <p>{basis.passed} exited successfully · {basis.failed} failed · {basis.unconfirmed} unconfirmed</p>
    <ul>{checks.map((check) => <li key={check.id}><CommandResult check={check} /></li>)}</ul>
  </details>;
}
