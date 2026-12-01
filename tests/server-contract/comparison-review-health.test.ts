import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { readReviewProgress, REVIEW_STREAM_TYPE, withReviewProgress } from "@/lib/comparisonReviewProgress";
import { summarizeResponseLatency, type ResponseLatencySample } from "@/lib/responseLatencyCore";

// What an AI Review failure is evidence *of*.
//
// `attemptReview` wraps two very different kinds of failure in one catch: the
// provider rejecting or dropping the call, and Tomverse refusing to make it at
// all -- the user is out of credits, the review is longer than their plan
// allows, a concurrency slot was not free. Only the first says anything about
// the reviewer.
//
// The distinction had no test and both were recorded identically, which broke
// in both directions at once:
//
//   * `recordModelFailure` counts whatever it is given, so a run of credit
//     exhaustions marked a perfectly healthy reviewer as failing; and
//   * COMPARISON_REVIEW_FAILED was missing from PROVIDER_CALL_DIAGNOSTIC_ROOTS
//     -- the drift test listed route files by hand and this call lives in a
//     service -- so a genuine provider outage classified as a local rejection
//     and taught provider health nothing.
//
// These tests assert the two directions separately, because a change that
// fixes one by breaking the other would otherwise look green.

const ROOT = resolve(import.meta.dirname, "..", "..");
const mod = (relativePath: string) =>
  pathToFileURL(resolve(ROOT, relativePath)).href;
const require = createRequire(import.meta.url);

process.env.E2E_DISABLE_DATABASE = "true";
process.env.DATABASE_URL ||=
  "postgresql://e2e:e2e@127.0.0.1:1/e2e?connect_timeout=1";
process.env.DIRECT_URL ||= process.env.DATABASE_URL;
process.env.NEXTAUTH_SECRET ||= "server-contract-test-secret";

type Health = {
  providerFailures: string[];
  modelFailures: string[];
  generateTextCalls: number;
};

const health: Health = {
  providerFailures: [],
  modelFailures: [],
  generateTextCalls: 0,
};

/** What `generateText` does when it is reached. Set per test. */
let generateTextBehaviour: (options: { abortSignal: AbortSignal }) => unknown = () => {
  throw new Error("PROVIDER_EXPLODED");
};
/** What `acquireChatAccess` does. Set per test. */
let acquireBehaviour: (() => never) | null = null;
/**
 * How many times the mocked reservation actually ran.
 *
 * Asserted, because the alternative to a working mock is not "no refusal" but
 * "a different error entirely": without a database the real
 * `acquireChatAccess` throws a Prisma connection error, which is genuinely not
 * a local refusal and is recorded as a provider failure. That would fail this
 * test for a reason that has nothing to do with the contract, and the message
 * would point at the wrong thing.
 */
let acquireCalls = 0;
let settledCalls = 0;
let releasedCalls = 0;
const latencySamples: ResponseLatencySample[] = [];

const original = (relativePath: string) =>
  require(resolve(ROOT, relativePath)) as Record<string, unknown>;

const realChatSecurity = original("lib/chatSecurity.ts");
/**
 * The refusal class from the *same* module copy whose `isChatAccessError` is
 * spread into the mock below. Importing it separately would compare one copy's
 * class against another's predicate, which is the very fragility the predicate
 * exists to remove -- and it would fail here while production was fine.
 */
const ChatAccessError = realChatSecurity.ChatAccessError as new (
  status: number,
  code: string,
  message: string
) => Error;
const realMonitoring = original("lib/providerMonitoring.ts");

// Mocks are installed once: mock.module replaces an ESM registry entry, and
// re-registering does not rebind the module instance the service already
// holds. Per-test behaviour therefore goes through the closures above.
// `createChatBudget` stays real -- it is what decides the figures the service
// then checks -- while everything that needs a database is stubbed. The
// subject under test is which failures reach the health counters, and a
// reservation that cannot be written would fail every case for the same
// uninteresting reason.
mock.module(mod("lib/chatSecurity.ts"), {
  namedExports: {
    ...realChatSecurity,
    acquireChatAccess: async () => {
      acquireCalls += 1;
      if (acquireBehaviour) acquireBehaviour();
      return {
        leaseId: "lease-health-test",
        usageReservation: { reservationId: "reservation-health-test" },
      };
    },
    releaseChatAccess: async () => { releasedCalls++; },
    settleChatUsage: async () => { settledCalls++; return { status: "settled", settledCredits: 1 }; },
    linkChatReservationProviderRequest: async () => undefined,
  },
});

