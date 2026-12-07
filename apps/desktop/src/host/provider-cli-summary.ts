import { detectSecrets } from "../../../../lib/engineeringAgentSecretPatterns";

/** The longest rolling summary a task keeps. */
export const CLI_SUMMARY_LIMIT = 4_000;

/**
 * Asked only on a turn whose earlier conversation is near the size Desktop passes on: the CLI rewrites the summary in the same
 * call that answers, so it costs no request of its own. Desktop reads only the fenced block, so the guidance names its exact shape.
 */
export const CLI_SUMMARY_GUIDANCE = "--- Tomverse Code conversation summary ---\n" +
  "This conversation is longer than Desktop can pass to the next message, so the oldest messages will be left out. " +
  "At the end of your answer (before a closing tomverse-git block, if you write one), add one fenced block: a line \x60\x60\x60tomverse-summary, " +
  "the summary, then a line \x60\x60\x60. In at most " + CLI_SUMMARY_LIMIT + " characters, merge the earlier summary (the \"summary\" field of the " +
  "conversation history, if there is one) with the conversation you can see, and rewrite it: the goal, constraints, decisions, files changed, " +
  "and the work left. Plain text only: no code fences, no credentials, no tomverse-* blocks. Desktop reads only this fenced block, removes it " +
  "from your answer and gives it to the next message as context; it never shows, approves or runs anything in it.";

/**
 * Every tomverse-summary block of a CLI message, taken out of what is shown, and the last one's text. Null when the message holds none.
 * A body with a fence of its own is not a summary (a nested tomverse-git block must never reach the Git parser or the next turn).
 */
export function splitCliSummary(text: string): { summary: string | null; prose: string } | null {
  if (!text.includes("\x60\x60\x60tomverse-summary")) return null;
  const pattern = /(?:^|\n)\x60{3}tomverse-summary[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}[ \t]*(?=\r?\n|$)/g;
  let found = false;
  let summary: string | null = null;
  const prose = text.replace(pattern, (_match, body: string) => {
    found = true;
    summary = body.includes("\x60\x60\x60") ? null : body.trim() || null;
    return "";
  }).trim();
  return found ? { summary, prose } : null;
}

/** The summary as a task keeps it: cleaned, cut to the limit, and never kept when it holds anything that reads as a credential. */
export function keptCliSummary(summary: string | null | undefined, clean: (text: string) => string): string | null {
  if (!summary) return null;
  const safe = clean(summary).replace(/data:[^\s,]+;base64,[A-Za-z0-9+/=]+/gi, "[attachment]").trim();
  if (!safe || detectSecrets(safe).length) return null;
  return safe.slice(0, CLI_SUMMARY_LIMIT);
}
