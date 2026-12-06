import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bindProjectRoot } from "../src/host/project-root";
import { captureTaskReviewBase, disposeTaskReviewBase, readScopeDiff, readTaskReviewPatch, reanchorTaskReviewBase } from "../src/host/review-git";
import { planHunkRevert } from "../src/host/review-diff";

const git = (root: string, ...args: string[]) => execFileSync("git",
  ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
  { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
const gitAvailable = (() => {
  try { return git(tmpdir(), "--version").startsWith("git version"); } catch { return false; }
})();
const rows = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
/** Removes a test's folder. Windows can hold a folder git just used for a moment; a folder left in the temp directory is not a failed test. */
const discard = (folder: string) => {
  try { rmSync(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch { /* left for the OS to clean */ }
};

const privateDir = realpathSync(mkdtempSync(join(tmpdir(), "tomverse-review-private-")));
process.once("exit", () => rmSync(privateDir, { recursive: true, force: true }));

function makeRepo(t: test.TestContext) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "tomverse-review-git-")));
  t.after(() => discard(temp));
  const root = join(temp, "repo");
  mkdirSync(join(root, "src"), { recursive: true });
  git(root, "init", "-b", "main");
  git(root, "config", "core.autocrlf", "false");
  writeFileSync(join(root, "src", "a.ts"), rows(30));
  writeFileSync(join(root, "src", "gone.ts"), rows(3));
  writeFileSync(join(root, "README.md"), "readme\n");
  writeFileSync(join(root, ".env"), "TOKEN=one\n");
  writeFileSync(join(root, "blob.bin"), Buffer.from([1, 2, 0, 3]));
  git(root, "add", ".");
  git(root, "commit", "-m", "baseline");
  return { temp, root };
}

test("the uncommitted scope shows edits, deletions and new files, and keeps credentials and binaries out", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  writeFileSync(join(root, "src", "a.ts"), rows(30).replace("line 5\n", "line five\n").replace("line 25\n", ""));
  rmSync(join(root, "src", "gone.ts"));
  writeFileSync(join(root, "src", "fresh.ts"), "export const fresh = 1;\n");
  writeFileSync(join(root, ".env"), "TOKEN=two\n");
  writeFileSync(join(root, ".env.local"), "TOKEN=untracked\n");
  writeFileSync(join(root, "blob.bin"), Buffer.from([9, 2, 0, 3]));
  const result = await readScopeDiff(bindProjectRoot(root), "uncommitted");
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  const byPath = new Map(result.diff.files.map((file) => [file.path, file]));
  assert.deepEqual([...byPath.keys()], [".env", ".env.local", "blob.bin", "src/a.ts", "src/fresh.ts", "src/gone.ts"]);
  assert.deepEqual([byPath.get(".env")!.omitted, byPath.get(".env.local")!.omitted, byPath.get("blob.bin")!.omitted], ["secret", "secret", "binary"]);
  assert.equal(byPath.get(".env")!.hunks.length, 0);
  const edited = byPath.get("src/a.ts")!;
  assert.equal(edited.hunks.length, 2);
  assert.deepEqual([edited.added, edited.removed], [1, 2]);
  assert.equal(byPath.get("src/fresh.ts")!.status, "added");
  assert.equal(byPath.get("src/gone.ts")!.status, "deleted");
  // A hunk as git printed it puts the working file back to what was committed.
  let current = readFileSync(join(root, "src", "a.ts"));
  for (const hunk of [...edited.hunks].reverse()) {
    const plan = planHunkRevert(current, { status: "modified", hunk });
    assert.ok(plan.ok && plan.text !== null);
    current = Buffer.from(plan.text!);
  }
  assert.equal(current.toString(), rows(30));
  assert.equal(result.diff.base, undefined);
});

test("the branch scope compares with where the branch left its base, committed and uncommitted work together", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  git(root, "switch", "-c", "feature");
  writeFileSync(join(root, "README.md"), "readme\ncommitted on the branch\n");
  git(root, "commit", "-am", "branch work");
  // The base moves on afterwards; the comparison is with the point the branch left it.
  git(root, "switch", "main");
  writeFileSync(join(root, "elsewhere.txt"), "main moved\n");
  git(root, "add", ".");
  git(root, "commit", "-m", "main moved");
  git(root, "switch", "feature");
  writeFileSync(join(root, "src", "a.ts"), rows(30).replace("line 2\n", "line two\n"));
  const project = bindProjectRoot(root);
  const result = await readScopeDiff(project, "branch");
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.deepEqual(result.diff.files.map((file) => file.path), ["README.md", "src/a.ts"]);
  assert.deepEqual(result.diff.base, { ref: "refs/heads/main", label: "main" });
  assert.ok(result.diff.bases?.some((base) => base.label === "feature"));
  // Another branch may be chosen, but only one the repository really has.
  const chosen = await readScopeDiff(project, "branch", { base: "refs/heads/feature" });
  assert.equal(chosen.status === "ok" && chosen.diff.files.map((file) => file.path).join(), "src/a.ts");
  assert.deepEqual(await readScopeDiff(project, "branch", { base: "refs/heads/nope" }), { status: "unavailable", reason: "no-base" });
  // A worktree starts from a commit: that is the base when nothing else is chosen.
  const start = git(root, "rev-parse", "main~1");
  const fromCommit = await readScopeDiff(project, "branch", { worktreeBase: { ref: "refs/heads/main", commit: start } });
  assert.equal(fromCommit.status === "ok" && fromCommit.diff.files.map((file) => file.path).join(), "README.md,src/a.ts");
});