mock.module(mod("lib/providerMonitoring.ts"), {
  namedExports: {
    ...realMonitoring,
    recordProviderFailure: async (
      _provider: unknown,
      code: string
    ) => {
      health.providerFailures.push(code);
    },
    recordModelFailure: async (
      _modelId: unknown,
      _provider: unknown,
      code: string
    ) => {
      health.modelFailures.push(code);
    },
    recordProviderSuccess: async () => undefined,
    recordModelSuccess: async () => undefined,
  },
});

mock.module(mod("lib/responseLatencyStore.ts"), {
  namedExports: { recordResponseLatency: async (_id: string, sample: ResponseLatencySample) => { latencySamples.push(sample); } },
});

mock.module("ai", {
  namedExports: {
    ...(require("ai") as Record<string, unknown>),
    generateText: async (options: { abortSignal: AbortSignal }) => {
      health.generateTextCalls += 1;
      return generateTextBehaviour(options);
    },
  },
});

type Service = {
  runComparisonReview: (
    subject: unknown,
    input: unknown,
    options: { traceId: string; candidates?: unknown[]; onPrimary?: (value: unknown) => void }
  ) => Promise<unknown>;
};
type ModelsModule = { getModel: (id: string) => unknown };

// Loaded lazily rather than at the top level: this file is transformed to CJS,
// where top-level await is not available.
let loaded: { service: Service; reviewer: unknown } | null = null;

const load = async () => {
  if (loaded) return loaded;
  const service = (await import(
    `${mod("lib/comparisonReviewService.ts")}?health=cached`
  )) as Service;
  const models = (await import(mod("lib/models.ts"))) as ModelsModule;
  loaded = { service, reviewer: models.getModel("gpt-5-6-luna") };
  return loaded;
};

const subject = {
  access: {
    kind: "guest" as const,
    subjectKey: "guest:health-test",
    ipKey: "127.0.0.1",
  },
  reviewerPlan: "Free" as const,
};

const input = {
  question: "Which answer is better?",
  responses: [
    {
      messageId: "m1",
      modelId: "gpt-5-6-luna",
      modelName: "GPT-5.6 Luna",
      provider: "openai" as const,
      content: "The first answer explains the trade-off in two sentences.",
    },
    {
      messageId: "m2",
      modelId: "gpt-5-4-mini",
      modelName: "GPT-5.4 mini",
      provider: "openai" as const,
      content: "The second answer lists the same trade-off as bullet points.",
    },
  ],
  reviewMode: "quick" as const,
  includeSynthesis: false,
  language: "en",
};

const run = async () => {
  const { service, reviewer } = await load();
  return service.runComparisonReview(subject, input, {
    traceId: "health-test",
    candidates: [reviewer],
  });
};

const reset = () => {
  health.providerFailures = [];
  health.modelFailures = [];
  health.generateTextCalls = 0;
  acquireCalls = 0;
  settledCalls = 0;
  releasedCalls = 0;
  acquireBehaviour = null;
};

test("a credit refusal is not recorded against the reviewer's health", async () => {
  reset();
  acquireBehaviour = () => {
    throw new ChatAccessError(
      402,
      "CREDIT_BALANCE_INSUFFICIENT",
      "Not enough credits."
    );
  };

  await assert.rejects(run());

  // Nothing was sent, so there is nothing for either counter to learn. The
  // model counter is the one that matters here: it does not filter what it is
  // given, so this used to mark a healthy reviewer as failing.
  assert.equal(acquireCalls, 1, "the reservation seam was not reached");
  assert.deepEqual(health.modelFailures, []);
  assert.deepEqual(health.providerFailures, []);
  assert.equal(health.generateTextCalls, 0);
});

test("a concurrency refusal is likewise not the reviewer's fault", async () => {
  reset();
  acquireBehaviour = () => {
    throw new ChatAccessError(
      429,
      "CHAT_CONCURRENCY_EXCEEDED",
      "A response is already being generated."
    );
  };

  await assert.rejects(run());
  assert.equal(acquireCalls, 1, "the reservation seam was not reached");
  assert.deepEqual(health.modelFailures, []);
  assert.deepEqual(health.providerFailures, []);
});

