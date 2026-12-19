import assert from "node:assert/strict";
import { test } from "node:test";

import { AI_BASELINE_HEADERS, parseAiBaselineCsv, summarizeAiBaseline } from "../lib/aiBaselineSummaryCore.ts";

const base = {
  record_id: "r1", question_id: "q1", intent_brand: "non_brand", intent_question: "feature",
  question_language: "en", question_region: "US", observation_method: "ui", service: "Example",
  engine: "v1", question_set_version: "q1", observation_type: "mention", result: "있음",
  denominator_eligible: "true", failed: "false", blocked: "false", not_measured: "false",
  observation_date_utc: "2026-12-01", evidence_reference: "", review_status: "approved",
};
const row = (overrides = {}) => ({ ...base, ...overrides });

function csv(rows) {
  const escape = (value) => `"${String(value).replaceAll('"', '""')}"`;
  return [AI_BASELINE_HEADERS.join(","), ...rows.map((r) => AI_BASELINE_HEADERS.map((h) => escape(r[h])).join(","))].join("\r\n");
}

test("parses BOM, quoted commas, and escaped quotes using the template header", () => {
  const parsed = parseAiBaselineCsv(`\uFEFF${csv([row({ evidence_reference: 'sheet, "row" 4' })])}`);
  assert.equal(parsed[0].evidence_reference, 'sheet, "row" 4');
});

test("summarizes approved judgeable rows and reports excluded statuses separately", () => {
  const rows = [row(), row({ result: "없음" }), row({ failed: "true" }), row({ blocked: "true" }),
    row({ result: "", record_id: "empty" }), row({ not_measured: "true", result: "미측정" }),
    row({ denominator_eligible: "false", result: "있음" }), row({ review_status: "pending", failed: "true", blocked: "true" })];
  const summary = summarizeAiBaseline(rows);
  assert.equal(summary.unapproved, 1);
  assert.equal(summary.groups.length, 1);
  assert.deepEqual(summary.groups[0], {
    observation_type: "mention", intent_brand: "non_brand", intent_question: "feature",
    question_language: "en", question_region: "US", observation_method: "ui", service: "Example",
    engine: "v1", question_set_version: "q1", count_approved: 7, count_denominator: 2,
    count_positive: 1, rate: 0.5, count_failed: 1, count_blocked: 1, count_not_measured: 1,
    count_reviewer_excluded: 1, count_empty_response: 1,
  });
});

test("separates engine, question version, and UI/API dimensions", () => {
  const summary = summarizeAiBaseline([row(), row({ engine: "v2" }), row({ question_set_version: "q2" }), row({ observation_method: "api" })]);
  assert.equal(summary.groups.length, 4);
});

test("uses null for empty denominators and visit/conversion rates", () => {
  const noDenominator = summarizeAiBaseline([row({ failed: "true" })]).groups[0];
  assert.equal(noDenominator.count_denominator, 0);
  assert.equal(noDenominator.rate, null);
  const visit = summarizeAiBaseline([row({ observation_type: "visit", result: "관측" })]).groups[0];
  assert.equal(visit.rate, null);
});

test("rejects malformed headers, inconsistent statuses, invalid booleans, and results", () => {
  assert.throws(() => parseAiBaselineCsv("wrong\nvalue"), /csv_header_invalid/);
  assert.throws(() => summarizeAiBaseline([row({ failed: "true", blocked: "true" })]), /record_status_invalid/);
  assert.throws(() => summarizeAiBaseline([row({ failed: "TRUE" })]), /boolean_invalid/);
  assert.throws(() => summarizeAiBaseline([row({ result: "typo" })]), /result_invalid/);
});
