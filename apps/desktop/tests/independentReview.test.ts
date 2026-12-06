import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Gateway, resolveEndpoint } from "../../tomverse-cli/src/runtime.js";
import { DEFAULT_MODELS, FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { checkedReviewCandidate, differentReviewProvider, independentReviewProviders, prePublishReview, publishReviewNote, restoreIndependentReview, reviewFindingsNext, reviewHasPassedChecks, saveIndependentReview } from "../src/host/independent-review-core";
import { deleteTaskReview, readCodeHistoryDisplay, readTaskReview, saveTaskReview, taskReviewOwner, writeCodeHistoryDisplay } from "../src/host/code-history-display";
import { cleanText } from "../src/host/journal-view";
import type { AgentGitGate, AgentGitResult, AgentReviewRequest } from "../src/git-actions-contract";
import type { IndependentReviewCandidate } from "../src/independent-review-contract";
import type { ReviewModelResult } from "../src/review-contract";
import { describeGitResult } from "../src/host/provider-cli-github";
import { claudeArguments } from "../src/host/provider-cli-exec";
import { cliPermissionPlan } from "../src/provider-cli-exec-contract";
import { createIndependentReviews, gateAgentGit, reviewThroughApi, reviewThroughCli } from "../src/host/independent-review-host";

const diff = "diff --git a/example.ts b/example.ts\n-old\n+new";
const signal = () => new AbortController().signal;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const goodResult = { modelId: "reviewer", modelName: "Reviewer", status: "ok", summary: "One issue", findings: [] } as const;
const reply = JSON.stringify({ summary: "Looks good", findings: [] });

test("independence uses observed providers and excludes all contributors", () => {
  const authors = independentReviewProviders([
    { purpose: "agent", state: "complete", model: "routed-one" },
    { purpose: "agent", state: "complete", model: "refused", httpStatus: 429 },
    { purpose: "subagent", state: "complete", catalogProvider: "zhipu" },
    { purpose: "compact", state: "complete", catalogProvider: "google" },
  ], undefined, (id) => id === "routed-one" ? "openai" : undefined);
  assert.deepEqual(authors, ["openai", "zhipu"]);
  assert.equal(differentReviewProvider("codex", authors), false);
  assert.equal(differentReviewProvider("z-ai", authors), false);
  assert.equal(differentReviewProvider("openrouter", authors), false);
  assert.equal(differentReviewProvider("anthropic", authors), true);
  assert.deepEqual(independentReviewProviders([{ purpose: "agent", state: "complete" }], undefined, () => undefined), []);
});

test("a green verification is required, and credentials or an incomplete diff never produce a request", () => {
  const check = (command: string, exitCode: number) => ({ command, exitCode, state: "done" });
  assert.equal(reviewHasPassedChecks([check("git status", 0)]), false);
  assert.equal(reviewHasPassedChecks([check("npm test", 1), check("npm test", 0)]), true);
  assert.equal(reviewHasPassedChecks([check("npm test", 0), check("npm run lint", 2)]), false);
  assert.equal(reviewHasPassedChecks([{ command: "cargo test", state: "running" }]), false);
  assert.deepEqual(checkedReviewCandidate("cli", diff, []), { route: "cli", reason: "author" });
  assert.deepEqual(checkedReviewCandidate("api", "a".repeat(121_000), ["openai"]), { route: "api", reason: "diff" });
  const fakeSecret = "tvk_" + "a".repeat(24);
  assert.deepEqual(checkedReviewCandidate("api", diff + fakeSecret, ["openai"]), { route: "api", reason: "secret" });
});

test("a failed review waits for a choice, retries the immutable diff, and supports switching routes", async () => {
  let owner = "one";
  const inputs: Array<{ route: string; diff: string }> = [];
  const reviews = createIndependentReviews({ owner: () => owner, changed: () => undefined,
    async run(input, _signal, name) {
      inputs.push(input);
      name("Reviewer");
      return inputs.length === 1 ? { reason: "no-cli" } : { result: { ...goodResult, findings: [] } };
    },
  });
  reviews.finish("task", "root", { route: "cli", providers: ["openai"], diff }, signal());
  await tick();
  assert.deepEqual(reviews.view("task", "root"), { status: "failed", route: "cli", reason: "no-cli", reviewer: "Reviewer", canRetry: true, canSwitch: true });
  assert.equal(inputs.length, 1);
  owner = "two";
  assert.equal(reviews.decide("task", "root", "retry-api"), false);
  owner = "one";
  assert.equal(reviews.decide("task", "root", "retry-api"), true);
  assert.equal(reviews.decide("task", "root", "retry-api"), false);
  await tick();
  assert.deepEqual(inputs.map(({ route, diff: value }) => [route, value]), [["cli", diff], ["api", diff]]);
  assert.equal(reviews.view("task", "root")?.status, "done");
});

test("an unresolved API charge is not submitted again, and decline discards the retry", async () => {
  let count = 0;
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run({ route }) { count++; return { reason: route === "api" ? "api-unconfirmed" : "no-cli" }; },
  });
  reviews.finish("task", "root", { route: "api", providers: ["openai"], diff }, signal());
  await tick();
  assert.equal(reviews.decide("task", "root", "retry"), false);
  assert.equal(reviews.decide("task", "root", "retry-api"), false);
  assert.equal(reviews.decide("task", "root", "retry-cli"), true);
  await tick();
  assert.equal(reviews.decide("task", "root", "retry-api"), false);
  assert.equal(reviews.decide("task", "root", "skip"), true);
  assert.equal(count, 2);
  assert.equal(reviews.view("task", "root")?.status, "skipped");
});

