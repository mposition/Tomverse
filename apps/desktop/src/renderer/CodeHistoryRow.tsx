import { useId, useRef, useState } from "react";
import { Download, GitPullRequest, Lock, Pencil, Pin, Share2, Trash2 } from "lucide-react";
import { CONVERSATION_TITLE_MAX_LENGTH } from "../../../../lib/conversationRename";
import type { Language } from "../../../../lib/language";
import { desktopChatCopy } from "../../../../locales/desktopChat";
import { desktopCodeShareCopy } from "../../../../locales/desktopCodeShare";
import { desktopNativeCopy } from "../../../../locales/desktopNative";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import type { DesktopApi, TaskSummary } from "../contract";
import { sidebarCopy } from "./ChatWorkspace";
import { HistoryActionMenu, openHistoryActionMenu } from "./HistoryActionMenu";
import { pullStateLabel } from "./TaskGithubPulls";
import { TaskPullBadge } from "./TaskPullBadge";

const pinTask = {
  en: "Pin task", ko: "작업 고정", zh: "固定任务", "zh-Hant": "釘選工作",
  fr: "Épingler la tâche", de: "Aufgabe anheften", es: "Fijar tarea", pt: "Fixar tarefa",
} satisfies Record<Language, string>;

export function CodeHistoryRow({ row, language, current, busy, canOpen, canShare, onOpen, onDelete }: {
  row: TaskSummary; language: Language; current: boolean; busy: boolean; canOpen: boolean; canShare: boolean; onOpen(): void;
  onDelete(): Promise<void>;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const pullId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sharingStatus, setSharingStatus] = useState("");
  const shareCopy = desktopCodeShareCopy[language];
  const copy = desktopChatCopy[language];
  const native = desktopNativeCopy[language];
  const sidebar = sidebarCopy[language];
  async function run(input: Parameters<DesktopApi["codeHistoryAction"]>[0]) {
    if (working || busy) return;
    setWorking(true);
    setFailed(false);
    try {
      const result = await window.desktop.codeHistoryAction(input);
      if (result) menu.current?.hidePopover();
      else if (input.action !== "download") setFailed(true);
    } catch { setFailed(true); }
    finally { setWorking(false); }
  }

  async function share() {
    if (!canShare || busy || working) return;
    setWorking(true);
    setFailed(false);
    setSharingStatus("");
    try {
      const result = await window.desktop.shareCodeHistory(row.id);
      if (result === "copied") setSharingStatus(shareCopy.copied);
      else if (result === "revoked") setSharingStatus(shareCopy.stopped);
      else if (result === "too_large") setSharingStatus(shareCopy.tooLarge);
      else if (result !== "cancelled") setFailed(true);
    } catch { setFailed(true); }
    finally { setWorking(false); }
  }

  // A pull request the task opened gets its own badge (a button that opens it); a hand-linked one's state only describes the row.
  const linkedPull = row.pullRequest ? undefined : row.pull;
  return <li className="code-history-row" onContextMenu={openHistoryActionMenu}>
    {/* The linked PR's state describes the row; the title alone stays its name. */}
    <button type="button" className="code-history-title" disabled={!canOpen} aria-current={current ? "page" : undefined}
      title={row.title} aria-describedby={linkedPull ? pullId : undefined} onClick={onOpen}><span>{row.title}</span>
      {row.pinnedAt && <Pin size={12} aria-hidden="true" />}
      {linkedPull && <><GitPullRequest size={13} className="code-history-pull" data-state={linkedPull} aria-hidden="true" />
        <span id={pullId} hidden>{pullStateLabel(language, linkedPull)}</span></>}</button>
    {row.pullRequest && <TaskPullBadge pull={row.pullRequest} language={language} />}
    <HistoryActionMenu row panel={menu} label={`${copy.conversationActions} · ${row.title}`} onClose={() => {
      setDraft(null);
      setFailed(false);
      setSharingStatus("");
    }}>
        {draft === null ? <>
          {!row.unreadable && <>
            <button type="button" disabled={busy || working} onClick={() => setDraft(row.title)}>
              <Pencil size={15} aria-hidden="true" />{copy.rename}
            </button>
            <button type="button" disabled={busy || working} onClick={() => void run({ action: "pin", id: row.id, pinned: !row.pinnedAt })}>
              <Pin size={15} aria-hidden="true" />{row.pinnedAt ? sidebar.unpinChat : pinTask[language]}
            </button>
            <button type="button" disabled={busy || working} aria-disabled={!canShare} onClick={() => void share()}>
              <Share2 size={15} aria-hidden="true" />{sidebar.share}
            </button>
            <button type="button" disabled={busy || working} onClick={() => void run({ action: "download", id: row.id })}>
              <Download size={15} aria-hidden="true" />{sidebar.downloadTxt}
            </button>
          </>}
          <button type="button" className="chat-menu-delete" disabled={busy || working} onClick={() => {
            menu.current?.hidePopover();
            void onDelete();
          }}><Trash2 size={15} aria-hidden="true" />{native.deleteHistoryAccept}</button>
          <button type="button" aria-disabled="true" title={native.localCodeHistory}><Lock size={15} aria-hidden="true" />{sidebar.lock}</button>
        </> : <form onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim()) void run({ action: "rename", id: row.id, title: draft });
        }}>
          <input className="history-search" autoFocus aria-label={copy.conversationName} value={draft} maxLength={CONVERSATION_TITLE_MAX_LENGTH}
            onChange={(event) => setDraft(event.currentTarget.value)} />
          <button type="button" className="soft" disabled={working} onClick={() => setDraft(null)}>{native.cancel}</button>
          <button type="submit" className="primary" disabled={busy || working || !draft.trim()}>{copy.saveName}</button>
        </form>}
        {failed && <p role="alert">{desktopShellCopy[language].actionFailed}</p>}
        {sharingStatus && <p role="status">{sharingStatus}</p>}
    </HistoryActionMenu>
  </li>;
}
