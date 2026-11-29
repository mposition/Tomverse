import { useState, type FormEvent } from "react";
import type { Language } from "../../../../lib/language";
import { codeDelegationCopy } from "../../../../locales/codeDelegation";
import type { CodeDelegation, delegationRequest } from "../delegation-contract";
import type { RemoteSnapshot } from "../remote-contract";
import type { z } from "zod";

export function CodeDelegationPanel({ language, ssh, amux, remote, grants, form, setForm, busy, attach, setAttach, canAttach, onSshGranted }: {
  language: Language; ssh: boolean; amux: boolean; remote?: RemoteSnapshot | null; grants: CodeDelegation[];
  form: "ssh" | "amux" | null; setForm: (kind: "ssh" | "amux" | null) => void;
  busy: boolean; attach: boolean; setAttach: (value: boolean) => void; canAttach: boolean;
  onSshGranted: () => Promise<void>;
}) {
  const copy = codeDelegationCopy[language];
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const formKind = form === "ssh" && ssh ? "ssh" : form === "amux" && amux ? "amux" : null;
  const [account, host] = remote?.destination?.includes("@") ? remote.destination.split("@") : ["", remote?.destination ?? ""];
  const now = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending || !formKind) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "");
    const minutes = Number(fields.get("minutes")) as 15 | 30 | 60;
    const request: z.input<typeof delegationRequest> = formKind === "ssh"
      ? { kind: "ssh", account: value("account"), host: value("host"), folder: value("folder"), port: value("port"),
          operations: { write: fields.has("write"), command: fields.has("command") }, minutes }
      : { kind: "amux", card: value("card").trim().toUpperCase(), minutes };
    setPending(true);
    setFailed(false);
    try {
      const status = await window.desktop.codeDelegation({ action: "grant", request });
      if (status === "granted") {
        if (formKind === "ssh") await onSshGranted();
        else setAttach(false);
        setForm(null);
      }
      else if (status === "unavailable") setFailed(true);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }

  if (!ssh && !amux) return null;
  return <section className="code-delegation" aria-label={copy.title}>
    <div className="code-delegation-actions">
      {ssh && <button className="soft" type="button" disabled={busy || pending} onClick={() => { setFailed(false); setForm(form === "ssh" ? null : "ssh"); }}>
        {copy.title} · {copy.ssh}</button>}
      {amux && <button className="soft" type="button" disabled={busy || pending} onClick={() => { setFailed(false); setForm(form === "amux" ? null : "amux"); }}>
        {copy.title} · {copy.amux}</button>}
    </div>
    {grants.map((grant) => <div key={grant.kind} className="code-delegation-grant">
      <div><strong>{grant.kind === "ssh"
        ? `${grant.destination}${grant.port ? ":" + grant.port : ""} · ${grant.folder}` : `AMUX · ${grant.card}`}</strong>
        <small>{copy.active} {now.format(new Date(grant.expiresAt))}</small>
        {grant.kind === "ssh"
          ? <small>{[copy.read, ...(grant.operations.write ? [copy.write] : []), ...(grant.operations.command ? [copy.command] : [])].join(" · ")}</small>
          : canAttach && <label><input type="checkbox" checked={attach} disabled={busy} onChange={(event) => setAttach(event.currentTarget.checked)} /> {copy.attach}</label>}
      </div>
      <button className="soft" type="button" disabled={pending} onClick={() => {
        if (grant.kind === "amux") setAttach(false);
        void window.desktop.codeDelegation({ action: "revoke", kind: grant.kind }).catch(() => setFailed(true));
      }}>{copy.revoke}</button>
    </div>)}
    {formKind && <form key={formKind} className="code-delegation-form" onSubmit={(event) => void submit(event)}>
      {formKind === "ssh" ? <>
        <label>{copy.host}<input name="host" defaultValue={host} maxLength={253} required autoFocus /></label>
        <label>{copy.account}<input name="account" defaultValue={account} maxLength={63} required /></label>
        <label>{copy.folder}<input name="folder" defaultValue={remote?.folder} placeholder="/srv/project" maxLength={1024} required /></label>
        <label>{copy.port}<input name="port" defaultValue={remote?.port} inputMode="numeric" maxLength={5} /></label>
        <fieldset><legend>{copy.ssh}</legend>
          <label><input type="checkbox" checked disabled /> {copy.read}</label>
          <label><input type="checkbox" name="write" /> {copy.write}</label>
          <label><input type="checkbox" name="command" /> {copy.command}</label>
          <small>{copy.commandDetail}</small>
        </fieldset>
      </> : <label>{copy.card}<input name="card" placeholder="AMUX-PUBLIC-003" maxLength={64} required autoFocus /></label>}
      <label>{copy.time}<select name="minutes" defaultValue="30">{[15, 30, 60].map((minutes) =>
        <option key={minutes} value={minutes}>{copy.duration(minutes)}</option>)}</select></label>
      <div className="code-delegation-actions">
        <button type="button" className="soft" disabled={pending} onClick={() => setForm(null)}>{copy.cancel}</button>
        <button type="submit" className="primary" disabled={busy || pending}>{copy.grant}</button>
      </div>
    </form>}
    {failed && <p role="alert" className="notice">{copy.refused}</p>}
  </section>;
}
