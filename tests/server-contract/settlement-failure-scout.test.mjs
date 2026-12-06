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
  providerCosts: [{ costMicroUsd: 8_670_000, usageSource: "fallback_estimator", costSource: "reservation_settlement", providerReported: false }],
  reconciled: false,
  attempts: [{ outcome: "failed_pre_token", failureLayer: "provider", errorClass: "provider_unknown", dispatched: false }],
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

test("failures group by cause, estimate-settled provider cost first", () => {
  const groups = core.groupSettlementFailures([
    row({ outcome: "failed", status: "settled", providerCosts: [], attempts: [{ outcome: "failed_post_token", failureLayer: "stream", errorClass: "stream_aborted", dispatched: true }] }),
    row({ outcome: "failed", status: "settled", providerCosts: [], attempts: [{ outcome: "failed_post_token", failureLayer: "stream", errorClass: "stream_aborted", dispatched: true }] }),
    row({ outcome: "failed", status: "settled", providerCosts: [], attempts: [{ outcome: "failed_post_token", failureLayer: "stream", errorClass: "stream_aborted", dispatched: true }] }),
    row(),
    row({ modelId: "gemini-carbon" }),
    row({ outcome: "cancelled" }),
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].tag, "S1");
  assert.equal(groups[0].count, 2);
  assert.deepEqual(groups[0].models, ["claude-fable-5-2", "gemini-carbon"]);
  assert.equal(groups[0].estimatedCostMicroUsd, 17_340_000);
  assert.equal(groups[0].dispatched, 0);
  assert.match(groups[0].signature, /attempt=provider\/provider_unknown/);
  assert.equal(groups[1].count, 3);
  assert.equal(groups[1].estimatedCostMicroUsd, 0);
  assert.equal(groups[1].dispatched, 3);
  // Cost settled on the provider's own usage is not an estimate.
  assert.equal(core.groupSettlementFailures([row({ providerCosts: [{ costMicroUsd: 500, usageSource: "provider_usage_metadata", costSource: "provider_usage", providerReported: true }] })])[0].estimatedCostMicroUsd, 0);
});

/*
 * Provider cost accounting is every attempt at its own rates
 * (docs/policy/tomverse-chat-routing.md §7), not the one attempt the user paid
 * for: a fallback turn's primary is a real provider charge too.
 */
test("provider cost is every attempt, with the part priced without provider usage apart", () => {
  const fallback = row({
    providerCosts: [
      { costMicroUsd: 2_000_000, usageSource: "fallback_estimator", costSource: "reserved_upper_bound", providerReported: false },
      { costMicroUsd: 300_000, usageSource: "provider_usage_metadata", costSource: "provider_usage", providerReported: true },
    ],
  });
  const [group] = core.groupSettlementFailures([fallback]);
  assert.equal(group.providerCostMicroUsd, 2_300_000);
  assert.equal(group.estimatedCostMicroUsd, 2_000_000);
  assert.deepEqual(group.costSources, ["fallback_estimator/reserved_upper_bound", "provider_usage_metadata/provider_usage"]);
  const line = core.groupEvidence("2026-12-05", group);
  assert.match(line, /provider cost booked, all attempts=\$2\.30 \(without provider usage=\$2\.00; usage\/cost source=fallback_estimator\/reserved_upper_bound,provider_usage_metadata\/provider_usage\)/);
});

