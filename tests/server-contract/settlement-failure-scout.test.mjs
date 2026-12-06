import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * At 00:00 Brisbane the Scout walker asks the app to review the previous
 * Brisbane day's refunded and error-state settlements. The app groups them by
 * cause and one Scout call turns the groups into suggestions the daily product
 * agent picks up (production 2026-12-06: eight refunded turns refused by the
 * tool-loop guard booked $31 of provider cost with no provider call).
 */

const mod = (file) => pathToFileURL(path.resolve(file)).href;
const core = await import(mod("lib/settlementFailureScoutCore.ts"));
const policy = await import(mod("lib/productResearchScoutBrowserPolicy.mjs"));

const row = (over = {}) => ({
  traceId: "t-" + Math.random().toString(36).slice(2, 10),
  source: "chat",
  modelId: "claude-fable-5-2",
  status: "refunded",
  outcome: "empty",
  lastError: null,
  hasProviderRequest: false,
  reservedCostMicroUsd: 8_840_000n,
  settledCostMicroUsd: 8_670_000n,
  usageSource: "fallback_estimator",
  reconciled: false,
  attempts: [{ outcome: "failed_pre_token", failureLayer: "provider", errorClass: "provider_unknown" }],
  ...over,
});

test("the window is the Brisbane day before the run", () => {
  // 2026-12-06 00:00 Brisbane is 2026-12-05 14:00 UTC.
  const at = core.previousBrisbaneDay(new Date("2026-12-05T14:00:30Z"));
  assert.equal(at.day, "2026-12-05");
  assert.equal(at.start.toISOString(), "2026-12-04T14:00:00.000Z");
  assert.equal(at.end.toISOString(), "2026-12-05T14:00:00.000Z");
  assert.equal(core.previousBrisbaneDay(new Date("2026-12-05T13:59:59Z")).day, "2026-12-04");
});

test("the walker step runs at 00:00 Brisbane only", () => {
  assert.equal(policy.SCOUT_SETTLEMENT_RUN_HOUR_UTC, 14);
  assert.equal(policy.scoutSettlementHour(new Date("2026-12-05T14:05:00Z")), true);
  assert.equal(policy.scoutSettlementHour(new Date("2026-12-05T18:00:00Z")), false);
});

test("cancelled turns and clean settlements are not failures", () => {
  assert.equal(core.isSettlementFailure(row({ outcome: "cancelled" })), false);
  assert.equal(core.isSettlementFailure(row({ status: "settled", outcome: "completed" })), false);
  assert.equal(core.isSettlementFailure(row({ status: "settled", outcome: "failed" })), true);
  assert.equal(core.isSettlementFailure(row({ status: "settled", outcome: "completed", reconciled: true })), true);
});

test("failures group by cause, with provider cost booked without a provider call first", () => {
  const groups = core.groupSettlementFailures([
    row({ outcome: "failed", status: "settled", settledCostMicroUsd: 0n, attempts: [{ outcome: "failed_post_token", failureLayer: "stream", errorClass: "stream_aborted" }] }),
    row({ outcome: "failed", status: "settled", settledCostMicroUsd: 0n, attempts: [{ outcome: "failed_post_token", failureLayer: "stream", errorClass: "stream_aborted" }] }),
    row({ outcome: "failed", status: "settled", settledCostMicroUsd: 0n, attempts: [{ outcome: "failed_post_token", failureLayer: "stream", errorClass: "stream_aborted" }] }),
    row(),
    row({ modelId: "gemini-carbon" }),
    row({ outcome: "cancelled" }),
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].tag, "S1");
  assert.equal(groups[0].count, 2);
  assert.deepEqual(groups[0].models, ["claude-fable-5-2", "gemini-carbon"]);
  assert.equal(groups[0].phantomCostMicroUsd, 17_340_000);
  assert.match(groups[0].signature, /attempt=provider\/provider_unknown/);
  assert.equal(groups[1].count, 3);
  assert.equal(groups[1].phantomCostMicroUsd, 0);
  // Cost settled on the provider's own usage is not phantom.
  assert.equal(core.groupSettlementFailures([row({ usageSource: "provider_usage_metadata" })])[0].phantomCostMicroUsd, 0);
});

test("the model sees codes and trace ids, never free text from the stored reason", () => {
  const groups = core.groupSettlementFailures([row({ lastError: "reconcile_failed:user wrote my secret plan here" })]);
  const input = core.settlementFailureInput("2026-12-05", groups);
  assert.equal(input.kind, "catalogue");
  assert.equal(input.subject, core.SETTLEMENT_FAILURE_SUBJECT);
  assert.match(input.signals, /reason=reconcile_failed/);
  assert.doesNotMatch(input.signals, /secret plan/);
  assert.match(input.signals, /provider cost settled without a provider call=\$8\.67/);
});

test("signals stay within the Scout's 4,000 characters", () => {
  const rows = Array.from({ length: 400 }, (_, i) => row({ modelId: `model-${i}`, source: `source-${i}` }));
  const input = core.settlementFailureInput("2026-12-05", core.groupSettlementFailures(rows));
  assert.ok(input.signals.length <= 4000, `signals ${input.signals.length}`);
  assert.match(input.signals, /\[S1\]/);
});

test("only suggestions tagged with a group shown to the model are kept", () => {
  const groups = core.groupSettlementFailures([row()]);
  const suggestion = (title) => ({ title, area: "other", severity: "high", evidence: "e", suggestion: "s" });
  const kept = core.verifiedSettlementIdeas(
    "2026-12-05",
    groups,
    [suggestion("[S1] 도구 단계 거절이 공급자 비용으로 정산됨"), suggestion("[S9] 없는 그룹"), suggestion("태그 없음"), suggestion("[S1] 이미 있음")],
    ["[S1] 이미 있음"],
  );
  assert.equal(kept.length, 1);
  assert.match(kept[0].evidence, /^\[S1\] 2026-12-05 · n=1/);
});

test("the route sits behind the Scout's switch and secret", () => {
  const route = readFileSync("app/api/internal/product-research/scout/settlement-failures/route.ts", "utf8");
  assert.match(route, /isProductResearchRouteEnabled\(process\.env, PRODUCT_RESEARCH_SCOUT_SWITCH_ENV\)/);
  assert.match(route, /isProductResearchRouteAuthorized\(req, process\.env, PRODUCT_RESEARCH_SCOUT_SECRET_ENV\)/);
});
