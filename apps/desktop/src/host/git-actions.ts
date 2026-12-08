import { randomUUID } from "node:crypto";
import { closeSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { detectSecrets } from "../../../../lib/engineeringAgentSecretPatterns";
import { commandEnv } from "../../../tomverse-cli/src/env.js";
import type {
  AgentGitResult, GitApprovalView, GitErrorCode, GitFailure, GitFileStatus, GitPublishInput, GitPublishResult, GitStatusResult, PullRequestDraft,
} from "../git-actions-contract";
import { assertNoWorktreeOverrides } from "./git-worktree";
import { ApprovalLedger, digestOf } from "./git-approval-ledger";
import { cleanExternalText, createPullRequest, githubRepoOfRemote, openPullRequestFor, readGhStatus, type GhRunner } from "./github-cli";
import { acpSecretPath } from "./provider-cli-acp";
import { resolveProgram, runProgram, type ProcessResult } from "./tool-process";

/** `index`: a separate index file the command reads and writes instead of the repository's own (GIT_INDEX_FILE). */
export type GitRun = (args: readonly string[], options?: { input?: string; timeoutMs?: number; index?: string; author?: GitAuthor }) => Promise<ProcessResult>;
/** The author a replayed commit keeps: the original commit's, never a value the agent sent. */
export type GitAuthor = { name: string; email: string; date: string };
export type GitContext = {
  /** The repository's top folder: every command runs here, so the paths `git status` prints mean what they say. */
  top: string;
  run: GitRun;
  /** A Tomverse-managed worktree: its branch is fixed because the task is bound to it. */
  managed: boolean;
  /** The repository's own configuration can start programs or redirect the push; commits and pushes are refused. */
  blocked: boolean;
  checkConfig(): Promise<boolean>;
  gh: GhRunner | null;
  /** The GitHub repository an address names. Replaceable so tests can use a local bare remote as "GitHub". */
  githubRepo: (url: string) => string | null;
};
/**
 * Opens the card for a ticket the main process issued and resolves true only when the person approved it. `unseen.safe` says whether
 * what the action would send holds no credential-named file and no secret; only then may Allow all approve an agent's action unseen,
 * and the requester then sets `unseen.granted` so the action checks again what it actually records, and `unseen.holds`, read right before
 * each Git step: an approval given unseen lasts only while what granted it (Allow all, the asking run) still holds.
 */
export type UnseenCheck = { safe(): Promise<boolean>; granted: boolean; holds?(): boolean };
/** Read right before each step that records or sends: the asking run is still current, and an unseen approval still holds. */
const stillOn = (approvals: GitApprovals, unseen?: UnseenCheck) => approvals.stillAllowed?.() !== false && (!unseen?.granted || unseen.holds?.() === true);
export type ApprovalRequester = (view: GitApprovalView, ticket: string, unseen?: UnseenCheck) => Promise<boolean>;
export type GitApprovals = { ledger: ApprovalLedger; request: ApprovalRequester; stillAllowed?(): boolean };

const MAX_FILES = 500;
const MAX_COMMITS = 100;
const fail = (code: GitErrorCode): GitFailure => ({ status: "error", code });

/**
 * Keys that, set in the repository's own configuration, run a program or redirect a connection when Git commits or pushes. The person's
 * own global configuration is trusted (it holds their credential helper); a repository's is not.
 */
const unsafeConfig = /^(?:core\.(?:sshcommand|gitproxy|askpass)|include(?:if)?\..+|filter\..+|diff\.external|diff\..+\.(?:command|textconv)|credential\.(?:.+\.)?helper|gpg\.(?:.+\.)?program|remote\..+\.(?:receivepack|uploadpack|vcs|proxy)|http\.(?:.+\.)?(?:proxy|extraheader)|extensions\.worktreeconfig)$/i;

/** The environment Git runs with: the person's own HOME and agent sockets (their credential setup), but no tokens, no prompts, English output. */
export function gitEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = commandEnv(["SSH_AUTH_SOCK", "SSH_AGENT_PID", "SSH_ASKPASS", "DISPLAY", "GIT_ASKPASS", "XDG_CONFIG_HOME"], source);
  return { ...env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_PAGER: "cat", GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1",
    GIT_ALLOW_PROTOCOL: "file:https:ssh", LC_ALL: "C", LANG: "C" };
}

const baseArguments = (hooksOff: string) => ["--no-pager", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false",
  "-c", "core.longpaths=true", "-c", "core.quotepath=false", "-c", "push.followTags=false", "-c", "push.recurseSubmodules=no",
  // Repository hooks are programs of the repository, not of the person who approved this action.
  "-c", "core.hooksPath=" + hooksOff];

export async function openGitContext(folder: string, options: {
  managed: boolean; gh: GhRunner | null; hooksOff: string; env?: NodeJS.ProcessEnv; githubRepo?: (url: string) => string | null;
}): Promise<GitContext | null> {
  const env = gitEnvironment(options.env);
  const executable = resolveProgram("git", env, folder);
  if (!executable) return null;
  const runIn = (cwd: string): GitRun => (args, run) => runProgram(executable, [...baseArguments(options.hooksOff), ...args],
    { cwd, env: { ...env, ...(run?.index ? { GIT_INDEX_FILE: run.index } : {}),
      ...(run?.author ? { GIT_AUTHOR_NAME: run.author.name, GIT_AUTHOR_EMAIL: run.author.email, GIT_AUTHOR_DATE: run.author.date } : {}) }, timeoutMs: run?.timeoutMs ?? 20_000,
      ...(run?.input === undefined ? {} : { input: run.input }) });
  const probe = await runIn(folder)(["rev-parse", "--show-toplevel"]);
  if (probe.code !== 0 || !probe.stdout.trim()) return null;
  const top = resolve(probe.stdout.trim());
  const run = runIn(top);
  const checkConfig = async () => {
    const config = await run(["config", "--local", "--no-includes", "--name-only", "--list", "-z"]);
    const keys = config.stdout.split("\0");
    if (config.code !== 0 || keys.some(key => key !== "extensions.worktreeconfig" && unsafeConfig.test(key))) return false;
    if (!keys.includes("extensions.worktreeconfig")) return true;
    try {
      const [common, current] = await Promise.all([
        run(["rev-parse", "--path-format=absolute", "--git-common-dir"]), run(["rev-parse", "--absolute-git-dir"]),
      ]);
      if (common.code !== 0 || current.code !== 0) return false;
      assertNoWorktreeOverrides(common.stdout.trim(), current.stdout.trim());
      return true;
    } catch { return false; }
  };
  const blocked = !await checkConfig();
  return { top, run, managed: options.managed, blocked, checkConfig, gh: options.gh, githubRepo: options.githubRepo ?? githubRepoOfRemote };
}

