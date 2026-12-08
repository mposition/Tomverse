import { execFile } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { gitEnv, type WorkspaceReference } from "../../../tomverse-cli/src/workspace.js";
import { same } from "../../../tomverse-cli/src/runtime.js";
import { pathIdentity } from "../../../tomverse-cli/src/patch.js";
import { codeWorktreeBase, codeWorktreeCommit, type CodeWorktree, type CodeWorktreeBase } from "../contract";
import { assertProjectRoot, bindProjectRoot, inProjectFolder, type ProjectRoot } from "./project-root";
import { resolveProgram } from "./tool-process";

const exec = promisify(execFile);
const gitOptions = [
  "--no-pager", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false",
  "-c", "protocol.allow=never", "-c", "core.longpaths=true",
];
const recordSchema = z.object({
  identity: z.string().regex(/^\d+:\d+$/),
  gitDirectory: z.string(),
  base: codeWorktreeBase,
}).strict();

export type GitProject = {
  executable: string;
  root: string;
  commonDirectory: ProjectRoot;
  subdirectory: string;
  bases: CodeWorktreeBase[];
};
export type ManagedWorktree = { project: ProjectRoot; info: CodeWorktree };

function repoFolder(path: string): string | undefined {
  let folder = path;
  for (;;) {
    try {
      lstatSync(join(folder, ".git"));
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return folder;
    }
    const parent = dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
}

function resolveGit(repo: string) {
  // An absolute executable, so Windows does not search the selected project.
  const path = resolveProgram("git", gitEnv(), repo);
  if (!path) throw new Error("Git is unavailable.");
  return path;
}

async function git(project: Pick<GitProject, "executable" | "root">, args: string[], timeout = 5_000, maxBuffer = 256 * 1024) {
  const { stdout } = await exec(project.executable, [...gitOptions, "-C", project.root, ...args], {
    env: { ...gitEnv(), GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
    windowsHide: true, encoding: "utf8", maxBuffer, timeout,
  });
  return stdout.trimEnd();
}

export async function readGitProject(project: ProjectRoot): Promise<GitProject | "unavailable" | null> {
  const root = repoFolder(project.path);
  if (!root) return null;
  try {
    const executable = resolveGit(root);
    const context = { root, executable };
    const [actualRoot, head, refs, currentRef, commonDirectory] = await Promise.all([
      git(context, ["rev-parse", "--show-toplevel"]),
      git(context, ["rev-parse", "--verify", "HEAD^{commit}"]),
      git(context, ["for-each-ref", "--sort=-committerdate", "--count=100", "--format=%(refname)%00%(objectname)", "refs/heads/"]),
      git(context, ["symbolic-ref", "--quiet", "HEAD"]).catch(() => ""),
      gitCommonDirectory(context),
    ]);
    if (!same(root, realpathSync.native(actualRoot))) return "unavailable";
    const base = codeWorktreeBase.parse({ ref: currentRef || "HEAD", commit: head });
    const otherBases = refs.split("\n").flatMap(line => {
      const [ref, commit] = line.trimEnd().split("\0");
      if (!ref?.startsWith("refs/heads/") || ref === base.ref) return [];
      const entry = codeWorktreeBase.safeParse({ ref, commit });
      return entry.success ? [entry.data] : [];
    });
    const identity = pathIdentity(commonDirectory, "directory");
    if (!identity) return "unavailable";
    return { ...context, commonDirectory: { path: commonDirectory, identity },
      subdirectory: relative(root, project.path), bases: [base, ...otherBases] };
  } catch { return "unavailable"; }
}

/** Local metadata only. No provider-supplied command, object content, helper program or network request is executed. */
export async function inspectLocalGit(project: ProjectRoot, input: import("./provider-cli-github").LocalGitInspection) {
  assertProjectRoot(project);
  const repo = await readGitProject(project);
  if (!repo || repo === "unavailable" || project.remote) throw new Error("Local Git metadata is unavailable.");
  await verifyGitRepository(repo);
  const cwd = { executable: repo.executable, root: project.path };
  const oid = async (ref: string) => {
    const value = await git(cwd, ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]);
    if (!/^[a-f0-9]{40,64}$/.test(value)) throw new Error("Invalid commit.");
    return value;
  };
  const commit = input.commit ? await oid(input.commit) : undefined;
  const stat = commit ? await git(cwd, ["show", "--format=%h", "--shortstat", "--no-color", "--no-ext-diff", "--no-textconv",
    "--no-renames", "--no-notes", "--no-show-signature", commit, "--", "."]) : undefined;
  const ref = input.paths.length ? await oid(input.ref) : undefined;
  const paths = ref ? (await git(cwd, ["--literal-pathspecs", "ls-tree", "--name-only", "-z", ref, "--", ...input.paths])).split("\0") : [];
  assertProjectRoot(project);
  return { stat, ref: input.ref, paths: input.paths.map(path => ({ path, exists: paths.includes(path) })) };
}

/**
 * A Git read parsed from a shell command (provider-cli-shell-read.ts), run in a project folder with the fixed options above,
 * Git's environment without global or system config, and no pager. The arguments come from that parser's allowlist only.
 */
export async function readGitInFolder(project: ProjectRoot, folder: string, args: string[], scoped = false) {
  assertProjectRoot(project);
  const repo = await readGitProject(project);
  if (project.remote || !repo || repo === "unavailable") throw new Error("Local Git unavailable.");
  await verifyGitRepository(repo);
  const cwd = realpathSync.native(join(project.path, folder));
  if (!inProjectFolder(realpathSync.native(project.path), cwd)) throw new Error("The folder is outside the project.");
  // A nested repository has its own settings, which were not verified: the folder must belong to the checked repository.
  const at = { executable: repo.executable, root: cwd };
  const [top, common] = await Promise.all([git(at, ["rev-parse", "--show-toplevel"]), gitCommonDirectory(at)]);
  if (!same(realpathSync.native(top), realpathSync.native(repo.root)) || !same(common, repo.commonDirectory.path)) {
    throw new Error("The folder belongs to another Git repository.");
  }
  // A project that is a subfolder of its repository sees only its own files and history, as readLocalGitView does.
  // Pathspecs are relative to the folder: the project root is the way up from it.
  const up = relative(cwd, realpathSync.native(project.path)).split(sep).join("/") || ".";
  // A grep across a large project prints more than the other reads; the shell reader trims what reaches the CLI.
  const output = await git(at, scoped && repo.subdirectory ? [...args, "--", up] : args, 10_000, 8 * 1024 * 1024);
  assertProjectRoot(project);
  return output;
}

/** Fixed local reads shared by the CLI adapters. Only the selected project's working tree is reported. */
export async function readLocalGitView(project: ProjectRoot, view: import("./provider-cli-project").LocalGitView) {
  assertProjectRoot(project);
  const repo = await readGitProject(project);
  if (project.remote || !repo || repo === "unavailable") throw new Error("Local Git unavailable.");
  await verifyGitRepository(repo);
  const args = {
    branch: ["branch", "--show-current"],
    status: ["status", "--short", "--ignore-submodules=all", "--", "."],
    "diff-stat": ["diff", "--stat", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all", "--", "."],
    log: ["log", "-5", "--oneline", "--no-color", "--no-decorate", "--no-notes", "--no-show-signature", "--", "."],
  }[view];
  const output = await git({ executable: repo.executable, root: project.path }, args);
  assertProjectRoot(project);
  return { view, output: output.slice(0, 8000), truncated: output.length > 8000 };
}

/**
 * The folder that holds Desktop worktrees, as the file system finally names it. A packaged (MSIX) Desktop writes a new
 * folder under %APPDATA% to its own package cache, so Git and later path checks see the redirected path; the checkout is
 * placed there directly so that its recorded path matches every later check and Git outside the package.
 */
export function worktreeRoot(base: string) {
  const root = join(base, "Tomverse Worktrees");
  try { return realpathSync.native(root); }
  catch { mkdirSync(root, { recursive: true, mode: 0o700 }); return realpathSync.native(root); }
}

export const worktreeBranch = (id: string) => "tomverse-task-" + id;
export const worktreePath = (home: string, id: string, subdirectory: string) => join(home, id, "checkout", subdirectory);

export class WorktreeConfigError extends Error {
  constructor() { super("This Git configuration requires a manually prepared worktree."); }
}

export function assertNoWorktreeOverrides(common: string, current: string) {
  if ([common, current].some(dir => !isAbsolute(dir) || lstatSync(join(dir, "config.worktree"), { throwIfNoEntry: false }))) throw new WorktreeConfigError();
}

export async function verifyGitRepository(repo: GitProject) {
  // Query only checkout-sensitive keys. Large repositories can have thousands of unrelated branch settings.
  const keys = await git(repo, ["config", "--local", "--no-includes", "--name-only", "-z", "--get-regexp",
    "^(include(if)?\\.|filter\\.|extensions\\.worktreeconfig$)"]).catch((error: { code?: number | string; stderr?: string }) => {
    if (error.code === 1 && !error.stderr) return ""; // git config found no matching key.
    throw error;
  });
  const common = await gitCommonDirectory(repo);
  if (!same(common, repo.commonDirectory.path) || pathIdentity(common, "directory") !== repo.commonDirectory.identity) {
    throw new Error("The selected Git repository changed.");
  }
  // Checkout must not trigger repository-defined programs or nested configuration.
  const found = keys.split("\0").filter(Boolean);
  if (found.some(key => key !== "extensions.worktreeconfig")) throw new WorktreeConfigError();
  if (found.length) {
    // An enabled extension without a config file supplies no overrides. Refuse any such file,
    // including a symbolic link, in the source or main checkout before Git prepares another one.
    const current = await git(repo, ["rev-parse", "--absolute-git-dir"]);
    assertNoWorktreeOverrides(common, current);
  }
  return common;
}

async function checkCommittedPaths(repo: GitProject, commit: string, references: readonly WorkspaceReference[]) {
  const expected = new Map(references.filter(item => item.path !== ".")
    .map(item => [join(repo.subdirectory, item.path).split(sep).join("/"), item.kind]));
  if (repo.subdirectory) expected.set(repo.subdirectory.split(sep).join("/"), "folder");
  await Promise.all([...expected].map(async ([path, kind]) => {
    const row = (await git(repo, ["--literal-pathspecs", "ls-tree", "--full-tree", "-z", commit, "--", path])).split("\0", 1)[0]!;
    const separator = row.indexOf("\t");
    const mode = row.slice(0, 6);
    const matchesKind = kind === "folder" ? mode === "040000" : mode === "100644" || mode === "100755";
    if (separator < 0 || row.slice(separator + 1) !== path || !matchesKind) {
      throw new Error("A project folder or selected reference is unavailable in this branch.");
    }
  }));
}

async function discardUnstartedCheckout(repo: GitProject, slot: string, branch: string, base: CodeWorktreeBase, start = base.commit) {
  const checkout = join(slot, "checkout");
  if (!same(realpathSync(checkout), checkout)) return;
  const hooks = ["-c", "core.hooksPath=" + join(slot, "disabled-hooks")];
  const linked = { executable: repo.executable, root: checkout };
  const [common, linkedCommon, head, ref] = await Promise.all([
    verifyGitRepository(repo), gitCommonDirectory(linked),
    git(linked, ["rev-parse", "HEAD"]), git(linked, ["symbolic-ref", "HEAD"]),
  ]);
  if (!same(common, linkedCommon) || head !== start || ref !== "refs/heads/" + branch ||
      await git(linked, [...hooks, "status", "--porcelain", "--untracked-files=all", "--ignored"])) return;
  await git(repo, [...hooks, "worktree", "remove", "--", checkout]);
  const upstream = base.ref.startsWith("refs/heads/")
    ? ["-c", "branch." + branch + ".remote=.", "-c", "branch." + branch + ".merge=" + base.ref] : [];
  // A start Desktop built on the base (replayed copies of a task's commits, whose originals stay where they are) is in no branch yet:
  // the branch at it goes too, as the clean, unchanged checkout above was confirmed.
  await git(repo, [...hooks, ...upstream, "branch", start === base.commit ? "-d" : "-D", "--", branch]);
}

/**
 * Takes away a worktree Desktop made for a task that then did not start (the run that asked was stopped meanwhile), only while its
 * checkout is exactly as made: Git keeps a checkout with any change, and its marker, so nothing in it is lost.
 */
export async function discardUnstartedWorktree(repo: GitProject, home: string, worktree: ManagedWorktree, start: string) {
  const [id] = relative(home, worktree.info.path).split(sep);
  if (!id || !z.uuid().safeParse(id).success) return;
  const slot = join(home, id);
  await discardUnstartedCheckout(repo, slot, worktree.info.branch, worktree.info.base, start);
  try { lstatSync(join(slot, "checkout")); return; } catch { /* the checkout is gone: its marker and slot go too */ }
  try { unlinkSync(join(slot, "worktree.json")); rmdirSync(slot); } catch { /* an unexpected file stays where it is */ }
}

export async function createManagedWorktree(source: ProjectRoot, repo: GitProject, home: string, id: string, base: CodeWorktreeBase,
  { references = [], checkReady, prepare, unprepare, start, merging }: { references?: readonly WorkspaceReference[]; checkReady?: (project: ProjectRoot) => void;
    /** Puts what Git does not carry into the new checkout; `unprepare` takes it out again if the worktree does not start. */
    prepare?: (project: ProjectRoot) => Promise<void>; unprepare?: (project: ProjectRoot) => Promise<void>;
    /** A commit Desktop built on `base` (a fetched base with a task's commits replayed, git-actions worktreeHead): the checkout starts there. */
    start?: string;
    /** With `start`: the base's own commit, to be merged into the start after it is made (startWorktreeMerge), so the start is not built on it. */
    merging?: string } = {}): Promise<ManagedWorktree> {
  assertProjectRoot(source);
  if (!start && !repo.bases.some(choice => choice.ref === base.ref && choice.commit === base.commit)) throw new Error("Choose a current starting branch.");
  const [commit, commonDirectory] = await Promise.all([
    git(repo, ["rev-parse", "--verify", "--end-of-options", (start ?? base.ref) + "^{commit}"]), verifyGitRepository(repo),
  ]);
  if (start) {
    // The start is the base itself or built on it: the worktree's changes are then read against the base, as for any other worktree.
    if (codeWorktreeCommit.parse(commit) !== start) throw new Error("The starting commit is unavailable.");
    if (merging !== undefined) { if (merging !== base.commit) throw new Error("The starting commit is unavailable."); }
    else if (start !== base.commit) await git(repo, ["merge-base", "--is-ancestor", "--end-of-options", base.commit, start]);
  } else if (codeWorktreeCommit.parse(commit) !== base.commit) throw new Error("The starting branch changed. Review the new starting commit.");
  await checkCommittedPaths(repo, commit, references);
  assertProjectRoot(source);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (!same(realpathSync(home), home)) throw new Error("The worktree directory changed.");
  const slot = join(home, id);
  mkdirSync(slot, { mode: 0o700 });
  const checkout = join(slot, "checkout");
  const branch = worktreeBranch(id);
  try {
    await git(repo, ["-c", "core.hooksPath=" + join(slot, "disabled-hooks"),
      "worktree", "add", "-b", branch, "--", checkout, commit], 120_000);
    const project = bindProjectRoot(worktreePath(home, id, repo.subdirectory));
    if (!same(project.path, worktreePath(home, id, repo.subdirectory))) throw new Error("The selected project path has moved in this branch.");
    const gitDirectory = realpathSync(await git({ ...repo, root: checkout }, ["rev-parse", "--absolute-git-dir"]));
    if (!inProjectFolder(join(commonDirectory, "worktrees"), gitDirectory)) throw new Error("The worktree is attached to a different repository.");
    const managed = { ...project, worktree: { checkout, gitDirectory, branch } };
    assertProjectRoot(managed);
    checkReady?.(managed);
    if (prepare) {
      try { await prepare(managed); }
      catch (error) { await unprepare?.(managed).catch(() => {}); throw error; }
    }
    writeFileSync(join(slot, "worktree.json"), JSON.stringify({ identity: project.identity, gitDirectory, base }), { flag: "wx", mode: 0o600 });
    return { project: managed, info: { path: project.path, branch, base } };
  } catch (error) {
    await discardUnstartedCheckout(repo, slot, branch, base, commit).catch(() => {});
    try { rmdirSync(slot); } catch { /* Keep a checkout Git could not confirm as unchanged. */ }
    throw error;
  }
}

/**
 * Leaves a merge of `commit` in progress in a new worktree's checkout (no commit, hooks off): the pull request's base did not merge cleanly
 * into its branch, so the task there resolves the conflicts and its commit completes the merge. Returns the conflicted files.
 */
export async function startWorktreeMerge(repo: GitProject, worktree: ManagedWorktree, commit: string): Promise<string[]> {
  const checkout = worktree.project.worktree?.checkout;
  if (!checkout) throw new Error("The worktree is unavailable.");
  const context = { ...repo, root: checkout };
  try {
    // Git asks for an identity even to start a merge it does not commit, and Desktop's Git reads no global config: this one is recorded
    // nowhere (no commit is made), and the task's own commit that completes the merge carries the person's identity as usual.
    await git(context, ["-c", "core.hooksPath=" + join(dirname(checkout), "disabled-hooks"), "-c", "user.name=Tomverse Desktop",
      "-c", "user.email=desktop@tomverse.invalid", "merge", "--no-ff", "--no-commit", "--no-edit", "--end-of-options", codeWorktreeCommit.parse(commit)], 120_000);
  } catch { /* A merge with conflicts ends with an error: what it left is read below. */ }
  if (!await git(context, ["rev-parse", "--quiet", "--verify", "MERGE_HEAD"]).catch(() => "")) throw new Error("The merge did not start.");
  return (await git(context, ["diff", "--name-only", "-z", "--diff-filter=U"])).split("\0").filter(Boolean);
}

/** Takes back a merge startWorktreeMerge left, so the unstarted worktree is unchanged again and can go. */
export async function abortWorktreeMerge(repo: GitProject, worktree: ManagedWorktree) {
  const checkout = worktree.project.worktree?.checkout;
  if (checkout) await git({ ...repo, root: checkout }, ["-c", "core.hooksPath=" + join(dirname(checkout), "disabled-hooks"), "merge", "--abort"], 60_000);
}

async function gitCommonDirectory(repo: Pick<GitProject, "root" | "executable">) {
  return realpathSync.native(resolve(repo.root, await git(repo, ["rev-parse", "--git-common-dir"])));
}

export function readManagedWorktree(home: string, path: string): ManagedWorktree | null {
  const [id, checkoutName] = relative(home, path).split(sep);
  if (!id || !z.uuid().safeParse(id).success || checkoutName !== "checkout") return null;
  const slot = join(home, id);
  const checkout = join(slot, "checkout");
  if (!inProjectFolder(checkout, path) || !isAbsolute(path) || basename(slot) !== id) return null;
  try {
    const marker = join(slot, "worktree.json");
    if (!same(realpathSync(slot), slot) || !lstatSync(marker).isFile() || lstatSync(marker).size > 8192) return null;
    const { identity, gitDirectory, base } = recordSchema.parse(JSON.parse(readFileSync(marker, "utf8")));
    const branch = worktreeBranch(id);
    const project = { path, identity, worktree: { checkout, gitDirectory, branch } };
    const info: CodeWorktree = { path, branch, base };
    try { assertProjectRoot(project); }
    catch { info.unavailable = true; }
    return { project, info };
  } catch { return null; }
}