test("a real provider failure is still recorded, on both counters", async () => {
  reset();
  generateTextBehaviour = () => {
    throw new Error("PROVIDER_EXPLODED");
  };

  await assert.rejects(run());

  // The call went out and failed. Suppressing this to fix the case above would
  // have left AI Review's outages invisible to provider health.
  assert.ok(health.generateTextCalls > 0, "the provider was never called");
  assert.deepEqual(health.providerFailures, ["COMPARISON_REVIEW_FAILED"]);
  assert.deepEqual(health.modelFailures, ["COMPARISON_REVIEW_FAILED"]);
});

const generatedReview = {
  output: {
    consensus: [], differences: [], contradictions: [], missingPoints: [], verificationNeeded: [],
    modelAssessments: [
      { responseId: "A", strengths: [], cautions: [] },
      { responseId: "B", strengths: [], cautions: [] },
    ], synthesis: "", limitations: [],
  },
  usage: { inputTokens: 30, inputTokenDetails: {}, outputTokens: 40 },
  response: { id: "response-test" },
};

test("validated primary is published after settlement while the second reviewer is pending", async () => {
  reset();
  const { service, reviewer } = await load();
  const models = await import(mod("lib/models.ts")) as ModelsModule;
  let finishSecond!: () => void;
  const secondGate = new Promise<void>(resolve => { finishSecond = resolve; });
  let primarySeen!: () => void;
  const primaryGate = new Promise<void>(resolve => { primarySeen = resolve; });
  generateTextBehaviour = async () => {
    if (health.generateTextCalls === 2) await secondGate;
    return generatedReview;
  };
  const run = service.runComparisonReview(subject, input, {
    traceId: "progress-test", candidates: [reviewer, models.getModel("gpt-5-4-mini")],
    onPrimary: () => { assert.equal(settledCalls, 1); assert.equal(releasedCalls, 1); primarySeen(); },
  });
  await primaryGate;
  finishSecond();
  const result = await run as { result: { primary: unknown; secondary: unknown } };
  assert.ok(result.result.primary);
  assert.ok(result.result.secondary);
  assert.equal(health.generateTextCalls, 2);
  assert.equal(acquireCalls, 2);
  assert.equal(settledCalls, 2);
  assert.equal(releasedCalls, 2);
});

test("shared deadline bounds a stalled retry without removing either reviewer", async (t) => {
  const deadlineMode = "COMPARISON_REVIEW_SHARED_DEADLINE_ENABLED";
  const old = process.env[deadlineMode];
  const { service, reviewer } = await load();
  const models = await import(mod("lib/models.ts")) as ModelsModule;
  const deadlines = new Map<AbortSignal, { at: number; controller: AbortController }>();
  let clockMs = 0;
  t.mock.method(AbortSignal, "timeout", (durationMs: number) => {
    const controller = new AbortController();
    deadlines.set(controller.signal, { at: clockMs + durationMs, controller });
    return controller.signal;
  });
  const failureLogs = t.mock.method(console, "error", () => {});
  try {
    for (const [shared, expectedMs] of [[false, 89_000], [true, 45_000]] as const) {
      reset();
      process.env[deadlineMode] = String(shared);
      clockMs = 0;
      let firstShown = false;
      let firstSecondarySignal: AbortSignal;
      generateTextBehaviour = ({ abortSignal }) => {
        if (health.generateTextCalls === 1) return generatedReview;
        assert.ok(firstShown);
        if (health.generateTextCalls === 2) {
          firstSecondarySignal = abortSignal;
          clockMs = 44_000;
          throw Object.assign(new Error("sensitive provider response"), { statusCode: 503 });
        }
        assert.equal(abortSignal === firstSecondarySignal, shared);
        const deadline = deadlines.get(abortSignal)!;
        clockMs = deadline.at;
        deadline.controller.abort(new DOMException("Reviewer deadline", "TimeoutError"));
        throw new Error("wrapped abort with sensitive contents");
      };
      const result = await service.runComparisonReview(subject, input, {
        traceId: "deadline-test", candidates: [reviewer, models.getModel("gpt-5-4-mini")],
        onPrimary: () => { firstShown = true; },
      }) as { result: { primary: unknown; secondary: unknown } };
      assert.ok(result.result.primary);
      assert.equal(result.result.secondary, null);
      assert.equal(clockMs, expectedMs);
      assert.equal(health.generateTextCalls, 3);
      assert.equal(acquireCalls, 2);
      assert.equal(settledCalls, 2);
      assert.equal(releasedCalls, 2);
      const failure = JSON.parse(String(failureLogs.mock.calls.at(-1)?.arguments[0]));
      assert.equal(failure.reviewerModelId, "gpt-5-4-mini");
      assert.equal(failure.failureKind, "deadline");
      assert.equal(failure.errorCategory, "TimeoutError");
      assert.equal(failure.errorCode, "COMPARISON_REVIEW_DEADLINE_EXCEEDED");
      assert.equal(failure.deadlineMode, shared ? "per_reviewer" : "per_request");
      assert.deepEqual(failure.retryTrigger, { errorCategory: "Error", providerStatus: 503 });
      assert.doesNotMatch(JSON.stringify(failure), /sensitive/);
    }
  } finally {
    if (old === undefined) delete process.env[deadlineMode]; else process.env[deadlineMode] = old;
  }
});

