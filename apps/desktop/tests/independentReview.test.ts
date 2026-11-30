import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Gateway, resolveEndpoint } from "../../tomverse-cli/src/runtime.js";
import { DEFAULT_MODELS, FakeGateway, TEST_KEY } from "../../tomverse-cli/tests/fakeGateway.js";
import { checkedReviewCandidate, differentReviewProvider, independentReviewProviders, reviewHasPassedChecks } from "../src/host/independent-review-core";
import { claudeArguments } from "../src/host/provider-cli-exec";
import { cliPermissionPlan } from "../src/provider-cli-exec-contract";
import { createIndependentReviews, reviewThroughApi, reviewThroughCli } from "../src/host/independent-review-host";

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
