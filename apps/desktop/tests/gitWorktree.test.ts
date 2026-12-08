import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { abortWorktreeMerge, createManagedWorktree, discardUnstartedWorktree, readGitProject, readManagedWorktree, startWorktreeMerge, worktreeBranch, worktreeRoot } from "../src/host/git-worktree";
import { assertProjectRoot, bindProjectRoot } from "../src/host/project-root";

const git = (root: string, ...args: string[]) => execFileSync("git",
  ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
  { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
const gitAvailable = (() => {
  try { return git(tmpdir(), "--version").startsWith("git version"); } catch { return false; }
})();

test("managed Agent worktrees use the selected commit and validate the original checkout on restore", { skip: !gitAvailable }, async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "tomverse-git-worktree-")));
  t.after(() => {
    assert.equal(dirname(temp), realpathSync(tmpdir()));
    rmSync(temp, { recursive: true, force: true });
  });
  const root = join(temp, "repo");
  const nested = join(root, "application");
  const home = join(temp, "managed");
  mkdirSync(nested, { recursive: true });
  git(root, "init", "-b", "main");
  assert.equal(await readGitProject(bindProjectRoot(nested)), "unavailable");
  writeFileSync(join(nested, "tracked.txt"), "main");
  git(root, "add", ".");
  git(root, "commit", "-m", "baseline");
  git(root, "switch", "-c", "candidate");
  writeFileSync(join(nested, "tracked.txt"), "candidate");
  git(root, "commit", "-am", "candidate");
  git(root, "switch", "main");
  writeFileSync(join(nested, "tracked.txt"), "dirty original");
  const hooks = join(temp, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "post-checkout"), "#!/bin/sh\nexit 9\n", { mode: 0o700 });
  git(root, "config", "core.hooksPath", hooks);
  git(root, "config", "extensions.worktreeConfig", "true");
  appendFileSync(join(root, ".git", "config"), Array.from({ length: 5000 }, (_, i) =>
    `\n[branch "fixture-with-long-tracking-configuration-${i}"]\n\tremote = origin\n`).join(""));
  const source = bindProjectRoot(nested);
  const repo = await readGitProject(source);
  assert.ok(repo && repo !== "unavailable");
  const base = repo.bases.find(item => item.ref === "refs/heads/candidate");
  assert.ok(base);
  const missingId = randomUUID();
  await assert.rejects(createManagedWorktree(source, repo, home, missingId, base, {
    references: [{ path: "uncommitted.txt", kind: "file" }],
  }), /not|unavailable/);
  assert.equal(existsSync(join(home, missingId)), false);
  assert.equal(git(root, "branch", "--list", worktreeBranch(missingId)), "");

  const cancelledId = randomUUID();
  await assert.rejects(createManagedWorktree(source, repo, home, cancelledId, base, {
    checkReady: () => { throw new Error("cancelled handoff"); },
  }), /cancelled handoff/);
  assert.equal(existsSync(join(home, cancelledId)), false);
  assert.equal(git(root, "branch", "--list", worktreeBranch(cancelledId)), "");

  // What Git does not carry (the composer's attachment copies) is put in before the worktree is recorded; a failed copy
  // is taken out again, so the unchanged checkout and its branch are discarded.
  const carriedId = randomUUID();
  await assert.rejects(createManagedWorktree(source, repo, home, carriedId, base, {
    prepare: async (project) => {
      mkdirSync(join(project.path, ".tomverse-attachments"));
      writeFileSync(join(project.path, ".tomverse-attachments", "half-copied.png"), "partial");
      throw new Error("copy failed");
    },
    unprepare: async (project) => rmSync(join(project.path, ".tomverse-attachments"), { recursive: true, force: true }),
  }), /copy failed/);
  assert.equal(existsSync(join(home, carriedId)), false);
  assert.equal(git(root, "branch", "--list", worktreeBranch(carriedId)), "");

  const changedId = randomUUID();
  await assert.rejects(createManagedWorktree(source, repo, home, changedId, base, {
    checkReady(project) {
      writeFileSync(join(project.path, "outside-edit.txt"), "keep this edit");
      throw new Error("cancelled with changes");
    },
  }), /cancelled with changes/);
  assert.equal(readFileSync(join(home, changedId, "checkout", "application", "outside-edit.txt"), "utf8"), "keep this edit");

  const first = await createManagedWorktree(source, repo, home, randomUUID(), base, {
    references: [{ path: ".", kind: "folder" }, { path: "tracked.txt", kind: "file" }],
  });
  const second = await createManagedWorktree(source, repo, home, randomUUID(), base);
  assert.notEqual(first.info.branch, second.info.branch);
  assert.notEqual(first.info.path, second.info.path);
  assert.equal(git(first.project.path, "rev-parse", "HEAD"), base.commit);
  assert.equal(readFileSync(join(first.project.path, "tracked.txt"), "utf8"), "candidate");
  writeFileSync(join(first.project.path, "tracked.txt"), "edited in first");
  assert.equal(readFileSync(join(second.project.path, "tracked.txt"), "utf8"), "candidate");
  assert.equal(readFileSync(join(source.path, "tracked.txt"), "utf8"), "dirty original");
  assert.equal(git(source.path, "branch", "--show-current"), "main");
  assert.deepEqual(readManagedWorktree(home, first.project.path), first);
  git(first.project.path, "-c", "core.hooksPath=" + join(temp, "no-hooks"), "switch", "--detach");
  assert.throws(() => assertProjectRoot(first.project), /project folder changed/);
  assert.equal(readManagedWorktree(home, first.project.path)?.info.unavailable, true);
  git(root, "branch", "-f", "candidate", "main");
  await assert.rejects(createManagedWorktree(source, repo, home, randomUUID(), base), /starting branch changed/);
  const perTree = join(root, ".git", "config.worktree");
  writeFileSync(perTree, "[core]\n\tsparseCheckout = false\n");
  await assert.rejects(createManagedWorktree(source, repo, home, randomUUID(), repo.bases[0]!), /manually prepared worktree/);
  rmSync(perTree);
  git(root, "config", "filter.external.smudge", "unknown-checkout-program");
  await assert.rejects(createManagedWorktree(source, repo, home, randomUUID(), repo.bases[0]!), /manually prepared worktree/);
});

