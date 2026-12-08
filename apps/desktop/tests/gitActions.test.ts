import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { agentGitAction, gitBranchName, gitCommand, type AgentGitResult, type GitApprovalView } from "../src/git-actions-contract";
import { agentResult, commitChanges, gitReplays, createBranch, openGitContext, publishBranch, readGitStatus, rebuildBranch, worktreeHead, type GitApprovals, type GitContext } from "../src/host/git-actions";
import { ApprovalLedger } from "../src/host/git-approval-ledger";
import type { GhRunner } from "../src/host/github-cli";
import { describeGitResult, gitPrGuidance, readCliGitProposal } from "../src/host/provider-cli-github";

const scratch = mkdtempSync(join(tmpdir(), "tomverse-git-actions-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

// A throwaway home, so the person's own Git configuration never changes what these tests see.
const home = join(scratch, "home");
mkdirSync(home);
writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = Test User\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n");
const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config") };
const hooksOff = join(scratch, "no-hooks");
let counter = 0;

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...env, GIT_CONFIG_NOSYSTEM: "1" } });
  assert.equal(result.status, 0, args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

function folder(name: string) {
  const path = join(scratch, name + "-" + counter++);
  mkdirSync(path);
  return path;
}

async function repository(options: { remote?: boolean; managed?: boolean; gh?: GhRunner | null; githubRepo?: string } = {}) {
  const work = folder("work");
  git(work, "init", "-q", "-b", "main");
  writeFileSync(join(work, "a.txt"), "a\n");
  writeFileSync(join(work, "b.txt"), "b\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "initial");
  let bare = "";
  if (options.remote !== false) {
    bare = folder("remote");
    git(bare, "init", "-q", "--bare", "-b", "main");
    git(work, "remote", "add", "origin", bare);
    git(work, "push", "-q", "origin", "main");
    git(work, "remote", "set-head", "origin", "main");
  }
  const ctx = await openGitContext(work, { managed: options.managed ?? false, gh: options.gh ?? null, hooksOff, env,
    ...(options.githubRepo ? { githubRepo: () => options.githubRepo! } : {}) });
  assert.ok(ctx);
  return { work, bare, ctx: ctx as GitContext };
}

function approvals(decision: boolean | (() => Promise<void> | void) = true) {
  const ledger = new ApprovalLedger();
  const views: GitApprovalView[] = [];
  const result: GitApprovals & { views: GitApprovalView[] } = {
    ledger, views,
    request: async (view, ticket) => {
      views.push(view);
      if (typeof decision === "function") await decision();
      const approved = typeof decision === "function" ? true : decision;
      if (approved) ledger.grant(ticket);
      return approved;
    },
  };
  return result;
}

const remoteRefs = (bare: string) => git(bare, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/");

test("The status lists changed files and the branch, and a managed worktree cannot start a branch", async () => {
  const { work, ctx } = await repository();
  writeFileSync(join(work, "a.txt"), "changed\n");
  writeFileSync(join(work, "new.txt"), "new\n");
  const status = await readGitStatus(ctx, false);
  assert.equal(status.kind, "ready");
  if (status.kind !== "ready") return;
  assert.equal(status.branch, "main");
  assert.deepEqual(status.files.map((file) => [file.path, file.index + file.worktree]).sort(), [["a.txt", " M"], ["new.txt", "??"]]);
  assert.equal(status.remote, "origin");
  assert.equal(status.defaultBranch, "main");
  assert.equal(status.ahead, 0);
  assert.equal(status.canCreateBranch, true);
  const managed = await repository({ managed: true });
  assert.deepEqual(await createBranch(managed.ctx, "feature"), { status: "error", code: "managed-worktree" });
  assert.equal(git(managed.work, "branch", "--show-current"), "main");
});

test("A branch is created and checked out; a bad or existing name is refused", async () => {
  const { work, ctx } = await repository();
  assert.deepEqual(await createBranch(ctx, "feature/login"), { status: "ok", branch: "feature/login" });
  assert.equal(git(work, "branch", "--show-current"), "feature/login");
  assert.deepEqual(await createBranch(ctx, "feature/login"), { status: "error", code: "branch-exists" });
  assert.deepEqual(await createBranch(ctx, "bad.lock"), { status: "error", code: "invalid-name" });
  assert.equal(git(work, "branch", "--show-current"), "feature/login");
});

test("A commit contains exactly the selected files and runs no repository hook", async () => {
  const { work, ctx } = await repository();
  const marker = join(work, "hook-ran");
  mkdirSync(join(work, ".git", "hooks"), { recursive: true });
  writeFileSync(join(work, ".git", "hooks", "pre-commit"), `#!/bin/sh\necho ran > "${marker.replaceAll("\\", "/")}"\n`, { mode: 0o755 });
  writeFileSync(join(work, "a.txt"), "changed\n");
  writeFileSync(join(work, "b.txt"), "changed too\n");
  const result = await commitChanges(ctx, { message: "Change a", paths: ["a.txt"] }, "user");
  assert.equal(result.status, "ok");
  assert.equal(git(work, "show", "--name-only", "--format=%s", "HEAD").split("\n").join("|"), "Change a||a.txt");
  assert.match(git(work, "status", "--porcelain"), /^M b\.txt$/);
  assert.equal(existsSync(marker), false, "the repository's pre-commit hook must not run");
});

test("A commit refuses unknown paths, files staged elsewhere and an empty selection of changes", async () => {
  const { work, ctx } = await repository();
  writeFileSync(join(work, "a.txt"), "changed\n");
  writeFileSync(join(work, "b.txt"), "changed too\n");
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["nope.txt"] }, "user"), { status: "error", code: "unknown-path" });
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["../outside"] }, "user"), { status: "error", code: "unknown-path" });
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["a.txt", "a.txt"] }, "user"), { status: "error", code: "unknown-path" });
  git(work, "add", "b.txt");
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["a.txt"] }, "user"), { status: "error", code: "staged-elsewhere" });
  assert.equal(git(work, "rev-list", "--count", "HEAD"), "1");
});

test("A repository configuration that runs a program or redirects Git blocks commits and pushes", async () => {
  const { work } = await repository();
  git(work, "config", "core.sshCommand", "echo owned");
  const ctx = await openGitContext(work, { managed: false, gh: null, hooksOff, env });
  assert.equal(ctx?.blocked, true);
  writeFileSync(join(work, "a.txt"), "changed\n");
  assert.deepEqual(await commitChanges(ctx!, { message: "x", paths: ["a.txt"] }, "user"), { status: "error", code: "config-blocked" });
  assert.deepEqual(await publishBranch(ctx!, {}, "user", approvals()), { status: "error", code: "config-blocked" });
  git(work, "config", "--unset", "core.sshCommand");
  git(work, "config", "core.hooksPath", ".husky");
  assert.equal((await openGitContext(work, { managed: false, gh: null, hooksOff, env }))?.blocked, false);
});

