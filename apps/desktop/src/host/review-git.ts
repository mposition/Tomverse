import { execFile } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync, type BigIntStats } from "node:fs";
import { join, resolve } from "node:path";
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

async function git(executable: string, cwd: string, args: string[], maxBuffer = 16 * 1024 * 1024) {
  const { stdout } = await exec(executable, [...gitOptions, "-C", cwd, ...args], {
    env: { ...gitEnv(), GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
    windowsHide: true, encoding: "utf8", maxBuffer, timeout: 20_000,
  });
  return stdout;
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

/** store: a private folder (index, object directory) that holds the task's snapshots; disposeTaskReviewBase removes it. */
type TaskReviewGit = { executable: string; root: string; head: string; tree: string; store: string; objects: string };
const taskDiffOptions = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=none", "--relative"];
/** A working tree with more changed files than this, or a changed file larger than this, is not snapshotted. */
const MAX_SNAPSHOT_PATHS = 2_000;
const MAX_SNAPSHOT_FILE_BYTES = 8 * 1024 * 1024;
const stores = new Set<string>();
process.once("exit", () => { for (const store of stores) rmSync(store, { recursive: true, force: true }); });

async function safeTaskReviewGit(project: ProjectRoot) {
  if (project.remote) return null;
  assertProjectRoot(project);
  const repo = await readGitProject(project);
  if (!repo || repo === "unavailable" || repo.subdirectory) return null;
  await verifyGitRepository(repo);
  return { executable: repo.executable, root: repo.root, head: repo.bases[0]!.commit };
}

/**
 * Git on the snapshot store: objects are written only to the store's own object directory (the repository's objects are read as an
 * alternate and never written), an optional private index replaces the person's, and no hook runs.
 */
async function storeGit(base: { executable: string; root: string; store: string; objects: string }, args: string[],
  { index, input, maxBuffer = 16 * 1024 * 1024 }: { index?: string; input?: string | Buffer; maxBuffer?: number } = {}) {
  return await new Promise<string>((resolve, reject) => {
    const child = execFile(base.executable, [...gitOptions, "-c", "core.hooksPath=" + join(base.store, "no-hooks"), "-C", base.root, ...args], {
      env: { ...gitEnv(), GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "",
        GIT_OBJECT_DIRECTORY: join(base.store, "objects"), GIT_ALTERNATE_OBJECT_DIRECTORIES: base.objects, ...(index ? { GIT_INDEX_FILE: index } : {}) },
      windowsHide: true, encoding: "utf8", maxBuffer, timeout: 60_000,
    }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    child.stdin?.end(input ?? "");
  });
}

/**
 * A Git directory of the store's own, used only to turn file bytes into blobs: it carries the repository's line-ending settings and
 * info/attributes, but no filter driver, hook or other program, and system and global configuration are not read. A .gitattributes
 * line that names a filter then names one Git does not know, which Git skips, so nothing the repository configures can run.
 */
async function blobGitDir(base: { executable: string; root: string; store: string }) {
  const dir = join(base.store, "blob-git");
  mkdirSync(join(dir, "refs"), { recursive: true });
  mkdirSync(join(dir, "info"), { recursive: true });
  writeFileSync(join(dir, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(dir, "empty-config"), "");
  const setting = async (name: string) => (await git(base.executable, base.root, ["config", "--get", name]).catch(() => "")).trim();
  const format = await setting("extensions.objectformat");
  const values: Array<[string, string]> = [["autocrlf", await setting("core.autocrlf")], ["eol", await setting("core.eol")]];
  const valid = /^[A-Za-z0-9_-]{0,16}$/;
  if (![format, ...values.map(([, value]) => value)].every((value) => valid.test(value))) return null;
  writeFileSync(join(dir, "config"), "[core]\n\trepositoryformatversion = " + (format ? 1 : 0) + "\n\tbare = false\n\tsafecrlf = false\n" +
    values.filter(([, value]) => value).map(([name, value]) => "\t" + name + " = " + value + "\n").join("") +
    (format ? "[extensions]\n\tobjectformat = " + format + "\n" : ""));
  const attributes = readRegularFile(resolve(base.root, (await git(base.executable, base.root, ["rev-parse", "--git-path", "info/attributes"])).trim()), 1024 * 1024);
  if (attributes === null) return null;
  writeFileSync(join(dir, "info", "attributes"), attributes === "missing" ? "" : attributes.bytes);
  return dir;
}

/** Git in the store's own Git directory (see blobGitDir), reading the repository's objects (HEAD's tree for attributes) as an alternate. */
async function blobGit(base: { executable: string; root: string; store: string; objects: string }, dir: string, head: string, args: string[], input: string | Buffer) {
  return await new Promise<string>((done, fail) => {
    const child = execFile(base.executable, [...gitOptions, "-c", "core.hooksPath=" + join(base.store, "no-hooks"), "-C", base.root, ...args], {
      env: { ...gitEnv(), GIT_DIR: dir, GIT_WORK_TREE: base.root, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(dir, "empty-config"),
        GIT_ATTR_SOURCE: head, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "",
        GIT_OBJECT_DIRECTORY: join(base.store, "objects"), GIT_ALTERNATE_OBJECT_DIRECTORIES: base.objects },
      windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, timeout: 60_000,
    }, (error, stdout) => (error ? fail(error) : done(stdout)));
    child.stdin?.end(input);
  });
}

/**
 * A regular file, read without waiting and without reading more than `max` bytes: only a regular file (not a link, a pipe or a
 * device) is opened, non-blocking, and the read stops one byte past the limit. "missing" when it does not exist; null otherwise.
 */
function readRegularFile(path: string, max: number, check?: (opened: BigIntStats, handle: number) => boolean):
  { bytes: Buffer; mode: number } | "missing" | null {
  const missing = (error: unknown) => ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");
  try { if (!lstatSync(path).isFile()) return null; } catch (error) { return missing(error) ? "missing" : null; }
  let handle: number;
  try { handle = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); }
  catch (error) { return missing(error) ? "missing" : null; }
  try {
    const opened = fstatSync(handle, { bigint: true });
    if (!opened.isFile() || opened.size > BigInt(max) || (check && !check(opened, handle))) return null;
    const buffer = Buffer.alloc(max + 1);
    let length = 0;
    for (let read = -1; read !== 0 && length < buffer.length;) { read = readSync(handle, buffer, length, buffer.length - length, null); length += read; }
    if (length > max) return null;
    return { bytes: Buffer.from(buffer.subarray(0, length)), mode: Number(opened.mode) };
  } catch {
    return null;
  } finally {
    closeSync(handle);
  }
}

/**
 * A regular file inside the project, read through the one handle whose real location was checked: the handle's file must be the
 * same file (device and inode) as the project file its real path names, before and after the read, so a link swapped into the path
 * after the check cannot redirect the bytes outside the project. "missing" when it does not exist; null when it cannot be used.
 */
function readProjectFile(absolute: string, realRoot: string): { bytes: Buffer; executable: boolean } | "missing" | null {
  let checked: { real: string; same: (path: string) => boolean } | undefined;
  const file = readRegularFile(absolute, MAX_SNAPSHOT_FILE_BYTES, (opened) => {
    if (opened.nlink > 1n) return false;
    const same = (path: string) => { const info = lstatSync(path, { bigint: true }); return info.isFile() && info.nlink === 1n && info.ino === opened.ino && info.dev === opened.dev; };
    const real = realpathSync.native(absolute);
    if (!inProjectFolder(realRoot, real) || !same(real)) return false;
    checked = { real, same };
    return true;
  });
  if (!file || file === "missing") return file;
  // After the read: the same path still resolves to the same single-linked file inside the project.
  try { if (!checked || realpathSync.native(absolute) !== checked.real || !checked.same(checked.real)) return null; } catch { return null; }
  return { bytes: file.bytes, executable: (file.mode & 0o111) !== 0 };
}

/**
 * The working tree as a Git tree object, without touching the real index, the repository's objects or any file: HEAD's tree with
 * every changed, deleted and untracked (not ignored) file of the working tree written over it. Contents are stored the way git add
 * would (the repository's line-ending and text attributes apply), which is why a repository with a configured filter driver (a
 * program) is not snapshotted. A symbolic link, a file that is not a regular file, or a tree too large to copy gives null.
 */
async function snapshotTree(base: { executable: string; root: string; store: string; objects: string }, head: string): Promise<string | null> {
  const { executable, root } = base;
  const filters = await exec(executable, [...gitOptions, "-C", root, "config", "--get-regexp", "^filter\\..+\\.(clean|process|smudge)$"], {
    env: gitEnv(), windowsHide: true, encoding: "utf8", timeout: 20_000 }).then(() => true, (error: { code?: number }) => error.code !== 1);
  if (filters) return null;
  const status = (await git(executable, root, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignore-submodules=none"]))
    .split("\0").filter(Boolean);
  const changed = [...new Set(status.map((row) => row.slice(3)))];
  if (changed.length > MAX_SNAPSHOT_PATHS) return null;
  // Attributes are read from HEAD (below), so a changed .gitattributes would store blobs other than the ones git add makes.
  if (changed.some((path) => path === ".gitattributes" || path.endsWith("/.gitattributes"))) return null;
  const present: Array<{ path: string; executable: boolean; bytes: Buffer }> = [];
  const removed: string[] = [];
  const realRoot = realpathSync.native(root);
  for (const path of changed) {
    if (path.includes("\uFFFD") || /[\u0000-\u001f]/.test(path)) return null;
    const absolute = join(root, path);
    if (!inProjectFolder(root, absolute)) return null;
    const file = readProjectFile(absolute, realRoot);
    if (file === "missing") { removed.push(path); continue; }
    if (!file) return null;
    present.push({ path, ...file });
  }
  // Git gets the bytes Desktop read, not the path: it applies the path's attributes (line endings) without opening the file again,
  // in a Git directory where no filter program is defined. Attributes come from HEAD's .gitattributes files and a bounded copy of
  // info/attributes, never the working tree (a pipe there would block Git). A path with a filter attribute (Git LFS, for one, whose
  // program lives in the global configuration) is stored differently from its bytes, so such a tree is not snapshotted.
  const dir = present.length ? await blobGitDir(base) : null;
  if (present.length) {
    if (!dir) return null;
    const attributes = (await blobGit(base, dir, head, ["check-attr", "--source", head, "-z", "filter", "--stdin"],
      present.map(({ path }) => path).join("\0") + "\0")).split("\0");
    for (let i = 2; i < attributes.length; i += 3) if (attributes[i] !== "unspecified" && attributes[i] !== "unset") return null;
  }
  const blobs: string[] = [];
  for (let i = 0; i < present.length; i += 8) {
    blobs.push(...await Promise.all(present.slice(i, i + 8).map(async ({ path, bytes }) =>
      (await blobGit(base, dir!, head, ["hash-object", "-w", "--stdin", "--path=" + path], bytes)).trim())));
  }
  if (blobs.length !== present.length || blobs.some((id) => !/^[0-9a-f]{40,64}$/.test(id))) return null;
  const index = join(base.store, "index-" + process.hrtime.bigint().toString(36));
  try {
    await storeGit(base, ["read-tree", head], { index });
    const modes = new Map((await storeGit(base, ["ls-files", "-s", "-z"], { index })).split("\0").filter(Boolean)
      .map((row) => [row.slice(row.indexOf("\t") + 1), row.slice(0, 6)] as const));
    // Windows has no executable bit: there the mode Git already records is kept.
    const mode = (path: string, executable: boolean) => (process.platform === "win32" ? modes.get(path) === "100755" : executable) ? "100755" : "100644";
    // The repository's own object id length (40 for SHA-1, 64 for SHA-256), also when only deletions were written.
    const zero = "0".repeat(head.length);
    const lines = [
      ...present.map(({ path, executable }, i) => mode(path, executable) + " " + blobs[i] + "\t" + path),
      ...removed.map((path) => "0 " + zero + "\t" + path),
    ];
    if (lines.length) await storeGit(base, ["update-index", "-z", "--index-info"], { index, input: lines.join("\0") + "\0" });
    const tree = (await storeGit(base, ["write-tree"], { index })).trim();
    return /^[0-9a-f]{40,64}$/.test(tree) ? tree : null;
  } finally {
    rmSync(index, { force: true });
  }
}

/**
 * Where a task's own changes start: the working tree as it is before the task, local edits of other work included, so that what
 * the review sends is only what changed during the task. The snapshot's objects live in a private folder, not in the repository.
 */
export async function captureTaskReviewBase(project: ProjectRoot, privateRoot: string): Promise<TaskReviewGit | "workspace" | "dirty"> {
  let store: string | undefined;
  try {
    const repo = await safeTaskReviewGit(project);
    if (!repo) return "workspace";
    const objects = resolve(repo.root, (await git(repo.executable, repo.root, ["rev-parse", "--git-path", "objects"])).trim());
    // The app's own data folder, which no CLI sandbox may write: a hook or a linked object folder planted in the store would otherwise
    // run, or write, outside the sandbox when the runner calls Git on it.
    mkdirSync(join(privateRoot, "review-snapshots"), { recursive: true });
    store = mkdtempSync(join(privateRoot, "review-snapshots", "task-"));
    stores.add(store);
    mkdirSync(join(store, "objects"));
    const base = { ...repo, store, objects };
    const tree = await snapshotTree(base, repo.head);
    if (tree) return { ...base, tree };
    disposeTaskReviewBase(base);
    return "dirty";
  } catch {
    if (store) disposeTaskReviewBase({ store });
    return "workspace";
  }
}

/** The tree of `start` with the snapshot's own changes (from its head to its tree) written over it, in a private index. */
async function overlayTree(base: TaskReviewGit, start: string): Promise<string | null> {
  const fields = (await storeGit(base, ["diff-tree", "-r", "-z", "--no-renames", "--no-commit-id", base.head, base.tree])).split("\0");
  const lines: string[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const meta = /^:(\d{6}) (\d{6}) ([0-9a-f]{40,64}) ([0-9a-f]{40,64}) ([ADMT])$/.exec(fields[i]!);
    const path = fields[i + 1]!;
    if (!meta || !path) return null;
    lines.push(meta[5] === "D" ? "0 " + "0".repeat(meta[4]!.length) + "\t" + path : meta[2] + " " + meta[4] + "\t" + path);
  }
  const index = join(base.store, "index-" + process.hrtime.bigint().toString(36));
  try {
    await storeGit(base, ["read-tree", start], { index });
    if (lines.length) await storeGit(base, ["update-index", "-z", "--index-info"], { index, input: lines.join("\0") + "\0" });
    const tree = (await storeGit(base, ["write-tree"], { index })).trim();
    return /^[0-9a-f]{40,64}$/.test(tree) ? tree : null;
  } finally {
    rmSync(index, { force: true });
  }
}

/** Removes a task's snapshot folder once its review is read. */
export function disposeTaskReviewBase(base: { store: string } | string | undefined) {
  if (!base || typeof base === "string") return;
  // A file Windows still holds open (an antivirus scan, a Git process ending) can refuse the removal: the folder then stays listed
  // and the exit handler tries again. This never throws.
  try { rmSync(base.store, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); stores.delete(base.store); } catch { /* retried at exit */ }
}

/**
 * After Desktop rebuilt the branch on a freshly fetched base (the agent "branch" action), HEAD no longer descends from where the task
 * started, and the task's own changes are the replayed commits. The snapshot restarts from the commit they were replayed onto, with
 * the uncommitted changes of other work as they were when the task started (not the folder now, which also holds the task's own
 * uncommitted edits) on top, so the review still sends every change of the task and only those. When that cannot be built the task is
 * not reviewed ("workspace"): the old starting point would also send the new base's own commits.
 */
export async function reanchorTaskReviewBase<T>(base: T, branched: { sha: string; replayed: number }): Promise<T | "workspace"> {
  if (!base || typeof base !== "object" || !("store" in base)) return base;
  const current = base as unknown as TaskReviewGit;
  let tree: string | null = null;
  let start = "";
  try {
    start = (await git(current.executable, current.root, ["rev-parse", "--verify", "--quiet", branched.sha + "~" + branched.replayed + "^{commit}"])).trim();
    if (/^[0-9a-f]{40,64}$/.test(start)) tree = await overlayTree(current, start);
  } catch { tree = null; }
  if (tree) return { ...current, head: start, tree } as T;
  disposeTaskReviewBase(current);
  return "workspace";
}

/**
 * What changed between the task's starting snapshot and the working tree now, committed or not, without changing the real Git index.
 * Only while HEAD still descends from where the task started: after a checkout elsewhere the difference would carry other work.
 */
export async function readTaskReviewPatch(project: ProjectRoot, base: TaskReviewGit, { committed = false }: { committed?: boolean } = {}):
  Promise<{ diff: string; head: string } | { reason: "diff" | "secret" | "empty" }> {
  try {
    const current = await safeTaskReviewGit(project);
    if (!current || !same(current.root, base.root) || !same(current.executable, base.executable)) return { reason: "diff" };
    await git(base.executable, base.root, ["merge-base", "--is-ancestor", base.head, current.head]);
    // committed: what a push would send, the commits since the task started (its starting commit to HEAD), and nothing uncommitted.
    let from = committed ? base.head : base.tree;
    let tree = committed ? current.head : await snapshotTree(base, current.head);
    if (!tree) return { reason: "diff" };
    // Nothing left uncommitted: the task's changes are its commits, read the way the review before its pull request read them (edits
    // made before the task that the task committed included), so the run's end does not count the same push as a different change.
    if (!committed && tree === (await storeGit(base, ["rev-parse", current.head + "^{tree}"])).trim()) {
      from = base.head;
      tree = current.head;
    }
    const paths = (await storeGit(base, ["diff", ...taskDiffOptions, "--name-only", "-z", from, tree, "--"])).split("\0").filter(Boolean);
    if (!paths.length) return { reason: "empty" };
    if (paths.length > MAX_REVIEW_FILES) return { reason: "diff" };
    if (paths.some(isSecretPath)) return { reason: "secret" };
    if (paths.some((path) => path.includes("\uFFFD") || /[\u0000-\u001f]/.test(path))) return { reason: "diff" };
    const diff = await storeGit(base, ["diff", ...taskDiffOptions, "--src-prefix=a/", "--dst-prefix=b/", "-U3", from, tree, "--"],
      { maxBuffer: MAX_REVIEW_DIFF_CHARACTERS + 1 });
    if (!diff || diff.length > MAX_REVIEW_DIFF_CHARACTERS || diff.includes("\uFFFD") ||
        /^(?:Binary files .* differ|Submodule |[+-]Subproject commit )/m.test(diff) ||
        /^(?:new file mode|deleted file mode|old mode|new mode) (?:120000|160000)$/m.test(diff)) return { reason: "diff" };
    return { diff, head: current.head };
  } catch {
    return { reason: "diff" };
  }
}