const text = async (ctx: GitContext, args: string[]) => {
  const result = await ctx.run(args);
  return result.code === 0 ? result.stdout.trim() : null;
};

/** What the card and the panel show for a remote address: never an embedded password. */
export const displayRemote = (url: string) => cleanExternalText(url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, "$1"), 300);

function supportedRemote(url: string) {
  if (/^(?:https|ssh):\/\/[^\s]+$/i.test(url)) return true;
  if (/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^\s]+$/.test(url)) return true;
  if (/^file:\/\/[^\s]+$/i.test(url)) return true;
  // A local path (a bare repository on this computer). Transport helpers such as ext:: or fd:: are never one.
  return isAbsolute(url) && !/::/.test(url);
}

async function remoteChoice(ctx: GitContext, branch: string | null, wanted?: string) {
  const names = (await text(ctx, ["remote"]))?.split("\n").map((line) => line.trim()).filter(Boolean) ?? [];
  const upstream = branch ? await text(ctx, ["config", "--get", "branch." + branch + ".remote"]) : null;
  const name = wanted ?? (upstream && upstream !== "." && names.includes(upstream) ? upstream : names.includes("origin") ? "origin" : names.length === 1 ? names[0] : undefined);
  if (!name || !names.includes(name)) return { names, chosen: null };
  const url = await text(ctx, ["remote", "get-url", "--push", name]);
  // Git sends a push to every address of the remote (its push addresses, or else its fetch addresses), so a card that showed
  // one would hide the rest. Counted from the configuration, where each address is its own entry.
  const entries = async (key: string) => (await text(ctx, ["config", "--get-all", "remote." + name + "." + key]))?.split(String.fromCharCode(10)).filter((line) => line.trim()).length ?? 0;
  const addresses = (await entries("pushurl")) || (await entries("url"));
  return { names, chosen: url ? { name, url, addresses } : null };
}

async function defaultBranchOf(ctx: GitContext, remote: string) {
  const ref = await text(ctx, ["symbolic-ref", "--quiet", "--short", "refs/remotes/" + remote + "/HEAD"]);
  return ref?.startsWith(remote + "/") ? ref.slice(remote.length + 1) : null;
}

function parseStatus(output: string): GitFileStatus[] {
  return output.split("\0").filter((entry) => entry.length > 3 && entry[2] === " ")
    .map((entry) => ({ index: entry[0]!, worktree: entry[1]!, path: entry.slice(3) }));
}

async function changedFiles(ctx: GitContext) {
  const result = await ctx.run(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], { timeoutMs: 30_000 });
  return result.code === 0 ? parseStatus(result.stdout) : null;
}

export async function readGitStatus(ctx: GitContext, busy: boolean): Promise<GitStatusResult> {
  const [branchText, headText, files] = await Promise.all([
    text(ctx, ["symbolic-ref", "--quiet", "--short", "HEAD"]), text(ctx, ["rev-parse", "--verify", "HEAD"]), changedFiles(ctx),
  ]);
  if (!files) return { kind: "unavailable", reason: "error" };
  const choice = await remoteChoice(ctx, branchText);
  const remotes = [];
  for (const name of choice.names.slice(0, 10)) {
    const url = await text(ctx, ["remote", "get-url", "--push", name]);
    if (url) remotes.push({ name, url: displayRemote(url) });
  }
  const aheadText = choice.chosen && headText ? await text(ctx, ["rev-list", "--count", "HEAD", "--not", "--remotes=" + choice.chosen.name]) : null;
  const ahead = aheadText === null ? null : Number(aheadText);
  return {
    kind: "ready", root: ctx.top, branch: branchText, head: headText, managed: ctx.managed, canCreateBranch: !ctx.managed && !ctx.blocked && !busy,
    remotes, remote: choice.chosen?.name ?? null, defaultBranch: choice.chosen ? await defaultBranchOf(ctx, choice.chosen.name) : null,
    files: files.slice(0, MAX_FILES), moreFiles: Math.max(0, files.length - MAX_FILES), ahead: ahead !== null && Number.isFinite(ahead) ? ahead : null, busy,
  };
}

export async function createBranch(ctx: GitContext, name: string): Promise<{ status: "ok"; branch: string } | GitFailure> {
  if (ctx.managed) return fail("managed-worktree");
  if (ctx.blocked) return fail("config-blocked");
  if ((await ctx.run(["check-ref-format", "--branch", name])).code !== 0) return fail("invalid-name");
  if ((await ctx.run(["show-ref", "--verify", "--quiet", "refs/heads/" + name])).code === 0) return fail("branch-exists");
  const created = await ctx.run(["checkout", "-b", name]);
  return created.code === 0 ? { status: "ok", branch: name } : fail("unavailable");
}

const MAX_UNSEEN_FILE = 1024 * 1024;
const MAX_UNSEEN_TOTAL = 4 * 1024 * 1024;
/** A secret in the text, or in it with NUL bytes removed: a token saved as UTF-16 has a NUL after each ASCII letter. */
const holdsSecret = (text: string) => detectSecrets(text).length > 0 || (text.includes("\0") && detectSecrets(text.replaceAll("\0", "")).length > 0);
const unseenSecret = (path: string, text: string) => acpSecretPath(path) || holdsSecret(text);

/** The files an agent's commit would record, read from the worktree: none may be named like a credential or hold a secret. */
function commitUnseenSafe(ctx: GitContext, input: { message: string; paths: string[] }) {
  if (detectSecrets(input.message).length) return false;
  let total = 0;
  for (const path of input.paths) {
    if (acpSecretPath(path)) return false;
    let stat;
    try { stat = lstatSync(join(ctx.top, path)); } catch { continue; } // A deletion records no content.
    if (!stat.isFile()) { if (stat.isSymbolicLink()) continue; return false; }
    total += stat.size;
    if (stat.size > MAX_UNSEEN_FILE || total > MAX_UNSEEN_TOTAL) return false;
    try { if (unseenSecret(path, readFileSync(join(ctx.top, path), "latin1"))) return false; } catch { return false; }
  }
  return true;
}

const objectId = /^[0-9a-f]{40,64}$/;

/**
 * For a commit approved without a card: Git's own `index.lock` on the person's index, held from the copy to the end, and a private
 * copy of the index that `git add`, its check and `git commit` use (GIT_INDEX_FILE). While the lock is held no Git command can stage
 * into the person's index, so it is exactly the copy: a refused commit releases the lock and leaves it untouched; a commit replaces
 * it with the copy (`adopt`), so the committed paths match the new commit as after an ordinary commit. Null when the lock is taken.
 */
