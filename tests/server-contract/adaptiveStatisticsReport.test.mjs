import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mock, test } from "node:test";

const root = resolve(import.meta.dirname, "..", "..");
const mod = (path) => pathToFileURL(resolve(root, path)).href;
const calls = [];
let llmRouterRows = [];
const prisma = {
  promptRefinerProductExecutionReceipt: {
    findMany: async (options) => { calls.push(["refiner", options]); return []; },
  },
  routingRun: {
    findMany: async (options) => { calls.push(["router", options]); return []; },
    count: async (options) => { calls.push(["unattributed", options]); return 0; },
  },
  autoRouterDecision: {
    findMany: async (options) => {
      calls.push(["llmRouter", options]);
      if (llmRouterRows === null) throw new Error("router call records unavailable");
      return llmRouterRows;
    },
  },
  chatAttemptUsage: {
    findMany: async () => { throw new Error("empty Router result must not scan usage"); },
  },
};
mock.module(mod("lib/prisma.ts"), { namedExports: { prisma } });

test("the report reads only content-free columns and distinguishes missing denominators", async () => {
  const { getAdaptiveStatisticsReport } = await import(mod("lib/adaptiveStatisticsReport.ts"));
  const report = await getAdaptiveStatisticsReport(7, new Date("2026-10-13T00:00:00.000Z"));
  assert.equal(report.coverage.allChatTurns, null);
  assert.equal(report.coverage.allAutoRequests, null);
  assert.equal(report.coverage.providerUsageTruncated, false);
  assert.deepEqual(report.llmRouter, {
    decisions: 0, timeouts: 0, errors: 0, latencyMs: { p50: null, p90: null }, truncated: false,
  });
  const refiner = calls.find(([name]) => name === "refiner")[1];
  const router = calls.find(([name]) => name === "router")[1];
  assert.equal(refiner.where.completedAt.gte.toISOString(), "2026-10-06T00:00:00.000Z");
  assert.equal(refiner.take, 10_001);
  assert.equal(router.where.mode, "auto");
  assert.equal(router.take, 10_001);
  const llmRouter = calls.find(([name]) => name === "llmRouter")[1];
  assert.equal(llmRouter.where.createdAt.gte.toISOString(), "2026-10-06T00:00:00.000Z");
  assert.equal(llmRouter.where.createdAt.lte.toISOString(), "2026-10-13T00:00:00.000Z");
  assert.deepEqual(llmRouter.where.conversation, { productKey: "chat" });
  assert.equal(llmRouter.take, 2001);
  const selected = JSON.stringify([refiner.select, router.select, llmRouter.select]);
  for (const forbidden of ["content", "prompt", "message", "subjectKey", "traceId", "userId", "conversationId", "requestId"]) {
    assert.equal(selected.includes(`"${forbidden}"`), false, `selected ${forbidden}`);
  }
});

test("call statistics report only explicit timeouts, latency and sample coverage", async () => {
  const { getAdaptiveStatisticsReport } = await import(mod("lib/adaptiveStatisticsReport.ts"));
  const now = new Date("2026-10-13T00:00:00.000Z");
  const row = (outcome, latencyMs) => ({ outcome, latencyMs, ruleModelId: "rule", pickedModelId: outcome === "picked" ? "rule" : null });
  try {
    llmRouterRows = [row("picked", 3656), row("error", 7000), row("timeout", 7000)];
    assert.deepEqual((await getAdaptiveStatisticsReport(30, now)).llmRouter, {
      decisions: 3, timeouts: 1, errors: 1, latencyMs: { p50: 7000, p90: 7000 }, truncated: false,
    });
    const query = calls.filter(([name]) => name === "llmRouter").at(-1)[1];
    assert.equal(query.where.createdAt.gte.toISOString(), "2026-09-13T00:00:00.000Z");
    llmRouterRows = [...Array.from({ length: 2000 }, () => row("picked", 3000)), row("timeout", 7000)];
    assert.deepEqual((await getAdaptiveStatisticsReport(30, now)).llmRouter, {
      decisions: 2000, timeouts: 0, errors: 0, latencyMs: { p50: 3000, p90: 3000 }, truncated: true,
    });
    llmRouterRows = null;
    const unavailable = await getAdaptiveStatisticsReport(30, now);
    assert.equal(unavailable.llmRouter, null);
    assert.equal(unavailable.autoRouter.recordedRuns, 0);
  } finally { llmRouterRows = []; }
});
