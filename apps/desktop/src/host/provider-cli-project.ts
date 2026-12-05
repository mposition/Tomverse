import { lstatSync, opendirSync, openSync, fstatSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as yieldTurn } from "node:timers/promises";
import { z } from "zod";
import { readFileTool } from "../../../tomverse-cli/src/tools.js";
import { SKIPPED_DIRS, type Workspace } from "../../../tomverse-cli/src/workspace.js";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { namesCredential } from "./provider-cli-acp";
import type { CliApproval } from "./provider-cli-exec";
import { projectScript, scriptForCommand } from "./project-scripts";
import { githubRead } from "./provider-cli-github-read";
import { envGrantAction } from "./env-grant";
import { hostCommandAction } from "./host-command";

const path = z.string().min(1).max(512);
const gitView = z.enum(["status", "branch", "diff-stat", "log"]);
export type LocalGitView = z.infer<typeof gitView>;
const localAction = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("git"), view: gitView }).strict(),
  z.object({ kind: z.literal("read"), path, startLine: z.number().int().positive().optional(), endLine: z.number().int().positive().optional() }).strict(),
  z.object({ kind: z.literal("list"), path: path.optional() }).strict(),
  z.object({ kind: z.literal("search"), text: z.string().min(1).max(200), path: path.optional() }).strict(),
  projectScript,
  githubRead,
  envGrantAction,
  hostCommandAction,
]);
export type LocalAction = z.infer<typeof localAction>;
export const localGuidance = 'For local project inspection, end the pass with just a fenced tomverse-project JSON block. Examples: {"kind":"git","view":"status"} (also branch, diff-stat or log), {"kind":"list","path":"."}, {"kind":"search","text":"symbol","path":"src"} (literal search, returns file and line), {"kind":"read","path":"src/example.ts","startLine":1,"endLine":80}. Desktop returns the real result in this turn. Prefer this to issuing shell commands that require a card.';
export const scriptGuidance = 'For verification scripts trusted by the person, use the same tomverse-project block with {"kind":"script","folder":".","name":"test"}. folder is a project-relative npm package folder. Wait for the host exit status. Never retry an unknown or declined execution.';
/**
 * A tomverse-project block that ends a CLI message, and the explanation written before it. Models often say what they will
 * check first; without this the whole message read as a final answer and the run ended with the block shown as code.
 * A message with a second tomverse-project block is ambiguous and is not a request.
 */
export function splitLocalProposal(text: string): { proposal: LocalAction; prose: string } | null {
  const message = text.trim();
  const fence = "\x60\x60\x60tomverse-project";
  const start = message.lastIndexOf(fence);
  if (start < 0 || (start > 0 && message[start - 1] !== "\n") || message.slice(0, start).includes(fence)) return null;
  const block = /^\x60{3}tomverse-project[ \t]*\r?\n([\s\S]{1,1800})\r?\n\x60{3}$/.exec(message.slice(start));
  if (!block) return null;
  try {
    const proposal = localAction.safeParse(JSON.parse(block[1]!)).data;
    return proposal ? { proposal, prose: message.slice(0, start).trim() } : null;
  } catch { return null; }
}

export function readLocalProposal(text: string): LocalAction | null {
  return splitLocalProposal(text)?.proposal ?? null;
}

const gitCommands = new Map<string, LocalGitView>([
  ["git status --short", "status"], ["git status -s", "status"], ["git branch --show-current", "branch"],
  ["git diff --stat", "diff-stat"], ["git log --oneline -5", "log"],
]);
export function localActionForShell(approval: CliApproval): LocalAction | null {
  if (!["Bash", "PowerShell"].includes(approval.tool)) return null;
  const input = z.object({ command: z.string().max(1024), description: z.string().optional(), timeout: z.number().int().positive().optional(), run_in_background: z.literal(false).optional() }).strict().safeParse(approval.input);
  if (!input.success) return null;
  const cmd = input.data.command.trim();
  const view = gitCommands.get(cmd);
  if (view && (input.data.timeout ?? 5000) >= 5000) return { kind: "git", view };
  const inspect = /^(ls|cat) ([\w@./-]+)$/.exec(cmd);
  if (cmd === "ls") return { kind: "list" };
  if (inspect && !inspect[2]!.startsWith("-")) return inspect[1] === "ls" ? { kind: "list", path: inspect[2]! } : { kind: "read", path: inspect[2]! };
  const cd = /^cd ([\w@./-]+) && (npm(?:\.cmd)? .+)$/.exec(cmd);
  const script = scriptForCommand(cd?.[2] ?? cmd);
  return script ? projectScript.safeParse({ ...script, folder: cd?.[1],
    ...(input.data.timeout && { timeoutMs: Math.min(300_000, input.data.timeout) }) }).data ?? null : null;
}

/** An ordinary project path a host read may show: not a credential file and not under a folder project reads skip. */
export function availablePath(value: string, workspace: Workspace) {
  return !namesCredential(value, workspace.root) && !value.split(/[\\/]/).some(part => SKIPPED_DIRS.has(part.toLowerCase()));
}

