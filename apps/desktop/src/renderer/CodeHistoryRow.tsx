import { useRef, useState } from "react";
import { Download, Ellipsis, Pencil, Pin, Trash2 } from "lucide-react";
import { CONVERSATION_TITLE_MAX_LENGTH } from "../../../../lib/conversationRename";
import type { Language } from "../../../../lib/language";
import { desktopChatCopy } from "../../../../locales/desktopChat";
import { desktopNativeCopy } from "../../../../locales/desktopNative";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import type { DesktopApi, TaskSummary } from "../contract";
import { sidebarCopy } from "./ChatWorkspace";

const pinTask = {
  en: "Pin task", ko: "작업 고정", zh: "固定任务", "zh-Hant": "釘選工作",
  fr: "Épingler la tâche", de: "Aufgabe anheften", es: "Fijar tarea", pt: "Fixar tarefa",
} satisfies Record<Language, string>;

export function CodeHistoryRow({ row, language, current, busy, onOpen, onDelete }: {
  row: TaskSummary; language: Language; current: boolean; busy: boolean; onOpen(): void;
  onDelete(menu: HTMLDetailsElement | null): Promise<void>;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = desktopChatCopy[language];
  const native = desktopNativeCopy[language];
  const sidebar = sidebarCopy[language];
  const close = () => {
    if (!menu.current) return;
    menu.current.open = false;
    menu.current.querySelector("summary")?.focus();
  };
  async function run(input: Parameters<DesktopApi["codeHistoryAction"]>[0]) {
    if (working || busy) return;
    setWorking(true);
    setFailed(false);
    try {
      const result = await window.desktop.codeHistoryAction(input);
      if (result) close();
      else if (input.action !== "download") setFailed(true);
    } catch { setFailed(true); }
    finally { setWorking(false); }
  }

  return <li className="code-history-row" onContextMenu={(event) => {
    if (!menu.current || busy) return;
    event.preventDefault();
    menu.current.open = true;
    menu.current.querySelector("summary")?.focus();
  }}>
    <button type="button" className="code-history-title" disabled={busy} aria-current={current ? "page" : undefined}
      title={row.title} onClick={onOpen}><span>{row.title}</span>{row.pinnedAt && <Pin size={12} aria-hidden="true" />}</button>
    <details name="code-history-actions" ref={menu} className="chat-conversation-actions chat-row-actions"
      onToggle={(event) => {
        if (event.currentTarget.open) return;
        setDraft(null);
        setFailed(false);
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        close();
      }}>
      <summary className="icon" aria-label={`${copy.conversationActions} · ${row.title}`}><Ellipsis size={15} aria-hidden="true" /></summary>
      <div className="chat-action-menu">
        {draft === null ? <>
          {!row.unreadable && <>
            <button type="button" disabled={busy || working} onClick={() => setDraft(row.title)}>
              <Pencil size={15} aria-hidden="true" />{copy.rename}
            </button>
            <button type="button" disabled={busy || working} onClick={() => void run({ action: "pin", id: row.id, pinned: !row.pinnedAt })}>
              <Pin size={15} aria-hidden="true" />{row.pinnedAt ? sidebar.unpinChat : pinTask[language]}
            </button>
            <button type="button" disabled={busy || working} onClick={() => void run({ action: "download", id: row.id })}>
              <Download size={15} aria-hidden="true" />{sidebar.downloadTxt}
            </button>
          </>}
          <button type="button" className="chat-menu-delete" disabled={busy || working} onClick={() => {
            close();
            void onDelete(menu.current);
          }}><Trash2 size={15} aria-hidden="true" />{native.deleteHistoryAccept}</button>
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
      </div>
    </details>
  </li>;
}