test("a project folder inside the repository sees only its own files, with paths relative to it", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  writeFileSync(join(root, "src", "a.ts"), rows(30).replace("line 9\n", "line nine\n"));
  writeFileSync(join(root, "README.md"), "changed\n");
  writeFileSync(join(root, "src", "new file.ts"), "x\n");
  const result = await readScopeDiff(bindProjectRoot(join(root, "src")), "uncommitted");
  assert.equal(result.status === "ok" && result.diff.files.map((file) => file.path).join(), "a.ts,new file.ts");
});

test("folders that are not repositories, and repositories with nothing committed, are reported and not guessed at", { skip: !gitAvailable }, async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "tomverse-review-plain-")));
  t.after(() => discard(temp));
  assert.deepEqual(await readScopeDiff(bindProjectRoot(temp), "uncommitted"), { status: "unavailable", reason: "not-git" });
  git(temp, "init", "-b", "main");
  assert.deepEqual(await readScopeDiff(bindProjectRoot(temp), "uncommitted"), { status: "unavailable", reason: "git-unavailable" });
});

test("a diff driver configured in the repository is never run", { skip: !gitAvailable }, async (t) => {
  const { temp, root } = makeRepo(t);
  const marker = join(temp, "ran.txt");
  const program = join(temp, "driver.mjs");
  writeFileSync(program, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ran");`);
  git(root, "config", "diff.external", `node ${program.replaceAll("\\", "/")}`);
  git(root, "config", "diff.driver.textconv", `node ${program.replaceAll("\\", "/")}`);
  writeFileSync(join(root, ".gitattributes"), "*.ts diff=driver\n");
  writeFileSync(join(root, "src", "a.ts"), rows(30).replace("line 3\n", "line three\n"));
  const result = await readScopeDiff(bindProjectRoot(root), "uncommitted");
  assert.equal(result.status, "ok");
  assert.throws(() => readFileSync(marker), /ENOENT/);
});

test("automatic review of a task that starts on a dirty tree sends only what changed during the task", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  writeFileSync(join(root, "README.md"), "other work in progress\n");
  writeFileSync(join(root, "draft.ts"), "export const draft = 1;\n");
  const state = git(root, "status", "--porcelain");
  const index = readFileSync(join(root, ".git", "index"));
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  // A task that changed nothing (only Git or questions) has nothing to review.
  assert.deepEqual(await readTaskReviewPatch(project, base), { reason: "empty" });
  writeFileSync(join(root, "src", "task.ts"), "export const task = 1;\n");
  writeFileSync(join(root, "draft.ts"), "export const draft = 2;\n");
  const result = await readTaskReviewPatch(project, base);
  assert.ok("diff" in result);
  assert.match(result.diff, /\+export const task = 1;/);
  assert.match(result.diff, /-export const draft = 1;\n\+export const draft = 2;/);
  assert.doesNotMatch(result.diff, /other work in progress/);
  assert.deepEqual(readFileSync(join(root, ".git", "index")), index);
  assert.match(git(root, "status", "--porcelain"), /draft\.ts/);
  assert.equal(state.includes("src/task.ts"), false);
});