test("the worktree config flag without override files permits Git actions, and overrides appearing during approval stop the push", async () => {
  const { work, bare } = await repository();
  git(work, "config", "extensions.worktreeConfig", "true");
  const ctx = await openGitContext(work, { managed: false, gh: null, hooksOff, env });
  assert.equal(ctx?.blocked, false);
  await featureCommit(work, ctx!);
  const ask = approvals(() => writeFileSync(join(work, ".git", "config.worktree"), "[fixture]\n\tvalue = true\n"));
  assert.equal((await publishBranch(ctx!, {}, "agent", ask)).status, "error");
  assert.equal(remoteRefs(bare).includes("feature"), false);
  assert.equal((await openGitContext(work, { managed: false, gh: null, hooksOff, env }))?.blocked, true);
});

async function featureCommit(work: string, ctx: GitContext, file = "feature.txt") {
  if (git(work, "branch", "--show-current") === "main") await createBranch(ctx, "feature");
  writeFileSync(join(work, file), "feature\n");
  const result = await commitChanges(ctx, { message: "Add " + file, paths: [file] }, "user");
  assert.equal(result.status, "ok");
  return result.status === "ok" ? result.sha : "";
}

test("A push shows the remote, the branch and the commits first, then pushes exactly that commit", async () => {
  const { work, bare, ctx } = await repository();
  const sha = await featureCommit(work, ctx);
  const ask = approvals();
  const result = await publishBranch(ctx, {}, "user", ask);
  assert.deepEqual(result, { status: "ok", remote: "origin", branch: "feature", sha });
  assert.equal(ask.views.length, 1);
  const shown = ask.views[0]!;
  assert.equal(shown.kind, "publish");
  assert.equal(shown.origin, "user");
  assert.equal(shown.publish?.remote.name, "origin");
  assert.equal(shown.publish?.localBranch, "feature");
  assert.equal(shown.publish?.remoteBranch, "feature");
  assert.deepEqual(shown.publish?.commits.map((commit) => [commit.sha, commit.subject]), [[sha, "Add feature.txt"]]);
  assert.match(remoteRefs(bare), new RegExp("refs/heads/feature " + sha));
  assert.equal(git(work, "rev-parse", "--abbrev-ref", "feature@{upstream}"), "origin/feature");
});

test("An agent's push without a pull request only updates an open pull request's branch the remote has, after the card, as a fast-forward", async () => {
  let open = false;
  const gh: GhRunner = async (args) => args[0] === "auth" ? { code: 0, stdout: "", stderr: "" }
    : args[0] === "pr" && args[1] === "list" ? { code: 0, stderr: "", stdout: JSON.stringify(open
      ? [{ url: "https://github.com/example/site/pull/7", isCrossRepository: false, headRefName: "feature" }] : []) }
    : { code: 1, stdout: "", stderr: "" };
  const { work, bare, ctx } = await repository({ gh, githubRepo: "example/site" });
  await featureCommit(work, ctx);
  // No such branch on the remote: a new branch goes with its draft pull request, and nothing is pushed.
  assert.deepEqual(await publishBranch(ctx, {}, "agent", approvals(), { update: true }), { status: "error", code: "new-branch-needs-pr" });
  assert.doesNotMatch(remoteRefs(bare), /refs\/heads\/feature/);
  assert.deepEqual(await publishBranch(ctx, { pullRequest: { title: "t", body: "", base: "main", draft: true } }, "agent", approvals(), { update: true }),
    { status: "error", code: "invalid-name" });
  // A branch the remote has, but no open pull request of this repository is on it: still a new branch's case, and nothing is pushed.
  await publishBranch(ctx, {}, "user", approvals());
  const next = await featureCommit(work, ctx, "more.txt");
  assert.deepEqual(await publishBranch(ctx, {}, "agent", approvals(), { update: true }), { status: "error", code: "new-branch-needs-pr" });
  assert.doesNotMatch(remoteRefs(bare), new RegExp("refs/heads/feature " + next));
  // The existing pull request's branch: the agent's update pushes the next commit on it, counted from that branch, even when another
  // remote-tracking branch already holds the commit.
  open = true;
  git(work, "update-ref", "refs/remotes/origin/other", next);
  const ask = approvals();
  assert.deepEqual(await publishBranch(ctx, {}, "agent", ask, { update: true }), { status: "ok", remote: "origin", branch: "feature", sha: next });
  assert.equal(ask.views.length, 1);
  assert.deepEqual(ask.views[0]?.publish?.commits.map((commit) => commit.sha), [next]);
  assert.match(remoteRefs(bare), new RegExp("refs/heads/feature " + next));
  // Deleted after the card was answered and the branch read again: the lease rejects the push, and no branch is made again.
  await featureCommit(work, ctx, "last.txt");
  let removed = false;
  const racing = { ...approvals(), stillAllowed: () => {
    if (!removed) { removed = true; git(bare, "update-ref", "-d", "refs/heads/feature"); }
    return true;
  } };
  assert.deepEqual(await publishBranch(ctx, {}, "agent", racing, { update: true }), { status: "error", code: "push-rejected" });
  assert.equal(removed, true);
  assert.doesNotMatch(remoteRefs(bare), /refs\/heads\/feature/);
  // A remote branch at a commit this one does not contain is never overwritten: nothing is pushed, before any card.
  const unrelated = git(work, "commit-tree", "HEAD^{tree}", "-m", "Someone else's history");
  git(work, "push", "-q", "origin", unrelated + ":refs/heads/feature");
  const never = approvals();
  assert.deepEqual(await publishBranch(ctx, {}, "agent", never, { update: true }), { status: "error", code: "push-rejected" });
  assert.equal(never.views.length, 0);
  assert.match(remoteRefs(bare), new RegExp("refs/heads/feature " + unrelated));
});

test("Nothing is pushed without approval: a denied card, a card that throws and a card nobody answered all leave the remote unchanged", async () => {
  const { work, bare, ctx } = await repository();
  await featureCommit(work, ctx);
  const before = remoteRefs(bare);
  assert.deepEqual(await publishBranch(ctx, {}, "user", approvals(false)), { status: "error", code: "denied" });
  const throwing = approvals();
  throwing.request = async () => { throw new Error("window closed"); };
  assert.deepEqual(await publishBranch(ctx, {}, "user", throwing), { status: "error", code: "denied" });
  // An answer that was never granted by the main process's ledger cannot be redeemed, whatever the requester returns.
  const forged = approvals();
  forged.request = async () => true;
  assert.deepEqual(await publishBranch(ctx, {}, "user", forged), { status: "error", code: "changed" });
  assert.equal(remoteRefs(bare), before);
});

test("A commit added while the card is open makes the approval void and nothing is pushed", async () => {
  const { work, bare, ctx } = await repository();
  await featureCommit(work, ctx);
  const before = remoteRefs(bare);
  const ask = approvals(async () => { writeFileSync(join(work, "late.txt"), "late\n"); git(work, "add", "late.txt"); git(work, "commit", "-q", "-m", "late"); });
  assert.deepEqual(await publishBranch(ctx, {}, "user", ask), { status: "error", code: "changed" });
  assert.equal(remoteRefs(bare), before);
  // A fresh card for the new state works, and shows both commits.
  const again = approvals();
  assert.equal((await publishBranch(ctx, {}, "user", again)).status, "ok");
  assert.equal(again.views[0]?.publish?.commits.length, 2);
});

