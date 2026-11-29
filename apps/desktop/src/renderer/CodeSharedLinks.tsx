import { useRef, useState } from "react";
import type { Language } from "../../../../lib/language";
import { desktopCodeShareCopy } from "../../../../locales/desktopCodeShare";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import type { DesktopApi } from "../contract";

export function CodeSharedLinks({ language }: { language: Language }) {
  const panel = useRef<HTMLDialogElement>(null);
  const copy = desktopCodeShareCopy[language];
  const [links, setLinks] = useState<Awaited<ReturnType<DesktopApi["manageCodeShares"]>>>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  async function load(input: Parameters<DesktopApi["manageCodeShares"]>[0]) {
    setPending(true);
    setNotice("");
    try {
      const next = await window.desktop.manageCodeShares(input);
      if (next) setLinks(next);
    } catch {
      setNotice(desktopShellCopy[language].actionFailed);
    } finally {
      setPending(false);
    }
  }

  return <>
    <button type="button" className="soft" onClick={() => { panel.current?.showModal(); void load({ action: "list" }); }}>{copy.manage}</button>
    <dialog ref={panel} aria-label={copy.manage} className="task-github-dialog pw-dialog">
      <header><h2>{copy.manage}</h2><button className="soft" type="button" onClick={() => panel.current?.close()}>{copy.close}</button></header>
      {notice && <p role="status">{notice}</p>}
      {pending && <progress aria-label={copy.manage} />}
      {links?.length === 0 && <p>{copy.empty}</p>}
      <ul>{links?.map((link) => <li key={link.token}>
        <strong>{link.title}</strong>
        <small><time dateTime={link.expiresAt}>{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(link.expiresAt))}</time></small>
        <div className="task-github-actions">
          <button className="soft" type="button" disabled={pending} onClick={() => void navigator.clipboard.writeText(link.url)
            .then(() => setNotice(copy.copied), () => setNotice(desktopShellCopy[language].actionFailed))}>{copy.copy}</button>
          <button className="soft" type="button" disabled={pending} onClick={() => void load({ action: "revokeLink", token: link.token })}>{copy.stop}</button>
        </div>
      </li>)}</ul>
    </dialog>
  </>;
}
