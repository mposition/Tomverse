import test from "node:test";
import assert from "node:assert/strict";
import { parseAiBaselineCsv, summarizeAiBaselineRows, AI_BASELINE_HEADERS } from "../lib/aiBaselineSummaryCore.ts";

const row = (overrides = {}) => Object.fromEntries(AI_BASELINE_HEADERS.map((h) => [h, ""]).map(([h, v]) => [h, overrides[h] ?? v]));
test("CSV parser preserves quoted commas and newlines", () => {
  const records = parseAiBaselineCsv(`${AI_BASELINE_HEADERS.join(",")}\n${AI_BASELINE_HEADERS.map((h) => h === "evidence_reference" ? '"a,b\nc"' : "").join(",")}`);
  assert.equal(records[0].evidence_reference, "a,b\nc");
});
test("summary uses approved eligible judgeable rows, isolates dimensions, and reports null for empty denominators", () => {
  const rows = [
    row({ review_status: "approved", observation_type: "mention", result: "yes", denominator_eligible: "yes", service: "s1", engine: "e1", question_set_version: "v1" }),
    row({ review_status: "approved", observation_type: "mention", result: "no", denominator_eligible: "yes", service: "s1", engine: "e1", question_set_version: "v1" }),
    row({ review_status: "approved", observation_type: "mention", failed: "true", service: "s1", engine: "e1", question_set_version: "v1" }),
    row({ review_status: "approved", observation_type: "mention", result: "", service: "s1", engine: "e1", question_set_version: "v1" }),
    row({ review_status: "approved", observation_type: "mention", result: "yes", denominator_eligible: "yes", service: "s2", engine: "e1", question_set_version: "v1" }),
    row({ review_status: "pending", observation_type: "mention", result: "yes", denominator_eligible: "yes", service: "s1", engine: "e1", question_set_version: "v1" }),
  ];
  const out = summarizeAiBaselineRows(rows);
  assert.equal(out.length, 2);
  const first = out.find((x) => x.service === "s1");
  assert.deepEqual([first.positive, first.denominator, first.failed, first.not_measured, first.rate], [1, 2, 1, 1, 0.5]);
  assert.equal(out.find((x) => x.service === "s2").rate, 1);
  assert.equal(summarizeAiBaselineRows([row({ review_status: "approved", observation_type: "mention", failed: "true" })])[0].rate, null);
});
test("rejects unknown result values", () => {
  assert.throws(() => summarizeAiBaselineRows([row({ review_status: "approved", result: "maybe", denominator_eligible: "true" })]), /result_invalid/);
});