test("A changed remote address while the card is open also voids the approval", async () => {
  const { work, bare, ctx } = await repository();
  await featureCommit(work, ctx);
  const other = folder("other");
  git(other, "init", "-q", "--bare", "-b", "main");
  const before = remoteRefs(bare);
  const ask = approvals(() => { git(work, "remote", "set-url", "--push", "origin", other); });
  assert.deepEqual(await publishBranch(ctx, {}, "user", ask), { status: "error", code: "changed" });
  assert.equal(remoteRefs(bare), before);
  assert.equal(git(other, "for-each-ref", "refs/heads/"), "");
});

test("The default branch is never pushed to directly", async () => {
  const { work, bare, ctx } = await repository();
  writeFileSync(join(work, "a.txt"), "changed\n");
  assert.equal((await commitChanges(ctx, { message: "On main", paths: ["a.txt"] }, "user")).status, "ok");
  const before = remoteRefs(bare);
  const ask = approvals();
  assert.deepEqual(await publishBranch(ctx, {}, "user", ask), { status: "error", code: "default-branch" });
  await createBranch(ctx, "topic");
  for (const remoteBranch of ["main", "master"]) {
    assert.deepEqual(await publishBranch(ctx, { remoteBranch }, "user", ask), { status: "error", code: "default-branch" });
  }
  assert.equal(ask.views.length, 0, "no card is shown for a push that is refused outright");
  assert.equal(remoteRefs(bare), before);
});

test("A diverged remote branch is rejected and never overwritten: there is no force", async () => {
  const { work, bare, ctx } = await repository();
  const first = await featureCommit(work, ctx);
  assert.equal((await publishBranch(ctx, {}, "user", approvals())).status, "ok");
  git(work, "commit", "-q", "--amend", "-m", "Rewritten history");
  const rewritten = git(work, "rev-parse", "HEAD");
  assert.notEqual(rewritten, first);
  const result = await publishBranch(ctx, {}, "user", approvals());
  assert.deepEqual(result, { status: "error", code: "push-rejected" });
  assert.match(remoteRefs(bare), new RegExp("refs/heads/feature " + first));
});

test("Publishing with nothing new, no remote or a detached head is refused before any card", async () => {
  const { work, ctx } = await repository();
  const ask = approvals();
  await createBranch(ctx, "idle");
  assert.deepEqual(await publishBranch(ctx, {}, "user", ask), { status: "error", code: "nothing-to-publish" });
  assert.deepEqual(await publishBranch(ctx, { remote: "elsewhere" }, "user", ask), { status: "error", code: "no-remote" });
  git(work, "checkout", "-q", "--detach");
  assert.deepEqual(await publishBranch(ctx, {}, "user", ask), { status: "error", code: "detached" });
  const local = await repository({ remote: false });
  assert.deepEqual(await publishBranch(local.ctx, {}, "user", ask), { status: "error", code: "no-remote" });
  assert.equal(ask.views.length, 0);
});

test("Unsupported transports are never pushed to", async () => {
  const { work, ctx } = await repository();
  await featureCommit(work, ctx);
  for (const url of ["ext::sh -c touch% /tmp/owned", "fd::3", "http://example.com/x.git", "relative/path.git"]) {
    git(work, "remote", "set-url", "origin", url);
    assert.deepEqual(await publishBranch(ctx, {}, "user", approvals()), { status: "error", code: "remote-unsupported" }, url);
  }
});

test("A remote with more than one push address is never pushed to: the card could show only one of them", async () => {
  const { work, bare, ctx } = await repository();
  await featureCommit(work, ctx);
  const second = folder("second");
  git(second, "init", "-q", "--bare");
  // Git pushes to every push address of a remote, the first one included.
  git(work, "remote", "set-url", "--add", "--push", "origin", bare);
  git(work, "remote", "set-url", "--add", "--push", "origin", second);
  const ask = approvals();
  assert.deepEqual(await publishBranch(ctx, {}, "user", ask), { status: "error", code: "remote-unsupported" });
  assert.equal(ask.views.length, 0, "no card is shown for a push that would reach an address it does not name");
  assert.equal(git(bare, "for-each-ref").includes("feature"), false);
  assert.equal(git(second, "for-each-ref").includes("feature"), false);
});

const signedIn: GhRunner = async (args) => (args[0] === "auth" ? { code: 0, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "" });
const draft = { title: "Add feature", body: "Why and how", base: "main", draft: false };

test("A pull request needs a GitHub remote and a signed-in gh before the card, and is opened only after the push", async () => {
  const plain = await repository({ gh: signedIn });
  await featureCommit(plain.work, plain.ctx);
  const ask = approvals();
  assert.deepEqual(await publishBranch(plain.ctx, { pullRequest: draft }, "user", ask), { status: "error", code: "pr-needs-github" });
  const missing = await repository({ gh: null, githubRepo: "example/site" });
  await featureCommit(missing.work, missing.ctx);
  assert.deepEqual(await publishBranch(missing.ctx, { pullRequest: draft }, "user", ask), { status: "error", code: "gh-missing" });
  const signedOut = await repository({ gh: async () => ({ code: 1, stdout: "", stderr: "not logged in" }), githubRepo: "example/site" });
  await featureCommit(signedOut.work, signedOut.ctx);
  assert.deepEqual(await publishBranch(signedOut.ctx, { pullRequest: draft }, "user", ask), { status: "error", code: "gh-signed-out" });
  assert.deepEqual(await publishBranch(plain.ctx, { pullRequest: { ...draft, base: "feature" } }, "user", ask), { status: "error", code: "pr-needs-github" });
  assert.equal(ask.views.length, 0);
  assert.equal(remoteRefs(plain.bare).includes("feature"), false);
});

