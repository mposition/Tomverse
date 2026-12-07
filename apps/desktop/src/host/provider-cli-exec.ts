import { validSteps, type ReportedStep } from "../reported-task-list";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Dirent } from "node:fs";
import { mkdtemp, readdir, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { killTree, killTreeSync } from "../../../tomverse-cli/src/commands.js";
import { isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import type { PermissionModeId } from "../permission-contract";
import type { CliProtocolModel } from "../code-execution";
import { readLiveCliCatalogue } from "./cli-protocol";
import type { ApprovalRequest } from "../contract";
import { CLI_READ_ONLY_REFUSAL, CREDENTIAL_START_SHOWN, cliMayReadCredentials, cliModelArgumentPattern, cliPermissionPlan, cliReadOnlyRefused, isLiveAcpProvider, LIVE_CLI_LIMITS, liveCliNames, ZAI_ANTHROPIC_BASE_URL, type CliPermissionPlan, type LiveCliProvider } from "../provider-cli-exec-contract";
import { codeProcessLaunch } from "./code-process-launch";
import { ACP_EXIT_GRACE_MS, acpArguments, acpCredentialPathsIn, createAcpClient } from "./provider-cli-acp";

/**
 * Runs the person's own provider CLI (Codex `exec`, Claude Code's stream protocol, or an ACP agent: Qwen Code, Grok Build, Kimi Code,
 * Mistral Vibe, MiniMax Code; see provider-cli-acp.ts) for one task and turns what it prints
 * into the events the Code screen already shows. The file is the one the person saved and trusted (providerCli.resolveSaved);
 * this module never searches PATH and never takes a path from model output. It calls no Tomverse API and spends no credits.
 */

export type ExecFile = { path: string; kind: "create" | "update" | "delete" };
export type ExecEvent =
  | { type: "session"; id: string; model?: string }
  | { type: "message"; id: string; text: string; model?: string }
  | { type: "delta"; id: string; text: string }
  | { type: "command"; id: string; command: string; state: "running" | "done" | "failed" | "declined"; exitCode?: number | null; output?: string }
  | { type: "files"; id: string; files: ExecFile[]; state: "running" | "done" | "failed" }
  | { type: "tool"; id: string; name: string; detail?: string; readPath?: string; state: "running" | "done" | "failed" }
  | { type: "checklist"; steps: ReportedStep[] }
  | { type: "protection_compacted" }
  | { type: "notice"; text: string }
  | { type: "turn"; state: "completed" | "failed"; error?: string };

export const CODEX_PROJECT_WRITE_GUIDANCE = "This pass is read-only. If completing the current request requires changing the local project, finish with a fenced tomverse-write block containing exactly one JSON object, {\"reason\":\"what you will change and why\"}. Desktop will show it to the user. Send the block as your entire final message only when writes are necessary.";

export function readCodexWriteRequest(message: string): string | null {
  if (message.length > 1200) return null;
  const block = /^```tomverse-write\r?\n([^\r\n]+)\r?\n```$/.exec(message.trim());
  if (!block) return null;
  try {
    const value: unknown = JSON.parse(block[1]!);
    if (!isRecord(value) || Object.keys(value).length !== 1 || typeof value.reason !== "string") return null;
    const reason = value.reason.trim();
    return reason && reason.length <= 600 && !/[\u0000-\u001f\u007f-\u009f]/.test(reason) ? reason : null;
  } catch { return null; }
}

export type CliApproval = { id: string; tool: string; input: Record<string, unknown>;
  /** The card cannot show the request as the CLI would run it (no command text, nothing named, more than is read): never shown, answered no. */
  refused?: boolean;
  /**
   * The request names a credential file, a provider settings folder or a word that reads as one (owner decision 2026-12-07): it goes
   * to the person's card with that reason in Ask and Auto review, and an unattended run answers it no. Allow all approves it without
   * the card (owner decision, later on 2026-12-07).
   */
  credentialNamed?: boolean };

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 4_000) => (typeof value === "string" ? value.slice(0, max) : undefined);

// ---------------------------------------------------------------- arguments

const claudeShell = ["Bash", "PowerShell"];

/** Claude Code's rule patterns for the files that can hold credentials, by name (the same names as isSecretPath). */
const secretNames = [".env*", ".npmrc", ".netrc", ".pgpass", ".htpasswd", ".git-credentials", ".pypirc", "*.pem", "*.key", "*.p12", "*.pfx", "*.keystore",
  "*.jks", "*.asc", "*.ppk", "id_rsa*", "id_ed25519*", "id_dsa*", "id_ecdsa*", "credential*", "secret*", "*service?account*.json", "*service-account*.json", "*gcp?key*.json", "*gcp-key*.json"];
const secretFolders = [".ssh", ".aws", ".gnupg", ".git", ".tomverse"];
/**
 * Claude Code's own file tools are denied these files in every mode, as Tomverse's own file tools are: in Allow all those tools run
 * without asking, so a deny rule is what keeps them off. A shell command naming one is not denied here: it goes to the person's card
 * with that reason, or runs without it under Allow all (owner decisions 2026-12-07, provider-cli-transcript.ts).
 */
export const claudeSecretRules = ["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].flatMap((tool) => [
  ...secretNames.map((name) => `${tool}(**/${name})`), ...secretFolders.map((folder) => `${tool}(**/${folder}/**)`),
]);

/** Names of Claude Code's built-in tools a run may use, by the permission it was granted (the tool list is the hard limit). */
export function claudeTools(grants: PermissionModeId, platform: NodeJS.Platform = process.platform): string[] {
  // No Grep: a search over a folder returns file contents without passing the Read deny rules for credential files (Claude Code applies
  // them to Grep only best-effort), so reading goes through Read, which they cover, and Glob lists names only.
  // TodoWrite only records the task list Desktop shows; it reads and changes nothing.
  const read = ["Read", "Glob", "TodoWrite"];
  if (grants === "read_only") return read;
  return [...read, "Edit", "Write", "Bash", ...(platform === "win32" ? ["PowerShell"] : [])];
}

/**
 * Claude Code's own prompt still mentions Grep, which this run does not have (see claudeTools), so the model is told where searching is.
 * Without it the model called Grep, got "no such tool" and fell back to shell searches that each needed a card.
 */
