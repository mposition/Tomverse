import assert from "node:assert/strict";
import test from "node:test";

import { AI_BASELINE_HEADERS, parseAiBaselineCsv, summarizeAiBaseline } from "../lib/aiBaselineSummaryCore.ts";

const row = (changes = {}) => {
  const defaults = {
  observation_type: "mention", observation_method: "ui", intent_brand: "non_brand", intent_question: "feature",
  question_language: "en", question_region: "us", service: "Service, Inc.", engine: "model-1",
  question_set_version: "v1", result: "yes", denominator_eligible: "true", review_status: "approved",
  failed: "false", blocked: "false", not_measured: "false",
  };
  return Object.fromEntries(AI_BASELINE_HEADERS.map((key) => [key, changes[key] ?? defaults[key] ?? ""]));
};

test("parses quoted CSV fields and exact template headers", () => {
  const values = AI_BASELINE_HEADERS.map((key) => row()[key]);
  values[7] = '"Service, Inc."';
  const parsed = parseAiBaselineCsv(`${AI_BASELINE_HEADERS.join(",")}\n${values.join(",")}`);
  assert.equal(parsed[0].service, "Service, Inc.");
});

test("summarizes approved eligible results, excludes failure and blank judgments, separates engine/version", () => {
  const data = [row(), row({ result: "no" }), row({ failed: "true" }), row({ result: "" }),
    row({ review_status: "pending" }), row({ engine: "model-2" }), row({ question_set_version: "v2" })];
  const result = summarizeAiBaseline(data);
  const base = result.find((item) => item.engine === "model-1" && item.question_set_version === "v1");
  assert.equal(base.positive, 1);
  assert.equal(base.denominator, 2);
  assert.equal(base.rate, 0.5);
  assert.equal(base.failed, 1);
  assert.equal(result.length, 3);
});

test("reports an empty eligible sample as null, never zero", () => {
  const [summary] = summarizeAiBaseline([row({ result: "", denominator_eligible: "false", not_measured: "true" })]);
  assert.equal(summary.denominator, 0);
  assert.equal(summary.rate, null);
});

test("rejects an unknown result and mismatched header", () => {
  assert.throws(() => summarizeAiBaseline([row({ result: "maybe" })]), /result_invalid/);
  assert.throws(() => parseAiBaselineCsv("record_id,wrong\n"), /csv_header_invalid/);
});