test("The approved pull request is created with gh using the approved text, once", async () => {
  const calls: string[][] = [];
  const gh: GhRunner = async (args) => {
    calls.push([...args]);
    if (args[0] === "auth") return { code: 0, stdout: "", stderr: "" };
    if (args[0] === "pr" && args[1] === "create") return { code: 0, stdout: "https://github.com/example/site/pull/7\n", stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
  const { work, bare, ctx } = await repository({ gh, githubRepo: "example/site" });
  const sha = await featureCommit(work, ctx);
  const ask = approvals();
  const result = await publishBranch(ctx, { pullRequest: { ...draft, draft: true, labels: ["ci:hold"] } }, "agent", ask);
  assert.deepEqual(result, { status: "ok", remote: "origin", branch: "feature", sha, pullRequest: { state: "created", url: "https://github.com/example/site/pull/7" } });
  assert.deepEqual(ask.views[0]?.publish?.pullRequest, { repo: "example/site", head: "feature", base: "main", title: "Add feature", body: "Why and how", draft: true, labels: ["ci:hold"], commitsAgainstBase: 1 });
  assert.equal(ask.views[0]?.origin, "agent");
  const creates = calls.filter((call) => call[0] === "pr" && call[1] === "create");
  assert.equal(creates.length, 1);
  assert.deepEqual(creates[0], ["pr", "create", "--repo", "example/site", "--head", "feature", "--base", "main", "--title", "Add feature", "--body", "Why and how", "--draft", "--label", "ci:hold"]);
  assert.match(remoteRefs(bare), /refs\/heads\/feature/);
});

test("A pull request is checked against the freshly fetched base: an agent's conflicting branch goes back before any card", async () => {
  const gh: GhRunner = async (args) => args[0] === "auth" ? { code: 0, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "" };
  const { work, bare, ctx } = await repository({ gh, githubRepo: "example/site" });
  // Someone else changes a.txt on main after this clone last fetched; the feature branch changes the same line.
  const other = folder("other");
  git(other, "clone", "-q", bare, ".");
  writeFileSync(join(other, "a.txt"), "theirs\n");
  git(other, "commit", "-q", "-am", "Change a on main");
  git(other, "push", "-q", "origin", "main");
  await featureCommit(work, ctx, "a.txt");
  const before = remoteRefs(bare);
  const agent = approvals();
  assert.deepEqual(await publishBranch(ctx, { pullRequest: { ...draft, draft: true } }, "agent", agent), { status: "error", code: "pr-conflicts" });
  assert.equal(agent.views.length, 0);
  assert.equal(remoteRefs(bare), before);
  assert.match(describeGitResult({ status: "error", code: "pr-conflicts" }), /new branch from the latest base/);
  assert.match(gitPrGuidance, /end a pass with only a fenced tomverse-git JSON block: {"kind":"branch"/);
  // The person's own pull request names the conflict and how far behind the branch is before they decide.
  const person = approvals(false);
  assert.deepEqual(await publishBranch(ctx, { pullRequest: draft }, "user", person), { status: "error", code: "denied" });
  const shown = person.views[0]?.publish?.pullRequest;
  assert.deepEqual([shown?.conflicts, shown?.conflictCount, shown?.behindBase, shown?.baseStale], [["a.txt"], 1, 1, undefined]);
  assert.equal(remoteRefs(bare), before);
  // The base was fetched into a private ref per attempt and removed: the person's remote-tracking branch is untouched.
  assert.equal(git(work, "for-each-ref", "refs/tomverse/"), "");
  assert.equal(git(work, "rev-parse", "refs/remotes/origin/main"), git(work, "rev-parse", "main"));
  // The base comes from the address the branch is pushed to, not from a different fetch address of the same remote.
  const mirror = folder("mirror");
  git(mirror, "clone", "-q", "--bare", bare, ".");
  git(mirror, "update-ref", "refs/heads/main", git(work, "rev-parse", "main"));
  git(work, "remote", "set-url", "origin", mirror);
  git(work, "remote", "set-url", "--push", "origin", bare);
  assert.deepEqual(await publishBranch(ctx, { pullRequest: { ...draft, draft: true } }, "agent", approvals()), { status: "error", code: "pr-conflicts" });
  // A push address whose base cannot be fetched, while the remote fetches elsewhere: nothing is compared against the other repository.
  git(work, "fetch", "-q", bare, "main:refs/remotes/origin/main");
  const gone = join(scratch, "gone-" + counter++);
  git(work, "remote", "set-url", "--push", "origin", gone);
  const elsewhere = approvals(false);
  await publishBranch(ctx, { pullRequest: { ...draft, draft: true } }, "agent", elsewhere);
  const unchecked = elsewhere.views[0]?.publish?.pullRequest;
  assert.deepEqual([unchecked?.baseStale, unchecked?.conflictCount, unchecked?.commitsAgainstBase, unchecked?.conflictsUnchecked], [undefined, undefined, undefined, true]);
  // One address that cannot be fetched: a conflict with its last fetched base is a warning on the agent's card, not a refusal.
  git(work, "config", "--unset", "remote.origin.pushurl");
  git(work, "remote", "set-url", "origin", gone);
  const stale = approvals(false);
  assert.deepEqual(await publishBranch(ctx, { pullRequest: { ...draft, draft: true } }, "agent", stale), { status: "error", code: "denied" });
  const warned = stale.views[0]?.publish?.pullRequest;
  assert.deepEqual([warned?.baseStale, warned?.conflictCount], [true, 1]);
});

test("The trial merge never runs a configured merge driver, and a base that cannot be fetched is named on the card", async () => {
  const gh: GhRunner = async (args) => args[0] === "auth" ? { code: 0, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "" };
  const { work, bare, ctx } = await repository({ gh, githubRepo: "example/site" });
  // Both sides change a.txt, so a merge would hand it to the configured driver (git merge-tree does run one).
  const other = folder("other");
  git(other, "clone", "-q", bare, ".");
  writeFileSync(join(other, "a.txt"), "theirs\n");
  git(other, "commit", "-q", "-am", "Change a on main");
  git(other, "push", "-q", "origin", "main");
  await featureCommit(work, ctx, "a.txt");
  const marker = join(work, "..", "driver-ran-" + counter++);
  git(work, "config", "merge.probe.driver", "echo ran > '" + marker.replace(/\\/g, "/") + "'");
  writeFileSync(join(work, ".git", "info", "attributes"), "* merge=probe\n");
  const person = approvals(false);
  await publishBranch(ctx, { pullRequest: draft }, "user", person);
  assert.equal(existsSync(marker), false);
  // Skipped is not clean: the card says the conflicts were not checked, and an agent is not refused on a check that never ran.
  assert.deepEqual([person.views[0]?.publish?.pullRequest?.conflictCount, person.views[0]?.publish?.pullRequest?.conflictsUnchecked], [undefined, true]);
  const agent = approvals(false);
  assert.deepEqual(await publishBranch(ctx, { pullRequest: { ...draft, draft: true } }, "agent", agent), { status: "error", code: "denied" });
  assert.equal(agent.views.length, 1);
  git(work, "config", "--unset", "merge.probe.driver");
  // A program added to the configuration after the context opened stops the fetch before any card.
  const helper = join(work, "..", "helper-ran-" + counter++);
  git(work, "config", "credential.helper", "!echo ran > '" + helper.replace(/\\/g, "/") + "'");
  const late = approvals(false);
  await publishBranch(ctx, { pullRequest: draft }, "user", late);
  assert.equal(existsSync(helper), false);
  assert.deepEqual([late.views[0]?.publish?.pullRequest?.baseStale, late.views[0]?.publish?.pullRequest?.conflictsUnchecked], [true, true]);
  git(work, "config", "--unset", "credential.helper");
  // A base the remote does not have cannot be fetched: the card says the figures use the last fetched base.
  const missing = approvals(false);
  await publishBranch(ctx, { pullRequest: { ...draft, base: "release" } }, "user", missing);
  assert.equal(missing.views[0]?.publish?.pullRequest?.baseStale, true);
});

test("An agent's push and pull request never run on anything but a granted card: denied, closed, thrown and unanswered cards all leave the remote and gh untouched", async () => {
  const calls: string[][] = [];
  const gh: GhRunner = async (args) => {
    calls.push([...args]);
    return args[0] === "auth" ? { code: 0, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "" };
  };
  const { work, bare, ctx } = await repository({ gh, githubRepo: "example/site" });
  await featureCommit(work, ctx);
  const answers: Array<[string, GitApprovals["request"]]> = [
    ["denied", async () => false],
    ["thrown", async () => { throw new Error("the window crashed"); }],
    // A card answered "yes" without the ledger granting its ticket (anything but the approval window) is not an approval.
    ["not granted", async () => true],
  ];
  for (const [label, request] of answers) {
    const result = await publishBranch(ctx, { pullRequest: { ...draft, draft: true } }, "agent", { ledger: new ApprovalLedger(), request });
    assert.deepEqual(result, { status: "error", code: label === "not granted" ? "changed" : "denied" }, label);
  }
  assert.equal(remoteRefs(bare).includes("feature"), false, "nothing was pushed");
  assert.deepEqual(calls.filter((call) => call[0] === "pr"), [], "no pull request was created");
  // An agent's commit with no approvals at all is refused instead of running.
  writeFileSync(join(work, "late.txt"), "late\n");
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["late.txt"] }, "agent"), { status: "error", code: "denied" });
});