export function claudeSearchGuidance(hostSearch: boolean): string {
  return "Claude Code's Grep tool is not available in this Tomverse Desktop run; do not call it. " + (hostSearch
    ? "Search file contents with a tomverse-project search block, find files by name with Glob, and read them with Read."
    : "Find files by name with Glob and read them with Read.");
}

/**
 * The write modes' sandbox as a Codex permission profile instead of `--sandbox workspace-write`: everything readable, the
 * project and the temp folder writable, no network, and the credential files and folders found in the project (`readOnlyPaths`, relative to it)
 * read-only. Codex takes a glob here only to deny reading (which needs the elevated Windows sandbox), so each one is named.
 * On Windows a read-only file can still be deleted, since deleting is a right on its folder.
 */
export function codexWriteProfile(readOnlyPaths: readonly string[]): string[] {
  const project = [`"."="write"`, ...readOnlyPaths.map((path) => `${JSON.stringify(path)}="read"`)];
  const entries = [`":root"="read"`, `":tmpdir"="write"`, `":workspace_roots"={${project.join(", ")}}`];
  return ["-c", 'default_permissions="tomverse"', "-c", `permissions.tomverse={filesystem={${entries.join(", ")}}}`];
}

// CreateProcessW counts UTF-16 code units, including the terminating NUL. Node quotes arguments with spaces, tabs or quotes.
const WINDOWS_COMMAND_LINE_LIMIT = 32_767;
function windowsCommandLineLength(file: string, args: readonly string[]): number {
  return [file, ...args].reduce((length, arg) => {
    if (!arg) return length + 3;
    if (!/[ \t"]/.test(arg)) return length + arg.length + 1;
    const escaped = arg.replace(/(\\*)"/g, (_, slashes: string) => slashes.repeat(2) + '\\"').replace(/\\+$/, "$&$&");
    return length + escaped.length + 3;
  }, 0);
}

/** An exact read-only directory covers every protected name within that nested Git checkout. */
function compactCredentialPaths(paths: readonly string[]): string[] {
  const roots: string[] = [];
  const candidates = paths.flatMap((path) => path.match(/^(.+)\/\.git(?:\/\*\*)?$/s)?.[1] ?? []);
  for (const dir of candidates.sort((a, b) => a.length - b.length)) {
    if (!roots.some((root) => dir.startsWith(root + "/"))) roots.push(dir);
  }
  return [...roots, ...paths.filter((path) => !roots.some((root) => path === root || path.startsWith(root + "/")))];
}

class UnresolvedRootCredential extends Error {}

/**
 * The files and folders under `root` that can hold credentials (isSecretPath), relative to it with forward slashes; a
 * folder is given as `<folder>/**`, and so is a folder that cannot be listed. Nothing under one is listed, and no link is
 * followed. A project folder that cannot be listed is an error: the run does not start with write access.
 *
 * `node_modules` is searched too (owner decision 2026-11-28): a credential can sit there (a cache, a linked local package).
 * The cost is that packages with such names (an `.npmrc`, test keys such as `*.pem`, `credential-provider-*`) are read-only
 * for the run, so installing or updating one of them from Codex fails on macOS and Linux.
 */
export async function credentialPathsIn(root: string, platform: NodeJS.Platform = process.platform,
    linkTarget: (path: string) => Promise<string> = readlink): Promise<string[]> {
  const found: string[] = [];
  const base = root.replaceAll("\\", "/").replace(/\/+$/, "");
  const pending = [""];
  while (pending.length) {
    const relative = pending.pop()!;
    let entries: Dirent[];
    try { entries = await readdir(relative ? `${base}/${relative}` : base, { withFileTypes: true }); } catch (error) {
      // A folder that cannot be listed could hide one: it is read-only as a whole. The project itself must be listed.
      if (!relative) throw error;
      found.push(`${relative}/**`);
      continue;
    }
    // Windows cannot materialize a deny-write ACL on some Linux image symlinks. Protect the
    // containing directory as a whole before queuing any children of that directory.
    if (platform === "win32") {
      let protectDirectory = false;
      for (const entry of entries) {
        if (!entry.isSymbolicLink() || !isSecretPath(entry.name)) continue;
        try {
          // Inspect only the reparse point. Resolving its target could access a network share.
          const target = await linkTarget([base, relative, entry.name].filter(Boolean).join("/"));
          const localDrive = target.startsWith("\\\\?\\") && /^[a-z]:\\/i.test(target.slice(4));
          if (!target.startsWith("/") && (!target.startsWith("\\\\") || localDrive)) continue;
        } catch { /* Win32 cannot read the target of an LX_SYMLINK. */ }
        protectDirectory = true;
        break;
      }
      if (protectDirectory) {
        if (!relative) throw new UnresolvedRootCredential("The project root contains an unresolved protected link.");
        found.push(relative);
        continue;
      }
    }
    for (const entry of entries) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (isSecretPath(entry.name)) found.push(`${path}/**`);
        else pending.push(path);
      } else if (isSecretPath(entry.name)) found.push(path);
    }
  }
  return found.sort();
}

/**
 * The card a task on a CLI that can read credential files without asking must have approved before it starts (cliMayReadCredentials),
 * or null when it starts without one: another CLI, or a project with no credential files, judged as its permission requests
 * are (acpCredentialPathsIn: provider settings folders and links too). A project folder that cannot be
 * searched counts as holding them (`**`). It names up to CREDENTIAL_START_SHOWN of them and counts the rest; it is answered at this PC only.
 */
export async function credentialStartCard(provider: LiveCliProvider, root: string, clean: (text: string) => string = (text) => text): Promise<ApprovalRequest | null> {
  if (!cliMayReadCredentials(provider)) return null;
  let found: string[];
  try { found = await acpCredentialPathsIn(root); } catch { found = ["**"]; }
  if (!found.length) return null;
  const cli = liveCliNames[provider];
  return { id: randomUUID(), root: clean(root), tool: cli, canRemember: false, atPcOnly: true,
    credentialStart: { cli, paths: found.slice(0, CREDENTIAL_START_SHOWN).map(clean), more: Math.max(0, found.length - CREDENTIAL_START_SHOWN) } };
}

/**
 * `codex exec` never asks for approval. The user's config file and exec-policy rules are not loaded (they could widen the
 * sandbox or add tools that run outside it); the flags below are the whole permission. The prompt comes on stdin.
 * On Windows the sandbox is named here: without the config file Codex has none there and refuses every command, reads
 * included. The unelevated sandbox needs no administrator setup.
 */
export function codexArguments(input: { cwd: string; plan: CliPermissionPlan; platform?: NodeJS.Platform; readOnlyPaths?: readonly string[]; model?: string; diffOnly?: boolean; mcp?: CliMcpServer }): string[] {
  const { grants } = input.plan;
  const permission = grants === "read_only" ? ["--sandbox", "read-only"]
    : grants === "auto_review" || grants === "allow_all" ? codexWriteProfile(input.readOnlyPaths ?? []) : null;
  if (!permission) throw new Error("Codex has no approval route for this permission.");
  const windows = (input.platform ?? process.platform) === "win32" ? ["-c", 'windows.sandbox="unelevated"'] : [];
  return ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", ...windows, "-C", input.cwd, ...permission,
    ...(input.diffOnly ? ["--disable", "shell_tool", "--disable", "shell_snapshot", "--disable", "remote_control"] : []),
    ...(input.mcp && !input.diffOnly ? codexMcp(input.mcp)?.args ?? [] : []),
    ...modelArgument("--model", input.model), "-"];
}

