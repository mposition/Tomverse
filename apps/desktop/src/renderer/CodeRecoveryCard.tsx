import { useRef, useState } from "react";
import type { Language } from "../../../../lib/language";
import { desktopCodeRecoveryCopy } from "../../../../locales/desktopCodeRecovery";
import { desktopEvidenceCopy } from "../../../../locales/desktopEvidence";
import type { Model, RecoveryResult, Snapshot, Task } from "../contract";
import { recoveryModels } from "../code-recovery";
import { codeApiLabel, providerNames } from "./code-api-label";

const label = (model: Model) => [providerNames[model.provider] ?? model.provider, model.name, model.via ?? "Tomverse API"].join(" · ");

export function CodeRecoveryCard({ task, state, language, disabled }: {
  task: Task; state: Snapshot; language: Language; disabled: boolean;
}) {
  const copy = desktopCodeRecoveryCopy[language];
  const evidence = desktopEvidenceCopy[language];
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checked, setChecked] = useState<RecoveryResult | null>(null);
  const inFlight = useRef(false);
  const last = task.transmission.at(-1);
  const id = task.id;
  const unknown = task.status === "unknown";
  const { same, alternatives } = recoveryModels(task, state);
  const choice = alternatives.find((m) => m.id === selected);
  const allowed = !!id && !disabled && !working;
  const title = unknown ? copy.unknownTitle : copy.recoveryTitle;
  const lastRead = task.transmission.findLast((record) => record.contents?.fileReads.length)?.contents?.fileReads.at(-1);
  async function pick() {
    setPicking(true);
    if (!last || !id || !state.capabilities?.codeRouteOnly) return;
    try {
      const reply = await window.desktop.recoverCode({ id, seq: last.seq });
      if (reply.suggestion) {
        const suggested = reply.suggestion;
        setSuggestion(suggested);
        setSelected((current) => current || suggested);
      }
    } catch { /* The catalog is still available for manual selection. */ }
  }
  async function run(model?: string) {
    if (!allowed || inFlight.current || !id) return;
    inFlight.current = true;
    setWorking(true);
    setFailed(false);
    try {
      if (unknown) setChecked(await window.desktop.checkRecovery(id));
      else if (model && last) setFailed(!(await window.desktop.recoverCode({ id, seq: last.seq, model })).accepted);
    } catch { setFailed(true); }
    finally { inFlight.current = false; setWorking(false); }
  }
  return <section className="code-recovery" data-testid="code-recovery" aria-label={title}>
    <div role="status"><strong>{title}</strong>
      <p>{codeApiLabel(task, state.models, language, last)}</p>
      <p>{unknown ? evidence.unknownGuide : evidence.providerFailure.replace("{seq}", String(last?.seq))}
        {" · "}{copy.changeCount.replace("{count}", String(task.changes.length))}</p>
      {lastRead && <p>{evidence.fileRead.replace("{path}", lastRead.path)}</p>}
    </div>
    {unknown ? task.canCheckRecovery && <button className="soft" type="button" disabled={!allowed} onClick={() => void run()}>
      {working ? evidence.checking : copy.checkResults}</button> : task.canContinueConversation && <>
      <small>{copy.recoveryCost}</small>
      <div className="code-recovery-actions">
        {same && <button className="primary" type="button" disabled={!allowed} onClick={() => void run(same.id)}>{copy.sameModel}</button>}
        {alternatives.length > 0 && !picking && <button className="soft" type="button" disabled={!allowed} onClick={() => void pick()}>{copy.differentModel}</button>}
        {picking && alternatives.length > 0 && <>
          <select aria-label={copy.differentModel} value={choice?.id ?? ""} disabled={!allowed} onChange={(event) => setSelected(event.target.value)}>
            <option value="">{copy.differentModel}</option>
            {alternatives.map((m) => <option key={m.id} value={m.id}>{label(m)}{m.id === suggestion && ` · ${copy.suggestion}`}</option>)}
          </select>
          {choice?.via && <small>{copy.cliContinuation}</small>}
          {choice && <button className="soft" type="button" disabled={!allowed} onClick={() => void run(choice.id)}>{copy.continueWith.replace("{model}", () => choice.name)}</button>}
        </>}
      </div>
    </>}
    {((unknown && !task.canCheckRecovery) || (!unknown && (!task.canContinueConversation || (!same && alternatives.length === 0)))) &&
      <p>{unknown ? evidence.recoveryUnavailable : evidence.resumeUnavailable}</p>}
    {last && <details><summary>{copy.details}</summary>
      <p>{evidence.request.replace("{count}", String(last.seq))}{last.failureCode && <> · <code>{last.failureCode}</code></>}
        {last.receipt.status !== "unknown" && <> · {evidence[last.receipt.status]} · {evidence.credits.replace("{credits}", String(last.receipt.credits))}</>}</p>
    </details>}
    {checked && <div role="status">{checked.status === "checked" ? <>
      {evidence.reviewEvidence}{checked.notes.length > 0 && <ul>{checked.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
    </> : checked.status === "locked" ? evidence.recoveryLocked : evidence.recoveryUnavailable}</div>}
    {failed && <p role="alert">{unknown ? evidence.recoveryUnavailable : evidence.resumeUnavailable}</p>}
  </section>;
}
