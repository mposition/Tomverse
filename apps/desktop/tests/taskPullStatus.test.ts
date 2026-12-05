import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import type { TaskPull } from "../src/github-pr-contract";
import { addTaskPull, MAX_TASK_PULLS, readCodeHistoryDisplay, saveTaskPull, writeCodeHistoryDisplay } from "../src/host/code-history-display";
import { readTaskPullWithGh, summarizeChecks, taskPullFields, type GhRunner } from "../src/host/github-cli";
import { createGitIntegration } from "../src/host/git-integration";
import {
  createLanePullRecorder, createTaskPullRefresher, TASK_PULL_FOCUS_MS, TASK_PULL_READS_PER_PASS, TASK_PULL_REFRESH_MS, TASK_PULL_SETTLED_MS, taskPullDue,
} from "../src/host/task-pull-status";

const scratch = mkdtempSync(join(tmpdir(), "tomverse-task-pulls-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));
const url = "https://github.com/example/site/pull/7";
const task = "s-20261205-101500-000001";

function viewRunner(view: object | null, code: number | null = 0): { run: GhRunner; calls: string[][] } {
  const calls: string[][] = [];
  return { calls, run: async (args) => { calls.push([...args]); return { code, stdout: view ? JSON.stringify(view) : "", stderr: "" }; } };
}

test("checks summarize as gh's rollup reads: a failure first, then anything running, then a success", () => {
  const success = { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" };
  assert.equal(summarizeChecks([]), undefined);
  assert.equal(summarizeChecks([success, { __typename: "StatusContext", state: "SUCCESS" }]), "passed");
  assert.equal(summarizeChecks([success, { __typename: "CheckRun", status: "IN_PROGRESS", conclusion: "" }]), "pending");
  assert.equal(summarizeChecks([success, { __typename: "StatusContext", state: "PENDING" }]), "pending");
  assert.equal(summarizeChecks([{ status: "IN_PROGRESS" }, { status: "COMPLETED", conclusion: "FAILURE" }]), "failed");
  assert.equal(summarizeChecks([{ __typename: "StatusContext", state: "ERROR" }, success]), "failed");
  // ci:hold cancels or skips runs: that alone is no verdict.
  assert.equal(summarizeChecks([{ status: "COMPLETED", conclusion: "CANCELLED" }, { status: "COMPLETED", conclusion: "SKIPPED" }]), undefined);
  assert.equal(summarizeChecks(["junk", null, success]), "passed");
});

test("gh reads a task's pull request as draft, open, merged or closed, with its checks and labels", async () => {
  const draft = viewRunner({ number: 7, url, state: "OPEN", isDraft: true, labels: [{ name: "ci:hold" }, { name: "ci:hold" }, { name: "desktop" }],
    statusCheckRollup: [{ status: "QUEUED", conclusion: "" }] });
  assert.deepEqual(await readTaskPullWithGh(draft.run, url + "/", 1_000),
    { url, number: 7, state: "draft", ci: "pending", labels: ["ci:hold", "desktop"], checkedAt: 1_000 });
  assert.deepEqual(draft.calls, [["pr", "view", url, "--json", taskPullFields]]);
  assert.deepEqual(await readTaskPullWithGh(viewRunner({ number: 7, state: "OPEN", isDraft: false, labels: [], statusCheckRollup: [] }).run, url, 2),
    { url, number: 7, state: "open", checkedAt: 2 });
  // A merged or closed pull request shows no checks: they no longer decide anything.
  const merged = viewRunner({ number: 7, state: "MERGED", labels: null, statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }] });
  assert.deepEqual(await readTaskPullWithGh(merged.run, url, 3), { url, number: 7, state: "merged", checkedAt: 3 });
  assert.equal((await readTaskPullWithGh(viewRunner({ number: 7, state: "CLOSED" }).run, url, 4) as TaskPull).state, "closed");
  assert.equal(await readTaskPullWithGh(viewRunner(null, null).run, url), "gh-missing");
  assert.equal(await readTaskPullWithGh(viewRunner(null, 1).run, url), "gh-error");
  assert.equal(await readTaskPullWithGh(viewRunner({ number: 8, state: "OPEN" }).run, url), "gh-error", "another pull request's answer");
  assert.equal(await readTaskPullWithGh(viewRunner({ number: 7, state: "OPEN" }).run, "https://example.com/pull/7"), "gh-error");
});

test("a task keeps the pull requests it opened, newest first, with their last read state, next to its title and pin", () => {
  const file = join(scratch, "display", "project.json");
  writeCodeHistoryDisplay(file, { [task]: { title: "Named", pinnedAt: 5 } });
  assert.deepEqual(addTaskPull(file, task, url), { url, number: 7 });
  assert.equal(saveTaskPull(file, task, { url, number: 7, state: "draft", ci: "failed", checkedAt: 9 }), true);
  // Recording it again keeps what was read; another one goes first.
  assert.deepEqual(addTaskPull(file, task, url), { url, number: 7, state: "draft", ci: "failed", checkedAt: 9 });
  addTaskPull(file, task, "https://github.com/example/site/pull/8");
  const saved = readCodeHistoryDisplay(file)[task]!;
  assert.equal(saved.title, "Named");
  assert.equal(saved.pinnedAt, 5);
  assert.deepEqual(saved.pulls?.map(({ number }) => number), [8, 7]);
  for (let number = 10; number < 20; number += 1) addTaskPull(file, task, "https://github.com/example/site/pull/" + number);
  assert.equal(readCodeHistoryDisplay(file)[task]!.pulls!.length, MAX_TASK_PULLS);
  assert.equal(addTaskPull(file, task, "https://example.com/pull/1"), null);
  assert.equal(addTaskPull(file, "not-a-task", url), null);
  assert.equal(saveTaskPull(file, task, { url: "https://github.com/example/site/pull/99", number: 99, state: "open" }), false,
    "a pull request the task no longer has is not written back");
});

test("a badge is read again when due: at once when new or linked, on focus after a short while, merged or closed rarely", () => {
  const pull: TaskPull = { url, number: 7, state: "open", checkedAt: 100_000 };
  assert.equal(taskPullDue({ url, number: 7 }, 0, "timer"), true);
  assert.equal(taskPullDue(pull, 100_000, "linked"), true);
  assert.equal(taskPullDue(pull, 100_000 + TASK_PULL_FOCUS_MS - 1, "focus"), false);
  assert.equal(taskPullDue(pull, 100_000 + TASK_PULL_FOCUS_MS, "focus"), true);
  assert.equal(taskPullDue(pull, 100_000 + TASK_PULL_FOCUS_MS, "timer"), false);
  assert.equal(taskPullDue(pull, 100_000 + TASK_PULL_REFRESH_MS, "timer"), true);
  const merged: TaskPull = { ...pull, state: "merged" };
  assert.equal(taskPullDue(merged, 100_000 + TASK_PULL_REFRESH_MS, "focus"), false);
  assert.equal(taskPullDue(merged, 100_000 + TASK_PULL_SETTLED_MS, "timer"), true);
});

test("one refresh pass runs at a time, reads only due rows, skips a failed read and stops when gh is missing", async () => {
  const rows = new Map<string, TaskPull>([
    ["a", { url: "https://github.com/o/r/pull/1", number: 1 }],
    ["b", { url: "https://github.com/o/r/pull/2", number: 2, state: "open", checkedAt: 1_000 }],
    ["c", { url: "https://github.com/o/r/pull/3", number: 3 }],
  ]);
  const read: string[] = [];
  let release: () => void = () => undefined;
  let missing = false;
  let hold = true;
  const refresher = createTaskPullRefresher({
    rows: () => [...rows].map(([id, pull]) => ({ id, pull })),
    read: async (address) => {
      read.push(address);
      if (hold) { hold = false; await new Promise<void>((resolve) => { release = resolve; }); }
      if (missing) return "gh-missing";
      return address.endsWith("/3") ? "gh-error" : { ...rows.get(address.endsWith("/1") ? "a" : "b")!, state: "open", checkedAt: 2_000 };
    },
    save: (id, pull) => rows.set(id, pull),
    now: () => 2_000,
  });
  const first = refresher.refresh("timer");
  const second = refresher.refresh("linked");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(read, ["https://github.com/o/r/pull/1"], "the second call waits for the running pass");
  release();
  await Promise.all([first, second]);
  // The queued "linked" pass reads every row once more after the first; the gh error on #3 left it unread.
  assert.deepEqual(read, ["https://github.com/o/r/pull/1", "https://github.com/o/r/pull/3",
    "https://github.com/o/r/pull/1", "https://github.com/o/r/pull/2", "https://github.com/o/r/pull/3"]);
  assert.equal(rows.get("a")?.checkedAt, 2_000);
  assert.equal(rows.get("c")?.checkedAt, undefined);
  missing = true;
  read.length = 0;
  for (let index = 0; index < TASK_PULL_READS_PER_PASS + 5; index += 1) rows.set("x" + index, { url: "https://github.com/o/r/pull/" + (index + 10), number: index + 10 });
  await refresher.refresh("timer");
  assert.equal(read.length, 1, "no gh: the pass ends at the first read");
});

test("a lane's pull request goes to its own task: at once when its id is known, a scheduled run's when its task is saved", () => {
  const recorded: Array<[string | null, string, string]> = [];
  const known = new Map([["lane-cli", { task: "s-1", file: "project-a.json" }]]);
  const lanes = createLanePullRecorder({ taskOf: (lane) => known.get(lane) ?? null, record: (file, id, address) => recorded.push([file, id, address]) });
  lanes.add("lane-cli", url);
  assert.deepEqual(recorded, [["project-a.json", "s-1", url]]);
  lanes.add("lane-scheduled", url);
  lanes.add("lane-scheduled", url);
  assert.deepEqual(lanes.waiting("lane-scheduled"), [url]);
  lanes.saved("lane-scheduled", "s-2", "project-b.json");
  assert.deepEqual(recorded.at(-1), ["project-b.json", "s-2", url]);
  assert.deepEqual(lanes.waiting("lane-scheduled"), []);
  lanes.add("lane-stopped", url);
  lanes.saved("lane-stopped", null, "project-b.json");
  assert.equal(recorded.length, 2, "a lane that ended without a task records nothing");
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

test("a draft pull request an agent opens from a lane under Allow all is handed to that lane's task", async () => {
  const work = join(scratch, "lane-work");
  const bare = join(scratch, "lane-remote.git");
  const profile = join(scratch, "lane-profile");
  const xdg = join(scratch, "lane-xdg");
  for (const folder of [work, bare, profile, join(xdg, "git")]) mkdirSync(folder, { recursive: true });
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(work, "init", "-q", "-b", "main");
  for (const [key, value] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(work, "config", key!, value!);
  writeFileSync(join(work, "a.txt"), "a\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "initial");
  git(work, "push", "-q", bare, "main");
  // The remote is named like GitHub (so a pull request can be opened for it); the person's own Git configuration sends it here.
  git(work, "remote", "add", "origin", "git@github.com:example/site.git");
  const ssh = fileURLToPath(new URL("./fixtures/fake-git-ssh.mjs", import.meta.url));
  const quote = (path: string) => "'" + path.replaceAll("\\", "/") + "'";
  writeFileSync(join(xdg, "git", "config"), `[core]\n\tsshCommand = ${quote(process.execPath)} ${quote(ssh)} ${quote(bare)}\n[ssh]\n\tvariant = simple\n`);
  const previous = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = xdg;
  try {
    git(work, "fetch", "-q", "origin");
    git(work, "remote", "set-head", "origin", "main");
    git(work, "checkout", "-q", "-b", "feature");
    writeFileSync(join(work, "f.txt"), "f\n");
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "feature work");
    writeFileSync(join(profile, "gh-fixture.json"), JSON.stringify({ responses: [
      { args: "auth status", code: 0, stdout: "" },
      { args: "pr create", code: 0, stdout: url + "\n" },
    ] }));
    const integration = createGitIntegration({
      userData: join(scratch, "lane-data"), fixtureProfile: profile,
      target: () => ({ folder: work, managed: false }), busy: () => false, canAsk: () => true,
      showApproval: () => assert.fail("Allow all opens no card for a draft pull request"), clearPending: () => undefined,
      savedLinks: () => [], linkPull: async () => assert.fail("a lane's pull request is not linked to the open task"), readPublic: async () => null,
      afterBranchChange: () => undefined,
    });
    await integration.handle({ type: "agent-actions", enabled: true });
    const linked: string[] = [];
    const result = await integration.agentFor(() => ({ folder: work, managed: true }), async () => "deny",
      { kind: "publish", remote: "origin", remoteBranch: "feature", pullRequest: { title: "Fixture PR", body: "", base: "main", draft: true } },
      undefined, () => true, undefined, (address) => linked.push(address));
    assert.equal(result.status, "published", JSON.stringify(result));
    assert.deepEqual(linked, [url]);
    assert.match(git(bare, "for-each-ref", "refs/heads/feature"), /refs\/heads\/feature/);
  } finally {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previous;
  }
});