test("automatic review snapshots never touch the repository's objects, run no hook, follow line-ending attributes and keep mode changes", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  // CRLF in the working tree, LF in Git: a one-line edit stays a one-line change.
  writeFileSync(join(root, ".gitattributes"), "*.txt text eol=crlf\n");
  writeFileSync(join(root, "notes.txt"), "one\r\ntwo\r\nthree\r\n");
  git(root, "add", ".gitattributes", "notes.txt");
  git(root, "commit", "-m", "crlf notes");
  writeFileSync(join(root, "notes.txt"), "one\r\nTWO\r\nthree\r\n");
  const marker = join(root, "..", "hook-ran");
  const hooks = join(root, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, "post-index-change"), "#!/bin/sh\necho ran > " + JSON.stringify(marker.replaceAll("\\", "/")) + "\n", { mode: 0o755 });
  const objects = () => git(root, "count-objects", "-v");
  const before = objects();
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  // The store lives in the app's protected folder, not in the temp folder a CLI sandbox may write.
  assert.ok(base.store.startsWith(join(privateDir, "review-snapshots")));
  writeFileSync(join(root, "notes.txt"), "one\r\nTWO\r\nthree\r\nfour\r\n");
  writeFileSync(join(root, ".env.local"), "TOKEN=never-stored\n");
  const result = await readTaskReviewPatch(project, base);
  assert.deepEqual(result, { reason: "secret" });
  rmSync(join(root, ".env.local"));
  const patch = await readTaskReviewPatch(project, base);
  assert.ok("diff" in patch);
  assert.match(patch.diff, /^\+four$/m);
  assert.doesNotMatch(patch.diff, /^[-+](?:one|TWO|three)/m);
  assert.equal(objects(), before);
  assert.throws(() => readFileSync(marker), /ENOENT/);
  disposeTaskReviewBase(base);
  if (process.platform !== "win32") {
    const again = await captureTaskReviewBase(project, privateDir);
    assert.ok(typeof again === "object");
    chmodSync(join(root, "README.md"), 0o755);
    const mode = await readTaskReviewPatch(project, again);
    assert.ok("diff" in mode);
    assert.match(mode.diff, /new mode 100755/);
    disposeTaskReviewBase(again);
  }
});

test("automatic review sends nothing once HEAD leaves the line the task started on, and a filter driver stops the snapshot", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  git(root, "checkout", "-q", "--orphan", "elsewhere");
  git(root, "commit", "-q", "-m", "unrelated");
  assert.deepEqual(await readTaskReviewPatch(project, base), { reason: "diff" });
  disposeTaskReviewBase(base);
  git(root, "config", "filter.custom.clean", "cat");
  assert.notEqual(typeof await captureTaskReviewBase(project, privateDir), "object");
});

test("after Desktop rebuilds the branch on a newer base, the review restarts from that base and sends only the replayed commits", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  const start = git(root, "rev-parse", "HEAD");
  // The base moved on elsewhere; the task started on the older commit, with other work uncommitted in the folder.
  git(root, "switch", "-q", "-c", "upstream");
  writeFileSync(join(root, "src", "gone.ts"), "newer base\n");
  git(root, "commit", "-q", "-am", "base moves on");
  const newer = git(root, "rev-parse", "HEAD");
  git(root, "switch", "-q", "main");
  writeFileSync(join(root, "README.md"), "other work in progress\n");
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  writeFileSync(join(root, "src", "task.ts"), "export const task = 1;\n");
  git(root, "add", "src/task.ts");
  git(root, "commit", "-q", "-m", "task");
  const task = git(root, "rev-parse", "HEAD");
  // The agent's own edit, not committed yet, travels with the switch like the other work does.
  writeFileSync(join(root, "src", "draft.ts"), "export const draft = 2;\n");
  // What the branch action does: the task commit replayed on the newer base, checked out with the other work carried along.
  git(root, "switch", "-q", "-c", "rebuilt", newer);
  git(root, "cherry-pick", task);
  const sha = git(root, "rev-parse", "HEAD");
  const moved = await reanchorTaskReviewBase(base, { sha, replayed: 1 });
  assert.ok(typeof moved === "object");
  assert.notEqual(moved.head, start);
  const patch = await readTaskReviewPatch(project, moved);
  assert.ok("diff" in patch);
  assert.match(patch.diff, /^\+export const task = 1;$/m);
  assert.match(patch.diff, /^\+export const draft = 2;$/m);
  assert.doesNotMatch(patch.diff, /newer base|other work in progress/);
  disposeTaskReviewBase(moved);
  disposeTaskReviewBase(moved);
});

test("a tracked file reached through a linked directory outside the project is never snapshotted, and a rebuild that cannot be re-anchored is not reviewed", { skip: !gitAvailable }, async (t) => {
  const { temp, root } = makeRepo(t);
  const project = bindProjectRoot(root);
  // A force-added file in an ignored folder; the folder is then replaced by a link to a folder outside the project.
  writeFileSync(join(root, ".gitignore"), "linked\n");
  mkdirSync(join(root, "linked"));
  writeFileSync(join(root, "linked", "a.txt"), "inside\n");
  git(root, "add", ".gitignore");
  git(root, "add", "-f", "linked/a.txt");
  git(root, "commit", "-q", "-m", "ignored folder");
  const outside = join(temp, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "a.txt"), "outside bytes\n");
  rmSync(join(root, "linked"), { recursive: true, force: true });
  symlinkSync(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
  assert.equal(await captureTaskReviewBase(project, privateDir), "dirty");
  rmSync(join(root, "linked"), { recursive: true, force: true });
  git(root, "checkout", "--", "linked/a.txt");
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  assert.equal(await reanchorTaskReviewBase(base, { sha: "0".repeat(40), replayed: 1 }), "workspace");
});