/** The variable that holds the browser server's bearer for Codex. Its name holds TOKEN, which Codex's default filter keeps from its commands. */
export const CODEX_MCP_TOKEN_VARIABLE = "TOMVERSE_BROWSER_MCP_TOKEN";

/**
 * A Desktop server of the run for Codex, as `-c` settings, with the keys the Codex fixture route already runs against the real CLI
 * (codex-fixture-run.ts): `url`, `bearer_token_env_var`, `enabled_tools` and each tool's `approval_mode="approve"` (`codex exec` has
 * no one to ask; the server takes every decision itself). The bearer is never on the command line: it is in the run's environment,
 * under a name that is also excluded by name from the environment of the commands Codex runs. A card can wait for the person as long
 * as the run does. A server whose only header is not a bearer is not offered.
 */
export function codexMcp(mcp: CliMcpServer): { args: string[]; env: Record<string, string> } | null {
  const [header, ...others] = mcp.headers;
  if (!header || others.length > 0 || header.name.toLowerCase() !== "authorization" || !header.value.startsWith("Bearer ")) return null;
  const key = `mcp_servers.${mcp.name}`;
  return {
    args: ["-c", `${key}.url=${JSON.stringify(mcp.url)}`, "-c", `${key}.bearer_token_env_var=${JSON.stringify(CODEX_MCP_TOKEN_VARIABLE)}`,
      "-c", `${key}.enabled_tools=${JSON.stringify(mcp.tools)}`,
      ...mcp.tools.flatMap((tool) => ["-c", `${key}.tools.${tool}.approval_mode="approve"`]),
      "-c", `${key}.tool_timeout_sec=86400`, "-c", `shell_environment_policy.exclude=${JSON.stringify([CODEX_MCP_TOKEN_VARIABLE])}`],
    env: { [CODEX_MCP_TOKEN_VARIABLE]: header.value.slice("Bearer ".length) },
  };
}

/**
 * The CLI reaches the browser server of its run on 127.0.0.1 with the bearer: a proxy the person set must never see that request,
 * so the loopback names are added to the no-proxy list the CLI already has.
 */
export function withLoopbackNoProxy(env: Record<string, string>): Record<string, string> {
  const result = { ...env };
  for (const name of ["NO_PROXY", "no_proxy"]) {
    result[name] = [...(env[name] ?? env.NO_PROXY ?? env.no_proxy ?? "").split(","), "127.0.0.1", "localhost", "::1"]
      .map((entry) => entry.trim()).filter((entry, index, all) => entry && all.indexOf(entry) === index).join(",");
  }
  return result;
}

/**
 * Claude Code in `--restricted` mode ignores the user, project and local settings files (a repository cannot bring its own
 * allow rules or hooks), and the tool list is the hard limit of what the run can reach. The approvals it asks for come back
 * over the stream protocol (`--permission-prompt-tool stdio`; without it Claude Code denies them without asking). Skills are off.
 * Allow all approves every request without the card (owner decision 2026-12-06, as Codex's full access and Claude Code's
 * bypass mode do), except a request naming a credential file, which goes to the card with that reason (owner decision
 * 2026-12-07), and a project with a restrictive rule, which still asks (runner-process.ts). That check reads names only; a command
 * approved without the card can read whatever the account can.
 * The credential deny rules apply to the commands Claude Code runs without asking too.
 */
export function claudeArguments(input: { plan: CliPermissionPlan; sessionId: string; platform?: NodeJS.Platform; model?: string; diffOnly?: boolean; mcp?: CliMcpServer; mcpConfigFile?: string }): string[] {
  const { grants } = input.plan;
  const tools = input.diffOnly ? [] : claudeTools(grants, input.platform);
  // A Desktop server of this run (the browser panel): its tools are pre-approved because the server takes every decision itself.
  // Its config holds the server's bearer, so it is passed only as a private file (claudeMcpConfigFile), never on the command line.
  const mcp = input.diffOnly || !input.mcpConfigFile ? undefined : input.mcp;
  const mcpConfig = mcp ? input.mcpConfigFile! : '{"mcpServers":{}}';
  const allowed = [...(grants === "allow_all" ? tools.filter((tool) => !claudeShell.includes(tool)) : []),
    ...(mcp?.tools.map((tool) => `mcp__${mcp.name}__${tool}`) ?? [])];
  const mode = grants === "read_only" ? ["--permission-mode", "dontAsk", "--permission-prompts", "none"]
    : ["--permission-mode", "default", "--permission-prompts", "host", "--permission-prompt-tool", "stdio"];
  return ["--print", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--restricted", "--disable-slash-commands", "--no-session-persistence", "--session-id", input.sessionId, "--strict-mcp-config", "--mcp-config", mcpConfig,
    "--tools", tools.join(","), "--disallowedTools", claudeSecretRules.join(","),
    ...(allowed.length ? ["--allowedTools", allowed.join(",")] : []), ...mode,
    ...modelArgument("--model", input.model)];
}