test("the API runs one independent model request through the existing Code gateway", async (t) => {
  const gateway = await new FakeGateway({ models: DEFAULT_MODELS, script: () => ({ text: reply }) }).start();
  t.after(() => gateway.stop());
  const endpoint = resolveEndpoint({ endpoint: gateway.base, allowInsecureLocalhost: true }, {});
  const result = await reviewThroughApi({ route: "api", providers: ["openai"], diff }, {
    signal: signal(), reviewer: () => undefined, key: TEST_KEY, gateway: () => new Gateway(endpoint, TEST_KEY),
  });
  assert.ok("result" in result, JSON.stringify(result));
  assert.equal(result.result.summary, "Looks good");
  assert.equal(result.result.modelId, "fake-small");
  assert.equal(gateway.completions.length, 1);
  assert.equal(gateway.completions[0]?.body.model, "fake-small");
  assert.match(JSON.stringify(gateway.completions[0]?.body.messages), /example\.ts/);
});

test("an API response from the author model does not count as independent", async (t) => {
  const gateway = await new FakeGateway({ models: DEFAULT_MODELS,
    script: () => ({ text: reply, routedModelHeader: "fake-coder" }),
  }).start();
  t.after(() => gateway.stop());
  const endpoint = resolveEndpoint({ endpoint: gateway.base, allowInsecureLocalhost: true }, {});
  assert.deepEqual(await reviewThroughApi({ route: "api", providers: ["openai"], diff }, {
    signal: signal(), reviewer: () => undefined, key: TEST_KEY, gateway: () => new Gateway(endpoint, TEST_KEY),
  }), { reason: "reviewer-independence" });
});

test("Claude disables its built-in tools for diff-only review", () => {
  const argv = claudeArguments({ plan: cliPermissionPlan("anthropic", "read_only"), sessionId: "fixture", diffOnly: true });
  assert.equal(argv[argv.indexOf("--tools") + 1], "");
});

test("a connected CLI gets only the diff from an empty folder and uses its read-only profile", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "tomverse-independent-cli-test-"));
  t.after(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const script = join(temp, "review.mjs");
  await writeFile(script, `
    import { readdirSync } from "node:fs";
    let prompt = "";
    process.stdin.on("data", chunk => { prompt += chunk; });
    process.stdin.on("end", () => {
      if (!prompt.includes("example.ts") || readdirSync(".").length ||
          !process.argv.includes("read-only") || !process.argv.includes("shell_tool")) process.exit(1);
      console.log(JSON.stringify({type:"item.completed", item:{id:"answer",type:"agent_message",text:${JSON.stringify(reply)}}}));
      console.log(JSON.stringify({type:"turn.completed"}));
    });
  `);
  const resolved: string[] = [];
  const result = await reviewThroughCli({ route: "cli", providers: ["anthropic"], diff }, {
    providers: ["anthropic", "openai"], signal: signal(), reviewer: () => undefined,
    async resolve(provider) { resolved.push(provider); return { file: process.execPath, args: [script] }; },
  });
  assert.deepEqual(resolved, ["openai"]);
  assert.ok("result" in result, JSON.stringify(result));
  assert.equal(result.result.summary, "Looks good");
  assert.deepEqual(await readdir(temp), ["review.mjs"]);
});

