import { useCallback, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Check, ChevronDown, ShieldAlert, ShieldCheck } from "lucide-react";
import { ProjectScriptTrust } from "./ProjectScriptTrust";
import type { Language } from "../../../../lib/language";
import { desktopPermissionsCopy } from "../../../../locales/desktopPermissions";
import { desktopNativeCopy } from "../../../../locales/desktopNative";
import { cliPermissionPlan, type LiveCliProvider } from "../provider-cli-exec-contract";
import { permissionModes, type PermissionModeId, type PermissionsView } from "../permission-contract";
import { useDismiss } from "./CodeProjects";
import "./code-projects.css";

type Copy = (typeof desktopPermissionsCopy)[Language];

const modeText = (copy: Copy, mode: PermissionModeId) => ({
  read_only: [copy.readOnly, copy.readOnlyDetail],
  ask: [copy.ask, copy.askDetail],
  auto_review: [copy.autoReview, copy.autoReviewDetail],
  allow_all: [copy.allowAll, copy.allowAllDetail],
} as const)[mode];

export function runningPermissionLabel(language: Language, mode: PermissionModeId) {
  const copy = desktopPermissionsCopy[language];
  return copy.runningMode.replace("{mode}", modeText(copy, mode)[0]);
}

/**
 * The one dropdown under the composer that replaces the old Agent / Ask / Plan select and the permission badge. Its four
 * items are the four permission modes of Settings and share their state: a change here is the same `set-mode` command,
 * saved at once. Read only is what Ask and Plan used to be (read and answer, change nothing, run nothing).
 *
 * A live CLI keeps its launch permissions until the next prompt starts a new process.
 */
export function ComposerPermission({ view, language, apiRoute, cliRoute, cliProvider, activeCliPermission, readOnlyOnly, running, disabled }: {
  view: PermissionsView | undefined; language: Language; apiRoute: boolean;
  /** On a local CLI route, the provider determines how each permission mode is enforced. */
  cliRoute?: boolean;
  cliProvider?: LiveCliProvider;
  activeCliPermission?: PermissionModeId;
  /** The route can only read (a provider CLI whose file edits are not offered): Read only is the one mode that holds. */
  readOnlyOnly: boolean; running: boolean; disabled: boolean;
}) {
  const copy = desktopPermissionsCopy[language];
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); setConfirming(false); }, []);

  useDismiss(open, close, root, trigger);
  const mode: PermissionModeId = readOnlyOnly ? "read_only" : view?.mode ?? "ask";
  const reasonFor = (item: PermissionModeId) => readOnlyOnly && item !== "read_only" ? copy.readOnlyRoute
    : (item === "auto_review" || item === "allow_all") && !apiRoute ? copy.apiOnly : null;

  async function send(next: PermissionModeId, confirmed?: boolean) {
    setFailed(false);
    try {
      const result = await window.desktop.permissions({ action: "set-mode", mode: next, ...(confirmed ? { confirmed: true } : {}) });
      if (result.ok) { close(); trigger.current?.focus(); } else setFailed(true);
    } catch { setFailed(true); }
  }

  function choose(next: PermissionModeId) {
    if (reasonFor(next)) return;
    if (next === mode) { close(); trigger.current?.focus(); return; }
    if (next === "allow_all") { setConfirming(true); return; }
    void send(next);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (confirming) setConfirming(false); else { close(); trigger.current?.focus(); }
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    items[event.key === "ArrowDown" ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1)]!.focus();
  }

  if (!view) return null;
  const [label] = modeText(copy, mode);
  const badge = activeCliPermission && activeCliPermission !== mode
    ? `${runningPermissionLabel(language, activeCliPermission)} · ${copy.projectMode.replace("{mode}", label)}`
    : mode === "allow_all" ? copy.allowAllBadge : label;
  const Icon = (activeCliPermission ?? mode) === "allow_all" ? ShieldAlert : ShieldCheck;
  const nativeCopy = desktopNativeCopy[language];
  const autoReviewPlan = cliProvider && cliPermissionPlan(cliProvider, "auto_review");
  const cliDetails: Partial<Record<PermissionModeId, string>> = {};
  if (cliRoute) {
    cliDetails.auto_review = autoReviewPlan?.notice ? nativeCopy[autoReviewPlan.notice] : copy.cliAutoReviewDetail;
    const notice = cliProvider && cliPermissionPlan(cliProvider, "allow_all").notice;
    cliDetails.allow_all = notice ? nativeCopy[notice] : copy.cliAllowAllDetail;
  }
  const allowAllDetail = cliDetails.allow_all;
  return <div className="composer-permission" ref={root} >
    <button ref={trigger} type="button" className="composer-permission-button" data-testid="permission-picker" data-mode={mode} data-effective-mode={activeCliPermission ?? mode} disabled={disabled}
      aria-haspopup="menu" aria-expanded={open} aria-label={`${copy.composerLabel}: ${badge}`} title={badge}
      onClick={() => { if (open) close(); else { setOpen(true); setFailed(false); } }}>
      <Icon size={15} aria-hidden="true" /> <span className="composer-permission-label">{badge}</span> <ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div className="project-popover composer-permission-popover" data-testid="permission-popover" onKeyDown={onKeyDown}>
      <div role="menu" aria-label={copy.composerLabel} className="composer-permission-list">
        {permissionModes.map((item, index) => {
          const [name, detail] = modeText(copy, item);
          const reason = reasonFor(item);
          return <button key={item} type="button" role="menuitemradio" aria-checked={mode === item} aria-disabled={reason ? true : undefined}
            className="composer-permission-item" data-testid={`permission-item-${item}`} autoFocus={index === Math.max(0, permissionModes.indexOf(mode))}
            onClick={() => choose(item)}>
            <strong>{name}</strong>{mode === item ? <Check size={14} aria-hidden="true" /> : <span />}
            <small>{reason ?? cliDetails[item] ?? detail}</small>
          </button>;
        })}
      </div>
    {mode === "allow_all" && view.projectScripts && <ProjectScriptTrust key={view.projectScripts.key} setting={view.projectScripts} language={language} />}
      {mode === "auto_review" && !cliRoute && <p className="project-note" role="note">{copy.autoReviewCost}</p>}
      {confirming && <div className="permission-confirm project-confirm" role="alertdialog" aria-labelledby="composer-allow-all-title" aria-describedby="composer-allow-all-body" data-testid="permission-allow-all-confirm">
        <strong id="composer-allow-all-title">{allowAllDetail ? copy.allowAll : copy.allowAllConfirmTitle}</strong>
        <p id="composer-allow-all-body">{allowAllDetail ?? copy.allowAllConfirmBody} {copy.allowAllConfirmScope}</p>
        <div className="project-actions">
          <button className="soft" type="button" autoFocus onClick={() => setConfirming(false)}>{copy.cancel}</button>
          <button className="soft danger" type="button" data-testid="permission-allow-all-accept" onClick={() => void send("allow_all", true)}>{copy.allowAllConfirm}</button>
        </div>
      </div>}
      <p className="project-note">{activeCliPermission ? copy.cliAppliesNext : running ? copy.appliesNext : copy.projectRemembered}</p>
      {failed && <p role="alert" className="project-message">{copy.saveFailed}</p>}
    </div>}
  </div>;
}