/** The --mcp-config content for a Desktop server of the run. */
export function claudeMcpConfig(mcp: CliMcpServer) {
  return JSON.stringify({ mcpServers: { [mcp.name]: { type: "http", url: mcp.url, headers: Object.fromEntries(mcp.headers.map((header) => [header.name, header.value])) } } });
}

/**
 * Writes the config to a new folder of its own that only this user can read (mkdtemp makes it 0700; the file is 0600) and
 * returns its path: another process of a different user cannot read the bearer from the process list. Removed when the run ends.
 */
async function claudeMcpConfigFile(mcp: CliMcpServer) {
  const folder = await mkdtemp(join(tmpdir(), "tomverse-mcp-"));
  const path = join(folder, "mcp.json");
  try { await writeFile(path, claudeMcpConfig(mcp), { mode: 0o600, flag: "wx" }); }
  catch (error) { await rm(folder, { recursive: true, force: true }).catch(() => undefined); throw error; }
  return { path, remove: () => rm(folder, { recursive: true, force: true }).catch(() => undefined) };
}

/** The Tomverse model the person chose, by its provider's own id; none keeps the CLI's default. Anything else is refused, never passed. */
function modelArgument(flag: string, model: string | undefined): string[] {
  if (model === undefined) return [];
  if (!cliModelArgumentPattern.test(model)) throw new Error("The selected model cannot be passed to the CLI.");
  return [flag, model];
}

const inherited = ["SystemRoot", "WINDIR", "ComSpec", "PATHEXT", "OS", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "ProgramData", "ProgramFiles",
  "ProgramFiles(x86)", "ProgramW6432", "CommonProgramFiles", "SystemDrive", "PUBLIC", "ALLUSERSPROFILE", "HOMEDRIVE", "HOMEPATH", "USERDOMAIN",
  "COMPUTERNAME", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LC_ALL",
  "LC_CTYPE", "TZ", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "PATH", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "GH_CONFIG_DIR",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy", "all_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS"];

/**
 * What a Code runtime process is started with (main.ts forkRunner): the names cliExecEnvironment and the command environment pass on,
 * so a CLI and the GitHub CLI find the person's own sign-in through the profile folders (APPDATA, HOME, USERPROFILE). Without them
 * `gh` in a CLI's shell and Desktop's GitHub reads saw no sign-in. Only names on this list: never a token or a Tomverse variable.
 */
export function runtimeProcessEnvironment(source: NodeJS.ProcessEnv): Record<string, string> {
  const wanted = new Set(inherited.map((name) => name.toLowerCase()));
  return Object.fromEntries(Object.entries(source).filter((entry): entry is [string, string] =>
    typeof entry[1] === "string" && wanted.has(entry[0].toLowerCase())));
}

/**
 * What the CLI is started with: the system and user-profile variables it needs to find its own sign-in, the PATH its tools run
 * with, and proxy settings. No Tomverse variable, no session or Code token, and no provider API key (the run uses the CLI's saved
 * sign-in, so the subscription is what is used) is passed on. The one key is the Z.ai route's own: the person's Coding Plan key,
 * with Z.ai's endpoint and a settings folder of its own, so Claude Code neither uses nor changes the person's Claude sign-in.
 */
export function cliExecEnvironment(env: NodeJS.ProcessEnv, provider: LiveCliProvider, platform: NodeJS.Platform = process.platform,
    zai?: ZaiRun): Record<string, string> {
  const result: Record<string, string> = {};
  const lower = new Map(Object.keys(env).map((key) => [key.toLowerCase(), key]));
  for (const name of inherited) {
    const key = platform === "win32" ? lower.get(name.toLowerCase()) : Object.hasOwn(env, name) ? name : undefined;
    const value = key === undefined ? undefined : env[key];
    if (value) result[platform === "win32" && name.toLowerCase() === "path" ? "PATH" : name] = value;
  }
  result.NO_COLOR = "1";
  if (provider === "anthropic" || provider === "zai") {
    result.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
    result.DISABLE_AUTOUPDATER = "1";
    // Claude Code offers its task list on newer models only with this switch, and as TodoWrite (one whole list per update,
    // which Desktop shows as the task list) only while its separate Task tools are off.
    result.CLAUDE_CODE_ENABLE_TODO_TOOLS = "1";
    result.CLAUDE_CODE_ENABLE_TASKS = "false";
  }
  // Antigravity: its own update switch (the fixture sets it too), so a run never replaces the person's file.
  if (provider === "google") result.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
  if (provider === "zai" && zai) {
    result.CLAUDE_CONFIG_DIR = zai.configDir;
    result.ANTHROPIC_BASE_URL = ZAI_ANTHROPIC_BASE_URL;
    result.ANTHROPIC_AUTH_TOKEN = zai.key;
    // Z.ai's documented timeout for the Coding Plan: its long answers outlast Claude Code's default.
    result.API_TIMEOUT_MS = "3000000";
    result.DISABLE_TELEMETRY = "1";
  }
  return result;
}

// ------------------------------------------------------------------- Codex

const fileKinds: Record<string, ExecFile["kind"]> = { add: "create", create: "create", update: "update", delete: "delete" };

/** Reads the JSONL of `codex exec --json`. Unknown events and fields are ignored. */
export function codexParser() {
  return (line: Json): ExecEvent[] => {
    const type = text(line.type);
    if (type === "thread.started") return [{ type: "session", id: text(line.thread_id, 200) ?? "", ...(text(line.model, 160) && { model: text(line.model, 160) }) }];
    if (type === "turn.completed") return [{ type: "turn", state: "completed" }];
    if (type === "turn.failed") return [{ type: "turn", state: "failed", ...(isRecord(line.error) ? { error: text(line.error.message, 600) } : {}) }];
    if (type === "error") return [{ type: "notice", text: text(line.message, 600) ?? "" }];
    if ((type !== "item.started" && type !== "item.updated" && type !== "item.completed") || !isRecord(line.item)) return [];
    const item = line.item;
    const id = text(item.id, 200);
    const kind = text(item.type);
    if (!id || !kind) return [];
    const finished = type === "item.completed";
    const status = text(item.status);
    if (kind === "todo_list" && Array.isArray(item.items) && item.items.length <= 24) {
      const rows = item.items.map(row => isRecord(row) && typeof row.completed === "boolean" && {
        title: row.text, status: row.completed ? "completed" : "pending",
      });
      return validSteps(rows) ? [{ type: "checklist", steps: rows }] : [];
    }
    if (kind === "agent_message") return finished && typeof item.text === "string" ? [{ type: "message", id, text: item.text.slice(0, LIVE_CLI_LIMITS.message), ...(text(item.model, 160) && { model: text(item.model, 160) }) }] : [];
    if (kind === "command_execution") {
      const state = !finished || status === "in_progress" ? "running" : status === "declined" ? "declined" : status === "completed" ? "done" : "failed";
      return [{ type: "command", id, command: text(item.command, 2_000) ?? "", state,
        ...(typeof item.exit_code === "number" ? { exitCode: item.exit_code } : {}),
        ...(finished && typeof item.aggregated_output === "string" ? { output: item.aggregated_output.slice(-LIVE_CLI_LIMITS.commandOutput) } : {}) }];
    }
    if (kind === "file_change") {
      const files = Array.isArray(item.changes) ? item.changes.flatMap((change): ExecFile[] => {
        const path = isRecord(change) ? text(change.path, 2_048) : undefined;
        const mapped = isRecord(change) ? fileKinds[text(change.kind) ?? ""] : undefined;
        return path && mapped ? [{ path, kind: mapped }] : [];
      }) : [];
      return [{ type: "files", id, files, state: !finished || status === "in_progress" ? "running" : status === "completed" ? "done" : "failed" }];
    }
    if (kind === "mcp_tool_call") {
      return [{ type: "tool", id, name: `${text(item.server, 80) ?? "mcp"}.${text(item.tool, 120) ?? "tool"}`,
        state: !finished || status === "in_progress" ? "running" : status === "completed" ? "done" : "failed" }];
    }
    if (kind === "web_search") return finished ? [{ type: "tool", id, name: "web_search", detail: text(item.query, 300), state: "done" }] : [];
    if (kind === "error" && finished) return [{ type: "notice", text: text(item.message, 600) ?? "" }];
    return [];
  };
}

// ------------------------------------------------------------------ Claude

const claudeShellTools = new Set(["Bash", "PowerShell"]);
/** The start of the note provider-cli-shell-read.ts returns for a line the host answered. */
export const SHELL_READ_MARKER = "Desktop answered this read-only command itself";
const claudeEditTools = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : "")).join("\n");
}