const finding = (severity: "critical" | "high" | "medium" | "low" | "info", file = "a.ts") => ({ file, line: 3, endLine: null, severity, description: `${severity} problem`, suggestion: null });
const proposal = (candidate: IndependentReviewCandidate, taskId = "task"): AgentReviewRequest => ({ taskId, root: "root", candidate });
const published = { status: "published", remote: "origin", branch: "feature", sha: "a".repeat(40) } as const;

test("a review's verdict for the agent lists the most severe findings first and is bounded", () => {
  assert.deepEqual(publishReviewNote({ status: "done", route: "api", reviewer: "Reviewer", result: { ...goodResult, findings: [] } }), { status: "clean", reviewer: "Reviewer" });
  const note = publishReviewNote({ status: "done", route: "api", reviewer: "Reviewer",
    result: { ...goodResult, findings: [finding("low"), finding("critical", "b.ts"), ...Array.from({ length: 20 }, () => finding("info"))] } });
  assert.equal(note.status, "findings");
  if (note.status !== "findings") return;
  assert.equal(note.findings.length, 12);
  assert.deepEqual(note.findings.slice(0, 2).map(({ severity, file }) => [severity, file]), [["critical", "b.ts"], ["low", "a.ts"]]);
  assert.equal(note.next, reviewFindingsNext);
  assert.deepEqual(publishReviewNote({ status: "failed", route: "api", reason: "no-api", canRetry: true }), { status: "skipped", reason: "no-api" });
  assert.deepEqual(publishReviewNote({ status: "running", route: "api" }), { status: "skipped", reason: "interrupted" });
  assert.deepEqual(publishReviewNote(undefined), { status: "skipped", reason: "interrupted" });
});

test("a task that ended with the changes already reviewed before its pull request is not reviewed again", async () => {
  const diffs: string[] = [];
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(input, _signal, name) { diffs.push(input.diff); name("Reviewer"); return { result: { ...goodResult, findings: [] } }; } });
  const candidate: IndependentReviewCandidate = { route: "api", providers: ["openai"], diff };
  const view = await reviews.review("task", "root", candidate, signal());
  assert.equal(view?.status, "done");
  // The run's end reads the same changes: the review that is already there stays as it is.
  reviews.finish("task", "root", candidate, signal());
  await tick();
  assert.equal(diffs.length, 1);
  assert.equal(reviews.view("task", "root")?.status, "done");
  // A later run asking about the same changes gets the review back; that run sent nothing, so its end reviews a new change.
  assert.equal((await reviews.review("task", "root", candidate, signal()))?.status, "done");
  assert.equal(diffs.length, 1);
  reviews.finish("task", "root", { ...candidate, diff: diff + "\n+later" }, signal());
  await tick();
  assert.deepEqual(diffs, [diff, diff + "\n+later"]);
});

test("a change made after a paid API review in the same run waits for the person, and the next run is sent as usual", async () => {
  const diffs: string[] = [];
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(input, _signal, name) { diffs.push(input.diff); name("Reviewer"); return { result: { ...goodResult, findings: [] } }; } });
  const candidate: IndependentReviewCandidate = { route: "api", providers: ["openai"], diff, run: "r1" };
  assert.equal((await reviews.review("task", "root", candidate, signal()))?.status, "done");
  reviews.finish("task", "root", { ...candidate, diff: diff + "\n+more" }, signal());
  await tick();
  assert.deepEqual(reviews.view("task", "root"), { status: "failed", route: "api", reason: "api-again", canRetry: true, canSwitch: true });
  assert.deepEqual(diffs, [diff]);
  assert.equal(reviews.decide("task", "root", "retry"), true);
  await tick();
  assert.deepEqual(diffs, [diff, diff + "\n+more"]);
  assert.equal((await reviews.review("task", "root", { ...candidate, run: "r2", diff: diff + "\n+next" }, signal()))?.status, "done");
  assert.equal(diffs.length, 3);
  // Many other tasks pushing this one's entry out of the bounded map do not make the run forget the review it already sent.
  for (let i = 0; i < 50; i++) reviews.finish("other-" + i, "root", { route: "api", reason: "no-checks" }, signal());
  reviews.finish("task", "root", { ...candidate, run: "r2", diff: diff + "\n+evicted" }, signal());
  await tick();
  assert.equal(reviews.view("task", "root")?.status, "failed");
  assert.equal(diffs.length, 3);
});

