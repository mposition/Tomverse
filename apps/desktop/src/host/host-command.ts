import { z } from "zod";
import type { CommandResult } from "../../../tomverse-cli/src/commands.js";

/**
 * One command a provider CLI could not run inside its own sandbox (spawn EPERM, a test runner that cannot start a browser or
 * Electron): the CLI ends a pass with this block, Desktop shows the command on a card at this computer, and only an approval runs
 * it once, here, outside that sandbox, with the exit code and output given back to the CLI. Never remembered, never in Read only,
 * never for a remote project, and never for a command that sends data off this computer or names credentials or the app's data.
 */
export const hostCommandAction = z.object({
  kind: z.literal("command"),
  argv: z.array(z.string().max(4_000)).min(1).max(64).optional(),
  command: z.string().min(1).max(4_000).optional(),
  cwd: z.string().min(1).max(500).optional(),
  timeoutSeconds: z.number().int().positive().max(1_800).optional(),
  reason: z.string().trim().min(1).max(300),
}).strict();
export type HostCommandAction = z.infer<typeof hostCommandAction>;

/** At most this many outside-the-sandbox cards in one turn. */
export const HOST_COMMAND_LIMIT = 4;

export const hostCommandGuidance = 'A command that fails only because of your own sandbox (spawn EPERM, "operation not permitted" or access denied when a process starts, a test runner that cannot start a browser or Electron) is not a reason to report that you could not run it. End the pass with just a fenced tomverse-project JSON block: {"kind":"command","command":"npm test","cwd":".","reason":"why it has to run outside the sandbox"} (or "argv":["node","script.mjs"] instead of "command"). Desktop shows the person that one command on a card and, if they approve, runs it on this computer outside the sandbox and gives you its exit code and output. One command per block; commands that push, publish or send data elsewhere keep their own route.';

const tail = (text: string, limit: number) => text.length > limit ? text.slice(-limit) : text;

/** What the CLI is told: the outcome only; each stream that looks like it holds a credential is withheld whole. */
export function hostCommandResult(display: string, outcome:
  | { status: "refused"; reason: string }
  | { status: "declined" }
  | { status: "ran"; result: CommandResult; confirmed: boolean },
  redact: (text: string) => string, holdsSecret: (text: string) => boolean) {
  const command = redact(display).slice(0, 2_000);
  if (outcome.status === "refused") return JSON.stringify({ kind: "command", status: "refused", command, reason: outcome.reason });
  if (outcome.status === "declined") {
    return JSON.stringify({ kind: "command", status: "declined", command,
      note: "The person declined running this command outside the sandbox. Say that this check did not run and why; do not ask again for it in this turn." });
  }
  const { result, confirmed } = outcome;
  // Redacted whole before it is cut, so no granted value is split by the cut.
  const stream = (text: string, limit: number) => holdsSecret(text) ? "[private output withheld]" : tail(redact(text), limit);
  return JSON.stringify({ kind: "command", status: "ran", command, exitCode: result.exitCode, confirmed, timedOut: result.timedOut,
    cancelled: result.cancelled, started: !result.spawnError, stdout: stream(result.stdout, 12_000), stderr: stream(result.stderr, 4_000),
    ...(confirmed ? {} : { note: "The outcome is not certain. Do not run this command again in this turn; report what is known." }) });
}