function hostShellReadOutput(text: string): string | null {
  // Only the host's own denial note, never output a command printed: it starts the result.
  const body = text.trimStart().replace(/^Desktop skipped this shell command\.\r?\n/, "");
  if (!body.startsWith(SHELL_READ_MARKER)) return null;
  const start = body.indexOf("Results (data): ");
  if (start < 0) return null;
  try {
    const rows = JSON.parse(body.slice(start + 16)) as unknown;
    if (!Array.isArray(rows)) return null;
    return rows.map(row => isRecord(row) && typeof row.command === "string" && typeof row.output === "string"
      ? "$ " + row.command + (row.skipped ? "\n(skipped)" : row.output ? "\n" + row.output : "") : "").filter(Boolean).join("\n");
  } catch { return null; }
}

/** Reads the stream-json frames of `claude -p`. Approvals are returned separately by the runner; unknown frames are ignored. */
export function claudeParser() {
  const uses = new Map<string, { tool: string; path?: string }>();
  const streaming = { block: -1 };
  return (frame: Json): ExecEvent[] => {
    const type = text(frame.type);
    if (type === "system" && frame.subtype === "init") return [{ type: "session", id: text(frame.session_id, 200) ?? "", model: text(frame.model, 160) }];
    if (type === "stream_event" && isRecord(frame.event)) {
      const event = frame.event;
      if (event.type === "content_block_start" && isRecord(event.content_block) && event.content_block.type === "text") {
        streaming.block = typeof event.index === "number" ? event.index : 0;
        return [];
      }
      if (event.type === "content_block_delta" && isRecord(event.delta) && event.delta.type === "text_delta" && typeof event.delta.text === "string" &&
          streaming.block === (typeof event.index === "number" ? event.index : 0)) {
        return [{ type: "delta", id: "stream", text: event.delta.text }];
      }
      return [];
    }
    if (type === "assistant" && isRecord(frame.message) && Array.isArray(frame.message.content)) {
      const events: ExecEvent[] = [];
      const frameId = text(frame.uuid, 100) ?? randomUUID();
      streaming.block = -1;
      const messageModel = text(frame.message.model, 160);
      frame.message.content.forEach((block, index) => {
        if (!isRecord(block)) return;
        if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
          events.push({ type: "message", id: `${frameId}:${index}`, text: block.text.slice(0, LIVE_CLI_LIMITS.message),
              ...(messageModel && { model: messageModel }) });
        } else if (block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
          const input = isRecord(block.input) ? block.input : {};
          const id = block.id.slice(0, 200);
          if (block.name === "TodoWrite") {
            uses.set(id, { tool: block.name });
            const rows = Array.isArray(input.todos) && input.todos.length <= 24 ? input.todos.map(row => isRecord(row) && {
              title: typeof row.content === "string" ? row.content.trim() : row.content, status: row.status }) : null;
            if (validSteps(rows)) events.push({ type: "checklist", steps: rows });
          } else if (claudeShellTools.has(block.name)) {
            uses.set(id, { tool: "shell" });
            events.push({ type: "command", id, command: text(input.command, 2_000) ?? "", state: "running" });
          } else if (claudeEditTools.has(block.name)) {
            const path = text(input.file_path, 2_048) ?? text(input.notebook_path, 2_048);
            uses.set(id, { tool: block.name, path });
            events.push({ type: "files", id, files: path ? [{ path, kind: block.name === "Write" ? "create" : "update" }] : [], state: "running" });
          } else {
            uses.set(id, { tool: block.name, path: block.name === "Read" ? text(input.file_path, 2048) : undefined });
            events.push({ type: "tool", id, name: block.name.slice(0, 120),
              detail: text(input.file_path, 300) ?? text(input.pattern, 300) ?? text(input.query, 300) ?? text(input.url, 300), state: "running" });
          }
        }
      });
      return events;
    }
    if (type === "user" && isRecord(frame.message) && Array.isArray(frame.message.content)) {
      const events: ExecEvent[] = [];
      for (const block of frame.message.content) {
        if (!isRecord(block) || block.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
        const id = block.tool_use_id.slice(0, 200);
        const use = uses.get(id);
        if (!use) continue;
        uses.delete(id);
        if (use.tool === "TodoWrite") continue;
        const failed = block.is_error === true;
        if (use.tool === "shell") {
          const output = toolResultText(block.content);
          // A read-only line the host answered itself (provider-cli-shell-read.ts) is shown as done, with its results.
          const answered = failed ? hostShellReadOutput(output) : null;
          events.push({ type: "command", id, command: "", state: failed && answered === null ? "failed" : "done",
            output: (answered ?? output).slice(-LIVE_CLI_LIMITS.commandOutput) });
        } else if (claudeEditTools.has(use.tool)) {
          const written = isRecord(frame.tool_use_result) ? text(frame.tool_use_result.type, 20) : undefined;
          const kind: ExecFile["kind"] = written === "create" ? "create" : "update";
          events.push({ type: "files", id, files: use.path ? [{ path: use.path, kind }] : [], state: failed ? "failed" : "done" });
        } else {
          events.push({ type: "tool", id, name: use.tool, ...(!failed && use.path && { readPath: use.path }), state: failed ? "failed" : "done" });
        }
      }
      return events;
    }
    if (type === "result") {
      const failed = frame.is_error === true || (typeof frame.subtype === "string" && frame.subtype !== "success");
      return [{ type: "turn", state: failed ? "failed" : "completed", ...(failed ? { error: text(frame.result, 600) ?? text(frame.subtype, 80) } : {}) }];
    }
    return [];
  };
}