test("a run that ends with the changes its pull request review covered closes that run, so the next run's review is sent", async () => {
  const diffs: string[] = [];
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(input, _signal, name) { diffs.push(input.diff); name("Reviewer"); return { result: { ...goodResult, findings: [] } }; } });
  const candidate: IndependentReviewCandidate = { route: "api", providers: ["openai"], diff };
  assert.equal((await reviews.review("task", "root", candidate, signal()))?.status, "done");
  reviews.finish("task", "root", candidate, signal());
  await tick();
  assert.equal((await reviews.review("task", "root", { ...candidate, diff: diff + "\n+next" }, signal()))?.status, "done");
  assert.deepEqual(diffs, [diff, diff + "\n+next"]);
});

test("a connected CLI reviews the changes again at the run's end, and an unresolved API charge before the pull request stays unresolved", async () => {
  const routes: string[] = [];
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(input) { routes.push(input.route); return input.route === "api" ? { reason: "api-unconfirmed" } : { result: { ...goodResult, findings: [] } }; } });
  assert.equal((await reviews.review("task", "root", { route: "cli", providers: ["openai"], diff }, signal()))?.status, "done");
  reviews.finish("task", "root", { route: "cli", providers: ["openai"], diff: diff + "\n+more" }, signal());
  await tick();
  assert.deepEqual(routes, ["cli", "cli"]);
  routes.length = 0;
  assert.equal((await reviews.review("other", "root", { route: "api", providers: ["openai"], diff }, signal()))?.status, "failed");
  reviews.finish("other", "root", { route: "api", providers: ["openai"], diff: diff + "\n+more" }, signal());
  await tick();
  assert.deepEqual(reviews.view("other", "root"), { status: "failed", route: "api", reason: "api-unconfirmed", canRetry: false, canSwitch: true });
  assert.equal(reviews.decide("other", "root", "retry-api"), false);
  assert.equal(reviews.decide("other", "root", "retry-cli"), true);
  await tick();
  assert.deepEqual(routes, ["api", "cli"]);
});

test("a review the run's end stopped is dropped without a verdict", async () => {
  const abort = new AbortController();
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    run: (_input, runSignal) => new Promise((resolve) => runSignal.addEventListener("abort", () => resolve({ result: { ...goodResult, findings: [] } }), { once: true })) });
  const pending = reviews.review("task", "root", { route: "api", providers: ["openai"], diff }, abort.signal);
  await tick();
  abort.abort();
  assert.equal(await pending, undefined);
});