test("a provider HTTP error before the app deadline stays attributable to the reviewer", async (t) => {
  reset();
  const { RetryError } = await import("ai");
  const failureLogs = t.mock.method(console, "error", () => {});
  generateTextBehaviour = () => {
    throw new RetryError({ reason: "maxRetriesExceeded", message: "provider response body",
      errors: [Object.assign(new Error("provider response body"), { statusCode: 503 })] });
  };
  await assert.rejects(run());
  const failure = JSON.parse(String(failureLogs.mock.calls.at(-1)?.arguments[0]));
  assert.equal(failure.failureKind, "reviewer_generation");
  assert.equal(failure.providerStatus, 503);
  assert.doesNotMatch(JSON.stringify(failure), /provider response body/);
});

test("a secondary retry within the shared deadline can still complete both reviews", async () => {
  reset();
  const name = "COMPARISON_REVIEW_SHARED_DEADLINE_ENABLED";
  const old = process.env[name];
  process.env[name] = "true";
  try {
    const { service, reviewer } = await load();
    const models = await import(mod("lib/models.ts")) as ModelsModule;
    const signals: AbortSignal[] = [];
    generateTextBehaviour = ({ abortSignal }) => {
      signals.push(abortSignal);
      if (signals.length === 2) throw new Error("temporary provider failure");
      return generatedReview;
    };
    const run = await service.runComparisonReview(subject, input, {
      traceId: "shared-deadline-recovery", candidates: [reviewer, models.getModel("gpt-5-4-mini")],
    }) as { result: { primary: { reviewerModelId: string }; secondary: { reviewerModelId: string } } };
    assert.equal(run.result.primary.reviewerModelId, "gpt-5-6-luna");
    assert.equal(run.result.secondary.reviewerModelId, "gpt-5-4-mini");
    assert.equal(signals.length, 3);
    assert.notEqual(signals[0], signals[1]);
    assert.equal(signals[1], signals[2]);
    assert.equal(settledCalls, 2);
  } finally {
    if (old === undefined) delete process.env[name]; else process.env[name] = old;
  }
});

test("an SDK-wrapped timeout on the first request does not restart the reviewer", async (t) => {
  reset();
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => controller.signal);
  generateTextBehaviour = () => {
    controller.abort(new DOMException("Reviewer deadline", "TimeoutError"));
    throw new Error("provider wrapped the deadline");
  };
  await assert.rejects(run());
  assert.equal(health.generateTextCalls, 1);
  assert.equal(settledCalls, 1);
  assert.equal(releasedCalls, 1);
});

test("parallel mode uses two existing reservation and settlement paths; observer failure cannot stop finalization", async () => {
  reset();
  const old = process.env.COMPARISON_REVIEW_PARALLEL_ENABLED;
  process.env.COMPARISON_REVIEW_PARALLEL_ENABLED = "true";
  try {
    const { service, reviewer } = await load();
    const models = await import(mod("lib/models.ts")) as ModelsModule;
    let bothStarted!: () => void;
    const gate = new Promise<void>(resolve => { bothStarted = resolve; });
    generateTextBehaviour = async () => {
      if (health.generateTextCalls === 2) bothStarted();
      await gate;
      return generatedReview;
    };
    const result = await service.runComparisonReview(subject, input, {
      traceId: "parallel-test", candidates: [reviewer, models.getModel("gpt-5-4-mini")],
      onPrimary: () => { throw new Error("observer failed"); },
    }) as { result: { primary: unknown; secondary: unknown } };
    assert.ok(result.result.primary);
    assert.ok(result.result.secondary);
    assert.equal(health.generateTextCalls, 2);
    assert.equal(acquireCalls, 2);
    assert.equal(settledCalls, 2);
    assert.equal(releasedCalls, 2);
  } finally {
    if (old === undefined) delete process.env.COMPARISON_REVIEW_PARALLEL_ENABLED;
    else process.env.COMPARISON_REVIEW_PARALLEL_ENABLED = old;
  }
});

