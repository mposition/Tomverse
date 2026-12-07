import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Language } from "../../../../lib/language";
import { desktopCodeEngineCopy } from "../../../../locales/desktopCodeEngine";
import { desktopContextMenuCopy } from "../../../../locales/desktopContextMenu";
import { classifyBrowserAddress } from "../browser-contract";
import type { ForkTurnResult } from "../contract";
import type { ContextMenuEvent } from "../context-menu-contract";
import "./context-menu.css";

/** What the right-click menu can do with a message of the open Code conversation. */
export type CodeMessageTarget = {
  /** The message as the model or the person wrote it (Markdown for an answer). */
  markdown: string;
  pinned: boolean;
  pin?: () => void;
  attach?: () => void;
  fork?: () => Promise<ForkTurnResult>;
};

type Item = { key: string; label: string; detail?: string; run: () => unknown } | "separator";
type Pointer = { x: number; y: number; message: HTMLElement | null; at: number; focus: Element | null };
/** The main process answers a right-click within this time; an answer that comes later belongs to no right-click of this page. */
const ANSWER_WINDOW_MS = 1500;

/**
 * The right-click menu of Desktop's workspace, drawn in the page so it matches the rest of Desktop (a native menu has no second line
 * on Windows). A web link offers the system browser, the browser panel and its address; a Code message offers copying, attaching,
 * pinning and forking. Anywhere else nothing opens.
 */
export function WorkspaceContextMenu({ language, openInPane, messageAt }: {
  language: Language;
  openInPane?: (url: string) => void;
  messageAt: (index: number) => CodeMessageTarget | null;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: Item[]; focus: Element | null } | null>(null);
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ language, openInPane, messageAt });
  useEffect(() => { latest.current = { language, openInPane, messageAt }; });

  useEffect(() => {
    let pointer: Pointer | null = null;
    const say = (text: string) => setNotice({ text, id: Date.now() });
    const record = (event: MouseEvent) => {
      const element = event.target instanceof Element ? event.target : null;
      let { clientX: x, clientY: y } = event;
      // The context-menu key and Shift+F10 report no pointer: the menu opens at the element that has the keyboard.
      if (!x && !y && element) ({ left: x, bottom: y } = element.getBoundingClientRect());
      pointer = { x, y, message: element?.closest<HTMLElement>("[data-code-message]") ?? null, at: performance.now(), focus: document.activeElement };
    };
    document.addEventListener("contextmenu", record, true);
    const unsubscribe = window.desktop.subscribeContextMenu((event) => {
      const recorded = pointer;
      pointer = null;
      if (!recorded || performance.now() - recorded.at > ANSWER_WINDOW_MS) return;
      const items = menuItems(event, recorded.message, latest.current, say);
      if (items.length) setMenu({ x: recorded.x, y: recorded.y, items, focus: recorded.focus });
    });
    return () => { document.removeEventListener("contextmenu", record, true); unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Kept inside the window: a right-click near an edge opens the menu toward the middle.
  useLayoutEffect(() => {
    const element = box.current;
    if (!menu || !element) return;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = Math.max(4, Math.min(menu.x, innerWidth - width - 4)) + "px";
    element.style.top = (menu.y + height + 4 > innerHeight ? Math.max(4, menu.y - height) : menu.y) + "px";
    element.style.visibility = "visible";
    element.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => { if (!(event.target instanceof Node && box.current?.contains(event.target))) dismiss(false); };
    const leave = () => dismiss(false);
    addEventListener("pointerdown", close, true);
    addEventListener("wheel", leave, { passive: true });
    addEventListener("resize", leave);
    addEventListener("blur", leave);
    return () => {
      removeEventListener("pointerdown", close, true);
      removeEventListener("wheel", leave);
      removeEventListener("resize", leave);
      removeEventListener("blur", leave);
    };
  });

  function dismiss(restore: boolean) {
    const focus = menu?.focus;
    setMenu(null);
    if (restore && focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    const go = (next: number) => { event.preventDefault(); buttons[(next + buttons.length) % buttons.length]?.focus(); };
    if (event.key === "ArrowDown") go(index + 1);
    else if (event.key === "ArrowUp") go(index - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(buttons.length - 1);
    else if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); dismiss(true); }
  }

  const copy = desktopContextMenuCopy(language);
  return <>
    {menu && <div ref={box} className="workspace-context-menu" role="menu" aria-label={copy.menu} data-testid="workspace-context-menu"
      style={{ left: menu.x, top: menu.y, visibility: "hidden" }}
      onKeyDown={move} onContextMenu={(event) => event.preventDefault()}>
      {menu.items.map((item, index) => item === "separator" ? <div key={"separator-" + index} role="separator" />
        : <button key={item.key} type="button" role="menuitem" tabIndex={-1} data-action={item.key}
          aria-describedby={item.detail ? "workspace-context-" + item.key : undefined} onClick={() => { dismiss(true); void item.run(); }}>
          <span>{item.label}</span>
          {item.detail && <small id={"workspace-context-" + item.key}>{item.detail}</small>}
        </button>)}
    </div>}
    {notice && <p key={notice.id} className="workspace-context-notice" role="status">{notice.text}</p>}
  </>;
}

function menuItems(event: ContextMenuEvent, message: HTMLElement | null,
  { language, openInPane, messageAt }: { language: Language; openInPane?: (url: string) => void; messageAt: (index: number) => CodeMessageTarget | null },
  say: (text: string) => void): Item[] {
  const copy = desktopContextMenuCopy(language);
  const engine = desktopCodeEngineCopy[language];
  const copyText = (text: string) => text ? window.desktop.copyChatText(text).then(() => say(copy.copied), () => say(copy.copyFailed)) : undefined;
  const items: Item[] = [];
  const { link, token } = event;
  if (link && token) {
    items.push({
      key: "open-browser", label: event.browser ? copy.openIn.replace("{browser}", () => event.browser!) : copy.openDefault,
      run: async () => { if (!await window.desktop.openContextLink(token).catch(() => false)) say(copy.openFailed); },
    });
    // The browser panel loads what its address bar would (a public name over http is not one of them).
    if (openInPane && classifyBrowserAddress(link)) items.push({ key: "open-pane", label: copy.openPane, run: () => openInPane(link) });
    items.push({ key: "copy-link", label: copy.copyLink, run: () => copyText(link) });
  }
  const index = Number(message?.dataset.codeMessage);
  const target = message && Number.isInteger(index) ? messageAt(index) : null;
  if (!message || !target) return items;
  const shown = message.querySelector<HTMLElement>("[data-handoff-content]")?.innerText.trim() ?? target.markdown;
  if (items.length) items.push("separator");
  items.push({ key: "copy-message", label: copy.copyMessage, run: () => copyText(shown) },
    { key: "copy-markdown", label: copy.copyMarkdown, run: () => copyText(target.markdown) }, "separator");
  if (target.attach) items.push({ key: "attach", label: copy.attach, run: () => { target.attach!(); say(copy.attached); } });
  if (target.pin) items.push({ key: "pin", label: target.pinned ? copy.unpin : copy.pin, run: target.pin });
  const fork = target.fork;
  if (fork) items.push("separator", {
    key: "fork", label: copy.fork, detail: copy.forkDetail,
    run: async () => {
      const outcome = await fork().catch((): ForkTurnResult => ({ result: "unavailable" }));
      if (outcome.result !== "cancelled") say(outcome.result === "forked" ? engine.forkDone : engine.forkFailed);
    },
  });
  return items;
}
