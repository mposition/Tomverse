import { execFile } from "node:child_process";
import { lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { gitEnv, isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import { same } from "../../../tomverse-cli/src/runtime.js";
import { MAX_REVIEW_DIFF_CHARACTERS, type ReviewDiff, type ReviewFile, type ReviewUnavailable } from "../review-contract";
import { MAX_REVIEW_FILES, diffTexts, omittedFile, parseUnifiedDiff, reviewDiffText } from "./review-diff";
import { readGitProject, verifyGitRepository } from "./git-worktree";
import { assertProjectRoot, inProjectFolder, type ProjectRoot } from "./project-root";

const exec = promisify(execFile);
/** The same restrictions the worktree code runs git with: no repository-defined programs, no nested configuration. */
const gitOptions = [
  "--no-pager", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false",
  "-c", "protocol.allow=never", "-c", "core.longpaths=true", "-c", "core.quotepath=false",
];
const UNTRACKED_FILE_BYTES = 200_000;
const MAX_UNTRACKED = 200;

export type ScopeDiffResult = { status: "ok"; diff: ReviewDiff } | { status: "unavailable"; reason: ReviewUnavailable };
export type ScopeDiffOptions = {
  /** The branch the person chose, checked against the repository's own branch list. */
  base?: string;
  /** Where a Code worktree was started from; the branch scope compares with it when nothing else is chosen. */
  worktreeBase?: { ref: string; commit: string };
};

async function git(executable: string, cwd: string, args: string[], maxBuffer = 16 * 1024 * 1024, input?: string) {
  if (input === undefined) {
    const { stdout } = await exec(executable, [...gitOptions, "-C", cwd, ...args], {
      env: { ...gitEnv(), GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
      windowsHide: true, encoding: "utf8", maxBuffer, timeout: 20_000,
    });
    return stdout;
  }
  return await gitWithIndex(executable, cwd, undefined, args, input, maxBuffer);
}

const label = (ref: string) => ref.replace(/^refs\/heads\//, "");

/** What the branch scope is compared with: the person's choice, the worktree's starting commit, then the repository's default branch. */
async function chooseBase(executable: string, cwd: string, bases: readonly { ref: string }[], options: ScopeDiffOptions) {
  if (options.base) return bases.some(({ ref }) => ref === options.base) ? { ref: options.base, target: options.base } : null;
  if (options.worktreeBase) return { ref: options.worktreeBase.ref, target: options.worktreeBase.commit };
  const remote = (await git(executable, cwd, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]).catch(() => "")).trim();
  if (remote) return { ref: remote, target: remote };
  const named = ["refs/heads/main", "refs/heads/master"].find((ref) => bases.some((base) => base.ref === ref));
  return named ? { ref: named, target: named } : null;
}

async function untrackedFiles(executable: string, cwd: string): Promise<{ files: ReviewFile[]; truncated: boolean }> {
  const names = (await git(executable, cwd, ["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
  const files: ReviewFile[] = [];
  for (const path of names.slice(0, MAX_UNTRACKED)) {
    if (isSecretPath(path)) { files.push(omittedFile(path, "secret", "added")); continue; }
    const absolute = join(cwd, path);
    try {
      const info = lstatSync(absolute);
      if (!info.isFile() || !inProjectFolder(cwd, absolute)) continue;
      if (info.size > UNTRACKED_FILE_BYTES) { files.push(omittedFile(path, "large", "added")); continue; }
      const bytes = readFileSync(absolute);
      const text = bytes.toString("utf8");
      if (bytes.subarray(0, 8192).includes(0) || !Buffer.from(text, "utf8").equals(bytes)) files.push(omittedFile(path, "binary", "added"));
      else files.push(diffTexts(path, null, text));
    } catch { files.push(omittedFile(path, "unreadable", "added")); }
  }
  return { files, truncated: names.length > MAX_UNTRACKED };
}

/**
 * The working tree of a Code project against HEAD (uncommitted) or against the point where it left a base branch (branch),
 * plus the files git does not track yet. Renames are shown as a delete and an add so every hunk has one path.
 */
export async function readScopeDiff(project: ProjectRoot, scope: "uncommitted" | "branch", options: ScopeDiffOptions = {}): Promise<ScopeDiffResult> {
  const repo = await readGitProject(project);
  if (repo === null) return { status: "unavailable", reason: "not-git" };
  if (repo === "unavailable") return { status: "unavailable", reason: "git-unavailable" };
  const { executable } = repo;
  const cwd = project.path;
  try {
    let from = "HEAD";
    let base: ReviewDiff["base"];
    const bases = repo.bases.filter(({ ref }) => ref.startsWith("refs/heads/")).map(({ ref }) => ({ ref, label: label(ref) }));
    if (scope === "branch") {
      const chosen = await chooseBase(executable, cwd, repo.bases, options);
      if (!chosen) return { status: "unavailable", reason: "no-base" };
      from = (await git(executable, cwd, ["merge-base", chosen.target, "HEAD"]).catch(() => "")).trim();
      if (!/^[0-9a-f]{40,64}$/.test(from)) return { status: "unavailable", reason: "no-base" };
      base = { ref: chosen.ref, label: label(chosen.ref) };
    }
    const common = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--relative"];
    const names = (await git(executable, cwd, ["diff", ...common, "--name-only", "-z", from, "--"])).split("\0").filter(Boolean);
    const known = names.slice(0, MAX_REVIEW_FILES);
    const text = known.length ? await git(executable, cwd, ["diff", ...common, "--src-prefix=a/", "--dst-prefix=b/", "-U3", from, "--"]) : "";
    const tracked = parseUnifiedDiff(text, known).map((file) => (isSecretPath(file.path) ? omittedFile(file.path, "secret", file.status) : file));
    const untracked = await untrackedFiles(executable, cwd);
    const all = [...tracked, ...untracked.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const files = all.slice(0, MAX_REVIEW_FILES);
    return { status: "ok", diff: {
      scope, files, ...(names.length > known.length || untracked.truncated || all.length > files.length ? { truncated: true as const } : {}),
      ...(base ? { base } : {}), ...(scope === "branch" ? { bases } : {}),
    } };
  } catch { return { status: "unavailable", reason: "failed" }; }
}

type TaskReviewGit = { executable: string; root: string; head: string; tree: string };
const taskDiffOptions = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none", "--relative"];
/** A working tree with more changed files than this, or a changed file larger than this, is not snapshotted. */
const MAX_SNAPSHOT_PATHS = 2_000;
const MAX_SNAPSHOT_FILE_BYTES = 8 * 1024 * 1024;

async function safeTaskReviewGit(project: ProjectRoot) {
  if (project.remote) return null;
  assertProjectRoot(project);
  const repo = await readGitProject(project);
  if (!repo || repo === "unavailable" || repo.subdirectory) return null;
  await verifyGitRepository(repo);
  return { executable: repo.executable, root: repo.root, head: repo.bases[0]!.commit };
}

/** Git with a private index file, so the person's real index is never read or written. */
async function gitWithIndex(executable: string, cwd: string, index: string | undefined, args: string[], input?: string, maxBuffer = 16 * 1024 * 1024) {
  return await new Promise<string>((resolve, reject) => {
    const child = execFile(executable, [...gitOptions, "-C", cwd, ...args], {
      env: { ...gitEnv(), GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "", ...(index ? { GIT_INDEX_FILE: index } : {}) },
      windowsHide: true, encoding: "utf8", maxBuffer, timeout: 60_000,
    }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    if (input !== undefined) child.stdin?.end(input);
  });
}

/**
 * The working tree as a Git tree object, without touching the real index or any file: HEAD's tree with every changed, deleted and
 * untracked (not ignored) file of the working tree written over it. File contents are stored with --no-filters, so no clean filter
 * or other program of the repository runs. A symbolic link, a file that is not a regular file, or a tree too large to copy gives null.
 */
async function snapshotTree(executable: string, root: string, head: string): Promise<string | null> {
  const status = (await git(executable, root, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignore-submodules=none"]))
    .split("\0").filter(Boolean);
  const changed = [...new Set(status.map((row) => row.slice(3)))];
  if (changed.length > MAX_SNAPSHOT_PATHS) return null;
  const present: string[] = [];
  const removed: string[] = [];
  for (const path of changed) {
    if (path.includes("\uFFFD") || /[\u0000-\u001f]/.test(path)) return null;
    const absolute = join(root, path);
    if (!inProjectFolder(root, absolute)) return null;
    let info: ReturnType<typeof lstatSync> | undefined;
    try { info = lstatSync(absolute); } catch { removed.push(path); continue; }
    if (!info.isFile() || info.size > MAX_SNAPSHOT_FILE_BYTES) return null;
    present.push(path);
  }
  const blobs = present.length
    ? (await git(executable, root, ["hash-object", "-w", "--no-filters", "--stdin-paths"], undefined, present.join("\n") + "\n")).trim().split("\n")
    : [];
  if (blobs.length !== present.length || blobs.some((id) => !/^[0-9a-f]{40,64}$/.test(id))) return null;
  const folder = mkdtempSync(join(tmpdir(), "tomverse-review-"));
  try {
    const index = join(folder, "index");
    await gitWithIndex(executable, root, index, ["read-tree", head]);
    const modes = new Map((await gitWithIndex(executable, root, index, ["ls-files", "-s", "-z"])).split("\0").filter(Boolean)
      .map((row) => [row.slice(row.indexOf("\t") + 1), row.slice(0, 6)] as const));
    const zero = "0".repeat(blobs[0]?.length ?? 40);
    const lines = [
      ...present.map((path, i) => (modes.get(path) === "100755" ? "100755" : "100644") + " " + blobs[i] + "\t" + path),
      ...removed.map((path) => "0 " + zero + "\t" + path),
    ];
    if (lines.length) await gitWithIndex(executable, root, index, ["update-index", "-z", "--index-info"], lines.join("\0") + "\0");
    const tree = (await gitWithIndex(executable, root, index, ["write-tree"])).trim();
    return /^[0-9a-f]{40,64}$/.test(tree) ? tree : null;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Where a task's own changes start: the working tree as it is before the task, local edits of other work included, so that what
 * the review sends is only what changed during the task.
 */
export async function captureTaskReviewBase(project: ProjectRoot): Promise<TaskReviewGit | "workspace" | "dirty"> {
  try {
    const repo = await safeTaskReviewGit(project);
    if (!repo) return "workspace";
    const tree = await snapshotTree(repo.executable, repo.root, repo.head);
    return tree ? { ...repo, tree } : "dirty";
  } catch { return "workspace"; }
}

/** What changed between the task's starting snapshot and the working tree now, committed or not, without changing the real Git index. */
export async function readTaskReviewPatch(project: ProjectRoot, base: TaskReviewGit): Promise<{ diff: string } | { reason: "diff" | "secret" | "empty" }> {
  try {
    const current = await safeTaskReviewGit(project);
    if (!current || !same(current.root, base.root) || !same(current.executable, base.executable)) return { reason: "diff" };
    const { executable, root } = base;
    const tree = await snapshotTree(executable, root, current.head);
    if (!tree) return { reason: "diff" };
    const paths = (await git(executable, root, ["diff", ...taskDiffOptions, "--name-only", "-z", base.tree, tree, "--"])).split("\0").filter(Boolean);
    if (!paths.length) return { reason: "empty" };
    if (paths.length > MAX_REVIEW_FILES) return { reason: "diff" };
    if (paths.some(isSecretPath)) return { reason: "secret" };
    if (paths.some((path) => path.includes("\uFFFD") || /[\u0000-\u001f]/.test(path))) return { reason: "diff" };
    const diff = await git(executable, root, ["diff", ...taskDiffOptions, "--src-prefix=a/", "--dst-prefix=b/", "-U3", base.tree, tree, "--"],
      MAX_REVIEW_DIFF_CHARACTERS + 1);
    if (!diff || diff.length > MAX_REVIEW_DIFF_CHARACTERS || diff.includes("\uFFFD") ||
        /^(?:Binary files .* differ|Submodule |[+-]Subproject commit )/m.test(diff) ||
        /^(?:new file mode|deleted file mode|old mode|new mode) (?:120000|160000)$/m.test(diff)) return { reason: "diff" };
    return { diff: diff.trimEnd() };
  } catch {
    return { reason: "diff" };
  }
}