test("matched sequential and early-start reviews stream the first result and measure both finishes", { timeout: 5_000 }, async (t) => {
  const parallelFlag = "COMPARISON_REVIEW_PARALLEL_ENABLED";
  const deadlineFlag = "COMPARISON_REVIEW_SHARED_DEADLINE_ENABLED";
  const previous = { [parallelFlag]: process.env[parallelFlag], [deadlineFlag]: process.env[deadlineFlag] };
  const { service } = await load();
  const models = await import(mod("lib/models.ts")) as ModelsModule;
  const reviewerIds = ["mistral-medium-3-1", "qwen3.7-plus"];
  const candidates = reviewerIds.map(models.getModel);
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const order = t.mock.method(require("node:crypto") as typeof import("node:crypto"), "randomInt", () => 0);
  syncBuiltinESMExports();
  latencySamples.length = 0;
  const results = [];
  try {
    process.env[deadlineFlag] = "false";
    for (const parallel of [false, true]) {
      reset();
      process.env[parallelFlag] = String(parallel);
      clock = 0;
      const primary = { started: Promise.withResolvers<void>(), finish: Promise.withResolvers<void>(), duration: 20 };
      const secondary = { started: Promise.withResolvers<void>(), finish: Promise.withResolvers<void>(), duration: 70 };
      generateTextBehaviour = async () => {
        const reviewer = health.generateTextCalls === 1 ? primary : secondary;
        const begin = clock;
        reviewer.started.resolve();
        await reviewer.finish.promise;
        clock = begin + reviewer.duration;
        return generatedReview;
      };
      const request = new Request("https://tomverse.test/review", { headers: { accept: REVIEW_STREAM_TYPE } });
      const response = withReviewProgress(request, async publish => Response.json(await service.runComparisonReview(subject, input, {
        traceId: "matched-review-execution", candidates, onPrimary: publish,
      })));
      try {
        await primary.started.promise;
        if (parallel) await secondary.started.promise;
        assert.equal(health.generateTextCalls, parallel ? 2 : 1);
        primary.finish.resolve();
        const displayed = Promise.withResolvers<unknown>();
        const final = readReviewProgress(await response, displayed.resolve);
        const partial = await displayed.promise as { result: { primary: { reviewerModelId: string }; secondary: unknown } };
        assert.equal(partial.result.primary.reviewerModelId, reviewerIds[0]);
        assert.equal(partial.result.secondary, null);
        assert.equal(clock, primary.duration);
        assert.equal(settledCalls, 1);
        assert.equal(releasedCalls, 1);
        await secondary.started.promise;
        secondary.finish.resolve();
        const result = await final as { result: { primary: { reviewerModelId: string }; secondary: { reviewerModelId: string } } };
        assert.deepEqual(result.result.primary, partial.result.primary);
        assert.deepEqual([result.result.primary.reviewerModelId, result.result.secondary.reviewerModelId], reviewerIds);
        assert.equal(health.generateTextCalls, 2);
        assert.equal(acquireCalls, 2);
        assert.equal(settledCalls, 2);
        assert.equal(releasedCalls, 2);
        results.push(result);
      } finally {
        primary.finish.resolve();
        secondary.finish.resolve();
      }
    }
    assert.deepEqual(results[0], results[1]);
    const { groups } = summarizeResponseLatency(latencySamples);
    assert.deepEqual(groups.map(group => [group.context?.reviewExperiment, group.timings.firstReviewMs.p50Ms, group.timings.reviewMs.p50Ms]), [
      [{ executionMode: "sequential", deadlineMode: "per_request" }, 20, 90],
      [{ executionMode: "parallel", deadlineMode: "per_request" }, 20, 70],
    ]);
  } finally {
    order.mock.restore();
    syncBuiltinESMExports();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});
