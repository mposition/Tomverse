import { MAX_CODE_PROMPT_CHARACTERS, type QueueOperation } from "../contract";
import { readDesktopDraft, writeDesktopDraft } from "./draft-store";

/**
 * A message written while the person's own CLI runs a turn. A CLI reads one prompt per run (Codex `exec` reads stdin to
 * its end, Claude Code's stdin is closed at the turn's result, an ACP agent takes one `session/prompt`), so nothing can
 * be put into the running turn: the message waits here and is sent as the next turn of the same task.
 */
export type CliQueueItem = { id: string; text: string };

export const CLI_QUEUE_LIMIT = 20;

const itemPattern = /^q-[0-9a-f]{8}$/;

export function newCliQueueId() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `q-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function validText(text: string) {
  return !!text.trim() && text.length <= MAX_CODE_PROMPT_CHARACTERS;
}

/** The queue after one change, or null when the change does not apply (an unknown item, an empty text, a full queue). */
export function changeCliQueue(items: readonly CliQueueItem[], operation: QueueOperation | { kind: "front"; itemId: string },
  newId: () => string = newCliQueueId): CliQueueItem[] | null {
  if (operation.kind === "add") {
    if (!validText(operation.text) || items.length >= CLI_QUEUE_LIMIT) return null;
    let id = newId();
    while (items.some((item) => item.id === id)) id = newId();
    return [...items, { id, text: operation.text }];
  }
  const index = items.findIndex(({ id }) => id === operation.itemId);
  if (index < 0) return null;
  if (operation.kind === "edit") {
    if (!validText(operation.text)) return null;
    return items.map((item, at) => at === index ? { ...item, text: operation.text } : item);
  }
  if (operation.kind === "remove") return items.filter((_, at) => at !== index);
  const target = operation.kind === "front" ? 0 : index + operation.direction;
  if (target < 0 || target >= items.length) return operation.kind === "front" ? [...items] : null;
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item!);
  return next;
}

/**
 * What the window does with a task's queue once its run state is known.
 * - `wait`: nothing yet (the turn still runs, the queue is empty, or the next turn cannot be started at this moment).
 * - `send`: start the first message as the next turn.
 * - `hold`: keep the messages until the person sends or removes them: the turn stopped, failed or ended without an
 *   outcome and nobody asked to go on, or the queue was left from an earlier window.
 */
export function cliQueueStep(input: { items: number; running: boolean; armed: boolean; released: boolean;
  status: string | undefined; canContinue: boolean }): "wait" | "send" | "hold" {
  if (!input.items || input.running) return "wait";
  if (!input.armed) return "hold";
  if (!input.released && input.status !== "completed") return "hold";
  return input.canContinue ? "send" : "wait";
}

const scope = (key: string) => `code-queue:${key}`;

export function readCliQueue(account: string | undefined, key: string): CliQueueItem[] {
  const raw = readDesktopDraft(account, scope(key));
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.flatMap((item: unknown) => {
      if (!item || typeof item !== "object") return [];
      const { id, text } = item as Record<string, unknown>;
      return typeof id === "string" && itemPattern.test(id) && typeof text === "string" && validText(text) ? [{ id, text }] : [];
    }).slice(0, CLI_QUEUE_LIMIT);
  } catch { return []; }
}

export function writeCliQueue(account: string | undefined, key: string, items: readonly CliQueueItem[]) {
  writeDesktopDraft(account, scope(key), items.length ? JSON.stringify(items) : "");
}