test("findings of the review before a pull request hold the push back, anything else lets the card open", async () => {
  const verdicts: Array<ReviewModelResult["findings"]> = [[finding("high")], [], []];
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(_input, _signal, name) { name("Reviewer"); return { result: { ...goodResult, findings: verdicts.shift() ?? [] } }; } });
  const deps = { reviews, stopped: () => false };
  // A connected CLI: a second API review in the same task would wait for the person (see the test above).
  const candidate = (text: string): IndependentReviewCandidate => ({ route: "cli", providers: ["openai"], diff: diff + text });
  let pushes = 0;
  const run = async (): Promise<AgentGitResult> => { pushes++; return published; };

  const held = await gateAgentGit(deps, proposal(candidate("1")), signal(), undefined, run);
  assert.equal(held.status, "error");
  assert.equal(held.status === "error" && held.code, "review-findings");
  assert.equal(held.status === "error" && held.review?.status, "findings");
  assert.equal(pushes, 0);
  assert.match(describeGitResult(held), /^Git · review-findings · .*1 issue\(s\).*nothing was pushed and no card was shown\.\n- high a\.ts:3 · high problem$/s);

  const clean = await gateAgentGit(deps, proposal(candidate("2")), signal(), () => true, run);
  assert.deepEqual(clean, { ...published, review: { status: "clean", reviewer: "Reviewer" } });
  assert.match(describeGitResult(clean), /\nReview · no findings · Reviewer$/);

  const unreviewed = await gateAgentGit(deps, proposal({ route: "api", reason: "no-checks" }), signal(), undefined, run);
  assert.deepEqual(unreviewed, { ...published, review: { status: "skipped", reason: "no-checks" } });
  assert.match(describeGitResult(unreviewed), /\nReview · not reviewed · no-checks$/);
  assert.equal(pushes, 2);

  // A proposal without changes to send, or a task with no live owner, goes straight to the card; a result that is not a push is left alone.
  assert.deepEqual(await gateAgentGit(deps, undefined, signal(), undefined, run), published);
  assert.deepEqual(await gateAgentGit(deps, proposal(candidate("3")), undefined, undefined, run), published);
  assert.deepEqual(await gateAgentGit(deps, proposal({ route: "api", reason: "dirty" }), signal(), undefined, async () => ({ status: "denied" })), { status: "denied" });
});

test("a run that stopped during the review gets no result that could push", async () => {
  let live = true;
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(_input, _signal, name) { name("Reviewer"); live = false; return { result: { ...goodResult, findings: [] } }; } });
  let pushes = 0;
  const result = await gateAgentGit({ reviews, stopped: () => false }, proposal({ route: "api", providers: ["openai"], diff }), signal(), () => live,
    async () => { pushes++; return published; });
  assert.deepEqual(result, { status: "error" });
  assert.equal(pushes, 0);
  // A sign-out that cancels the review while the lane still looks active publishes nothing either.
  let signingOut = false;
  const outReviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(_input, _signal, name) { name("Reviewer"); signingOut = true; return { reason: "provider" }; } });
  const out = await gateAgentGit({ reviews: outReviews, stopped: () => signingOut }, proposal({ route: "cli", providers: ["openai"], diff }), signal(), () => true,
    async () => { pushes++; return published; });
  assert.deepEqual(out, { status: "error" });
  assert.equal(pushes, 0);
});

test("an API request cut off by a stop leaves the charge unresolved for the task, and a review that never sent one is not counted", async () => {
  const sent: string[] = [];
  let mode: "cut" | "secret" | "ok" = "cut";
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(input, runSignal, name) {
      if (mode === "secret") return { reason: "no-api" };
      name("Reviewer");
      sent.push(input.diff);
      if (mode === "cut") { await new Promise((resolve) => runSignal.addEventListener("abort", resolve, { once: true })); return { reason: "provider" }; }
      return { result: { ...goodResult, findings: [] } };
    } });
  const stop = new AbortController();
  const pending = reviews.review("task", "root", { route: "api", providers: ["openai"], diff }, stop.signal);
  await tick();
  stop.abort();
  assert.equal(await pending, undefined);
  // The entry went with the stop; a later run of the same task still does not send the API on its own.
  mode = "ok";
  reviews.finish("task", "root", { route: "api", providers: ["openai"], diff: diff + "\n+later" }, signal());
  await tick();
  assert.deepEqual(reviews.view("task", "root"), { status: "failed", route: "api", reason: "api-unconfirmed", canRetry: false, canSwitch: true });
  assert.deepEqual(sent, [diff]);
  // No eligible API model: nothing was sent, so the run's end reviews its changes as usual.
  mode = "secret";
  assert.equal((await reviews.review("other", "root", { route: "api", providers: ["openai"], diff }, signal()))?.status, "failed");
  mode = "ok";
  reviews.finish("other", "root", { route: "api", providers: ["openai"], diff: diff + "\n+more" }, signal());
  await tick();
  assert.equal(reviews.view("other", "root")?.status, "done");
  assert.deepEqual(sent, [diff, diff + "\n+more"]);
});

