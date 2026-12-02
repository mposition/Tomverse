import { useState } from "react";
import type { Language } from "../../../../lib/language";
import { desktopPermissionsCopy } from "../../../../locales/desktopPermissions";
import type { PermissionsView } from "../permission-contract";

export function ProjectScriptTrust({ setting, language }: { setting: NonNullable<PermissionsView["projectScripts"]>; language: Language }) {
  const copy = desktopPermissionsCopy[language];
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function change(enabled: boolean) {
    setPending(true);
    setFailed(false);
    try {
      const reply = await window.desktop.permissions({ action: "set-script-trust", key: setting.key, enabled });
      setFailed(!reply.ok);
    } catch { setFailed(true); } finally { setPending(false); }
  }
  return <div className="permission-trust">
    <label><input type="checkbox" checked={setting.enabled} disabled={pending}
      onChange={event => void change(event.currentTarget.checked)} /> {copy.scriptTrust}</label>
    <p className="permission-muted">{copy.scriptTrustDetail}</p>
    {failed && <p role="alert">{copy.saveFailed}</p>}
  </div>;
}