export function projectFileResult(project: ProjectRoot, workspace: Workspace, action: Extract<LocalAction, {kind: "read" | "list"}>, redact: (text: string) => string) {
  assertProjectRoot(project);
  const input = action.path ?? ".";
  const file = workspace.resolve(input, "write"); // Use the no-links path check for host reads as well.
  if (!availablePath(file.relative, workspace) || (action.kind === "read" && lstatSync(file.absolute).nlink !== 1)) throw new Error("File unavailable.");
  if (action.kind === "read") return readFileTool({ workspace, readByteLimit: 8000, redactText: redact }, action);
  const dir = opendirSync(file.absolute);
  const names: string[] = [];
  let truncated = true;
  try {
    for (let i = 0; i < 1024 && names.length < 128; i++) {
      const item = dir.readSync();
      if (!item) { truncated = false; break; }
      if ((item.isFile() || item.isDirectory()) && availablePath(join(file.relative, item.name), workspace)) names.push(item.name + (item.isDirectory() ? "/" : ""));
    }
  } finally { dir.closeSync(); }
  return { entries: names.sort(), truncated };
}

/** Look only in eligible ordinary project files. No executable from the project or shell is involved. */
export async function searchProject(project: ProjectRoot, workspace: Workspace, action: Extract<LocalAction, {kind: "search"}>, signal: AbortSignal) {
  const pending = [action.path ?? "."];
  const matches: { path: string; line: number }[] = [];
  let remaining = 8 * 1024 * 1024;
  let truncated = false;
  for (let visited = 0; pending.length && visited < 2500 && remaining > 0 && matches.length < 50; visited++) {
    if (visited % 32 === 0) { await yieldTurn(); signal.throwIfAborted(); assertProjectRoot(project); }
    const next = pending.pop()!;
    try {
      const entry = workspace.resolve(next, "write");
      if (!availablePath(entry.relative, workspace)) continue;
      const stat = lstatSync(entry.absolute);
      if (stat.isDirectory()) {
        const children = projectFileResult(project, workspace, { kind: "list", path: entry.relative }, text => text);
        if (!("entries" in children)) continue;
        truncated ||= children.truncated;
        pending.push(...children.entries.map(name => join(entry.relative, name)).reverse());
      } else if (stat.isFile() && stat.nlink === 1 && stat.size <= Math.min(remaining, 256 * 1024)) {
        const fd = openSync(entry.absolute, "r");
        try {
          const opened = fstatSync(fd);
          if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.nlink !== 1) continue;
          const bytes = Buffer.alloc(stat.size);
          const count = readSync(fd, bytes, 0, bytes.length, 0);
          remaining -= count;
          const body = bytes.subarray(0, count);
          if (body.includes(0)) continue;
          const lines = body.toString("utf8").split("\n");
          for (let index = 0; index < lines.length; index++) {
            if (lines[index]!.includes(action.text)) matches.push({ path: entry.relative, line: index + 1 });
            if (matches.length >= 50) break;
          }
        } finally { closeSync(fd); }
      } else if (stat.isFile() && stat.nlink === 1) truncated = true;
    } catch { if (next === (action.path ?? ".")) throw new Error("Search folder unavailable."); }
  }
  return { matches, truncated: truncated || pending.length > 0 || matches.length >= 50 };
}

const fileInput = z.object({ file_path: z.string().min(1).max(4096) });
export function ordinaryFileRequest(approval: CliApproval, project: ProjectRoot, workspace: Workspace) {
  // ACP read requests carry both the adapter's resolved paths and the provider's original arguments.
  // Accept a single file only when every argument is accounted for and names that same file.
  if (approval.input.kind === "read") {
    const envelope = z.object({ kind: z.literal("read"), title: z.string().optional(), paths: z.array(z.string()).length(1),
      rawInput: z.record(z.string(), z.unknown()) }).strict().safeParse(approval.input);
    if (!envelope.success) return false;
    const entries = Object.entries(envelope.data.rawInput);
    const named = entries.filter(([key]) => ["filepath", "file_path", "path", "absolute_path", "absolutepath"].includes(key.toLowerCase()));
    if (named.length !== 1 || named[0]![1] !== envelope.data.paths[0] || entries.some(([key, value]) => key !== named[0]![0] &&
      (!["offset", "limit"].includes(key) || typeof value !== "number" || !Number.isSafeInteger(value) || value < 0))) return false;
    approval = { ...approval, tool: "Read", input: { file_path: envelope.data.paths[0] } };
  }
  const schema = approval.tool === "Read" ? fileInput.extend({ offset: z.number().int().nonnegative().optional(), limit: z.number().int().positive().optional() })
    : approval.tool === "Edit" ? fileInput.extend({ old_string: z.string(), new_string: z.string(), replace_all: z.boolean().optional() })
    : approval.tool === "Write" ? fileInput.extend({ content: z.string() }) : null;
  const input = schema?.strict().safeParse(approval.input);
  if (!input?.success) return false;
  try {
    assertProjectRoot(project);
    const file = workspace.resolve(input.data.file_path, "write");
    if (namesCredential(input.data.file_path, workspace.root) || file.relative.split("/").some(part => SKIPPED_DIRS.has(part.toLowerCase()))) return false;
    const stat = lstatSync(file.absolute, { throwIfNoEntry: false });
    return stat ? stat.isFile() && stat.nlink === 1 : approval.tool === "Write";
  } catch { return false; }
}