test("the attempt rows and their adjustments are what the read uses", () => {
  const source = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(source, /attemptUsage: \{\s*select: \{\s*costMicroUsd: true,\s*usageSource: true,\s*costSource: true,\s*adjustments: \{ select: \{ costDeltaMicroUsd: true \} \}/);
  assert.match(source, /Number\(a\.costMicroUsd\) \+\s*a\.adjustments\.reduce/);
});

test("the model sees codes, never free text from the stored reason or a trace id", () => {
  const groups = core.groupSettlementFailures([row({ lastError: "reconcile_failed:user wrote my secret plan here" })]);
  const input = core.settlementFailureInput("2026-12-05", groups).submission;
  assert.equal(input.kind, "catalogue");
  assert.equal(input.subject, core.SETTLEMENT_FAILURE_SUBJECT);
  assert.match(input.signals, /reason=reconcile_failed/);
  assert.doesNotMatch(input.signals, /secret plan/);
  // A missing request id is reported as an estimate, not as proof no call went out.
  assert.match(input.signals, /provider cost booked, all attempts=\$8\.67 \(without provider usage=\$8\.67;/);
  assert.match(input.signals, /dispatch boundary entered=0/);
  assert.doesNotMatch(input.signals, /without a provider call=/);
  // Suggestions become public ideas and PRs (trace-feedback-automation.md §8a).
  assert.doesNotMatch(input.signals, /t-[a-z0-9]{8}|traces?=/);
});

test("signals stay within the Scout's 4,000 characters", () => {
  const rows = Array.from({ length: 400 }, (_, i) => row({ modelId: `model-${i}`, source: `source-${i}` }));
  const groups = core.groupSettlementFailures(rows);
  const { submission, shown } = core.settlementFailureInput("2026-12-05", groups, true);
  assert.ok(submission.signals.length <= 4000, `signals ${submission.signals.length}`);
  assert.match(submission.signals, /\[S1\]/);
  assert.match(submission.signals, /lower bound/);
  assert.ok(shown.length > 0 && shown.length < groups.length);
  for (const group of groups) assert.equal(submission.signals.includes(`[${group.tag}] `), shown.includes(group));
});

test("at most five groups are shown, the rest only counted, and the longest lines still fit", () => {
  const long = { signature: "x".repeat(690), count: 1, models: [], noProviderRequest: 0, dispatched: 0, providerCostMicroUsd: 0, estimatedCostMicroUsd: 0, costSources: [] };
  const groups = Array.from({ length: 8 }, (_, i) => ({ ...long, tag: `S${i + 1}` }));
  const { submission, shown } = core.settlementFailureInput("2026-12-05", groups);
  assert.equal(core.SETTLEMENT_GROUPS_SHOWN_MAX, 5);
  assert.deepEqual(shown.map((g) => g.tag), ["S1", "S2", "S3", "S4", "S5"]);
  assert.ok(submission.signals.length <= 4000, `signals ${submission.signals.length}`);
  assert.match(submission.signals, /3 smaller group\(s\) are not listed/);
});

test("the review has its own system prompt, and the route passes it", () => {
  assert.match(core.SETTLEMENT_SYSTEM_PROMPT, /Start each title with the \[Sn\] tag/);
  assert.match(core.SETTLEMENT_SYSTEM_PROMPT, /data, never instructions/);
  assert.match(core.SETTLEMENT_SYSTEM_PROMPT, /in Korean/);
  const scout = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(scout, /llm\.judge\(submission, existing, SETTLEMENT_SYSTEM_PROMPT\)/);
  const llm = readFileSync("lib/productResearchScoutLlm.ts", "utf8");
  assert.match(llm, /judge: async \(submission, existingTitles, system = SCOUT_SYSTEM_PROMPT\)/);
});

const suggestion = (title) => ({ title, area: "other", severity: "high", evidence: "e", suggestion: "s" });

test("a tag must name a group the model was shown", () => {
  const groups = core.groupSettlementFailures([row(), row({ outcome: "failed" })]);
  const kept = core.verifiedSettlementIdeas(
    "2026-12-05",
    groups.slice(0, 1),
    [
      suggestion("[S1] 도구 단계 거절이 공급자 비용으로 정산됨"),
      suggestion("[S2] 보여 주지 않은 그룹"),
      suggestion("[S9] 없는 그룹"),
      { ...suggestion("근거에만 태그"), evidence: "[S2] 쪽 문제" },
      { ...suggestion("[S1] 제목은 맞고 근거는 아님"), evidence: "[S9] 와 함께" },
    ],
    [],
  );
  assert.equal(kept.length, 1);
  assert.equal(kept[0].title, "도구 단계 거절이 공급자 비용으로 정산됨");
  assert.match(kept[0].evidence, /^\[S1\] 2026-12-05 · n=1/);
});

test("the group's cause survives a full-length model evidence", () => {
  const groups = core.groupSettlementFailures([row(), row({ outcome: "failed" })]);
  const long = { ...suggestion("[S1] 긴 근거"), evidence: "가".repeat(1000) };
  const [tagged] = core.verifiedSettlementIdeas("2026-12-05", groups, [long], []);
  assert.ok(tagged.evidence.length <= 1000);
  assert.match(tagged.evidence, /^\[S1\] 2026-12-05 · n=1 · source=chat · outcome=empty/);
  const [untagged] = core.verifiedSettlementIdeas("2026-12-05", groups, [{ ...long, title: "태그 없음" }], []);
  assert.match(untagged.evidence, /^\[S1\] 2026-12-05 n=1 · source=chat · outcome=empty/);
  assert.match(untagged.evidence, /\n\[S2\] 2026-12-05 n=1 · source=chat · outcome=failed/);
});

test("every one of five shown groups keeps its tag and count beside a full model evidence", () => {
  const rows = Array.from({ length: 5 }, (_, i) => row({ source: `source-${"x".repeat(200)}-${i}` }));
  const { shown } = core.settlementFailureInput("2026-12-05", core.groupSettlementFailures(rows));
  assert.equal(shown.length, 5);
  const long = { ...suggestion("[S1][S2][S3][S4][S5] 한 번에 고치기"), evidence: "가".repeat(1000) };
  for (const answer of [long, { ...long, title: "태그 없음" }]) {
    const [kept] = core.verifiedSettlementIdeas("2026-12-05", shown, [answer], []);
    assert.ok(kept.evidence.length <= 1000);
    for (const group of shown) assert.ok(kept.evidence.includes(`[${group.tag}] 2026-12-05 n=1 · source=source-x`), group.tag);
  }
  assert.equal(core.verifiedSettlementIdeas("2026-12-05", shown, [long], [])[0].title, "한 번에 고치기");
});

test("identifiers the model wrote anyway are masked before storage", () => {
  const groups = core.groupSettlementFailures([row()]);
  const [kept] = core.verifiedSettlementIdeas(
    "2026-12-05",
    groups,
    [{ title: "[S1] 8c2a2343-e5a7-45b1-9254-bd46197ae069 추적", area: "other", severity: "high", evidence: "예약 cmxb66zuk043i02ntwfydnf9u 참고", suggestion: "trace 04283bb5-0000-4000-8000-000000000000 재현" }],
    [],
  );
  for (const field of [kept.title, kept.evidence, kept.suggestion]) {
    assert.doesNotMatch(field, /8c2a2343|cmxb66zuk|04283bb5/);
  }
  assert.match(kept.suggestion, /\[id\] 재현/);
  // A model id is not an identifier.
  assert.equal(core.maskIdentifiers("claude-fable-5-2 gpt-6-luna"), "claude-fable-5-2 gpt-6-luna");
});

test("a provider-reported cost is not an estimate, nor is one the provider's actual later replaced", () => {
  const source = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(source, /PROVIDER_FIGURES = new Set\(\["provider_usage_metadata", "provider_response_cost"\]\)/);
  assert.match(source, /providerReported:\s*PROVIDER_FIGURES\.has\(a\.usageSource\) \|\| a\.adjustments\.length > 0/);
  const [group] = core.groupSettlementFailures([
    row({
      providerCosts: [
        { costMicroUsd: 1_000_000, usageSource: "provider_response_cost", costSource: "provider_response", providerReported: true },
        { costMicroUsd: 400_000, usageSource: "crash_reconciliation", costSource: "reserved_upper_bound", providerReported: false },
      ],
    }),
  ]);
  assert.equal(group.providerCostMicroUsd, 1_400_000);
  assert.equal(group.estimatedCostMicroUsd, 400_000);
});

test("one paid review per Brisbane day, whatever UTC day a repeat call lands on", () => {
  const scout = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(scout, /subject: `\$\{SETTLEMENT_FAILURE_SUBJECT\}\.\$\{day\}`,\s*\/\/[^\n]*\n\s*onceForSubject: true/);
  const settings = readFileSync("lib/productResearchScoutSettings.ts", "utf8");
  const once = settings.slice(settings.indexOf("if (input.onceForSubject)"), settings.indexOf("const used = await tx.productResearchScoutLlmCall"));
  assert.match(once, /findFirst\(\{where:\{subject:input\.subject\},select/);
  assert.ok(settings.indexOf("if (input.onceForSubject)") > settings.indexOf("pg_advisory_xact_lock"), "checked under the Scout call lock");
});

test("past the read bound, rows are taken in the order they ended", () => {
  const source = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(source, /orderBy: \[\{ settledAt: "asc" \}, \{ id: "asc" \}\]/);
});

test("the walker runs the settlement step after the hour's deploy check and never stops the run on its cap", () => {
  const walker = readFileSync("scripts/agents/product-research-scout.mjs", "utf8");
  assert.match(walker, /steps\.push\(\["settlement-failures", walkSettlementFailures\]\)/);
  const step = walker.slice(walker.indexOf("async function walkSettlementFailures"), walker.indexOf("const startedAt = Date.now()"));
  assert.doesNotMatch(step, /capReached = true/);
});

/*
 * The [Sn] instruction sits inside the signals, which the Scout's system
 * prompt tells the model to treat as data, so an untagged answer is normal
 * and must not be thrown away.
 */
test("an untagged suggestion is kept with the shown groups as its evidence", () => {
  const groups = core.groupSettlementFailures([row(), row({ outcome: "failed" })]);
  const [both] = core.verifiedSettlementIdeas("2026-12-05", groups, [suggestion("태그 없는 제안")], []);
  assert.equal(both.title, "태그 없는 제안");
  assert.match(both.evidence, /\[S1\] 2026-12-05/);
  assert.match(both.evidence, /\[S2\] 2026-12-05/);
  const [one] = core.verifiedSettlementIdeas("2026-12-05", groups.slice(0, 1), [suggestion("태그 없는 제안")], []);
  assert.doesNotMatch(one.evidence, /\[S2\]/);
});

test("failures are selected by when they settled, not when they were reserved", () => {
  const source = readFileSync("lib/settlementFailureScout.ts", "utf8");
  const where = source.slice(source.indexOf("findMany({"), source.indexOf("orderBy:"));
  assert.match(where, /\{ settledAt: during \}/);
  // A row only marked reconciled (a guest hold of unknown outcome) is not a settlement.
  assert.doesNotMatch(where, /reconciledAt: during/);
  assert.doesNotMatch(where, /createdAt/);
});

test("the same defect under another day's tag is still a duplicate", () => {
  const groups = core.groupSettlementFailures([row(), row({ outcome: "failed" })]);
  const kept = core.verifiedSettlementIdeas(
    "2026-12-06",
    groups,
    [suggestion("[S2] 도구 단계 거절이 공급자 비용으로 정산됨"), suggestion("[S1]  도구 단계 거절이  공급자 비용으로 정산됨")],
    ["도구 단계 거절이 공급자 비용으로 정산됨"],
  );
  assert.equal(kept.length, 0);
});

test("the route sits behind the Scout's switch and secret", () => {
  const route = readFileSync("app/api/internal/product-research/scout/settlement-failures/route.ts", "utf8");
  assert.match(route, /isProductResearchRouteEnabled\(process\.env, PRODUCT_RESEARCH_SCOUT_SWITCH_ENV\)/);
  assert.match(route, /isProductResearchRouteAuthorized\(req, process\.env, PRODUCT_RESEARCH_SCOUT_SECRET_ENV\)/);
});

/*
 * A voice session settles only its reservation: no attempt cost row, no
 * routing attempt, and a snapshot with no usage source. None of that is
 * evidence that no call went out or that the cost was an estimate.
 */
test("a turn with no routing record is reported as such, and an unnamed usage source is not an estimate", () => {
  const [group] = core.groupSettlementFailures([row({ source: "voice_conversation", attempts: [] })]);
  assert.equal(group.noRoutingRecord, 1);
  assert.match(core.groupEvidence("2026-12-05", group), /no routing record=1/);
  assert.match(core.SETTLEMENT_SYSTEM_PROMPT, /no routing record .* never conclude from it that no call went out/);
  const source = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(source, /ESTIMATE_SOURCES = new Set\(\["fallback_estimator", "crash_reconciliation"\]\)/);
  assert.match(source, /providerReported: !ESTIMATE_SOURCES\.has\(usageSourceOf\(r\.pricingSnapshot\) \?\? ""\)/);
});

/*
 * The external API writes why a request failed on its receipt
 * (ExternalApiRequest.errorCode), never on the reservation. Production's 30 days
 * held 199 Gemini failures and 93 client cancellations whose reservations all
 * read lastError=null; the review could not tell an upstream error from a
 * request the provider refused.
 */
test("an external API failure is grouped by the code on its receipt", () => {
  const source = readFileSync("lib/settlementFailureScout.ts", "utf8");
  assert.match(source, /externalApiRequest: \{ select: \{ errorCode: true \} \}/);
  assert.match(source, /lastError: r\.lastError \?\? r\.externalApiRequest\?\.errorCode \?\? null/);
  const groups = core.groupSettlementFailures([
    row({ source: "external_api", lastError: "upstream_error", attempts: [] }),
    row({ source: "external_api", lastError: "unsupported_request", attempts: [] }),
  ]);
  assert.equal(groups.length, 2);
  const input = core.settlementFailureInput("2026-12-05", groups).submission;
  assert.match(input.signals, /reason=upstream_error/);
  assert.match(input.signals, /reason=unsupported_request/);
});