// ------------------------------------------------------------------ runner

/** The Z.ai route's key and Claude Code settings folder, from the main process for this run only. */
export type ZaiRun = { key: string; configDir: string };

/**
 * A Desktop tool server of the run (the browser panel). `tools` are its tool names, which every CLI is told to call without asking
 * (the server takes every decision itself); `guidance` is added to the prompt only when the CLI is actually given the server.
 */
export type CliMcpServer = { name: string; url: string; headers: Array<{ name: string; value: string }>; tools: string[]; guidance: string };

export type ExecRun = {
  provider: LiveCliProvider;
  /**
   * The Desktop's own tool server of this run, for every CLI: Claude Code takes it as a private config file, Codex as `-c` settings
   * with its bearer in the environment, an ACP CLI in `session/new` when it says it can reach an HTTP server.
   */
  mcp?: CliMcpServer;
  /** The Z.ai route only. */
  zai?: ZaiRun;
  /** The saved, verified executable. */
  file: string;
  /** Arguments placed before the CLI's own (a test runs a stand-in script through the Node binary this way). */
  argsPrefix?: readonly string[];
  /** The provider's own id of the Tomverse model the person chose; without it the CLI runs its default model. */
  model?: string;
  onCatalog?: (models: CliProtocolModel[]) => void;
  cwd: string;
  prompt: string;
  diffOnly?: true;
  mode: PermissionModeId;
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  onEvent: (event: ExecEvent) => void;
  /** Claude Code and the ACP CLIs: asks the person; false denies. Called one request at a time. */
  approve?: (request: CliApproval, signal: AbortSignal) => Promise<boolean | { denied: true; byHost?: boolean; note: string }>;
  platform?: NodeJS.Platform;
  /** Lower limits for a test. */
  limits?: Partial<{ stream: number; line: number; handshake: number; confirm: number }>;
};
export type ExecResult = {
  status: "completed" | "stopped" | "failed" | "unknown";
  exitCode: number | null;
  error?: string;
  notice?: "cliCredentialProfileTooLong" | "cliCredentialLinkAtRoot";
  plan: CliPermissionPlan;
  /** Lines the CLI printed that were too long or not protocol JSON. */
  skipped: number;
  stderr: string;
};

/** Opens only the catalogue handshake, using the trusted executable and its own sign-in from an empty folder. */
export async function readProviderCliModels(input: Omit<ExecRun, "model" | "onCatalog" | "onEvent" | "mode" | "prompt">) {
  if (isLiveAcpProvider(input.provider)) {
    let models: CliProtocolModel[] = [];
    const result = await runProviderCli({ ...input, prompt: "", mode: "ask",
      onCatalog: (entries) => { models = entries; }, onEvent: () => {} });
    return result.status === "completed" ? models : undefined;
  }
  if (input.provider === "zai" || input.signal.aborted) return undefined;
  const args = input.provider === "openai"
    ? ["app-server", "--listen", "stdio://", "--disable", "remote_control", "--disable", "plugins",
      "-c", "check_for_update_on_startup=false"]
    : ["--print", "--restricted", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      "--permission-mode", "plan", "--tools", "", "--disable-slash-commands", "--strict-mcp-config",
      "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence"];
  const launch = codeProcessLaunch(input.file, [...(input.argsPrefix ?? []), ...args]);
  const child = spawn(launch.file, launch.args, {
    cwd: input.cwd, env: cliExecEnvironment(input.env, input.provider, input.platform),
    windowsHide: true, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "ignore"],
  });
  let killing: Promise<unknown> | undefined;
  const kill = () => { killing ??= killTree(child).catch(() => child.kill("SIGKILL")); return killing; };
  const stop = () => { void kill(); };
  const pid = child.pid;
  const onExit = () => { if (pid) killTreeSync(pid); };
  process.once("exit", onExit);
  input.signal.addEventListener("abort", stop, { once: true });
  if (input.signal.aborted) stop();
  try { return await readLiveCliCatalogue(child, input.provider, input.signal); }
  finally {
    input.signal.removeEventListener("abort", stop);
    process.removeListener("exit", onExit);
    await kill();
  }
}

const closeDeadline = 3_000;
const stderrKeep = 4_000;

/** Splits a byte stream into lines without keeping more than `limit` of one line. */
function lineReader(limit: number, onLine: (line: string) => void, onSkip: () => void) {
  const decoder = new StringDecoder("utf8");
  let pending = "";
  let dropping = false;
  const take = (chunk: string) => {
    let rest = chunk;
    for (;;) {
      const newline = rest.indexOf("\n");
      if (newline < 0) {
        if (dropping) return;
        pending += rest;
        if (pending.length > limit) { pending = ""; dropping = true; onSkip(); }
        return;
      }
      const piece = rest.slice(0, newline);
      rest = rest.slice(newline + 1);
      if (dropping) { dropping = false; continue; }
      const line = pending + piece;
      pending = "";
      if (line.length > limit) { onSkip(); continue; }
      if (line.trim()) onLine(line);
    }
  };
  return { push: (buffer: Buffer) => take(decoder.write(buffer)), end: () => { take(decoder.end()); if (pending.trim() && !dropping) onLine(pending); pending = ""; } };
}