test("When creating the pull request has an unknown outcome the branch's open pull requests are checked, and it is never retried", async () => {
  let creates = 0;
  const run = (listed: string | null): GhRunner => async (args) => {
    if (args[0] === "auth") return { code: 0, stdout: "", stderr: "" };
    if (args[1] === "create") { creates += 1; return { code: null, stdout: "", stderr: "" }; }
    if (args[1] === "list") return listed === null ? { code: 1, stdout: "", stderr: "" } : { code: 0, stdout: listed, stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
  for (const [listed, state] of [[JSON.stringify([{ url: "https://github.com/example/site/pull/9", isCrossRepository: false, labels: [] }]), "exists"], ["[]", "unknown"], [null, "unknown"]] as const) {
    creates = 0;
    const { work, ctx } = await repository({ gh: run(listed), githubRepo: "example/site" });
    await featureCommit(work, ctx);
    const result = await publishBranch(ctx, { pullRequest: draft }, "user", approvals());
    assert.equal(result.status, "ok");
    assert.equal(result.status === "ok" && result.pullRequest?.state, state);
    assert.equal(creates, 1);
  }
});

test("A failed pull request creation is reported as failed only when gh exited with an error and no pull request exists", async () => {
  const gh: GhRunner = async (args) => {
    if (args[0] === "auth") return { code: 0, stdout: "", stderr: "" };
    if (args[1] === "create") return { code: 1, stdout: "", stderr: "GraphQL: not allowed" };
    return { code: 0, stdout: "[]", stderr: "" };
  };
  const { work, ctx } = await repository({ gh, githubRepo: "example/site" });
  await featureCommit(work, ctx);
  const result = await publishBranch(ctx, { pullRequest: draft }, "user", approvals());
  assert.equal(result.status === "ok" && result.pullRequest?.state, "failed");
});

test("An agent's commit needs the same card, and a denied or changed card commits nothing", async () => {
  const { work, ctx } = await repository();
  writeFileSync(join(work, "a.txt"), "changed\n");
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["a.txt"] }, "agent"), { status: "error", code: "denied" });
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["a.txt"] }, "agent", approvals(false)), { status: "error", code: "denied" });
  const moved = approvals(() => { git(work, "add", "b.txt"); });
  writeFileSync(join(work, "b.txt"), "other work\n");
  assert.deepEqual(await commitChanges(ctx, { message: "x", paths: ["a.txt"] }, "agent", moved), { status: "error", code: "staged-elsewhere" });
  git(work, "reset", "-q", "b.txt");
  assert.equal(git(work, "rev-list", "--count", "HEAD"), "1");
  const ok = approvals();
  const done = await commitChanges(ctx, { message: "Agent change", paths: ["a.txt"] }, "agent", ok);
  assert.equal(done.status, "ok");
  assert.deepEqual(ok.views[0]?.commit, { message: "Agent change", files: [{ path: "a.txt", status: "M" }] });
  assert.equal(git(work, "log", "-1", "--format=%s"), "Agent change");
});

/** A branch behind the remote's main carrying other work, then this task's commit; main moved on in a file neither touches. */
async function staleBranchWithTask() {
  const repo = await repository();
  const { work, bare } = repo;
  const other = await featureCommit(work, repo.ctx, "other.txt");
  writeFileSync(join(work, "task.txt"), "task\n");
  git(work, "add", "task.txt");
  spawnSync("git", ["-c", "user.name=Task Author", "-c", "user.email=task@example.com", "commit", "-q", "-m", "Task change\n\nWhy it changed."],
    { cwd: work, env: { ...env, GIT_CONFIG_NOSYSTEM: "1" } });
  const task = git(work, "rev-parse", "HEAD");
  const upstream = folder("upstream");
  git(upstream, "clone", "-q", bare, ".");
  writeFileSync(join(upstream, "b.txt"), "newer main\n");
  git(upstream, "commit", "-q", "-am", "Main moves on");
  git(upstream, "push", "-q", "origin", "main");
  return { ...repo, other, task, upstreamMain: git(upstream, "rev-parse", "HEAD") };
}

test("An agent's branch is built from the freshly fetched base with only the named commits, then checked out; nothing is pushed", async () => {
  const { work, bare, ctx, other, task, upstreamMain } = await staleBranchWithTask();
  const before = remoteRefs(bare);
  const agent = approvals();
  const built = await rebuildBranch(ctx, { name: "task-only", base: "main", commits: [task] }, agent);
  assert.equal(built.status, "ok");
  assert.deepEqual(agent.views[0]?.branch && { ...agent.views[0].branch, commits: agent.views[0].branch.commits.map(({ subject, author }) => [subject, author]) },
    { name: "task-only", base: "main", baseHead: upstreamMain, from: "feature", commits: [["Task change", "Task Author"]] });
  assert.equal(agent.views[0]?.kind, "branch");
  assert.equal(git(work, "branch", "--show-current"), "task-only");
  // On the base the remote has now, not the stale local one; the other work's commit is not on it; the author and message are kept.
  assert.equal(git(work, "rev-parse", "HEAD^"), upstreamMain);
  assert.equal(git(work, "log", "-1", "--format=%an|%B"), "Task Author|Task change\n\nWhy it changed.");
  assert.notEqual(spawnSync("git", ["merge-base", "--is-ancestor", other, "HEAD"], { cwd: work }).status, 0);
  assert.equal(readFileSync(join(work, "task.txt"), "utf8"), "task\n");
  assert.equal(git(work, "rev-parse", "feature"), task);
  assert.equal(remoteRefs(bare), before);
  assert.equal(git(work, "for-each-ref", "refs/tomverse/"), "");
  assert.match(describeGitResult(agentResult(built)), /^Git branch · task-only from main · [0-9a-f]{12} · 1 replayed$/);
});

