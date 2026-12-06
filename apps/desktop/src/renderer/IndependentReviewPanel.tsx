import { useState } from "react";
import type { Language } from "../../../../lib/language";
import { desktopIndependentReviewCopy } from "../../../../locales/desktopIndependentReview";
import type { IndependentReviewDecision, IndependentReviewView } from "../independent-review-contract";

export function IndependentReviewPanel({ view, taskId, language }: { view: IndependentReviewView; taskId: string; language: Language }) {
  const copy = desktopIndependentReviewCopy[language];
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function decide(decision: IndependentReviewDecision) {
    setBusy(true);
    setFailed(false);
    try { setFailed(!await window.desktop.decideIndependentReview(taskId, decision)); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }

  return <section className="panel evidence" aria-label={copy.title}>
    <strong>{copy.title}</strong>
    <p role="status">{view.status === "running" ? copy.running
      : view.status === "failed" ? copy.reasons[view.reason]
      : view.status === "skipped" ? copy.skipped
      : view.result.summary || (view.result.findings.length ? copy.findings : copy.noFindings)}</p>
    {"reviewer" in view && view.reviewer && <small>{view.reviewer} · {copy[view.route]}</small>}
    {view.status === "done" && view.result.findings.length > 0 && <ul>
      {view.result.findings.map((item, index) => <li key={index}>
        <strong>{item.file}{item.line ? `:${item.line}` : ""} · {item.severity}</strong>
        <p>{item.description}</p>
        {item.suggestion && <p>{item.suggestion}</p>}
      </li>)}
    </ul>}
    {view.status === "done" && view.omitted && <small>{copy.omitted.replace("{count}", String(view.omitted))}</small>}
    {view.status !== "running" && view.saved && <small>{copy.saved}</small>}
    {view.status === "failed" && !view.saved && <div>
      {view.canRetry && <button type="button" className="soft" disabled={busy} onClick={() => void decide("retry")}>{copy.retry}</button>}
      {view.canSwitch && <button type="button" className="soft" disabled={busy}
        onClick={() => void decide(view.route === "api" ? "retry-cli" : "retry-api")}>
        {view.route === "api" ? copy.retryCli : copy.retryApi}
      </button>}
      <button type="button" className="soft" disabled={busy} onClick={() => void decide("skip")}>{copy.skip}</button>
      {failed && <p role="alert">{copy.actionFailed}</p>}
    </div>}
  </section>;
}
