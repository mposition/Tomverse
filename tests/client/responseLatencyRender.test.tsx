import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ResponseLatencyEvidenceView } from "@/components/admin/ResponseLatencyEvidenceView";
import { AutoRouterTunables } from "@/components/admin/AdminAutoRouterTunables";
import { AutoLlmRouterCallStatistics } from "@/components/admin/AdminAdaptiveStatisticsPanel";
import { responseLatencyContext, summarizeResponseLatency, type ResponseLatencyEvidence, type ResponseLatencySample } from "@/lib/responseLatencyCore";

const evidence: ResponseLatencyEvidence = {
  status: "available", windowDays: 7, truncated: false,
  ...summarizeResponseLatency([1000, 2000, 3000].map(firstContentMs => ({
    product: "chat", mode: "auto", modelId: null, provider: null,
    source: "client", outcome: "completed", timings: { firstContentMs, completionMs: firstContentMs + 4000 },
  }))),
};

test("the optimizer shows the current base deadline even with no stored override", () => {
  const settings = { autoApply: false, routerTimeoutMs: null, excluded: [] };
  const render = (effectiveBaseTimeoutMs?: number) => renderToStaticMarkup(createElement(AutoRouterTunables, {
    settings: { ...settings, effectiveBaseTimeoutMs }, busy: false, send: () => {},
  }));
  assert.match(render(7_000), /data-testid="admin-auto-router-base-timeout"/);
  assert.match(render(7_000), /Current base router deadline 7000 ms/);
  assert.doesNotMatch(render(), /admin-auto-router-base-timeout/);
});

test("router call statistics show the recorded timeout rate beside the call p50 and p90", () => {
  const html = renderToStaticMarkup(createElement(AutoLlmRouterCallStatistics, {
    stats: { decisions: 304, timeouts: 7, errors: 0, latencyMs: { p50: 3656, p90: 5173 }, truncated: true },
  }));
  assert.match(html, /7 \/ 304 \(2\.3%\)/);
  assert.match(html, /3656\.0 ms \/ 5173\.0 ms/);
  assert.match(html, /Other recorded errors/);
  assert.match(html, /row limit was reached/);
});

test("router call statistics distinguish unavailable, empty and zero-timeout measurements", () => {
  const render = (stats: Parameters<typeof AutoLlmRouterCallStatistics>[0]["stats"]) =>
    renderToStaticMarkup(createElement(AutoLlmRouterCallStatistics, { stats }));
  const empty = { decisions: 0, timeouts: 0, errors: 0, latencyMs: { p50: null, p90: null }, truncated: false };
  assert.match(render(null), /could not be loaded/);
  assert.match(render(empty), /No Router calls were recorded/);
  assert.doesNotMatch(render(empty), /0\.0%/);
  assert.match(render({ ...empty, decisions: 12, latencyMs: { p50: 5, p90: 9 } }), /0 \/ 12 \(0\.0%\)/);
});

test("current timing evidence renders independently with distinct first-content and completion percentiles", () => {
  const html = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, { evidence, current: true, onRefresh: () => {} }));
  assert.match(html, /data-testid="response-latency-current"/);
  assert.match(html, /open=""/);
  assert.match(html, /data-testid="response-latency-refresh"/);
  for (const value of ["p50", "p95", "2.00", "3.00", "6.00", "7.00", "n=3"]) assert.ok(html.includes(value), value);
});

test("historical cycle evidence stays collapsed and unavailable current evidence remains refreshable", () => {
  const historical = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, { evidence }));
  assert.doesNotMatch(historical, /open=""|response-latency-refresh/);
  const unavailable = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, {
    evidence: { status: "unavailable", windowDays: 7 }, current: true, onRefresh: () => {},
  }));
  assert.match(unavailable, /response-latency-refresh/);
  assert.doesNotMatch(unavailable, /<table/);
});