export async function runProviderCli(run: ExecRun): Promise<ExecResult> {
  const claude = run.provider === "anthropic" || run.provider === "zai";
  let config: Awaited<ReturnType<typeof claudeMcpConfigFile>> | undefined;
  try { config = claude && run.mcp && !run.diffOnly ? await claudeMcpConfigFile(run.mcp) : undefined; }
  catch { return { status: "failed", exitCode: null, plan: cliPermissionPlan(run.provider, run.mode), skipped: 0, stderr: "", error: "The CLI could not be started." }; }
  try { return await runProviderCliWith(run, config?.path); } finally { await config?.remove(); }
}

async function runProviderCliWith(run: ExecRun, mcpConfigFile: string | undefined): Promise<ExecResult> {
  const plan = cliPermissionPlan(run.provider, run.mode);
  const sessionId = randomUUID();
  const result = (status: ExecResult["status"], exitCode: number | null, extra: Partial<ExecResult> = {}): ExecResult =>
    ({ status, exitCode, plan, skipped, stderr: stderrTail, ...extra });
  let skipped = 0;
  let stderrTail = "";
  // A CLI that edits without asking and has no mode that stops it cannot honour Read only: the task is not started.
  if (run.diffOnly && (run.mode !== "read_only" || isLiveAcpProvider(run.provider))) return result("failed", null);
  if (run.onCatalog && !isLiveAcpProvider(run.provider)) return result("failed", null);
  if (!run.onCatalog && cliReadOnlyRefused(run.provider, run.mode)) return result("failed", null, { error: CLI_READ_ONLY_REFUSAL });
  // Codex changes files without asking in the write modes, so the credential files it may read are made read-only first.
  const codexWrite = run.provider === "openai" && plan.grants !== "read_only";
  let readOnlyPaths: string[] = [];
  try { if (codexWrite) readOnlyPaths = await credentialPathsIn(run.cwd, run.platform); } catch (error) {
    if (error instanceof UnresolvedRootCredential) return result("failed", null, { notice: "cliCredentialLinkAtRoot" });
    return result("failed", null, { error: "The project folder could not be read." });
  }
  const acp = isLiveAcpProvider(run.provider);
  // A CLI that may be given the browser server (an ACP CLI learns of it in session/new) reaches it without a proxy.
  const withBrowserServer = (env: Record<string, string>) => offered || (acp && run.mcp && !run.diffOnly) ? withLoopbackNoProxy(env) : env;
  // The server the CLI is given on its command line (an ACP CLI is given it in session/new, when it can take it), and its guidance.
  const offered = acp || run.diffOnly || !run.mcp ? undefined : run.provider === "openai" ? (codexMcp(run.mcp) ? run.mcp : undefined) : mcpConfigFile ? run.mcp : undefined;
  const prompt = offered ? `${run.prompt}\n\n${offered.guidance}` : run.prompt;
  const command = (paths: readonly string[]) => codeProcessLaunch(run.file, [...(run.argsPrefix ?? []),
    ...(run.provider === "openai" ? codexArguments({ cwd: run.cwd, plan, platform: run.platform, readOnlyPaths: paths, model: run.model, diffOnly: run.diffOnly, mcp: offered })
      : isLiveAcpProvider(run.provider) ? acpArguments(run.provider, plan.grants) : claudeArguments({ plan, sessionId, platform: run.platform, model: run.model, diffOnly: run.diffOnly, mcp: run.mcp, mcpConfigFile }))]);
  if (run.provider === "zai" && !run.zai?.key) return result("failed", null, { error: "Add the Z.ai Coding Plan key in Settings > Development CLIs." });
  if (run.signal.aborted) return result("stopped", null);

  let launch = command(readOnlyPaths);
  let compacted = false;
  const profileTooLong = () => result("failed", null, { notice: "cliCredentialProfileTooLong" });
  if (codexWrite && (run.platform ?? process.platform) === "win32" &&
      windowsCommandLineLength(launch.file, launch.args) > WINDOWS_COMMAND_LINE_LIMIT) {
    launch = command(compactCredentialPaths(readOnlyPaths));
    if (windowsCommandLineLength(launch.file, launch.args) > WINDOWS_COMMAND_LINE_LIMIT) return profileTooLong();
    compacted = true;
  }
  const startFailure = (code?: string) => codexWrite && code === "E2BIG"
    ? profileTooLong() : result("failed", null, { error: "The CLI could not be started." });
  let child: ChildProcess;
  try {
    child = spawn(launch.file, launch.args, {
      cwd: run.cwd, env: withBrowserServer({ ...cliExecEnvironment(run.env, run.provider, run.platform, run.zai), ...(run.provider === "openai" && offered ? codexMcp(offered)?.env : {}) }),
      shell: false, windowsHide: true, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    return startFailure((error as NodeJS.ErrnoException).code);
  }
  const pid = child.pid;
  const onExit = () => { if (pid) killTreeSync(pid); };
  process.once("exit", onExit);

  const stdin = child.stdin!;
  stdin.on("error", () => undefined);
  const parse = run.provider === "openai" ? codexParser() : claudeParser();
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let turn: "completed" | "failed" | undefined;
  let error: string | undefined;
  let bytes = 0;
  let overflow = false;
  let spawnError: NodeJS.ErrnoException | undefined;
  let approvals = Promise.resolve();
  const pendingApprovals = new Map<string, AbortController>();
  const send = (frame: Json) => { try { stdin.write(`${JSON.stringify(frame)}\n`); } catch { /* The CLI already ended. */ } };
  const emit = (event: ExecEvent) => {
    if (event.type === "turn") {
      turn = event.state; error = event.error ?? error;
      // An ACP agent does not always leave when its input ends: after the turn it is given a moment, then ended with its tree.
      if (acp) { stdin.end(); exitTimer ??= setTimeout(() => { void kill(); }, event.state === "failed" ? 0 : ACP_EXIT_GRACE_MS); }
    }
    run.onEvent(event);
  };
  const client = isLiveAcpProvider(run.provider) ? createAcpClient({ provider: run.provider, cwd: run.cwd, prompt: run.prompt, ...(run.mcp && !run.diffOnly ? { mcp: run.mcp } : {}), mode: run.mode, plan, send, emit, approve: run.approve ? async (request, signal) => (await run.approve?.(request, signal)) === true : undefined, signal: run.signal,
    model: run.model, onCatalog: run.onCatalog, handshakeMs: run.limits?.handshake, confirmMs: run.limits?.confirm }) : undefined;

  const answer = (requestId: string, request: Json) => {
    const input = isRecord(request.input) ? request.input : {};
    const tool = text(request.tool_name, 200) ?? "unknown";
    const controller = new AbortController();
    pendingApprovals.set(requestId, controller);
    const signal = AbortSignal.any([run.signal, controller.signal]);
    approvals = approvals.then(async () => {
      let decision: boolean | { denied: true; byHost?: boolean; note: string } = false;
      try {
        if (run.approve && plan.approvals === "card" && !signal.aborted) decision = await run.approve({ id: requestId, tool, input }, signal);
      } catch { decision = false; }
      const allowed = decision === true && !signal.aborted;
      const note = typeof decision === "object" && !signal.aborted ? decision.note : undefined;
      pendingApprovals.delete(requestId);
      if (controller.signal.aborted && !run.signal.aborted) return;
      send({ type: "control_response", response: { subtype: "success", request_id: requestId,
        response: allowed ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: [(typeof decision === "object" && decision.byHost) ? "Desktop skipped this shell command." : "The person declined this action in Tomverse Desktop.", note].filter(Boolean).join("\n") } } });
    });
  };

  const handle = (line: string) => {
    let frame: unknown;
    try { frame = JSON.parse(line); } catch { skipped += 1; return; }
    if (!isRecord(frame)) { skipped += 1; return; }
    if (client) { client.handle(frame); return; }
    if (run.provider !== "openai") {
      if (frame.type === "control_request" && isRecord(frame.request) && frame.request.subtype === "can_use_tool" && typeof frame.request_id === "string") {
        answer(frame.request_id, frame.request);
        return;
      }
      if (frame.type === "control_cancel_request" && typeof frame.request_id === "string") {
        pendingApprovals.get(frame.request_id)?.abort();
        return;
      }
      if (frame.type === "control_request" && typeof frame.request_id === "string") {
        // A request this adapter does not serve is refused, never left waiting.
        send({ type: "control_response", response: { subtype: "error", request_id: frame.request_id, error: "Unsupported request." } });
        return;
      }
    }
    for (const event of parse(frame)) {
      emit(event);
      if (event.type === "turn" && run.provider !== "openai") stdin.end();
    }
  };

  const streamLimit = run.limits?.stream ?? LIVE_CLI_LIMITS.stream;
  const stdout = lineReader(run.limits?.line ?? LIVE_CLI_LIMITS.line, handle, () => { skipped += 1; });
  let killing: Promise<unknown> | undefined;
  const kill = () => { killing ??= killTree(child).catch(() => { child.kill("SIGKILL"); }); return killing; };
  child.stdout!.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > streamLimit) {
      if (!overflow) { overflow = true; void kill(); }
      return;
    }
    stdout.push(chunk);
  });
  child.stderr!.on("data", (chunk: Buffer) => { stderrTail = (stderrTail + chunk.toString("utf8")).slice(-stderrKeep); });
  child.stdout!.on("error", () => undefined);
  child.stderr!.on("error", () => undefined);

  const closed = new Promise<number | null>((resolve) => {
    let settled = false;
    const done = (code: number | null) => { if (!settled) { settled = true; resolve(code); } };
    child.once("error", (error) => { spawnError = error; done(null); });
    if (compacted) child.once("spawn", () => run.onEvent({ type: "protection_compacted" }));
    child.once("close", (code) => done(code));
    child.once("exit", (code) => {
      // Whatever the CLI left running (a background command, a child of a crashed CLI) ends with it, and a question
      // nobody can answer any more is cancelled. This runs at the exit itself, before the process id can mean anything else.
      // killTree lists the orphans of the exited process too: on Windows by the parent id they still record, on POSIX by the
      // process group (a command that started its own session is not found once its parent is gone).
      for (const controller of pendingApprovals.values()) controller.abort();
      client?.cancelPending();
      void kill();
      // A grandchild that kept the pipes open must not hold the run: give the pipes a moment to flush, then let go.
      setTimeout(() => { child.stdout?.destroy(); child.stderr?.destroy(); done(code); }, closeDeadline).unref();
    });
  });

  const onAbort = () => { for (const controller of pendingApprovals.values()) controller.abort(); client?.cancelPending(); void kill(); };
  run.signal.addEventListener("abort", onAbort, { once: true });
  if (run.signal.aborted) onAbort();

  if (client) {
    client.start();
  } else if (run.provider === "openai") {
    stdin.end(prompt);
  } else {
    send({ type: "user", session_id: sessionId, uuid: randomUUID(), parent_tool_use_id: null,
      message: { role: "user", content: [{ type: "text", text: prompt }] } });
  }

  try {
    const exitCode = await closed;
    stdout.end();
    await approvals.catch(() => undefined);
    await client?.idle();
    if (spawnError) return startFailure(spawnError.code);
    if (run.signal.aborted) return result("stopped", exitCode);
    if (overflow) return result("failed", exitCode, { error: "The CLI printed more than Tomverse Desktop reads." });
    // An ACP agent that finished its turn is ended by this adapter when it does not leave itself, so its exit code says nothing.
    if (turn === "completed" && (exitCode === 0 || acp)) return result("completed", exitCode);
    // An ACP agent that ended before it was given the task changed nothing.
    if (!turn && client && !client.prompted()) return result("failed", exitCode, { error: "The CLI ended before it accepted the task." });
    // A run that ended without saying how it went has an unknown outcome: it may have changed files.
    if (!turn) return result("unknown", exitCode, { error });
    return result("failed", exitCode, { error });
  } finally {
    run.signal.removeEventListener("abort", onAbort);
    process.removeListener("exit", onExit);
    clearTimeout(exitTimer);
    client?.dispose();
    await kill();
    stdin.destroy();
  }
}