test("the proposal after held findings is reviewed again and goes to the person's card unless that review is clean", async () => {
  const verdicts: Array<ReviewModelResult["findings"]> = [[finding("high")], []];
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(_input, _signal, name) { name("Reviewer"); return { result: { ...goodResult, findings: verdicts.shift() ?? [] } }; } });
  const gates: AgentGitGate[] = [];
  const run = async (gate: AgentGitGate): Promise<AgentGitResult> => { gates.push(gate); return published; };
  const head = "b".repeat(40);
  const again = (text: string) => ({ ...proposal({ route: "cli", providers: ["openai"], diff: diff + text, head }), again: true as const });
  const stillFindings = await gateAgentGit({ reviews, stopped: () => false }, again("1"), signal(), () => true, run);
  assert.equal(stillFindings.status, "published");
  assert.equal(stillFindings.status === "published" && stillFindings.review?.status, "findings");
  assert.equal((await gateAgentGit({ reviews, stopped: () => false }, again("2"), signal(), () => true, run)).status, "published");
  // Nothing left to review after held findings still goes to the card.
  await gateAgentGit({ reviews, stopped: () => false }, { ...proposal({ route: "cli", reason: "diff" }), again: true }, signal(), () => true, run);
  // The reviewed commit is the only one Allow all may push.
  assert.deepEqual(gates, [{ cardOnly: true, head }, { cardOnly: false, head }, { cardOnly: true }]);
});

test("only a publish that opens a pull request carries its changes, and findings hold it back once, then mark the next proposal", async () => {
  const candidate: IndependentReviewCandidate = { route: "cli", providers: ["openai"], diff };
  let reads = 0;
  const publish = (id: string | null, routed = true) => prePublishReview({ route: routed ? "cli" : undefined, taskId: () => id, root: "root",
    candidate: async () => { reads++; return candidate; } });
  const pr = { kind: "publish", pullRequest: { title: "t" } };
  const gate = publish("task");
  assert.equal(await gate.request({ kind: "commit" }), undefined);
  assert.equal(await gate.request({ kind: "publish" }), undefined);
  assert.equal(reads, 0);
  assert.deepEqual(await gate.request(pr), { taskId: "task", root: "root", candidate: { ...candidate, run: gate.run } });
  assert.equal(gate.settle({ status: "error", code: "review-findings" }), true);
  // The proposal after the fixes is reviewed again but marked, so the gate does not hold it a second time.
  assert.deepEqual(await gate.request(pr), { taskId: "task", root: "root", candidate: { ...candidate, run: gate.run }, again: true });
  assert.equal(await publish(null).request(pr), undefined);
  assert.equal(await publish("task", false).request(pr), undefined);
  const open = publish("task");
  assert.equal(open.settle({ status: "denied" }), false);
  assert.equal(open.settle(null), false);
  assert.ok(await open.request(pr));
});

test("after held findings a proposal with nothing left to review keeps its mark", async () => {
  let empty = false;
  const gate = prePublishReview({ route: "cli", taskId: () => "task", root: "root",
    candidate: async () => (empty ? undefined : { route: "cli", providers: ["openai"], diff }) });
  const pr = { kind: "publish", pullRequest: { title: "t" } };
  assert.ok(await gate.request(pr));
  gate.settle({ status: "error", code: "review-findings" });
  empty = true;
  assert.deepEqual(await gate.request(pr), { taskId: "task", root: "root", candidate: { route: "cli", reason: "diff" }, again: true });
});

test("a review before a pull request waits for a review of the same changes already running, instead of letting the card open", async () => {
  let release!: (value: { result: ReviewModelResult }) => void;
  let calls = 0;
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(_input, _signal, name) {
      calls++;
      name("Reviewer");
      return calls === 1 ? { reason: "provider" } : new Promise<{ result: ReviewModelResult }>((resolve) => { release = resolve; });
    } });
  const candidate: IndependentReviewCandidate = { route: "cli", providers: ["openai"], diff };
  reviews.finish("task", "root", candidate, signal());
  await tick();
  assert.equal(reviews.decide("task", "root", "retry"), true);
  await tick();
  assert.equal(reviews.view("task", "root")?.status, "running");
  let pushes = 0;
  const gated = gateAgentGit({ reviews, stopped: () => false }, proposal(candidate), signal(), () => true, async () => { pushes++; return published; });
  await tick();
  assert.equal(pushes, 0);
  release({ result: { ...goodResult, findings: [finding("high")] } });
  const result = await gated;
  assert.equal(result.status === "error" && result.code, "review-findings");
  assert.equal(pushes, 0);
  assert.equal(calls, 2);
});