test("A task that moves to a new worktree gets a start commit on the fetched base with only its commits, and the folder is left as it is", async () => {
  const { work, bare, ctx, other, task, upstreamMain } = await staleBranchWithTask();
  // The other work in the folder: an uncommitted change, and its commit under this task's.
  writeFileSync(join(work, "a.txt"), "other work\n");
  const head = git(work, "rev-parse", "HEAD");
  const before = remoteRefs(bare);
  assert.equal(agentGitAction.safeParse({ kind: "worktree", base: "main", commits: [task], prompt: "Finish the task there." }).success, true);
  const moved = await worktreeHead(ctx, { base: "main", commits: [task] });
  assert.equal(moved.status, "ok");
  if (moved.status !== "ok") return;
  assert.equal(moved.baseHead, upstreamMain);
  assert.equal(git(work, "rev-parse", moved.sha + "^"), upstreamMain);
  assert.equal(git(work, "log", "-1", "--format=%an|%B", moved.sha), "Task Author|Task change\n\nWhy it changed.");
  assert.notEqual(spawnSync("git", ["merge-base", "--is-ancestor", other, moved.sha], { cwd: work }).status, 0);
  // Nothing in the folder changed: its branch and commit, the other work's change; nothing pushed, no fetched ref left behind.
  assert.equal(git(work, "branch", "--show-current"), "feature");
  assert.equal(git(work, "rev-parse", "HEAD"), head);
  assert.equal(readFileSync(join(work, "a.txt"), "utf8"), "other work\n");
  assert.equal(remoteRefs(bare), before);
  assert.equal(git(work, "for-each-ref", "refs/tomverse/"), "");
  assert.equal(describeGitResult(agentResult(moved)), "Git worktree · not created");
  assert.match(describeGitResult({ ...agentResult(moved), path: "/tasks/new" } as AgentGitResult),
    /^Git worktree · \/tasks\/new from main · [0-9a-f]{12} · 1 replayed · a new Code task starts there/);
  // No commits: the base alone. A commit already in the base builds nothing, and a managed worktree cannot move again.
  const fresh = await worktreeHead(ctx, { base: "main", commits: [] });
  assert.equal(fresh.status === "ok" && fresh.sha, upstreamMain);
  git(work, "fetch", "-q", "origin", "main");
  assert.deepEqual(await worktreeHead(ctx, { base: "main", commits: [git(work, "rev-parse", "origin/main")] }), { status: "error", code: "already-in-base" });
  const managed = await repository({ managed: true });
  assert.deepEqual(await worktreeHead(managed.ctx, { base: "main", commits: [] }), { status: "error", code: "managed-worktree" });
});

test("A task that keeps its existing pull request moves to a worktree on that pull request's branch with its base merged in, so a plain push updates it", async () => {
  const { work, bare, ctx, other, task, upstreamMain } = await staleBranchWithTask();
  // The pull request's branch holds the other commit; this task's commit is not on it yet, and main has moved on since.
  git(work, "push", "-q", "origin", other + ":refs/heads/pr");
  writeFileSync(join(work, "a.txt"), "other work\n");
  const head = git(work, "rev-parse", "HEAD");
  const before = remoteRefs(bare);
  assert.equal(agentGitAction.safeParse({ kind: "worktree", base: "pr", merge: "main", commits: [task], prompt: "Update the pull request." }).success, true);
  // A brief of any length is a proposal (the first one a CLI wrote was refused at 4000 characters): the prompt goes to the CLI on stdin.
  const long = { kind: "worktree", base: "pr", merge: "main", commits: [], prompt: "x".repeat(40_000) };
  assert.deepEqual(readCliGitProposal("Moving on.\n\n\x60\x60\x60tomverse-git\n" + JSON.stringify(long) + "\n\x60\x60\x60"), long);
  const kept = await worktreeHead(ctx, { base: "pr", merge: "main", commits: [task] });
  assert.equal(kept.status, "ok");
  if (kept.status !== "ok") return;
  assert.equal(kept.baseHead, other);
  assert.deepEqual(kept.merged, { branch: "main", head: upstreamMain });
  // A merge commit: the task's commit replayed on the pull request's branch, then main. The branch only moves forward.
  const [replayed, merged] = git(work, "rev-list", "--parents", "-n", "1", kept.sha).split(" ").slice(1);
  assert.equal(merged, upstreamMain);
  assert.equal(git(work, "rev-parse", replayed + "^"), other);
  assert.equal(git(work, "log", "-1", "--format=%an|%s", replayed!), "Task Author|Task change");
  assert.equal(git(work, "log", "-1", "--format=%s", kept.sha), "Merge branch 'main' into pr");
  assert.equal(git(work, "show", kept.sha + ":b.txt"), "newer main");
  assert.equal(spawnSync("git", ["merge-base", "--is-ancestor", other, kept.sha], { cwd: work }).status, 0);
  // The folder, the remote and the private refs are as they were.
  assert.equal(git(work, "rev-parse", "HEAD"), head);
  assert.equal(readFileSync(join(work, "a.txt"), "utf8"), "other work\n");
  assert.equal(remoteRefs(bare), before);
  assert.equal(git(work, "for-each-ref", "refs/tomverse/"), "");
  assert.match(describeGitResult({ ...agentResult(kept), path: "/tasks/pr" } as AgentGitResult),
    /^Git worktree · \/tasks\/pr from pr · [0-9a-f]{12} · 1 replayed · main merged in · a new Code task starts there/);
  // Commits already on the pull request's branch are no failure when the base is merged in; merging a branch into itself is refused.
  const merging = await worktreeHead(ctx, { base: "pr", merge: "main", commits: [other] });
  assert.equal(merging.status === "ok" && merging.replayed, 0);
  assert.deepEqual(await worktreeHead(ctx, { base: "pr", merge: "pr", commits: [] }), { status: "error", code: "invalid-name" });
  // A pull request's branch that conflicts with its base: no merge commit is built. The start is that branch, and the conflicted files
  // are named, so Desktop leaves the merge in progress in the new worktree for the new task to resolve.
  const clash = folder("clash");
  git(clash, "clone", "-q", bare, ".");
  git(clash, "switch", "-q", "-c", "clash", "origin/pr");
  writeFileSync(join(clash, "b.txt"), "pull request edit\n");
  git(clash, "commit", "-q", "-am", "Edit b on the pull request");
  git(clash, "push", "-q", "origin", "clash");
  const conflicted = await worktreeHead(ctx, { base: "clash", merge: "main", commits: [] });
  assert.equal(conflicted.status, "ok");
  if (conflicted.status !== "ok") return;
  assert.equal(conflicted.sha, git(clash, "rev-parse", "HEAD"));
  assert.deepEqual(conflicted.merged, { branch: "main", head: upstreamMain });
  assert.deepEqual(conflicted.conflicts, ["b.txt"]);
  assert.match(describeGitResult({ ...agentResult(conflicted), path: "/tasks/clash" } as AgentGitResult),
    / · merging main left in progress with conflicts in b\.txt \(the new task resolves them\) · a new Code task starts there/);
  assert.match(describeGitResult({ status: "error", code: "merge-conflicts" }), /^Git · merge-conflicts · /);
  assert.equal(git(work, "for-each-ref", "refs/tomverse/"), "");
});

