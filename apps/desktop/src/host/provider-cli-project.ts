import { lstatSync, opendirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readFileTool } from "../../../tomverse-cli/src/tools.js";
import { SKIPPED_DIRS, type Workspace } from "../../../tomverse-cli/src/workspace.js";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { namesCredential } from "./provider-cli-acp";
import type { CliApproval } from "./provider-cli-exec";
import { projectScript, scriptForCommand } from "./project-scripts";

const path = z.string().min(1).max(512);
const gitView = z.enum(["status", "branch", "diff-stat", "log"]);
export type LocalGitView = z.infer<typeof gitView>;
const localAction = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("git"), view: gitView }).strict(),
  z.object({ kind: z.literal("read"), path, startLine: z.number().int().positive().optional(), endLine: z.number().int().positive().optional() }).strict(),
  z.object({ kind: z.literal("list"), path: path.optional() }).strict(),
  projectScript,
]);
export type LocalAction = z.infer<typeof localAction>;
export const localGuidance = 'For local project inspection, end the pass with just a fenced tomverse-project JSON block. Examples: {"kind":"git","view":"status"} (also branch, diff-stat or log), {"kind":"list","path":"."}, {"kind":"read","path":"src/example.ts","startLine":1,"endLine":80}. Desktop returns the real result in this turn. Prefer this to issuing shell commands that require a card.';
export const scriptGuidance = 'For verification scripts trusted by the person, use the same tomverse-project block with {"kind":"script","folder":".","name":"test"}. folder is a project-relative npm package folder. Wait for the host exit status. Never retry an unknown or declined execution.';
export function readLocalProposal(text: string): LocalAction | null {
  const block = /^\x60{3}tomverse-project[ \t]*\r?\n([\s\S]{1,1800})\r?\n\x60{3}$/.exec(text.trim());
  if (!block) return null;
  try { return localAction.safeParse(JSON.parse(block[1]!)).data ?? null; } catch { return null; }
}

const gitCommands = new Map<string, LocalGitView>([
  ["git status --short", "status"], ["git status -s", "status"], ["git branch --show-current", "branch"],
  ["git diff --stat", "diff-stat"], ["git log --oneline -5", "log"],
]);
export function localActionForShell(approval: CliApproval): LocalAction | null {
  if (!["Bash", "PowerShell"].includes(approval.tool)) return null;
  const input = z.object({ command: z.string().max(1024), description: z.string().optional(), run_in_background: z.literal(false).optional() }).strict().safeParse(approval.input);
  if (!input.success) return null;
  const cmd = input.data.command.trim();
  const view = gitCommands.get(cmd);
  if (view) return { kind: "git", view };
  return scriptForCommand(cmd);
}

export function projectFileResult(project: ProjectRoot, workspace: Workspace, action: Extract<LocalAction, {kind: "read" | "list"}>, redact: (text: string) => string) {
  assertProjectRoot(project);
  const input = action.path ?? ".";
  const file = workspace.resolve(input, "write"); // Use the no-links path check for host reads as well.
  const permitted = (value: string) => !namesCredential(value, workspace.root) && !value.split(/[\\/]/).some(part => SKIPPED_DIRS.has(part.toLowerCase()));
  if (!permitted(file.relative) || (action.kind === "read" && lstatSync(file.absolute).nlink !== 1)) throw new Error("File unavailable.");
  if (action.kind === "read") return readFileTool({ workspace, readByteLimit: 8000, redactText: redact }, action);
  const dir = opendirSync(file.absolute);
  const names: string[] = [];
  let truncated = true;
  try {
    for (let i = 0; i < 1024 && names.length < 128; i++) {
      const item = dir.readSync();
      if (!item) { truncated = false; break; }
      if ((item.isFile() || item.isDirectory()) && permitted(join(file.relative, item.name))) names.push(item.name + (item.isDirectory() ? "/" : ""));
    }
  } finally { dir.closeSync(); }
  return { entries: names.sort(), truncated };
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