test("changes a paid API review in the same run did not cover go to the person's card, and an unreviewed commit is never bound as the head", async () => {
  const reviews = createIndependentReviews({ owner: () => "one", changed: () => undefined,
    async run(_input, _signal, name) { name("Reviewer"); return { result: { ...goodResult, findings: [] } }; } });
  const gates: AgentGitGate[] = [];
  const run = async (gate: AgentGitGate): Promise<AgentGitResult> => { gates.push(gate); return published; };
  const deps = { reviews, stopped: () => false };
  const first = { route: "api" as const, providers: ["openai"], diff, head: "c".repeat(40), run: "r1" };
  assert.equal((await gateAgentGit(deps, proposal(first), signal(), () => true, run)).status, "published");
  const later = await gateAgentGit(deps, proposal({ ...first, diff: diff + "\n+later", head: "d".repeat(40) }), signal(), () => true, run);
  assert.equal(later.status === "published" && later.review?.status, "skipped");
  assert.deepEqual(gates, [{ cardOnly: false, head: "c".repeat(40) }, { cardOnly: true }]);
});

/** Reviews whose final views go to a display file as main.ts saves them, for the account the test sets. */
function savingReviews(account: { owner: string }, run: Parameters<typeof createIndependentReviews>[0]["run"], key = "secret-connection-key") {
  return createIndependentReviews({ owner: () => account.owner, changed: () => undefined, run,
    save(place, owner, taskId, root, view) {
      const saved = saveIndependentReview(view, (text) => cleanText(text, key));
      if (saved) saveTaskReview(place, taskId, { owner: taskReviewOwner(owner), root, view: saved });
    } });
}
const taskId = "s-20261206-120000-abcdef";

test("the final review of a run is saved with the task, redacted, and read back read-only after a restart for the same account only", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tomverse-saved-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "display.json");
  writeCodeHistoryDisplay(file, { [taskId]: { title: "Kept title" } });
  const account = { owner: "one" };
  const first = savingReviews(account, async (_input, _signal, name) => {
    name("Reviewer");
    return { result: { ...goodResult, summary: "Leaked secret-connection-key and tvk_abcdefghijklmnop", credits: { settled: 1, held: 0, unknown: 0 },
      findings: [{ file: "a.ts", line: 3, endLine: null, severity: "high", description: "Uses tvk_abcdefghijklmnop", suggestion: "Drop secret-connection-key" }] } };
  });
  first.finish(taskId, "root", { route: "api", providers: ["openai"], diff }, signal(), file);
  await tick();
  assert.equal(first.view(taskId, "root")?.status, "done");
  const raw = await readFile(join(dir, "display.reviews", taskId + ".json"), "utf8");
  assert.ok(!raw.includes("secret-connection-key") && !raw.includes("tvk_abcdefghijklmnop") && !raw.includes("credits"));
  assert.equal(readCodeHistoryDisplay(file)[taskId]?.title, "Kept title");

  // A restart: a new host has nothing in memory, and the task shows the saved view, with no way to send the diff again.
  const restarted = savingReviews(account, async () => assert.fail("a saved review is never sent again"));
  assert.equal(restarted.view(taskId, "root"), undefined);
  const view = restoreIndependentReview(readTaskReview(file, taskId, "one", "root"));
  assert.equal(view?.status, "done");
  assert.equal(view?.saved, true);
  assert.equal(view?.status === "done" && view.result.findings[0]?.description, "Uses [credential removed]");
  assert.equal(view?.status === "done" && view.result.credits, undefined);
  assert.equal(restarted.decide(taskId, "root", "retry"), false);
  assert.equal(restarted.decide(taskId, "root", "skip"), false);
  // Another account, or another folder with the same task id, sees nothing.
  assert.equal(readTaskReview(file, taskId, "two", "root"), undefined);
  assert.equal(readTaskReview(file, taskId, "one", "other-root"), undefined);
});