test("rare failures, cancellations, empty turns and primary-only reviews remain visible beyond the group cap", () => {
  const sample: ResponseLatencySample = { product: "chat", mode: "manual", modelId: "model", provider: null,
    source: "server", outcome: "completed", timings: {} };
  const frequent = Array.from({ length: 24 }, (_, index) => ({ ...sample, modelId: `model-${index}` }));
  const summary = summarizeResponseLatency([...frequent, ...frequent,
    { ...sample, source: "client", outcome: "failed" }, { ...sample, source: "client", outcome: "cancelled" },
    { ...sample, outcome: "empty" }, { ...sample, product: "review", mode: "cross_review", outcome: "primary_only" },
  ]);
  assert.equal(summary.omittedGroups, 4);
  assert.ok(summary.groups.every(group => group.outcome === "completed"));
  assert.deepEqual(summary.outcomeCounts, { completed: 48, failed: 1, cancelled: 1, empty: 1, primary_only: 1 });
  const html = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, {
    evidence: { status: "available", windowDays: 7, truncated: false, ...summary },
  }));
  assert.match(html, /data-testid="response-latency-outcome-counts"[^>]*>Measurements by outcome · completed 48 · failed 1 · cancelled 1 · empty 1 · primary_only 1/);
  const legacy = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, {
    evidence: { status: "available", windowDays: 7, truncated: false, ...summary, outcomeCounts: undefined },
  }));
  assert.doesNotMatch(legacy, /response-latency-outcome-counts/);
});

test("cohort labels distinguish recorded server configuration from unknown historical context", () => {
  const context = responseLatencyContext({ RAILWAY_GIT_COMMIT_SHA: "a".repeat(40), CHAT_ROUTER_PARALLEL_CONTEXT_PRECHECK_ENABLED: "true" });
  const contexts = [
    { ...context, trivialRouterArm: "fast_path" as const },
    { ...context, trivialRouterArm: "control" as const },
    { ...context, refinerRouterPreparation: "overlap" as const },
    { ...context, refinerRouterPreparation: "sequential" as const },
    { ...context, refinerRouterPreparation: "overlap" as const, refinerRouterPath: "text" as const },
    undefined,
  ];
  const grouped: ResponseLatencyEvidence = { status: "available", windowDays: 7, truncated: false,
    ...summarizeResponseLatency(contexts.map(value => ({ product: "chat", mode: "auto", source: "server", modelId: "a", provider: "openai", outcome: "completed", context: value, timings: { firstContentMs: 100 } }))) };
  const html = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, { evidence: grouped }));
  assert.equal((html.match(/data-testid="response-latency-context"/g) ?? []).length, 6);
  assert.match(html, /aaaaaaaaaaaa/);
  assert.match(html, /precheck=true/);
  assert.match(html, /preparation overlapped/);
  assert.match(html, /preparation ran in sequence/);
  assert.match(html, /Text chat/);
  assert.match(html, /Router with location detection/);
  assert.match(html, /rule-based fast path/);
  assert.match(html, /ordinary routing/);
  assert.match(html, /not recorded/);
});

test("review timings display execution and deadline modes in separate groups", () => {
  const context = responseLatencyContext({});
  const reviewEvidence: ResponseLatencyEvidence = { status: "available", windowDays: 7, truncated: false,
    ...summarizeResponseLatency((["parallel", "sequential"] as const).map(executionMode => ({
      product: "review", mode: "cross_review", source: "server", modelId: "reviewer", provider: "mistral", outcome: "completed",
      context: { ...context, reviewExperiment: { executionMode, deadlineMode: "per_request" } },
      timings: { firstReviewMs: 20, reviewMs: executionMode === "parallel" ? 70 : 90 },
    }))),
  };
  const html = renderToStaticMarkup(createElement(ResponseLatencyEvidenceView, { evidence: reviewEvidence }));
  assert.match(html, /Parallel reviewers · Separate deadline per generation request/);
  assert.match(html, /Sequential reviewers · Separate deadline per generation request/);
  assert.equal((html.match(/>First review</g) ?? []).length, 2);
  assert.equal((html.match(/>Review processing</g) ?? []).length, 2);
});
