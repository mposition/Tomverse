import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import type { ApprovalRequest } from "../src/contract";
import { approvesWithoutCard, createGitIntegration } from "../src/host/git-integration";

const scratch = mkdtempSync(join(tmpdir(), "tomverse-git-integration-"));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, args.join(" ") + ": " + result.stderr);
  return result.stdout.trim();
}

function setup(name: string, allowAll?: () => boolean) {
  const work = join(scratch, name);
  const bare = join(scratch, name + "-remote");
  mkdirSync(work);
  mkdirSync(bare);
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(work, "init", "-q", "-b", "main");
  for (const [key, value] of [["user.name", "T"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git(work, "config", key, value!);
  writeFileSync(join(work, "a.txt"), "a\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "initial");
  git(work, "remote", "add", "origin", bare);
  git(work, "push", "-q", "origin", "main");
  git(work, "remote", "set-head", "origin", "main");
  git(work, "checkout", "-q", "-b", "feature");
  writeFileSync(join(work, "f.txt"), "f\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "feature work");
  const shown: ApprovalRequest[] = [];
  let busy = false;
  let pending = false;
  const integration = createGitIntegration({
    userData: join(scratch, name + "-data"), fixtureProfile: null,
    target: () => ({ folder: work, managed: false }), busy: () => busy, canAsk: () => !pending,
    showApproval: (request) => { shown.push(request); pending = true; },
    clearPending: () => { pending = false; },
    savedLinks: () => [], linkPull: async () => undefined, readPublic: async () => null, afterBranchChange: () => undefined,
    ...(allowAll ? { allowAll } : {}),
  });
  return { work, bare, shown, integration, setBusy: (value: boolean) => { busy = value; } };
}

const remote = (bare: string) => git(bare, "for-each-ref", "refs/heads/");
async function until(condition: () => boolean) {
  for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(condition(), "timed out waiting for the approval card");
}

test("A push opens one approval card, and only the approval window's answer lets it run", async () => {
  const { bare, shown, integration } = setup("user");
  const run = integration.handle({ type: "publish" });
  await until(() => shown.length === 1);
  assert.equal(shown[0]?.git?.kind, "publish");
  assert.equal(shown[0]?.git?.origin, "user");
  assert.equal(shown[0]?.canRemember, false);
  assert.equal(remote(bare).includes("feature"), false, "nothing is pushed while the card is open");
  assert.equal(integration.decide({ id: "someone-else", action: "once" }), false);
  assert.equal(integration.decide({ id: shown[0]!.id, action: "once" }), true);
  const result = await run;
  assert.equal((result as { status: string }).status, "ok");
  assert.match(remote(bare), /refs\/heads\/feature/);
  assert.equal(integration.decide({ id: shown[0]!.id, action: "once" }), false, "an answer is used once");
});

test("A card that is denied, closed or dismissed pushes nothing, and a git card cannot be remembered", async () => {
  const { bare, shown, integration } = setup("denied");
  for (const answer of ["deny", "run", "dismiss"] as const) {
    const before = shown.length;
    const run = integration.handle({ type: "publish" });
    await until(() => shown.length === before + 1);
    if (answer === "dismiss") integration.dismiss(); else integration.decide({ id: shown.at(-1)!.id, action: answer });
    assert.deepEqual(await run, { status: "error", code: "denied" });
  }
  assert.equal(remote(bare).includes("feature"), false);
});

test("The person's own actions wait while a task or another approval is active, and the renderer cannot send its own approval", async () => {
  const { setBusy, integration, shown } = setup("busy");
  setBusy(true);
  assert.deepEqual(await integration.handle({ type: "publish" }), { status: "error", code: "busy" });
  assert.deepEqual(await integration.handle({ type: "commit", message: "x", paths: ["f.txt"] }), { status: "error", code: "busy" });
  await assert.rejects(integration.handle({ type: "publish", approved: true }));
  await assert.rejects(integration.handle({ type: "approve", id: "x" }));
  assert.equal(shown.length, 0);
});

test("The agent's push is off by default; once switched on it opens the same card and cannot answer it", async () => {
  const { bare, shown, integration, setBusy } = setup("agent");
  setBusy(true);
  assert.deepEqual(await integration.agent({ kind: "publish" }), { status: "disabled" });
  assert.deepEqual(await integration.handle({ type: "agent-actions" }), { enabled: false });
  assert.deepEqual(await integration.handle({ type: "agent-actions", enabled: true }), { enabled: true });
  const run = integration.agent({ kind: "publish" });
  await until(() => shown.length === 1);
  assert.equal(shown[0]?.git?.origin, "agent");
  assert.equal(remote(bare).includes("feature"), false);
  integration.decide({ id: shown[0]!.id, action: "once" });
  const result = await run;
  assert.equal(result.status, "published");
  assert.match(remote(bare), /refs\/heads\/feature/);
  assert.deepEqual(await integration.agent({ kind: "publish", approved: true }), { status: "error" });
});

test("An agent's push or commit while another card is open or a task is not idle opens no card and runs nothing", async () => {
  const { work, bare, shown, integration } = setup("agent-busy");
  writeFileSync(join(work, "g.txt"), "g\n");
  assert.deepEqual(await integration.handle({ type: "agent-actions", enabled: true }), { enabled: true });
  const first = integration.agent({ kind: "publish" });
  await until(() => shown.length === 1);
  // A second request while the first card is waiting is refused at once: there is never a queue of cards the person might click through.
  assert.deepEqual(await integration.agent({ kind: "publish" }), { status: "denied", code: "denied" });
  assert.deepEqual(await integration.agent({ kind: "commit", message: "x", paths: ["g.txt"] }), { status: "denied", code: "denied" });
  assert.equal(shown.length, 1);
  // A card that is answered with anything but "once" (here: allow for this run) does not approve, and nothing is remembered for the next push.
  integration.decide({ id: shown[0]!.id, action: "run" });
  assert.deepEqual(await first, { status: "denied", code: "denied" });
  assert.equal(remote(bare).includes("feature"), false);
  const second = integration.agent({ kind: "publish" });
  await until(() => shown.length === 2);
  integration.dismiss();
  assert.deepEqual(await second, { status: "denied", code: "denied" });
  assert.equal(remote(bare).includes("feature"), false, "a push asks again every time");
});

test("Two tasks' pushes are approved on cards of their own: an answer releases that task's push and no other", async () => {
  const one = setup("lane-one");
  const two = setup("lane-two");
  await one.integration.handle({ type: "agent-actions", enabled: true });
  const asked: Array<{ folder: string; request: ApprovalRequest; settle: (action: "once" | "run" | "deny") => void }> = [];
  const lane = (folder: string) => one.integration.agentFor(() => ({ folder, managed: true }),
    (request) => new Promise((resolve) => { asked.push({ folder, request, settle: resolve }); }), { kind: "publish" });
  const first = lane(one.work);
  const second = lane(two.work);
  await until(() => asked.length === 2);
  const cardOf = (folder: string) => asked.find((entry) => entry.folder === folder)!;
  assert.equal(cardOf(one.work).request.git?.origin, "agent");
  assert.notEqual(cardOf(one.work).request.id, cardOf(two.work).request.id);
  assert.notEqual(cardOf(one.work).request.git?.repository, cardOf(two.work).request.git?.repository);
  assert.equal(remote(one.bare).includes("feature") || remote(two.bare).includes("feature"), false, "nothing is pushed while the cards are open");

  cardOf(two.work).settle("once");
  assert.equal(((await second) as { status: string }).status, "published");
  assert.match(remote(two.bare), /refs\/heads\/feature/);
  assert.equal(remote(one.bare).includes("feature"), false, "the other task's push was not released");

  // "Allow for this run" is not an approval of a git card, and a denial pushes nothing.
  cardOf(one.work).settle("run");
  assert.deepEqual(await first, { status: "denied", code: "denied" });
  assert.equal(remote(one.bare).includes("feature"), false);
});

test("a CLI opened on a repository subfolder commits only the selected project's paths", async () => {
  const one = setup("cli-subfolder");
  const sub = join(one.work, "app");
  mkdirSync(sub);
  writeFileSync(join(sub, "a.txt"), "inside");
  writeFileSync(join(one.work, "a.txt"), "outside");
  await one.integration.handle({ type: "agent-actions", enabled: true });
  const target = () => ({ folder: sub, managed: false });
  const result = await one.integration.agentFor(target, async card => {
    assert.deepEqual(card.git?.commit?.files.map(file => file.path), ["app/a.txt"]);
    return "once";
  }, { kind: "commit", message: "Inside project", paths: ["a.txt"] }, () => true);
  assert.equal(result.status, "committed");
  assert.equal(git(one.work, "show", "--pretty=format:", "--name-only", "HEAD"), "app/a.txt");
  const outside = await one.integration.agentFor(target, async () => assert.fail(), { kind: "commit", message: "Outside", paths: ["../a.txt"] }, () => true);
  assert.deepEqual(outside, { status: "error", code: "unknown-path" });
});

test("An interactive provider's opt-in never authorizes the commit and revocation during approval stops it", async () => {
  const one = setup("cli-opt-in");
  writeFileSync(join(one.work, "pending.txt"), "fixture");
  const before = git(one.work, "rev-parse", "HEAD");
  const target = () => ({ folder: one.work, managed: false });
  const action = { kind: "commit", message: "Fixture", paths: ["pending.txt"] };
  const cards: ApprovalRequest[] = [];
  let active = true;
  const result = await one.integration.agentFor(target, async card => {
    cards.push(card);
    if (card.git) active = false;
    return "once";
  }, action, () => active);
  assert.equal(result.status, "denied");
  assert.deepEqual(cards.map(card => [!!card.gitEnable, card.git?.kind, card.inlineCodeApproval, card.atPcOnly]),
    [[true, undefined, true, true], [false, "commit", true, true]]);
  assert.equal(git(one.work, "rev-parse", "HEAD"), before);
});

test("A task's agent git tool stays off until the person switches it on", async () => {
  const one = setup("lane-off");
  assert.deepEqual(await one.integration.agentFor(() => ({ folder: one.work, managed: true }), async () => "once", { kind: "publish" }), { status: "disabled" });
  assert.equal(remote(one.bare).includes("feature"), false);
});

// Built at run time so the repository holds no token-shaped literal.
const fakeToken = () => "gh" + "p_" + "A1b2C3d4".repeat(5);

test("Allow all: the agent's commit and push run without a card, the person's own push still opens one", async () => {
  let allowAll = true;
  const { work, bare, shown, integration } = setup("allow-all", () => allowAll);
  await integration.handle({ type: "agent-actions", enabled: true });
  writeFileSync(join(work, "g.txt"), "g\n");
  assert.equal((await integration.agent({ kind: "commit", message: "Add g", paths: ["g.txt"] })).status, "committed");
  assert.equal((await integration.agent({ kind: "publish" })).status, "published");
  assert.match(remote(bare), /refs\/heads\/feature/);
  assert.equal(shown.length, 0);

  writeFileSync(join(work, "h.txt"), "h\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "more");
  const own = integration.handle({ type: "publish" });
  await until(() => shown.length === 1);
  assert.equal(shown[0]?.git?.origin, "user");
  integration.dismiss();
  assert.deepEqual(await own, { status: "error", code: "denied" });

  allowAll = false;
  const asked = integration.agent({ kind: "publish" });
  await until(() => shown.length === 2);
  assert.equal(shown[1]?.git?.origin, "agent");
  integration.dismiss();
  assert.deepEqual(await asked, { status: "denied", code: "denied" });
});

test("Allow all still shows the card when what would be sent names a credential file or holds a secret", async () => {
  const { work, bare, shown, integration } = setup("allow-all-secret", () => true);
  await integration.handle({ type: "agent-actions", enabled: true });
  writeFileSync(join(work, ".env"), "A=1\n");
  const named = integration.agent({ kind: "commit", message: "env", paths: [".env"] });
  await until(() => shown.length === 1);
  integration.dismiss();
  assert.deepEqual(await named, { status: "denied", code: "denied" });

  writeFileSync(join(work, "config.ts"), "export const token = \"" + fakeToken() + "\";\n");
  const content = integration.agent({ kind: "commit", message: "config", paths: ["config.ts"] });
  await until(() => shown.length === 2);
  integration.dismiss();
  assert.deepEqual(await content, { status: "denied", code: "denied" });

  // A secret committed earlier (by anyone) rides along in the push: the push asks.
  git(work, "add", "config.ts");
  git(work, "commit", "-q", "-m", "by hand");
  const push = integration.agent({ kind: "publish" });
  await until(() => shown.length === 3);
  integration.dismiss();
  assert.deepEqual(await push, { status: "denied", code: "denied" });
  assert.equal(remote(bare).includes("feature"), false);
});

test("A task's push under Allow all runs without asking; a lane that is not Allow all asks", async () => {
  const one = setup("lane-allow-all");
  await one.integration.handle({ type: "agent-actions", enabled: true });
  const target = () => ({ folder: one.work, managed: true });
  const asked: ApprovalRequest[] = [];
  const ask = async (request: ApprovalRequest) => { asked.push(request); return "deny" as const; };
  assert.deepEqual(await one.integration.agentFor(target, ask, { kind: "publish" }, undefined, () => false), { status: "denied", code: "denied" });
  assert.equal(asked.length, 1);
  assert.equal((await one.integration.agentFor(target, ask, { kind: "publish" }, undefined, () => true)).status, "published");
  assert.equal(asked.length, 1);
  assert.match(remote(one.bare), /refs\/heads\/feature/);
});

test("Only an agent's commit, push or draft pull request is approved without a card", () => {
  const publish = (draft?: boolean) => ({ kind: "publish" as const, origin: "agent" as const, repository: "r", publish: {
    remote: { name: "origin", url: "u" }, localBranch: "f", remoteBranch: "f", head: "h", commits: [], moreCommits: 0, uncommitted: 0,
    ...(draft === undefined ? {} : { pullRequest: { repo: "o/r", head: "f", base: "develop", title: "t", body: "", draft } }) } });
  assert.equal(approvesWithoutCard({ kind: "commit", origin: "agent", repository: "r" }), true);
  assert.equal(approvesWithoutCard(publish()), true);
  assert.equal(approvesWithoutCard(publish(true)), true);
  assert.equal(approvesWithoutCard(publish(false)), false);
  assert.equal(approvesWithoutCard({ kind: "commit", origin: "user", repository: "r" }), false);
  assert.equal(approvesWithoutCard({ ...publish(true), origin: "user" }), false);
});