test("a saved failure comes back without retry or switch, and only final views of a run's end are saved", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tomverse-saved-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "display.json");
  const account = { owner: "one" };
  let release!: () => void;
  const reviews = savingReviews(account, async () => {
    await new Promise<void>((resolve) => { release = resolve; });
    return { reason: "api-unconfirmed" };
  });
  // The review before a pull request is not the task's final view until the run ends, and a running one is never saved.
  const publish = reviews.review(taskId, "root", { route: "api", providers: ["openai"], diff, run: "run-1" }, signal());
  await tick();
  reviews.finish(taskId, "root", { route: "api", providers: ["openai"], diff, run: "run-1" }, signal(), file);
  await tick();
  assert.equal(readTaskReview(file, taskId, "one", "root"), undefined);
  release();
  await publish;
  assert.deepEqual(readTaskReview(file, taskId, "one", "root"), { status: "failed", route: "api", reason: "api-unconfirmed" });
  assert.deepEqual(restoreIndependentReview(readTaskReview(file, taskId, "one", "root")),
    { status: "failed", route: "api", reason: "api-unconfirmed", canRetry: false, canSwitch: false, saved: true });

  // A run stopped before its review ended saves nothing, and an account change drops what the old account's review returns.
  const stopped = new AbortController();
  const other = join(dir, "other.json");
  const late = savingReviews(account, async (_input, abort) => {
    await new Promise((resolve) => abort.addEventListener("abort", resolve, { once: true }));
    return { reason: "interrupted" };
  });
  late.finish(taskId, "root", { route: "cli", providers: ["openai"], diff }, stopped.signal, other);
  await tick();
  stopped.abort();
  await tick();
  assert.equal(readTaskReview(other, taskId, "one", "root"), undefined);

  // A task deleted while its review runs keeps nothing: the review's end does not write its view back.
  const deleted = join(dir, "deleted.json");
  let finishLate!: () => void;
  const removed = savingReviews(account, async () => {
    await new Promise<void>((resolve) => { finishLate = resolve; });
    return { result: { ...goodResult, findings: [] } };
  });
  removed.finish(taskId, "root", { route: "cli", providers: ["openai"], diff }, signal(), deleted);
  await tick();
  removed.forget(taskId);
  finishLate();
  await tick();
  assert.equal(readTaskReview(deleted, taskId, "one", "root"), undefined);
  assert.equal(removed.view(taskId, "root"), undefined);
});

test("saved reviews live beside the display data, never grow it, and go with the task", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tomverse-saved-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "display.json");
  writeCodeHistoryDisplay(file, { [taskId]: { title: "Kept" } });
  const huge = "가".repeat(2_000);
  const view = saveIndependentReview({ status: "done", route: "api", reviewer: "Reviewer", result: { ...goodResult, summary: huge,
    findings: Array.from({ length: 100 }, (_, index) => ({ file: huge, line: index + 1, endLine: null, severity: index === 99 ? "critical" : "low",
      description: huge, suggestion: huge })) } }, (text) => text);
  assert.ok(view?.status === "done");
  assert.equal(view.result.findings.length, 30);
  assert.equal(view.result.findings[0]?.severity, "critical");
  assert.equal(view.omitted, 70);
  const restored = restoreIndependentReview(view);
  assert.equal(restored?.status === "done" && restored.omitted, 70);
  assert.equal(saveTaskReview(file, taskId, { owner: taskReviewOwner("one"), root: "root", view }), true);
  assert.deepEqual(readCodeHistoryDisplay(file), { [taskId]: { title: "Kept" } });
  assert.equal(readTaskReview(file, taskId, "one", "root")?.status, "done");
  deleteTaskReview(file, taskId);
  assert.equal(readTaskReview(file, taskId, "one", "root"), undefined);
  // A review file that no longer reads is not shown, and a running view is never saved.
  assert.equal(saveTaskReview(file, taskId, { owner: taskReviewOwner("one"), root: "root", view: { status: "skipped", route: "cli" } }), true);
  const reviewFile = join(dir, "display.reviews", taskId + ".json");
  await writeFile(reviewFile, "{ not json");
  assert.equal(readTaskReview(file, taskId, "one", "root"), undefined);
  assert.equal(saveIndependentReview({ status: "running", route: "api" }, (text) => text), null);
  assert.equal(saveTaskReview(file, "../escape", { owner: taskReviewOwner("one"), root: "root", view: { status: "skipped", route: "cli" } }), false);
});