test("a task that moves on from a folder holding other work gets a worktree at the commit Desktop built on the base", { skip: !gitAvailable }, async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "tomverse-git-moved-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "repo");
  const home = join(temp, "managed");
  mkdirSync(root);
  git(root, "init", "-b", "main");
  writeFileSync(join(root, "tracked.txt"), "base");
  git(root, "add", ".");
  git(root, "commit", "-m", "baseline");
  const baseCommit = git(root, "rev-parse", "HEAD");
  // The task's commit replayed on the base, on no branch (git-actions worktreeHead), and the folder's own uncommitted work.
  writeFileSync(join(temp, "task.txt"), "task");
  const blob = git(root, "hash-object", "-w", join(temp, "task.txt"));
  const tree = execFileSync("git", ["mktree"], { cwd: root, input: `100644 blob ${blob}\ttask.txt\n` + git(root, "ls-tree", "HEAD") + "\n", encoding: "utf8" }).trim();
  const start = git(root, "commit-tree", tree, "-p", baseCommit, "-m", "task");
  writeFileSync(join(root, "tracked.txt"), "other work");
  const source = bindProjectRoot(root);
  const repo = await readGitProject(source);
  assert.ok(repo && repo !== "unavailable");
  const base = { ref: "refs/heads/main", commit: baseCommit };

  const moved = await createManagedWorktree(source, repo, home, randomUUID(), base, { start });
  assert.equal(git(moved.project.path, "rev-parse", "HEAD"), start);
  assert.equal(readFileSync(join(moved.project.path, "task.txt"), "utf8"), "task");
  assert.equal(readFileSync(join(moved.project.path, "tracked.txt"), "utf8"), "base");
  // Its changes are read against the base, and the folder keeps its own work as it was.
  assert.deepEqual(readManagedWorktree(home, moved.project.path)?.info.base, base);
  assert.equal(readFileSync(join(root, "tracked.txt"), "utf8"), "other work");
  assert.equal(git(root, "branch", "--show-current"), "main");

  // A start that is not built on the base is refused, and nothing is left behind.
  const unrelated = git(root, "commit-tree", tree, "-m", "unrelated");
  const refusedId = randomUUID();
  await assert.rejects(createManagedWorktree(source, repo, home, refusedId, base, { start: unrelated }));
  assert.equal(git(root, "branch", "--list", worktreeBranch(refusedId)), "");

  // A pull request's branch whose base does not merge cleanly: the worktree starts on that branch, its changes are read against the base,
  // and the merge is left in progress there with the conflicted files named.
  git(root, "switch", "-q", "-c", "pr", baseCommit);
  writeFileSync(join(root, "tracked.txt"), "pull request");
  writeFileSync(join(root, "한글.txt"), "pull request");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "pull request");
  const prHead = git(root, "rev-parse", "HEAD");
  git(root, "switch", "-q", "main");
  writeFileSync(join(root, "tracked.txt"), "main moved");
  writeFileSync(join(root, "more.txt"), "more");
  writeFileSync(join(root, "한글.txt"), "main");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "main moved");
  const mainHead = git(root, "rev-parse", "HEAD");
  const latest = { ref: "refs/heads/main", commit: mainHead };
  await assert.rejects(createManagedWorktree(source, repo, home, randomUUID(), latest, { start: prHead }));
  await assert.rejects(createManagedWorktree(source, repo, home, randomUUID(), latest, { start: prHead, merging: baseCommit }));
  const merging = await createManagedWorktree(source, repo, home, randomUUID(), latest, { start: prHead, merging: mainHead });
  assert.equal(git(merging.project.path, "rev-parse", "HEAD"), prHead);
  // Desktop's Git reads no global identity, and the repository has none: the merge starts all the same. Paths are named as Git has them.
  assert.throws(() => execFileSync("git", ["config", "user.name"], { cwd: merging.project.path, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }));
  assert.deepEqual(await startWorktreeMerge(repo, merging, mainHead), ["tracked.txt", "한글.txt"]);
  assert.equal(git(merging.project.path, "rev-parse", "MERGE_HEAD"), mainHead);
  assert.equal(readFileSync(join(merging.project.path, "more.txt"), "utf8"), "more");
  assert.deepEqual(readManagedWorktree(home, merging.project.path)?.info.base, latest);
  // A stop while the merge ran: the merge is taken back, and the unchanged worktree goes.
  await abortWorktreeMerge(repo, merging);
  await discardUnstartedWorktree(repo, home, merging, prHead);
  assert.equal(existsSync(merging.project.path), false);
  writeFileSync(join(root, "tracked.txt"), "other work");

  // The run that asked was stopped while the worktree was made: an unchanged one goes again, one with a change stays.
  const stoppedId = randomUUID();
  const stopped = await createManagedWorktree(source, repo, home, stoppedId, base, { start });
  await discardUnstartedWorktree(repo, home, stopped, start);
  assert.equal(existsSync(join(home, stoppedId)), false);
  assert.equal(git(root, "branch", "--list", worktreeBranch(stoppedId)), "");
  writeFileSync(join(moved.project.path, "task.txt"), "edited");
  await discardUnstartedWorktree(repo, home, moved, start);
  assert.equal(readFileSync(join(moved.project.path, "task.txt"), "utf8"), "edited");
  assert.ok(readManagedWorktree(home, moved.project.path));
});

