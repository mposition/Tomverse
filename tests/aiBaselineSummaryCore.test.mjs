import assert from "node:assert/strict";
import test from "node:test";
import { parseBaselineCsv, summarizeAiBaseline } from "../lib/aiBaselineSummaryCore.ts";

const header = "record_id,question_id,intent_brand,intent_question,question_language,question_region,observation_method,service,engine,question_set_version,observation_type,result,denominator_eligible,failed,blocked,not_measured,observation_date_utc,evidence_reference,review_status";
const record = (id, overrides = {}) => ({
  record_id: id, question_id: `q-${id}`, intent_brand: "nonbrand", intent_question: "feature",
  question_language: "en", question_region: "US", observation_method: "ui", service: "search",
  engine: "model-a", question_set_version: "v1", observation_type: "mention", result: "present",
  denominator_eligible: "true", failed: "false", blocked: "false", not_measured: "false",
  observation_date_utc: "2026-01-01", evidence_reference: "", review_status: "approved", ...overrides,
});

test("summarizes only approved eligible judgeable rows and keeps unavailable counts out of denominator", () => {
  const rows = [record("1"), record("2", { result: "absent" }),
    record("3", { failed: "true", result: "" }), record("4", { blocked: "true", result: "" }),
    record("5", { result: "", denominator_eligible: "false" }),
    record("6", { review_status: "pending" }),
    record("7", { engine: "model-b", result: "absent" })];
  const report = summarizeAiBaseline(rows);
  const modelA = report.find((entry) => entry.engine === "model-a");
  assert.deepEqual({ positive: modelA.positive, denominator: modelA.denominator, rate: modelA.rate,
    failed: modelA.failed, blocked: modelA.blocked },
  { positive: 1, denominator: 2, rate: 0.5, failed: 1, blocked: 1 });
  assert.equal(report.find((entry) => entry.engine === "model-b").rate, 0);
});

test("reports null for a segment without an eligible observation and rejects unknown results", () => {
  const [summary] = summarizeAiBaseline([record("1", { blocked: "true", result: "" })]);
  assert.equal(summary.denominator, 0);
  assert.equal(summary.rate, null);
  assert.throws(() => summarizeAiBaseline([record("2", { result: "maybe" })]), /result_invalid/);
});

test("parses quoted commas and escaped quotes with the template header", () => {
  const row = record("1", { evidence_reference: 'note, says "verified"' });
  const csvRow = Object.values(row).map((value) => `"${value.replaceAll('"', '""')}"`).join(",");
  const parsed = parseBaselineCsv(`${header}\r\n${csvRow}\r\n`);
  assert.equal(parsed[0].evidence_reference, 'note, says "verified"');
  assert.equal(parsed[0].review_status, "approved");
});
