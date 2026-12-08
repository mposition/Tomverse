import assert from "node:assert/strict";
import test from "node:test";
import { AI_BASELINE_RECORD_HEADERS, parseAiBaselineCsv, summarizeAiBaselineRows } from "../lib/aiBaselineSummaryCore.ts";

const makeRow = (overrides = {}) => ({ ...Object.fromEntries(AI_BASELINE_RECORD_HEADERS.map((header) => [header, ({
  intent_brand: "brand", intent_question: "purchase", question_language: "en", question_region: "US",
  observation_method: "ui", service: "service", engine: "engine-a", question_set_version: "v1",
  observation_type: "mention", result: "yes", denominator_eligible: "true", review_status: "approved",
  failed: "false", blocked: "false", not_measured: "false",
}[header] ?? "")])), ...overrides });

test("approved judgeable rows use explicit eligibility; failures and blocked are reported outside the denominator", () => {
  const summary = summarizeAiBaselineRows([
    makeRow(), makeRow({ result: "no" }), makeRow({ failed: "true", result: "" }),
    makeRow({ blocked: "true", result: "" }), makeRow({ result: "yes", denominator_eligible: "false" }),
    makeRow({ review_status: "pending" }), makeRow({ review_status: "rejected" }),
  ]);
  assert.equal(summary.length, 1);
  assert.deepEqual(summary[0], {
    intent_brand: "brand", intent_question: "purchase", question_language: "en", question_region: "US",
    observation_method: "ui", service: "service", engine: "engine-a", question_set_version: "v1",
    observation_type: "mention", positive: 1, denominator: 2, rate: 0.5,
    failed: 1, blocked: 1, not_measured: 0,
  });
});

test("zero judgeable samples produce a null rate, not zero", () => {
  const row = makeRow({ result: "", denominator_eligible: "false", not_measured: "true" });
  const [summary] = summarizeAiBaselineRows([row]);
  assert.equal(summary.rate, null);
  assert.equal(summary.denominator, 0);
  assert.equal(summary.not_measured, 1);
});

test("service, engine, and question-set version remain separate series", () => {
  const rows = [makeRow(), makeRow({ engine: "engine-b" }), makeRow({ question_set_version: "v2" }), makeRow({ service: "other" })];
  assert.equal(summarizeAiBaselineRows(rows).length, 4);
});

test("CSV parser preserves quoted commas, escaped quotes, and embedded newlines", () => {
  const values = Object.fromEntries(AI_BASELINE_RECORD_HEADERS.map((header) => [header, ""]));
  values.record_id = "id,\"quoted\"";
  values.evidence_reference = "line one\nline two";
  const csv = `${AI_BASELINE_RECORD_HEADERS.join(",")}\n${AI_BASELINE_RECORD_HEADERS.map((header) => {
    const value = values[header];
    return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  }).join(",")}`;
  const [parsed] = parseAiBaselineCsv(csv);
  assert.equal(parsed.record_id, values.record_id);
  assert.equal(parsed.evidence_reference, values.evidence_reference);
});

test("invalid result values are rejected instead of silently becoming negative", () => {
  assert.throws(() => summarizeAiBaselineRows([makeRow({ result: "yess" })]), /result_invalid/);
});