test("a worktree folder that the system redirects (packaged Desktop) is used under its final path", { skip: !gitAvailable }, async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "tomverse-git-redirect-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "repo");
  mkdirSync(root);
  git(root, "init", "-b", "main");
  writeFileSync(join(root, "tracked.txt"), "main");
  git(root, "add", ".");
  git(root, "commit", "-m", "baseline");
  // A packaged app writes a new %APPDATA% folder to its package cache: the folder it names resolves somewhere else.
  const appData = join(temp, "appdata");
  const cache = join(temp, "package-cache");
  mkdirSync(appData);
  mkdirSync(join(cache, "Tomverse Worktrees"), { recursive: true });
  symlinkSync(join(cache, "Tomverse Worktrees"), join(appData, "Tomverse Worktrees"), process.platform === "win32" ? "junction" : "dir");
  const source = bindProjectRoot(root);
  const repo = await readGitProject(source);
  assert.ok(repo && repo !== "unavailable");
  await assert.rejects(createManagedWorktree(source, repo, join(appData, "Tomverse Worktrees", "cli-named"), randomUUID(), repo.bases[0]!),
    /worktree directory changed/);
  const home = join(worktreeRoot(appData), "cli-final");
  assert.equal(home, join(realpathSync.native(join(cache, "Tomverse Worktrees")), "cli-final"));
  const created = await createManagedWorktree(source, repo, home, randomUUID(), repo.bases[0]!);
  assertProjectRoot(created.project);
  assert.equal(readManagedWorktree(home, created.info.path)?.info.branch, created.info.branch);
  assert.equal(readFileSync(join(created.project.path, "tracked.txt"), "utf8"), "main");
  // A first run creates the folder itself, under the final path.
  const fresh = join(temp, "fresh");
  mkdirSync(fresh);
  assert.equal(worktreeRoot(fresh), join(realpathSync.native(fresh), "Tomverse Worktrees"));
  assert.ok(existsSync(join(fresh, "Tomverse Worktrees")));
});
