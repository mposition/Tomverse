/** Pure aggregation for the human-reviewed AI answer engine baseline CSV. */

export const AI_BASELINE_HEADERS = [
  "record_id", "question_id", "intent_brand", "intent_question", "question_language",
  "question_region", "observation_method", "service", "engine", "question_set_version",
  "observation_type", "result", "denominator_eligible", "failed", "blocked",
  "not_measured", "observation_date_utc", "evidence_reference", "review_status",
] as const;

const parseCsv = (input: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (quoted) throw new Error("csv_invalid");
  if (field !== "" || row.length) { row.push(field); if (row.some((value) => value !== "")) rows.push(row); }
  return rows;
};

export type AiBaselineRow = Record<(typeof AI_BASELINE_HEADERS)[number], string>;

export function parseAiBaselineCsv(input: string): AiBaselineRow[] {
  const [header, ...records] = parseCsv(input);
  if (!header || header.join(",") !== AI_BASELINE_HEADERS.join(",")) throw new Error("csv_header_invalid");
  return records.map((values) => {
    if (values.length !== AI_BASELINE_HEADERS.length) throw new Error("csv_row_invalid");
    return Object.fromEntries(AI_BASELINE_HEADERS.map((key, index) => [key, values[index]])) as AiBaselineRow;
  });
}

const truth = (value: string, name: string): boolean => {
  if (value === "true" || value === "yes" || value === "1") return true;
  if (value === "false" || value === "no" || value === "0" || value === "") return false;
  throw new Error(`field_invalid:${name}`);
};

const POSITIVE: Record<string, readonly string[]> = {
  citation: ["yes", "present", "observed"], mention: ["yes", "present", "observed"],
  recommendation: ["yes", "present", "observed"], visit: ["observed", "yes", "present"],
  conversion: ["observed", "yes", "present"],
};
const NEGATIVE: Record<string, readonly string[]> = {
  citation: ["no", "absent", "unobserved"], mention: ["no", "absent", "unobserved"],
  recommendation: ["no", "absent", "unobserved"], visit: ["unobserved", "no", "absent"],
  conversion: ["unobserved", "no", "absent"],
};

/** Approved records only. Status rows remain separately visible; ineligible and
 * unjudgeable rows never enter the rate denominator. */
export function summarizeAiBaseline(rows: readonly AiBaselineRow[]) {
  const groups = new Map<string, { dimensions: Record<string, string>; positive: number; negative: number; failed: number; blocked: number; notMeasured: number }>();
  for (const row of rows) {
    if (row.review_status.trim().toLowerCase() !== "approved") continue;
    const dimensions = Object.fromEntries(["observation_type", "observation_method", "intent_brand", "intent_question", "question_language", "question_region", "service", "engine", "question_set_version"].map((key) => [key, row[key as keyof AiBaselineRow]]));
    const id = JSON.stringify(dimensions);
    const group = groups.get(id) ?? { dimensions, positive: 0, negative: 0, failed: 0, blocked: 0, notMeasured: 0 };
    const failed = truth(row.failed, "failed"), blocked = truth(row.blocked, "blocked"), notMeasured = truth(row.not_measured, "not_measured");
    group.failed += Number(failed); group.blocked += Number(blocked); group.notMeasured += Number(notMeasured);
    if (!failed && !blocked && !notMeasured && truth(row.denominator_eligible, "denominator_eligible")) {
      const result = row.result.trim().toLowerCase();
      if (POSITIVE[row.observation_type]?.includes(result)) group.positive += 1;
      else if (NEGATIVE[row.observation_type]?.includes(result)) group.negative += 1;
      else if (result) throw new Error(`result_invalid:${row.observation_type}`);
    }
    groups.set(id, group);
  }
  return [...groups.values()].map((group) => {
    const denominator = group.positive + group.negative;
    return { ...group.dimensions, positive: group.positive, denominator, rate: denominator ? group.positive / denominator : null,
      failed: group.failed, blocked: group.blocked, not_measured: group.notMeasured };
  }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
