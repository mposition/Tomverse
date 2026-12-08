import { useMemo, useSyncExternalStore } from "react";
import type { Task } from "../contract";

// What Desktop does with a message of the open Code conversation, apart from the menu itself: chapters, quoting, bringing it into view.

/**
 * Messages the person pinned as chapters of a Code task, kept on this computer: entry index, a short title, and the fingerprint of
 * the message's text. A rewind can put another message at the same index: the fingerprint no longer matches, and the chapter is gone.
 */
export type CodeChapter = { index: number; title: string; key: string };
export const CODE_CHAPTERS_PREFERENCE = "tomverse.codeChapters";
const MAX_TITLE = 80;
const empty: readonly CodeChapter[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Record<string, CodeChapter[]> } | null = null;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
const defaultStorage = (): Storage | null => typeof localStorage === "undefined" ? null : localStorage;

function parse(raw: string | null): Record<string, CodeChapter[]> {
  try {
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).map(([task, rows]) => [task, Array.isArray(rows)
      ? rows.filter((row): row is CodeChapter => Number.isInteger(row?.index) && row.index >= 0 && typeof row.title === "string" && typeof row.key === "string") : []]));
  } catch { return {}; }
}

export function readCodeChapters(storage: Storage | null = defaultStorage()): Record<string, CodeChapter[]> {
  let raw: string | null = null;
  try { raw = storage?.getItem(CODE_CHAPTERS_PREFERENCE) ?? null; } catch { /* unreadable storage: no chapters */ }
  if (cache?.raw !== raw) cache = { raw, value: parse(raw) };
  return cache.value;
}

/** A chapter's title: the message's first non-empty line, without Markdown heading or quote marks, shortened. */
export function chapterTitle(text: string) {
  const line = text.split("\n").map((part) => part.replace(/^\s*(#+|>|[-*+]|\d+\.)\s*/, "").trim()).find(Boolean) ?? "";
  return line.length > MAX_TITLE ? line.slice(0, MAX_TITLE - 1) + "…" : line;
}

/** A short fingerprint of a message's text (FNV-1a): enough to tell the message at an index from another one put there later. */
export function messageKey(text: string) {
  let hash = 0x811c9dc5;
  for (const unit of text.trim()) hash = Math.imul(hash ^ unit.codePointAt(0)!, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0") + ":" + text.trim().length;
}

/** The chapters that still point at the message they were pinned on. */
export function liveChapters(rows: readonly CodeChapter[], entries: Task["entries"]): readonly CodeChapter[] {
  const live = rows.filter((row) => {
    const entry = entries[row.index];
    return (entry?.role === "user" || entry?.role === "assistant") && messageKey(entry.text) === row.key;
  });
  return live.length === rows.length ? rows : live;
}

/**
 * Pins the message as a chapter, or unpins it if it already is one. `text` is the message as stored (it gives the fingerprint),
 * `shown` what the title comes from. A chapter left at the index by an earlier message is replaced. Chapters stay in conversation order.
 */
export function toggleCodeChapter(taskId: string, index: number, text: string, shown = text, storage: Storage | null = defaultStorage()) {
  const all = { ...readCodeChapters(storage) };
  const key = messageKey(text);
  const rows = all[taskId] ?? [];
  const pinned = rows.some((row) => row.index === index && row.key === key);
  const next = pinned ? rows.filter((row) => row.index !== index)
    : [...rows.filter((row) => row.index !== index), { index, title: chapterTitle(shown), key }].sort((a, b) => a.index - b.index);
  if (next.length) all[taskId] = next;
  else delete all[taskId];
  try { storage?.setItem(CODE_CHAPTERS_PREFERENCE, JSON.stringify(all)); } catch { /* the pin lasts until reload */ }
  cache = { raw: JSON.stringify(all), value: all };
  for (const listener of listeners) listener();
  return !pinned;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === CODE_CHAPTERS_PREFERENCE) listener(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(listener); window.removeEventListener("storage", onStorage); };
}

export function useCodeChapters(task: Pick<Task, "id" | "entries">): readonly CodeChapter[] {
  const rows = useSyncExternalStore(subscribe, () => task.id ? readCodeChapters()[task.id] ?? empty : empty);
  return useMemo(() => liveChapters(rows, task.entries), [rows, task.entries]);
}

/** Brings a message of the open Code conversation into view and gives it the keyboard. */
export function revealCodeMessage(index: number) {
  const message = document.querySelector<HTMLElement>(`[data-code-message="${index}"]`);
  message?.scrollIntoView({ block: "start", behavior: "smooth" });
  message?.focus({ preventScroll: true });
}

/** The draft with the message added as a quoted block the agent reads as context. */
export function quoteAsContext(draft: string, message: string) {
  const quote = message.trim().split("\n").map((line) => line.trim() ? "> " + line : ">").join("\n");
  return (draft.trimEnd() ? draft.trimEnd() + "\n\n" : "") + quote + "\n\n";
}
