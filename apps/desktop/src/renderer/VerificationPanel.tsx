import type { Verification } from "../contract";
import { verificationBasis } from "./verificationBasis";

export function VerificationPanel({ checks }: { checks: Verification[] }) {
  if (!checks.length) return null;
  const basis = verificationBasis(checks);
  return <details><summary>Command results · {checks.length}</summary>
    <p>{basis.passed} exited successfully · {basis.failed} failed · {basis.unconfirmed} unconfirmed</p>
    <ul>{checks.map((check, index) => <li key={index}>
      {check.tool} · {check.state}{check.exitCode === undefined ? "" : ` · exit ${check.exitCode}`}
    </li>)}</ul>
  </details>;
}