async function lockedIndex(ctx: GitContext) {
  const where = await text(ctx, ["rev-parse", "--git-path", "index"]);
  if (!where) return null;
  const index = resolve(ctx.top, where);
  const lockPath = index + ".lock";
  const path = index + ".tomverse-" + randomUUID();
  let lock: number | null;
  try { lock = openSync(lockPath, "wx"); } catch { return null; }
  // The lock file is ours until it is renamed over the index: whatever fails before that, it is removed so Git is not left blocked.
  let ownsLockFile = true;
  const release = () => {
    if (lock !== null) { try { closeSync(lock); } catch { /* already closed */ } lock = null; }
    if (ownsLockFile) { ownsLockFile = false; try { rmSync(lockPath, { force: true }); } catch { /* gone */ } }
    try { rmSync(path, { force: true }); } catch { /* a leftover copy is harmless */ }
  };
  try {
    let copied: Buffer | null = null;
    try { copied = readFileSync(index); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    if (copied) writeFileSync(path, copied, { flag: "wx" });
  } catch { release(); return null; }
  return {
    path, release,
    adopt() {
      if (lock === null) return false;
      try {
        writeSync(lock, readFileSync(path));
        closeSync(lock);
        lock = null;
        renameSync(lockPath, index);
        ownsLockFile = false;
        return true;
      } catch { return false; } finally { release(); }
    },
  };
}

/**
 * The objects themselves, as Git stores them (a commit with its message, a file's whole content, binary or not), read in one batch:
 * none may hold a secret. Checked whole, not as a patch, so a secret written over two lines still matches. Too much to read is refused.
 */
async function objectsSafe(ctx: GitContext, ids: string[]) {
  if (!ids.length) return true;
  const sizes = await ctx.run(["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], { input: ids.join("\n") + "\n", timeoutMs: 30_000 });
  if (sizes.code !== 0 || sizes.truncated) return false;
  let total = 0;
  for (const line of sizes.stdout.split("\n").filter(Boolean)) {
    const [, type, size] = line.split(" ");
    if (type !== "commit" && type !== "blob") return false;
    total += Number(size);
    if (!(Number(size) <= MAX_UNSEEN_FILE) || total > MAX_UNSEEN_TOTAL - 64 * 1024) return false;
  }
  const read = await ctx.run(["cat-file", "--batch"], { input: ids.join("\n") + "\n", timeoutMs: 60_000 });
  return read.code === 0 && !read.truncated && !holdsSecret(read.stdout);
}

/**
 * Every object a push would send: what `head` reaches and the push address does not hold, read from that address itself (`ls-remote`;
 * remote-tracking refs may be stale or name another address). That is what Git packs, merges and binary files included: every commit
 * (its message) and every file (its path and whole content). A branch the address deletes between this read and the push may make Git
 * send commits the address held a moment ago; their content was already there, so nothing new leaves. The pull request's title and
 * body are checked too.
 */
async function publishUnseenSafe(ctx: GitContext, view: NonNullable<GitApprovalView["publish"]>) {
  if (view.pullRequest && detectSecrets(view.pullRequest.title + "\n" + view.pullRequest.body).length) return false;
  const heads = await ctx.run(["ls-remote", "--heads", "--", view.remote.url], { timeoutMs: 60_000 });
  if (heads.code !== 0 || heads.truncated) return false;
  const remoteHeads = [...new Set(heads.stdout.split("\n").map((line) => line.split("\t")[0]?.trim() ?? "").filter((sha) => objectId.test(sha)))];
  let held: string[] = [];
  if (remoteHeads.length) {
    const types = await ctx.run(["cat-file", "--batch-check=%(objectname) %(objecttype)"], { input: remoteHeads.join("\n") + "\n", timeoutMs: 30_000 });
    if (types.code !== 0 || types.truncated) return false;
    held = types.stdout.split("\n").map((line) => line.split(" ")).filter(([, type]) => type === "commit").map(([sha]) => sha!);
  }
  const revisions = { input: [view.head, ...held.map((sha) => "^" + sha)].join("\n") + "\n", timeoutMs: 60_000 };
  // rev-list names each object once, by the first path it met: a new `.env` whose content the address already holds is not listed.
  // Every path each new commit writes, against each of its parents (merges included), is judged by name here.
  // `--root`: a new root commit lists every file it writes, whatever the person's log.showRoot setting.
  const written = await ctx.run(["log", "--stdin", "--root", "-m", "--format=", "--name-only", "-z", "--no-renames", "--diff-filter=d"], revisions);
  if (written.code !== 0 || written.truncated) return false;
  if (written.stdout.split("\0").filter(Boolean).some((path) => acpSecretPath(path.replace(/^\n+/, "")))) return false;
  const listed = await ctx.run(["rev-list", "--objects", "--stdin"], revisions);
  if (listed.code !== 0 || listed.truncated) return false;
  const ids: string[] = [];
  for (const line of listed.stdout.split("\n").filter(Boolean)) {
    const space = line.indexOf(" ");
    const id = space < 0 ? line : line.slice(0, space);
    // A path Git cannot print on one line is not judged in part.
    if (!objectId.test(id)) return false;
    if (space >= 0 && line.length > space + 1 && acpSecretPath(line.slice(space + 1))) return false;
    ids.push(id);
  }
  // Trees hold only names, checked above; commits and files are read whole.
  const kinds = await ctx.run(["cat-file", "--batch-check=%(objectname) %(objecttype)"], { input: ids.join("\n") + "\n", timeoutMs: 30_000 });
  if (kinds.code !== 0 || kinds.truncated) return false;
  return objectsSafe(ctx, kinds.stdout.split("\n").map((line) => line.split(" ")).filter(([, type]) => type !== "tree").map(([id]) => id!).filter(Boolean));
}

/** What a commit Allow all approved unseen is about to record, read from the index after `git add`: the file may have changed since. */
async function stagedUnseenSafe(ctx: GitContext, index: string, selected: ReadonlySet<string>) {
  // `:<old mode> <new mode> <old id> <new id> <status>` NUL `<path>` NUL, for every staged change against HEAD.
  const raw = await ctx.run(["diff", "--cached", "--raw", "-z", "--no-renames", "--no-abbrev"], { timeoutMs: 30_000, index });
  if (raw.code !== 0 || raw.truncated) return false;
  const fields = raw.stdout.split("\0");
  const ids: string[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [, newMode, , newId] = fields[at]!.split(" ");
    const path = fields[at + 1]!;
    // Only what the agent selected: a file someone staged after the plan, copied in with the index, is not committed unseen.
    if (!selected.has(path) || acpSecretPath(path)) return false;
    if (newMode === "160000") return false; // A submodule commit is not read here.
    if (newId && /[1-9a-f]/.test(newId)) { if (!objectId.test(newId)) return false; ids.push(newId); }
  }
  return objectsSafe(ctx, ids);
}

const label = (file: GitFileStatus) => (file.index !== " " && file.index !== "?" ? file.index : file.worktree);

/**
 * Whether a file that differs from HEAD (in the working tree, or in the index: what the commit records) holds a line that opens or
 * closes a conflict, anywhere in its content: a marker on a line the merge left unchanged counts, one this change removed does not.
 */
async function holdsConflictMarkers(ctx: GitContext, scope: "HEAD" | "--cached", index: { index?: string } = {}): Promise<boolean | null> {
  const changed = await ctx.run(["diff", scope, "--name-only", "-z"], { timeoutMs: 60_000, ...index });
  if (changed.code !== 0) return null;
  const paths = changed.stdout.split("\0").filter(Boolean);
  if (!paths.length) return false;
  // A repository may set its own marker length (the conflict-marker-size attribute): the shortest one any changed path has, at most 7.
  const attrs = await ctx.run(["check-attr", "--stdin", "-z", "conflict-marker-size"], { input: paths.join("\0") + "\0", timeoutMs: 60_000 });
  const fields = attrs.code === 0 ? attrs.stdout.split("\0") : [];
  let size = 7;
  for (let at = 2; at < fields.length; at += 3) if (/^\d+$/.test(fields[at]!)) size = Math.min(size, Math.max(1, Number(fields[at])));
  const pattern = "^(<{" + size + ",}|>{" + size + ",})( |$)";
  // In groups, so the command line stays short however many files the merge brought in. Exit 1: no match.
  for (let at = 0; at < paths.length; at += 100) {
    const found = await ctx.run(["grep", ...(scope === "--cached" ? ["--cached"] : []), "-I", "-l", "-E", pattern, "--", ...paths.slice(at, at + 100)],
      { timeoutMs: 60_000, ...index });
    if (found.code === 0) return true;
    if (found.code !== 1) return null;
  }
  return false;
}

async function commitPlan(ctx: GitContext, input: { message: string; paths: string[] }, origin: "user" | "agent") {
  const files = await changedFiles(ctx);
  if (!files) return fail("unavailable");
  const wanted = new Set(input.paths);
  const known = new Map(files.map((file) => [file.path, file]));
  if (wanted.size !== input.paths.length || input.paths.some((path) => !known.has(path))) return fail("unknown-path");
  const staged = await ctx.run(["diff", "--cached", "--name-only", "-z"], { timeoutMs: 30_000 });
  if (staged.code !== 0) return fail("unavailable");
  const stagedPaths = staged.stdout.split("\0").filter(Boolean);
  // A merge in progress (a worktree whose pull request's base was merged in with conflicts): this commit completes it. Every conflicted
  // file must be selected, and no change against HEAD may still hold conflict markers. An agent's commit takes what the merge staged too,
  // listed on its card; the person's own commit (the Git panel, no card) still commits only what they selected.
  const mergeHead = await text(ctx, ["rev-parse", "--quiet", "--verify", "MERGE_HEAD"]);
  if (mergeHead) {
    const unmerged = await ctx.run(["diff", "--name-only", "-z", "--diff-filter=U"], { timeoutMs: 30_000 });
    if (unmerged.code !== 0) return fail("unavailable");
    if (unmerged.stdout.split("\0").filter(Boolean).some((path) => !wanted.has(path))) return fail("merge-conflicts");
    const markers = await holdsConflictMarkers(ctx, "HEAD");
    if (markers === null) return fail("unavailable");
    if (markers) return fail("merge-conflicts");
  }
  if ((!mergeHead || origin === "user") && stagedPaths.some((path) => !wanted.has(path))) {
    // The commit must contain exactly what was selected: files someone already staged elsewhere would ride along unseen.
    return fail("staged-elsewhere");
  }
  const paths = [...input.paths, ...new Set(stagedPaths.filter((path) => !wanted.has(path)))];
  const status = (path: string) => { const file = known.get(path); return file ? label(file) : "M"; };
  const head = await text(ctx, ["rev-parse", "--verify", "HEAD"]);
  const view: GitApprovalView["commit"] = { message: input.message, files: paths.map((path) => ({ path: cleanExternalText(path, 400), status: status(path) })) };
  return { view, merging: Boolean(mergeHead),
    digest: digestOf({ repository: ctx.top, head, mergeHead, message: input.message, files: [...paths].sort().map((path) => [path, status(path)]) }) };
}

/**
 * Commits the selected files. The person's own commit (the Git panel) needs no card: the panel already listed these files. An agent's
 * commit opens the same approval card as a push, and runs only if the repository still matches what the card showed.
 */
export async function commitChanges(ctx: GitContext, input: { message: string; paths: string[] }, origin: "user" | "agent", approvals?: GitApprovals):
  Promise<{ status: "ok"; sha: string } | GitFailure> {
  if (ctx.blocked) return fail("config-blocked");
  const plan = await commitPlan(ctx, input, origin);
  if ("status" in plan) return plan;
  let unseen: UnseenCheck | undefined;
  if (origin === "agent") {
    if (!approvals) return fail("denied");
    const ticket = approvals.ledger.issue(plan.digest);
    let approved = false;
    // Completing a merge commits files the agent did not select: that always needs the person's card.
    unseen = { safe: async () => !plan.merging && commitUnseenSafe(ctx, input), granted: false };
    try { approved = await approvals.request({ kind: "commit", origin, repository: ctx.top, commit: plan.view }, ticket, unseen); }
    catch { approved = false; }
    if (!approved) { approvals.ledger.revoke(ticket); return fail("denied"); }
    const again = await commitPlan(ctx, input, origin);
    if ("status" in again) { approvals.ledger.revoke(ticket); return again; }
    if (!await ctx.checkConfig() || !stillOn(approvals, unseen)) { approvals.ledger.revoke(ticket); return fail("denied"); }
    if (!approvals.ledger.redeem(ticket, again.digest)) return fail("changed");
  }
  const own = unseen?.granted ? await lockedIndex(ctx) : undefined;
  if (own === null) return fail("busy");
  const pathList = input.paths.join("\0") + "\0";
  try {
    const index = own ? { index: own.path } : {};
    const added = await ctx.run(["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], { input: pathList, timeoutMs: 60_000, ...index });
    if (added.code !== 0) return fail("commit-failed");
    // What `git add` recorded may differ from what was checked before it: read again, in the copy, before anything is committed.
    if (own && !await stagedUnseenSafe(ctx, own.path, new Set(input.paths)).catch(() => false)) return fail("changed");
    if (plan.merging) {
      // What the merge commit records: no staged change against HEAD may hold conflict markers, a new file's included.
      const markers = await holdsConflictMarkers(ctx, "--cached", index);
      if (markers === null) return fail("unavailable");
      if (markers) return fail("merge-conflicts");
    }
    if (approvals && !stillOn(approvals, unseen)) return fail("denied");
    const committed = await ctx.run(["commit", "-q", "-m", input.message], { timeoutMs: 60_000, ...index });
    if (committed.code !== 0) {
      if (/tell me who you are|empty ident|unable to auto-detect/i.test(committed.stderr)) return fail("identity");
      return fail(/nothing (?:added )?to commit/i.test(committed.stdout + committed.stderr) ? "nothing-to-commit" : "commit-failed");
    }
    // Under the lock nobody staged meanwhile: the person's index takes the copy. Should the file write fail, the committed paths are
    // set to the new commit the ordinary way instead, so nothing staged undoes what was just committed.
    if (own && !own.adopt()) await ctx.run(["reset", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"], { input: pathList, timeoutMs: 60_000 });
  } finally { own?.release(); }
  const sha = await text(ctx, ["rev-parse", "--verify", "HEAD"]);
  return sha ? { status: "ok", sha } : fail("commit-failed");
}

type PublishPlan = { view: NonNullable<GitApprovalView["publish"]>; digest: string; draft?: PullRequestDraft; repo?: string;
  /** An update's remote branch as read before the card: the push lands only while the remote still holds exactly this commit. */
  lease?: string };

const protectedBranches = new Set(["main", "master"]);

async function publishPlan(ctx: GitContext, input: GitPublishInput, freshBase: string | null = null, update?: true): Promise<PublishPlan | GitFailure> {
  if (ctx.blocked) return fail("config-blocked");
  const branch = await text(ctx, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (!branch) return fail("detached");
  const head = await text(ctx, ["rev-parse", "--verify", "HEAD"]);
  if (!head) return fail("no-commits");
  const { chosen } = await remoteChoice(ctx, branch, input.remote);
  if (!chosen) return fail("no-remote");
  // One address only: the card shows it, the approval is bound to it, and nothing else receives the push.
  if (chosen.addresses !== 1 || !supportedRemote(chosen.url)) return fail("remote-unsupported");
  const remoteBranch = input.remoteBranch ?? branch;
  if ((await ctx.run(["check-ref-format", "refs/heads/" + remoteBranch])).code !== 0) return fail("invalid-name");
  const defaultBranch = await defaultBranchOf(ctx, chosen.name);
  // Never straight to the default branch: it goes through a branch and a pull request.
  if (protectedBranches.has(remoteBranch) || remoteBranch === defaultBranch) return fail("default-branch");
  let lease: string | undefined;
  if (update) {
    // An update reaches only a branch the remote has now, read from the one push address; a new branch goes with its draft pull request.
    const listed = await ctx.run(["ls-remote", "--heads", chosen.url, "refs/heads/" + remoteBranch], { timeoutMs: 60_000 });
    if (listed.code !== 0) return fail("unavailable");
    const found = listed.stdout.split("\n").find((line) => line.endsWith("\trefs/heads/" + remoteBranch));
    if (!found) return fail("new-branch-needs-pr");
    // And only the branch of an open pull request in that repository: any other branch goes with a draft pull request of its own.
    const updated = ctx.githubRepo(chosen.url);
    if (!updated) return fail("pr-needs-github");
    const gh = await readGhStatus(ctx.gh);
    if (gh.state !== "ready" || !ctx.gh) return fail(gh.state === "signed-out" ? "gh-signed-out" : "gh-missing");
    const open = await openPullRequestFor(ctx.gh, updated, remoteBranch, ctx.top);
    if (open === undefined) return fail("unavailable");
    if (!open) return fail("new-branch-needs-pr");
    lease = found.split("\t")[0]!;
    if (!objectId.test(lease)) return fail("unavailable");
    // A fast-forward of what the remote holds now: that commit must be in the branch pushed (it started from the pull request's branch).
    if ((await ctx.run(["merge-base", "--is-ancestor", lease, head])).code !== 0) return fail("push-rejected");
  }
  // What the push sends: for an update, the commits past the pull request's branch as just read; otherwise those no remote-tracking branch has.
  const sent = lease ? [lease] : ["--remotes=" + chosen.name];
  const log = await ctx.run(["log", head, "--not", ...sent, "--format=%H%x1f%an%x1f%s", "-n", String(MAX_COMMITS + 1)], { timeoutMs: 30_000 });
  if (log.code !== 0) return fail("unavailable");
  const rows = log.stdout.split("\n").filter(Boolean).map((line) => line.split("\x1f"));
  const commits = rows.slice(0, MAX_COMMITS).map(([sha = "", author = "", subject = ""]) => ({ sha, author: cleanExternalText(author, 100), subject: cleanExternalText(subject, 200) }));
  if (!commits.length && !input.pullRequest) return fail("nothing-to-publish");
  const total = rows.length > MAX_COMMITS ? await text(ctx, ["rev-list", "--count", head, "--not", ...sent]) : String(rows.length);
  if (!total || !/^\d+$/.test(total)) return fail("unavailable");
  const files = await changedFiles(ctx);
  let pullRequest: NonNullable<GitApprovalView["publish"]>["pullRequest"];
  let repo: string | undefined;
  if (input.pullRequest) {
    repo = ctx.githubRepo(chosen.url) ?? undefined;
    if (!repo) return fail("pr-needs-github");
    if (input.pullRequest.base === remoteBranch) return fail("pr-same-branch");
    const status = await readGhStatus(ctx.gh);
    if (status.state !== "ready") return fail(status.state === "missing" ? "gh-missing" : "gh-signed-out");
    // The base fetched for this attempt from the push address. If that fetch failed, the last fetched base stands in only when the
    // remote fetches from that same address (the card says it is the last fetched one); otherwise nothing is compared.
    const sameAddress = !freshBase && await text(ctx, ["remote", "get-url", chosen.name]) === chosen.url;
    const baseRef = freshBase ?? (sameAddress ? "refs/remotes/" + chosen.name + "/" + input.pullRequest.base : null);
    const count = baseRef ? await text(ctx, ["rev-list", "--count", baseRef + ".." + head, "--"]) : null;
    const behind = baseRef ? await text(ctx, ["rev-list", "--count", head + ".." + baseRef, "--"]) : null;
    // A trial merge as GitHub would do it. A merge driver in the configuration is a program, so with one configured (exit 0), a
    // failed lookup or a configuration that turned unsafe, the trial is left out and the card says so: nothing of the repository
    // runs before the person approves.
    const drivers = baseRef ? await ctx.run(["config", "--get-regexp", "^merge\\..+\\.driver$"]) : null;
    const trial = baseRef && drivers?.code === 1 && await ctx.checkConfig()
      ? await ctx.run(["merge-tree", "--write-tree", "--name-only", "--no-messages", baseRef, head], { timeoutMs: 60_000 }) : null;
    // Exit 0 is a clean merge; exit 1 has conflicts: the tree id, then one conflicted path per line. Anything else is unchecked.
    const conflicts = trial?.code === 1 ? trial.stdout.split("\n").slice(1).map((line) => line.trim()).filter(Boolean) : [];
    const checked = trial?.code === 0 || (trial?.code === 1 && conflicts.length > 0);
    pullRequest = { ...input.pullRequest, repo, head: remoteBranch, ...(count && /^\d+$/.test(count) ? { commitsAgainstBase: Number(count) } : {}),
      ...(behind && /^[1-9]\d*$/.test(behind) ? { behindBase: Number(behind) } : {}),
      ...(conflicts.length ? { conflicts: conflicts.slice(0, 20).map((path) => cleanExternalText(path, 300)), conflictCount: conflicts.length } : {}),
      ...(checked ? {} : { conflictsUnchecked: true as const }), ...(!freshBase && baseRef ? { baseStale: true as const } : {}) };
  }
  const view: PublishPlan["view"] = {
    remote: { name: chosen.name, url: displayRemote(chosen.url) }, localBranch: branch, remoteBranch, head, commits,
    moreCommits: Math.max(0, Number(total) - commits.length), uncommitted: files?.length ?? 0, ...(pullRequest ? { pullRequest } : {}),
  };
  // The raw address binds the digest, so a changed remote is caught even when its masked display is the same.
  return { view, digest: digestOf({ repository: ctx.top, view, rawRemote: chosen.url, ...(lease ? { lease } : {}) }), ...(lease ? { lease } : {}), ...(input.pullRequest ? { draft: input.pullRequest } : {}), ...(repo ? { repo } : {}) };
}

/**
 * Fetches only the pull request's base into a new private ref for this attempt, so the card's trial merge sees what GitHub will and
 * the person's own remote-tracking branches are left alone. The ref exists only if the fetch succeeded: null means the plan uses the
 * last fetched base and says so. Never under a repository configuration that can start programs.
 */
async function fetchBase(ctx: GitContext, input: GitPublishInput): Promise<string | null> {
  // The configuration is read again now: the fetch runs before any card, so a program added to it since must not start.
  if (!input.pullRequest || ctx.blocked || !await ctx.checkConfig()) return null;
  const branch = await text(ctx, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const chosen = branch ? (await remoteChoice(ctx, branch, input.remote)).chosen : null;
  if (!chosen || chosen.addresses !== 1 || !supportedRemote(chosen.url)) return null;
  return fetchInto(ctx, chosen.url, input.pullRequest.base);
}

/** `base` fetched from `url` into a private ref of its own (the caller deletes it), or null when it could not be fetched. */
async function fetchInto(ctx: GitContext, url: string, base: string): Promise<string | null> {
  if ((await ctx.run(["check-ref-format", "refs/heads/" + base])).code !== 0) return null;
  const ref = "refs/tomverse/pr-base/" + randomUUID();
  // From the address the branch is pushed to, which is also the PR's repository (a remote's fetch address may differ). An empty
  // --refmap keeps Git from moving any remote-tracking branch on the side.
  const fetched = await ctx.run(["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--refmap=", url,
    "refs/heads/" + base + ":" + ref], { timeoutMs: 60_000 });
  return fetched.code === 0 && await text(ctx, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"]) ? ref : null;
}

const rejected = /rejected|non-fast-forward|fetch first|stale info|protected branch|denied/i;

/**
 * Pushes the current branch and, if asked, opens a pull request. Nothing is sent before the person approves a card showing the remote,
 * the branch, the commits that go up and the pull request text. After the approval the plan is read again: if it differs by even one
 * commit the action is refused. The push names the approved commit, never a force, never a deletion, never the default branch.
 */
export async function publishBranch(ctx: GitContext, input: GitPublishInput, origin: "user" | "agent", approvals: GitApprovals,
  /** update: only a branch the remote already has, with no pull request (an agent updating an existing pull request). */
  { update }: { update?: true } = {}): Promise<GitPublishResult | GitFailure> {
  if (update && input.pullRequest) return fail("invalid-name");
  const freshBase = await fetchBase(ctx, input);
  try { return await publishWithBase(ctx, input, origin, approvals, freshBase, update); }
  finally { if (freshBase) await ctx.run(["update-ref", "--stdin"], { input: "delete " + freshBase + "\n" }); }
}

async function publishWithBase(ctx: GitContext, input: GitPublishInput, origin: "user" | "agent", approvals: GitApprovals, freshBase: string | null,
  update?: true): Promise<GitPublishResult | GitFailure> {
  const first = await publishPlan(ctx, input, freshBase, update);
  if ("status" in first) return first;
  // An agent's pull request that conflicts with the base just fetched goes back to the agent before any card: it rebuilds the
  // branch from the base. Against a base that could not be fetched the conflict is only a warning on the card.
  if (origin === "agent" && first.view.pullRequest?.conflictCount && !first.view.pullRequest.baseStale) return fail("pr-conflicts");
  const ticket = approvals.ledger.issue(first.digest);
  let approved = false;
  const unseen: UnseenCheck = { safe: () => publishUnseenSafe(ctx, first.view), granted: false };
  try { approved = await approvals.request({ kind: "publish", origin, repository: ctx.top, publish: first.view }, ticket, unseen); }
  catch { approved = false; }
  if (!approved) { approvals.ledger.revoke(ticket); return fail("denied"); }
  const second = await publishPlan(ctx, input, freshBase, update);
  if ("status" in second) { approvals.ledger.revoke(ticket); return second; }
  if (!await ctx.checkConfig() || !stillOn(approvals, unseen)) { approvals.ledger.revoke(ticket); return fail("denied"); }
  if (!approvals.ledger.redeem(ticket, second.digest)) return fail("changed");
  const { view } = second;
  // An update carries a lease on the commit read before the card: a branch deleted or moved meanwhile rejects the push instead of being
  // made again, and since that commit is in the one pushed, what lands is a fast-forward, never an overwrite.
  const lease = second.lease ? ["--force-with-lease=refs/heads/" + view.remoteBranch + ":" + second.lease] : [];
  const pushed = await ctx.run(["push", "--porcelain", "--no-verify", "--no-recurse-submodules", ...lease, view.remote.name, view.head + ":refs/heads/" + view.remoteBranch],
    { timeoutMs: 180_000 });
  if (pushed.code !== 0) return fail(rejected.test(pushed.stderr + pushed.stdout) ? "push-rejected" : "push-failed");
  // Track the remote branch when Git has it; the push itself already succeeded.
  await ctx.run(["branch", "--set-upstream-to=" + view.remote.name + "/" + view.remoteBranch, view.localBranch]);
  const result: GitPublishResult = { status: "ok", remote: view.remote.name, branch: view.remoteBranch, sha: view.head };
  if (second.draft && second.repo && ctx.gh) {
    result.pullRequest = !stillOn(approvals, unseen) ? { state: "failed" }
      : await createPullRequest(ctx.gh, second.repo, view.remoteBranch, second.draft, ctx.top);
  }
  return result;
}

/** `git merge-tree --write-tree --merge-base`, which the replay needs, is Git 2.40 or later. */
export function gitReplays(version: string | null) {
  const found = /git version (\d+)\.(\d+)/.exec(version ?? "");
  return !!found && (Number(found[1]) > 2 || (Number(found[1]) === 2 && Number(found[2]) >= 40));
}

export type GitBranchInput = { name: string; base: string; remote?: string; commits: string[] };
export type GitBranchResult = { status: "ok"; branch: string; base: string; sha: string; replayed: number; skipped: number };
const MAX_BRANCH_MESSAGE = 64 * 1024;

/**
 * The plan for an agent's branch, read twice (before and after the card): the base as just fetched, the named commits replayed on it
 * in order without touching the working tree (`merge-tree` and `commit-tree`, as a cherry-pick would), and a commit whose change is
 * already in the base skipped. Only commits with one parent are replayed. The digest binds the card to the base and the commits;
 * the new commits' IDs differ between the two reads (their commit time), so they are not part of it.
 */
async function branchPlan(ctx: GitContext, input: GitBranchInput, baseRef: string) {
  if ((await ctx.run(["show-ref", "--verify", "--quiet", "refs/heads/" + input.name])).code === 0) return fail("branch-exists");
  const from = await text(ctx, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const replay = await replayOnBase(ctx, input.commits, baseRef);
  if ("status" in replay) return replay;
  const { baseHead, head, replayed, picked } = replay;
  if (!replayed) return fail("already-in-base");
  const view: NonNullable<GitApprovalView["branch"]> = { name: input.name, base: input.base, baseHead, from,
    commits: picked.map(({ sha, subject, author }) => ({ sha, subject: cleanExternalText(subject, 300), author: cleanExternalText(author.name, 120) })) };
  return { view, head, replayed, skipped: picked.length - replayed, digest: digestOf({ kind: "branch", name: input.name, base: input.base, baseHead, from,
    commits: picked.map(({ sha }) => sha) }) };
}

/** The named commits replayed in order on the fetched base without touching any working tree; a commit already in the base is skipped. */
async function replayOnBase(ctx: GitContext, commits: readonly string[], baseRef: string) {
  // A merge driver configured for the repository is a program: the replay would run it.
  const drivers = await ctx.run(["config", "--get-regexp", "^merge\\..+\\.driver$"]);
  if (drivers.code !== 1 || !await ctx.checkConfig()) return fail("config-blocked");
  const baseHead = await text(ctx, ["rev-parse", "--verify", "--quiet", baseRef + "^{commit}"]);
  if (!baseHead) return fail("unavailable");
  const picked: Array<{ sha: string; parent: string; subject: string; author: GitAuthor; message: string }> = [];
  for (const id of commits) {
    const sha = await text(ctx, ["rev-parse", "--verify", "--quiet", id + "^{commit}"]);
    if (!sha || picked.some((commit) => commit.sha === sha)) return fail("unknown-commit");
    const parents = (await text(ctx, ["rev-list", "--parents", "-n", "1", sha, "--"]))?.split(" ") ?? [];
    if (parents.length !== 2) return fail("unknown-commit");
    const meta = (await text(ctx, ["log", "-1", "--no-show-signature", "--format=%an%x00%ae%x00%ad%x00%s", "--date=raw", sha, "--"]))?.split("\0");
    const body = await ctx.run(["log", "-1", "--no-show-signature", "--format=%B", sha, "--"]);
    if (!meta || meta.length !== 4 || body.code !== 0 || body.stdout.length > MAX_BRANCH_MESSAGE) return fail("unavailable");
    picked.push({ sha, parent: parents[1]!, subject: meta[3]!, author: { name: meta[0]!, email: meta[1]!, date: meta[2]! }, message: body.stdout });
  }
  let head = baseHead;
  let replayed = 0;
  for (const commit of picked) {
    const merged = await ctx.run(["merge-tree", "--write-tree", "--no-messages", "--merge-base=" + commit.parent, head, commit.sha], { timeoutMs: 60_000 });
    if (merged.code === 1) return fail("pick-conflicts");
    const tree = merged.code === 0 ? merged.stdout.split("\n")[0]!.trim() : "";
    if (!objectId.test(tree)) return fail("unavailable");
    if (tree === await text(ctx, ["rev-parse", "--verify", "--quiet", head + "^{tree}"])) continue;
    const made = await ctx.run(["commit-tree", "--no-gpg-sign", tree, "-p", head, "-F", "-"], { input: commit.message, author: commit.author });
    const sha = made.code === 0 ? made.stdout.trim() : "";
    if (!objectId.test(sha)) return fail(/identity|user\.(?:name|email)|tell me who you are/i.test(made.stderr) ? "identity" : "unavailable");
    head = sha;
    replayed += 1;
  }
  return { baseHead, head, replayed, picked };
}

export type GitWorktreeInput = { base: string; merge?: string; remote?: string; commits: string[] };
export type GitWorktreeHead = { status: "ok"; base: string; baseHead: string; sha: string; replayed: number; skipped: number;
  merged?: { branch: string; head: string }; conflicts?: string[] };

/**
 * The start of a new worktree for the agent's task (agentGitAction "worktree"), when the folder it works in holds other work. The base is
 * fetched from the remote's one push address and the named commits are replayed on it, as for a branch, but nothing in this folder
 * changes: no branch, no checkout, no working tree. The caller makes the worktree at the returned commit. Nothing is pushed.
 *
 * With `merge`, `base` is an existing pull request's own branch and `merge` its base: that branch, fetched the same way, is merged into
 * the start as a merge commit (never a rebase), so the start descends from the pull request's branch and the new task updates the same
 * pull request with a plain push. A merge with conflicts builds no merge commit: the start is the pull request's branch, and the caller
 * leaves the merge in progress in the new worktree (`conflicts`) for the new task to resolve and commit.
 */
export async function worktreeHead(ctx: GitContext, input: GitWorktreeInput): Promise<GitWorktreeHead | GitFailure> {
  if (ctx.managed) return fail("managed-worktree");
  if (ctx.blocked || !await ctx.checkConfig()) return fail("config-blocked");
  if (!gitReplays(await text(ctx, ["version"]))) return fail("git-too-old");
  const current = await text(ctx, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const chosen = (await remoteChoice(ctx, current, input.remote)).chosen;
  if (!chosen) return fail("no-remote");
  if (chosen.addresses !== 1 || !supportedRemote(chosen.url)) return fail("remote-unsupported");
  if (input.merge !== undefined && input.merge === input.base) return fail("invalid-name");
  const baseRef = await fetchInto(ctx, chosen.url, input.base);
  if (!baseRef) return fail("unavailable");
  let mergeRef: string | null = null;
  try {
    const replay = await replayOnBase(ctx, input.commits, baseRef);
    if ("status" in replay) return replay;
    // Merging the base in is itself work for the new task, so commits already on the pull request's branch build no failure then.
    if (input.commits.length && !replay.replayed && input.merge === undefined) return fail("already-in-base");
    const result: GitWorktreeHead = { status: "ok", base: input.base, baseHead: replay.baseHead, sha: replay.head, replayed: replay.replayed,
      skipped: replay.picked.length - replay.replayed };
    if (input.merge === undefined) return result;
    mergeRef = await fetchInto(ctx, chosen.url, input.merge);
    const mergeHead = mergeRef && await text(ctx, ["rev-parse", "--verify", "--quiet", mergeRef + "^{commit}"]);
    if (!mergeRef || !mergeHead) return fail("unavailable");
    result.merged = { branch: input.merge, head: mergeHead };
    // Already in the pull request's branch: nothing to merge.
    if ((await ctx.run(["merge-base", "--is-ancestor", mergeHead, replay.head])).code === 0) return result;
    // -z: the tree, then each conflicted path as Git has it (never C-quoted), NUL-terminated.
    const merged = await ctx.run(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", replay.head, mergeHead], { timeoutMs: 60_000 });
    if (merged.code === 1) {
      const conflicts = merged.stdout.split("\0").slice(1).filter(Boolean);
      return conflicts.length ? { ...result, conflicts } : fail("unavailable");
    }
    const tree = merged.code === 0 ? merged.stdout.split("\0")[0]!.trim() : "";
    if (!objectId.test(tree)) return fail("unavailable");
    const made = await ctx.run(["commit-tree", "--no-gpg-sign", tree, "-p", replay.head, "-p", mergeHead, "-F", "-"],
      { input: "Merge branch '" + input.merge + "' into " + input.base + "\n" });
    const sha = made.code === 0 ? made.stdout.trim() : "";
    if (!objectId.test(sha)) return fail(/identity|user\.(?:name|email)|tell me who you are/i.test(made.stderr) ? "identity" : "unavailable");
    result.sha = sha;
    return result;
  } finally {
    await ctx.run(["update-ref", "--stdin"], { input: "delete " + baseRef + "\n" + (mergeRef ? "delete " + mergeRef + "\n" : "") });
  }
}

/**
 * An agent's branch for a pull request (agentGitAction "branch"): a CLI whose sandbox keeps the Git data read-only cannot build it.
 * The base is fetched from the remote's one push address, the card shows the base commit and the commits replayed, and after the
 * approval the plan is read again: a different base or commit list refuses it. The branch is created and checked out in one step,
 * only if it does not exist. As with git switch, uncommitted changes of the person's that the switch can keep stay in the working tree
 * as they are, and a change the new branch would overwrite stops the switch before anything changes (uncommitted). Nothing is pushed.
 */
export async function rebuildBranch(ctx: GitContext, input: GitBranchInput, approvals: GitApprovals): Promise<GitBranchResult | GitFailure> {
  if (ctx.managed) return fail("managed-worktree");
  if (ctx.blocked || !await ctx.checkConfig()) return fail("config-blocked");
  if ((await ctx.run(["check-ref-format", "--branch", input.name])).code !== 0) return fail("invalid-name");
  if (!gitReplays(await text(ctx, ["version"]))) return fail("git-too-old");
  const current = await text(ctx, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const chosen = (await remoteChoice(ctx, current, input.remote)).chosen;
  if (!chosen) return fail("no-remote");
  if (chosen.addresses !== 1 || !supportedRemote(chosen.url)) return fail("remote-unsupported");
  if (input.name === input.base || input.name === await defaultBranchOf(ctx, chosen.name)) return fail("default-branch");
  const baseRef = await fetchInto(ctx, chosen.url, input.base);
  if (!baseRef) return fail("unavailable");
  try {
    const first = await branchPlan(ctx, input, baseRef);
    if ("status" in first) return first;
    const ticket = approvals.ledger.issue(first.digest);
    const unseen: UnseenCheck = { safe: async () => true, granted: false };
    let approved = false;
    try { approved = await approvals.request({ kind: "branch", origin: "agent", repository: ctx.top, branch: first.view }, ticket, unseen); }
    catch { approved = false; }
    if (!approved) { approvals.ledger.revoke(ticket); return fail("denied"); }
    const second = await branchPlan(ctx, input, baseRef);
    if ("status" in second) { approvals.ledger.revoke(ticket); return second; }
    if (!await ctx.checkConfig() || !stillOn(approvals, unseen)) { approvals.ledger.revoke(ticket); return fail("denied"); }
    if (!approvals.ledger.redeem(ticket, second.digest)) return fail("changed");
    // One step: Git creates the branch only if it does not exist and the checkout succeeds, so a failure leaves no branch behind.
    // An ignored file of the person's (a local config, data) that the base tracks stops the checkout instead of being replaced.
    const switched = await ctx.run(["switch", "--no-guess", "--no-track", "--no-overwrite-ignore", "-c", input.name, second.head], { timeoutMs: 60_000 });
    if (switched.code !== 0) return fail(/already exists/i.test(switched.stderr) ? "branch-exists"
      : /would be overwritten|local changes|untracked working tree files/i.test(switched.stderr) ? "uncommitted" : "unavailable");
    return { status: "ok", branch: input.name, base: input.base, sha: second.head, replayed: second.replayed, skipped: second.skipped };
  } finally {
    await ctx.run(["update-ref", "--stdin"], { input: "delete " + baseRef + "\n" });
  }
}

export const agentResult = (result: { status: "ok"; sha: string } | GitPublishResult | GitBranchResult | GitWorktreeHead | GitFailure): AgentGitResult => {
  if (result.status === "ok") {
    if ("baseHead" in result) return { status: "worktree", base: result.base, baseHead: result.baseHead, sha: result.sha, replayed: result.replayed, skipped: result.skipped,
      ...(result.merged ? { merged: result.merged } : {}), ...(result.conflicts ? { conflicts: result.conflicts } : {}) };
    if ("replayed" in result) return { status: "branched", branch: result.branch, base: result.base, sha: result.sha, replayed: result.replayed, skipped: result.skipped };
    return "remote" in result ? { status: "published", remote: result.remote, branch: result.branch, sha: result.sha, ...(result.pullRequest ? { pullRequest: result.pullRequest } : {}) }
      : { status: "committed", sha: result.sha };
  }
  return { status: result.code === "denied" ? "denied" : result.code === "disabled" ? "disabled" : "error", code: result.code };
};