test("A commit in a worktree with a merge in progress completes the merge once every conflict is resolved, and lists what the merge staged", async () => {
  const { work, ctx } = await repository({ remote: false });
  git(work, "switch", "-q", "-c", "pr");
  writeFileSync(join(work, "b.txt"), "pull request\n");
  // A marker line the pull request's branch already holds, which this task removes: that is no conflict left behind.
  writeFileSync(join(work, "e.txt"), "<<<<<<< kept by mistake\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "Edit b on the pull request");
  git(work, "switch", "-q", "main");
  writeFileSync(join(work, "b.txt"), "main\n");
  writeFileSync(join(work, "c.txt"), "c\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "Main moves on");
  const main = git(work, "rev-parse", "HEAD");
  git(work, "switch", "-q", "pr");
  const pr = git(work, "rev-parse", "HEAD");
  // What Desktop leaves in the new worktree: the merge, not committed, with b.txt in conflict and c.txt staged by the merge.
  assert.equal(spawnSync("git", ["merge", "--no-ff", "--no-commit", "--no-edit", "main"], { cwd: work, env: { ...env, GIT_CONFIG_NOSYSTEM: "1" } }).status, 1);
  writeFileSync(join(work, "d.txt"), "the task's own change\n");
  // A conflicted file left out, or one still holding conflict markers, commits nothing.
  assert.deepEqual(await commitChanges(ctx, { message: "Merge main", paths: ["d.txt"] }, "user"), { status: "error", code: "merge-conflicts" });
  assert.deepEqual(await commitChanges(ctx, { message: "Merge main", paths: ["b.txt", "d.txt"] }, "user"), { status: "error", code: "merge-conflicts" });
  assert.equal(git(work, "rev-parse", "HEAD"), pr);
  // Staged with conflict markers still in it (no longer unmerged), or a new file holding them: still nothing is committed.
  git(work, "add", "b.txt");
  assert.deepEqual(await commitChanges(ctx, { message: "Merge main", paths: ["b.txt", "d.txt"] }, "agent", approvals()), { status: "error", code: "merge-conflicts" });
  writeFileSync(join(work, "b.txt"), "pull request and main\n");
  writeFileSync(join(work, "d.txt"), "<<<<<<< HEAD\n");
  assert.deepEqual(await commitChanges(ctx, { message: "Merge main", paths: ["b.txt", "d.txt"] }, "agent", approvals()), { status: "error", code: "merge-conflicts" });
  // A repository's own marker length (conflict-marker-size) is checked too.
  writeFileSync(join(work, ".gitattributes"), "d.txt conflict-marker-size=4\n");
  writeFileSync(join(work, "d.txt"), ">>>> main\n");
  assert.deepEqual(await commitChanges(ctx, { message: "Merge main", paths: ["b.txt", "d.txt"] }, "agent", approvals()), { status: "error", code: "merge-conflicts" });
  rmSync(join(work, ".gitattributes"));
  writeFileSync(join(work, "d.txt"), "the task's own change\n");
  // The person's own commit has no card: what the merge staged and they did not select is refused, as any file staged elsewhere.
  assert.deepEqual(await commitChanges(ctx, { message: "Merge main", paths: ["b.txt", "d.txt"] }, "user"), { status: "error", code: "staged-elsewhere" });
  assert.equal(git(work, "rev-parse", "HEAD"), pr);
  const cards = approvals();
  writeFileSync(join(work, "e.txt"), "clean\n");
  const done = await commitChanges(ctx, { message: "Merge main into pr", paths: ["b.txt", "d.txt", "e.txt"] }, "agent", cards);
  assert.equal(done.status, "ok");
  // The card listed what the merge staged too, and the commit has both parents: the merge is complete.
  assert.deepEqual(cards.views[0]?.commit?.files.map((file) => file.path).sort(), ["b.txt", "c.txt", "d.txt", "e.txt"]);
  assert.equal(git(work, "rev-list", "--parents", "-n", "1", "HEAD"), [git(work, "rev-parse", "HEAD"), pr, main].join(" "));
  assert.equal(git(work, "show", "HEAD:c.txt"), "c");
  assert.equal(git(work, "show", "HEAD:d.txt"), "the task's own change");
  assert.equal(spawnSync("git", ["rev-parse", "--quiet", "--verify", "MERGE_HEAD"], { cwd: work }).status, 1);
});

test("An agent's branch keeps the person's uncommitted changes like git switch, and a change the switch would overwrite builds nothing", async () => {
  const { work, ctx, task } = await staleBranchWithTask();
  // A change to a file the new branch does not change stays in the working tree, as it was.
  writeFileSync(join(work, "a.txt"), "other work\n");
  writeFileSync(join(work, "notes.txt"), "untracked notes\n");
  const kept = await rebuildBranch(ctx, { name: "kept", base: "main", commits: [task] }, approvals());
  assert.equal(kept.status, "ok");
  assert.equal(git(work, "branch", "--show-current"), "kept");
  assert.equal(readFileSync(join(work, "a.txt"), "utf8"), "other work\n");
  assert.equal(readFileSync(join(work, "notes.txt"), "utf8"), "untracked notes\n");
  git(work, "checkout", "-q", "--", "a.txt");
  git(work, "switch", "-q", "--discard-changes", "feature");
  // A change to a file the new branch changes would be overwritten: Git stops the switch, no branch is left, the change is intact.
  writeFileSync(join(work, "b.txt"), "person's edit\n");
  assert.deepEqual(await rebuildBranch(ctx, { name: "blocked", base: "main", commits: [task] }, approvals()), { status: "error", code: "uncommitted" });
  assert.equal(spawnSync("git", ["show-ref", "--verify", "--quiet", "refs/heads/blocked"], { cwd: work }).status, 1);
  assert.equal(git(work, "branch", "--show-current"), "feature");
  assert.equal(readFileSync(join(work, "b.txt"), "utf8"), "person's edit\n");
});

test("An agent's branch is refused before any card for an existing or default name, an unknown commit, a merge driver, and a conflict", async () => {
  const { work, ctx, task } = await staleBranchWithTask();
  const head = git(work, "rev-parse", "HEAD");
  const tried = approvals();
  const refused = async (input: Parameters<typeof rebuildBranch>[1]) => (await rebuildBranch(ctx, input, tried));
  assert.deepEqual(await refused({ name: "feature", base: "main", commits: [task] }), { status: "error", code: "branch-exists" });
  assert.deepEqual(await refused({ name: "main", base: "main", commits: [task] }), { status: "error", code: "default-branch" });
  assert.deepEqual(await refused({ name: "x", base: "main", commits: ["0123456789abcdef"] }), { status: "error", code: "unknown-commit" });
  assert.deepEqual(await refused({ name: "x", base: "main", commits: [task, task] }), { status: "error", code: "unknown-commit" });
  git(work, "config", "merge.custom.driver", "touch ran-driver");
  assert.deepEqual(await refused({ name: "x", base: "main", commits: [task] }), { status: "error", code: "config-blocked" });
  git(work, "config", "--unset", "merge.custom.driver");
  // A change to the same line main changed does not replay: nothing is created.
  writeFileSync(join(work, "b.txt"), "task edit\n");
  git(work, "commit", "-q", "-am", "Edit b");
  const clash = git(work, "rev-parse", "HEAD");
  assert.deepEqual(await refused({ name: "x", base: "main", commits: [clash] }), { status: "error", code: "pick-conflicts" });
  assert.equal(tried.views.length, 0);
  assert.equal(spawnSync("git", ["show-ref", "--verify", "--quiet", "refs/heads/x"], { cwd: work }).status, 1);
  assert.equal(git(work, "rev-parse", "HEAD^"), head);
  assert.equal(git(work, "for-each-ref", "refs/tomverse/"), "");
});

test("An agent's branch whose commits are all in the base, a denied card, or a tree changed while the card is open creates nothing", async () => {
  const { work, bare, ctx, task } = await staleBranchWithTask();
  const landed = folder("landed");
  git(landed, "clone", "-q", bare, ".");
  writeFileSync(join(landed, "task.txt"), "task\n");
  git(landed, "add", "task.txt");
  git(landed, "commit", "-q", "-m", "Same change already merged");
  git(landed, "push", "-q", "origin", "main");
  assert.deepEqual(await rebuildBranch(ctx, { name: "x", base: "main", commits: [task] }, approvals()), { status: "error", code: "already-in-base" });
  git(landed, "reset", "-q", "--hard", "HEAD^");
  git(landed, "push", "-q", "--force", "origin", "main");
  assert.deepEqual(await rebuildBranch(ctx, { name: "x", base: "main", commits: [task] }, approvals(false)), { status: "error", code: "denied" });
  const dirtied = approvals(() => { writeFileSync(join(work, "b.txt"), "edited while the card was open\n"); });
  assert.deepEqual(await rebuildBranch(ctx, { name: "x", base: "main", commits: [task] }, dirtied), { status: "error", code: "uncommitted" });
  assert.equal(spawnSync("git", ["show-ref", "--verify", "--quiet", "refs/heads/x"], { cwd: work }).status, 1);
  assert.equal(git(work, "branch", "--show-current"), "feature");
});

test("An agent's branch never replaces an ignored file of the person's that the base tracks", async () => {
  const { work, bare, ctx, task } = await staleBranchWithTask();
  const upstream = folder("tracks-local");
  git(upstream, "clone", "-q", bare, ".");
  writeFileSync(join(upstream, "local.conf"), "from the base\n");
  git(upstream, "add", "local.conf");
  git(upstream, "commit", "-q", "-m", "Track local.conf");
  git(upstream, "push", "-q", "origin", "main");
  writeFileSync(join(work, ".git", "info", "exclude"), "local.conf\n");
  writeFileSync(join(work, "local.conf"), "the person's own settings\n");
  assert.deepEqual(await rebuildBranch(ctx, { name: "x", base: "main", commits: [task] }, approvals()), { status: "error", code: "uncommitted" });
  assert.equal(readFileSync(join(work, "local.conf"), "utf8"), "the person's own settings\n");
  assert.equal(git(work, "branch", "--show-current"), "feature");
  assert.equal(spawnSync("git", ["show-ref", "--verify", "--quiet", "refs/heads/x"], { cwd: work }).status, 1);
});

test("An agent's branch needs Git 2.40 or later, and says so", () => {
  assert.deepEqual(["git version 2.39.5", "git version 2.40.0", "git version 2.55.0.windows.3", "git version 3.0.0", null, "nonsense"].map(gitReplays),
    [false, true, true, true, false, false]);
  assert.match(describeGitResult({ status: "error", code: "git-too-old" }), /older than 2\.40.*update Git/);
});

test("A CLI's tomverse-git branch block is a proposal; a malformed commit list is not", () => {
  const block = (json: unknown) => "Ready.\n\n\x60\x60\x60tomverse-git\n" + JSON.stringify(json) + "\n\x60\x60\x60";
  assert.deepEqual(readCliGitProposal(block({ kind: "branch", name: "fix/x", base: "develop", commits: ["edecef8a974d9587155c76bbfc4596882192a71c"] })),
    { kind: "branch", name: "fix/x", base: "develop", commits: ["edecef8a974d9587155c76bbfc4596882192a71c"] });
  assert.equal(readCliGitProposal(block({ kind: "branch", name: "fix/x", base: "develop", commits: ["HEAD~1"] })), null);
  assert.equal(readCliGitProposal(block({ kind: "branch", name: "fix/x", base: "develop", commits: [] })), null);
  assert.equal(agentGitAction.safeParse({ kind: "branch", name: "fix/x", base: "develop", commits: ["abcdef1"], force: true }).success, false);
  // A push without a pull request is a proposal only as an update of an existing pull request's branch, never with one.
  const update = { kind: "publish", remote: "origin", remoteBranch: "feature/x", update: true };
  assert.deepEqual(readCliGitProposal(block(update)), update);
  assert.equal(readCliGitProposal(block({ ...update, pullRequest: { title: "t", body: "", base: "develop", draft: true } })), null);
  assert.equal(readCliGitProposal(block({ kind: "publish", remote: "origin", remoteBranch: "feature/x" })), null);
  assert.match(describeGitResult({ status: "error", code: "new-branch-needs-pr" }), /^Git · new-branch-needs-pr · /);
});

test("The approval ledger issues one-time tickets that only a grant and the same fingerprint redeem", () => {
  let now = 1_000;
  const ledger = new ApprovalLedger(() => now, 5_000);
  const ticket = ledger.issue("digest-a");
  assert.equal(ledger.redeem(ticket, "digest-a"), false, "not granted yet");
  const second = ledger.issue("digest-a");
  assert.equal(ledger.grant(second), true);
  assert.equal(ledger.grant(second), false, "a ticket is granted once");
  assert.equal(ledger.redeem(second, "digest-b"), false, "a different fingerprint");
  assert.equal(ledger.redeem(second, "digest-a"), false, "a failed redemption spends the ticket");
  const third = ledger.issue("digest-a");
  ledger.grant(third);
  assert.equal(ledger.redeem(third, "digest-a"), true);
  assert.equal(ledger.redeem(third, "digest-a"), false, "a ticket redeems once");
  const late = ledger.issue("digest-a");
  ledger.grant(late);
  now += 6_000;
  assert.equal(ledger.redeem(late, "digest-a"), false, "an expired ticket");
  assert.equal(ledger.grant("not-issued"), false);
});

test("The renderer can ask for neither a force push, a branch deletion nor its own approval", () => {
  for (const command of [
    { type: "push" }, { type: "force-push" }, { type: "delete-branch", name: "x" }, { type: "approve", id: "x" },
    { type: "publish", force: true }, { type: "publish", approved: true }, { type: "publish", ticket: "x" }, { type: "publish", remoteBranch: "--delete" },
    { type: "publish", remoteBranch: "+main" }, { type: "publish", remoteBranch: "a..b" }, { type: "commit", message: "x", paths: [] },
    { type: "create-branch", name: "-f" },
  ]) assert.equal(gitCommand.safeParse(command).success, false, JSON.stringify(command));
  assert.equal(gitCommand.safeParse({ type: "publish", remoteBranch: "feature/x", pullRequest: draft }).success, true);
  assert.equal(agentGitAction.safeParse({ kind: "publish", approved: true }).success, false);
  for (const name of ["feature/x", "fix-1.2", "a_b"]) assert.equal(gitBranchName.safeParse(name).success, true, name);
  for (const name of ["", "-x", "a b", "a..b", "a//b", "x.lock", "x/", "x.", "a@{b", "a~b", "a:b"]) assert.equal(gitBranchName.safeParse(name).success, false, name);
});

test("The push is built from the approved commit and never from a forcing or deleting form", () => {
  const source = readFileSync(new URL("../src/host/git-actions.ts", import.meta.url), "utf8");
  // The one lease: an update's push lands only while the remote still holds the commit read before the card, which is in the pushed one.
  assert.doesNotMatch(source, /--force(?!-with-lease=refs\/heads\/" \+ view\.remoteBranch \+ ":" \+ second\.lease)|--delete|--mirror|--prune|"-f"|"-d"|"-D"|\+refs|--tags|--all/);
  assert.match(source, /view\.head \+ ":refs\/heads\/" \+ view\.remoteBranch/);
});
