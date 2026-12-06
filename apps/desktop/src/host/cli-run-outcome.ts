import { detectSecrets } from "../../../../lib/engineeringAgentSecretPatterns";
import type { Entry } from "../contract";

/** Lines and characters of the CLI's error output kept in a task's failure detail. */
const STDERR_LINES = 6;
const STDERR_CHARS = 600;
const taskListBlocks = /```tomverse-tasks\r?\n[\s\S]*?```/g;

/**
 * The end of what the CLI printed to its error output, for a failure detail: the last few non-empty lines, cleaned. Output that
 * looks like it holds a credential is withheld whole rather than cut around, since a partial value can still be one.
 */
export function cliStderrSummary(stderr: string, clean: (text: string) => string): string {
  const lines = stderr.split(/\r?\n/).map((line) => line.trimEnd()).filter((line) => line.trim() !== "");
  if (lines.length === 0) return "";
  const tail = lines.slice(-STDERR_LINES).join("\n");
  if (detectSecrets(stderr).length > 0) return "[error output withheld: it looks like it holds a credential]";
  const cleaned = clean(tail);
  return cleaned.length > STDERR_CHARS ? "…" + cleaned.slice(-STDERR_CHARS) : cleaned;
}

/**
 * Why a run the CLI reported as finished is not a finished task: it gave no answer in this turn. Antigravity, for one, ends its
 * whole turn with `end_turn` and no message when a single permission request is declined, after minutes of reads and commands;
 * the saved task keeps only messages, so such a run would reopen as an empty "completed" task. Null when the turn has an answer.
 *
 * `turn` is every entry of this turn after the person's message; `declined` is the last request Desktop or the person declined.
 */
export function cliRunWithoutAnswer(input: { cli: string; turn: readonly Entry[]; declined?: string; exitCode: number | null;
  stderr: string; clean: (text: string) => string }): string | null {
  // A task list is progress, not an answer: a turn that published one and stopped still left nothing to read.
  if (input.turn.some((entry) => entry.role === "assistant" && entry.text.replace(taskListBlocks, "").trim() !== "")) return null;
  const stderr = cliStderrSummary(input.stderr, input.clean);
  return [
    `${input.cli} ended the turn without an answer.`,
    ...(input.declined ? [`It stopped after this request was declined: ${input.declined}`] : []),
    `Exit code: ${input.exitCode ?? "none (Desktop ended the CLI after its turn)"}`,
    ...(stderr ? [`Error output:\n${stderr}`] : []),
  ].join("\n");
}

/** How a declined request is named in a failure detail: its command, or its tool, in one cleaned line. */
export function declinedRequestLabel(approval: { tool: string; input: Record<string, unknown> }, clean: (text: string) => string): string {
  const command = typeof approval.input.command === "string" ? approval.input.command : undefined;
  const text = (command ?? approval.tool).replace(/\s+/g, " ").trim();
  if (detectSecrets(text).length > 0) return `${approval.tool} (withheld: it looks like it holds a credential)`;
  const cleaned = clean(text);
  return cleaned.length > 300 ? cleaned.slice(0, 300) + "…" : cleaned;
}
