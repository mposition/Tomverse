import type { MemoryEntry, ProjectMemory } from "../../../tomverse-cli/src/runtime.js";

/**
 * Project memory for connected CLIs (Claude Code, Codex, Gemini and the ACP CLIs). They share one notes file per project with
 * the Tomverse API runtime, so a fact one of them learned reaches the next task whichever CLI or model runs it. A CLI has no
 * remember_fact or search_memory tool of ours, so it uses fenced blocks in its message, which Desktop reads and removes:
 *
 * - `tomverse-memory`: up to MEMORY_NOTES_PER_MESSAGE lines, each one fact to keep. Kept without a card, as remember_fact is.
 * - `tomverse-memory-search`: a JSON `{"query": "..."}` that ends the pass. Desktop answers with the matching notes and continues.
 */

export const MEMORY_NOTES_PER_MESSAGE = 3;
export const MEMORY_SEARCHES_PER_TURN = 3;

const NOTE_FENCE = "\x60\x60\x60tomverse-memory";
const SEARCH_FENCE = "\x60\x60\x60tomverse-memory-search";
const SEARCH_HINT = 'To find them, end the pass with just a fenced tomverse-memory-search block holding {"query":"words to look for"}; Desktop returns the matching notes in this turn.';

/** What a CLI pass is told about the notes, or null when memory is off for this task. */
export function cliMemoryGuidance(memory: ProjectMemory | undefined): string | null {
  if (!memory) return null;
  const block = memory.prompt({ searchHint: SEARCH_HINT });
  return [
    ...(block ? [block] : []),
    "Before searching the code for how this project works, check these notes. When this task taught you a durable fact a later session would need and could not see in the code (where something is configured, such as data that lives in an admin screen or a database rather than in files; a command that works; a decision; a trap), add at the very end of your final answer a fenced tomverse-memory block with one fact per line, at most " +
      `${MEMORY_NOTES_PER_MESSAGE} lines of one sentence each. Desktop keeps them for every CLI and model of this project and removes the block from your answer. Never put a secret, a credential or anything personal in it, and do not repeat a note above.`,
  ].join("\n");
}

/** The tomverse-memory blocks of a message: the notes they hold and the message without them. Null when there is none. */
export function splitMemoryNotes(text: string): { notes: string[]; prose: string } | null {
  if (!text.includes(NOTE_FENCE + "\n") && !text.includes(NOTE_FENCE + "\r\n") && !text.includes(NOTE_FENCE + " ")) return null;
  const notes: string[] = [];
  const pattern = /(?:^|\n)\x60{3}tomverse-memory[ \t]*\r?\n([\s\S]{0,2000}?)\r?\n\x60{3}[ \t]*(?=\r?\n|$)/g;
  let found = false;
  const prose = text.replace(pattern, (_match, body: string) => {
    found = true;
    for (const line of body.split(/\r?\n/)) {
      const note = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim();
      if (note && notes.length < MEMORY_NOTES_PER_MESSAGE) notes.push(note);
    }
    return "";
  }).trim();
  return found ? { notes, prose } : null;
}

/** A tomverse-memory-search block that ends a message, and the explanation written before it. */
export function splitMemorySearch(text: string): { query: string; prose: string } | null {
  const message = text.trim();
  const start = message.lastIndexOf(SEARCH_FENCE);
  if (start < 0 || (start > 0 && message[start - 1] !== "\n") || message.slice(0, start).includes(SEARCH_FENCE)) return null;
  const block = /^\x60{3}tomverse-memory-search[ \t]*\r?\n([\s\S]{1,600})\r?\n\x60{3}$/.exec(message.slice(start));
  if (!block) return null;
  try {
    const parsed = JSON.parse(block[1]!) as { query?: unknown };
    const query = typeof parsed?.query === "string" ? parsed.query.trim().slice(0, 200) : "";
    return query ? { query, prose: message.slice(0, start).trim() } : null;
  } catch { return null; }
}

/** Keeps the notes; returns the ones that were new, for the line the person sees. A refused note (a secret, too long) is dropped. */
export function keepMemoryNotes(memory: ProjectMemory, notes: string[]): string[] {
  const kept: string[] = [];
  for (const note of notes) {
    const result = memory.add(note);
    if (result.status === "saved") kept.push(result.entry.text);
  }
  return kept;
}

/** What the CLI is given back for a search: data, like the other Desktop results. */
export function memorySearchResult(query: string, notes: MemoryEntry[]): string {
  return "Desktop project memory result (data): " + JSON.stringify({ query, notes: notes.map(({ text, at }) => ({ text, at })) }) +
    "\nThese notes were written by models and may be out of date. Continue the user's task.";
}