test("the review before a pull request reads the commits a push sends, and a filter attribute stops the snapshot", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  writeFileSync(join(root, "README.md"), "edited before the task\n");
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  writeFileSync(join(root, "src", "task.ts"), "export const task = 1;\n");
  git(root, "add", "src/task.ts", "README.md");
  git(root, "commit", "-q", "-m", "task");
  writeFileSync(join(root, "src", "task.ts"), "export const task = 2; // not committed\n");
  const patch = await readTaskReviewPatch(project, base, { committed: true });
  assert.ok("diff" in patch);
  assert.match(patch.diff, /^\+export const task = 1;$/m);
  assert.match(patch.diff, /^\+edited before the task$/m);
  assert.doesNotMatch(patch.diff, /not committed/);
  disposeTaskReviewBase(base);
  git(root, "checkout", "--", "src/task.ts");
  writeFileSync(join(root, ".gitattributes"), "*.bin filter=lfs\n");
  git(root, "add", ".gitattributes");
  git(root, "commit", "-q", "-m", "lfs attributes");
  writeFileSync(join(root, "blob.bin"), "large file content\n");
  assert.equal(await captureTaskReviewBase(project, privateDir), "dirty");
});

test("a deletion-only change is snapshotted, and an info/attributes that is not a regular file stops the snapshot", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  rmSync(join(root, "src", "gone.ts"));
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  disposeTaskReviewBase(base);
  writeFileSync(join(root, "src", "a.ts"), "changed\n");
  mkdirSync(join(root, ".git", "info", "attributes"), { recursive: true });
  assert.equal(await captureTaskReviewBase(project, privateDir), "dirty");
});

test("a named pipe in the folder is refused at once instead of blocking the snapshot", { skip: !gitAvailable || process.platform === "win32" }, async (t) => {
  const { root } = makeRepo(t);
  execFileSync("mkfifo", [join(root, "pipe")]);
  assert.equal(await captureTaskReviewBase(bindProjectRoot(root), privateDir), "dirty");
});

test("automatic review captures only changes since the clean starting commit, including new files and edits committed during the task", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  writeFileSync(join(root, "fresh.ts"), "export const fresh = 1;\n");
  writeFileSync(join(root, "README.md"), "updated readme\n");
  git(root, "add", "README.md");
  git(root, "commit", "-m", "task edit");
  const state = git(root, "status", "--porcelain");
  const index = readFileSync(join(root, ".git", "index"));
  const result = await readTaskReviewPatch(project, base);
  assert.ok("diff" in result);
  assert.match(result.diff, /\+updated readme/);
  assert.match(result.diff, /fresh\.ts/);
  assert.doesNotMatch(result.diff, /TOKEN=one|blob\.bin/);
  assert.deepEqual(readFileSync(join(root, ".git", "index")), index);
  assert.equal(git(root, "status", "--porcelain"), state);

  writeFileSync(join(root, ".env"), "TOKEN=changed\n");
  assert.deepEqual(await readTaskReviewPatch(project, base), { reason: "secret" });
  git(root, "checkout", "--", ".env");
  writeFileSync(join(root, "blob.bin"), Buffer.from([0, 255, 12]));
  assert.deepEqual(await readTaskReviewPatch(project, base), { reason: "diff" });
});

test("a .gitattributes changed in the working tree stops the snapshot, since attributes are read from HEAD", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  writeFileSync(join(root, ".gitattributes"), "*.ts text eol=crlf\n");
  writeFileSync(join(root, "src", "a.ts"), "changed\n");
  assert.equal(await captureTaskReviewBase(bindProjectRoot(root), privateDir), "dirty");
});

test("once everything is committed the run's end reads the same changes as the review before the pull request", { skip: !gitAvailable }, async (t) => {
  const { root } = makeRepo(t);
  const project = bindProjectRoot(root);
  writeFileSync(join(root, "README.md"), "edited before the task\n");
  const base = await captureTaskReviewBase(project, privateDir);
  assert.ok(typeof base === "object");
  writeFileSync(join(root, "src", "task.ts"), "export const task = 1;\n");
  git(root, "add", "src/task.ts", "README.md");
  git(root, "commit", "-q", "-m", "task");
  const committed = await readTaskReviewPatch(project, base, { committed: true });
  assert.ok("diff" in committed);
  assert.deepEqual(await readTaskReviewPatch(project, base), committed);
  // An edit left uncommitted afterwards is read against the starting snapshot again.
  writeFileSync(join(root, "src", "task.ts"), "export const task = 2;\n");
  const worktree = await readTaskReviewPatch(project, base);
  assert.ok("diff" in worktree);
  assert.doesNotMatch(worktree.diff, /edited before the task/);
  disposeTaskReviewBase(base);
});
