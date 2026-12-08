export const AI_BASELINE_RECORD_HEADERS = [
  "record_id", "question_id", "intent_brand", "intent_question", "question_language",
  "question_region", "observation_method", "service", "engine", "question_set_version",
  "observation_type", "result", "denominator_eligible", "failed", "blocked", "not_measured",
  "observation_date_utc", "evidence_reference", "review_status",
] as const;

export type AiBaselineRow = Record<typeof AI_BASELINE_RECORD_HEADERS[number], string>;

/** Parse RFC 4180-style CSV, including quoted commas, quotes, and line breaks. */
export function parseAiBaselineCsv(input: string): AiBaselineRow[] {
  const records: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((cell) => cell !== "")) records.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("csv_unclosed_quote");
  row.push(field);
  if (row.some((cell) => cell !== "")) records.push(row);
  if (!records.length || records[0]!.join(",") !== AI_BASELINE_RECORD_HEADERS.join(",")) {
    throw new Error("csv_header_invalid");
  }
  return records.slice(1).map((cells) => {
    if (cells.length !== AI_BASELINE_RECORD_HEADERS.length) throw new Error("csv_row_invalid");
    return Object.fromEntries(AI_BASELINE_RECORD_HEADERS.map((header, index) => [header, cells[index]!.trim()])) as AiBaselineRow;
  });
}

const DIMENSIONS = ["intent_brand", "intent_question", "question_language", "question_region",
  "observation_method", "service", "engine", "question_set_version"] as const;
const POSITIVE = new Set(["yes", "present", "observed"]);
const NEGATIVE = new Set(["no", "absent", "unobserved"]);
const TRUE = new Set(["true", "yes", "1"]);
const keyOf = (row: AiBaselineRow) => Object.fromEntries(DIMENSIONS.map((dimension) => [dimension, row[dimension]]));

/** Summarize approved, explicitly eligible, judgeable samples by the full series dimensions. */
export function summarizeAiBaselineRows(rows: readonly AiBaselineRow[]) {
  const groups = new Map<string, { dimensions: ReturnType<typeof keyOf>; metrics: Map<string, { positive: number; denominator: number; failed: number; blocked: number; notMeasured: number }> }>();
  for (const row of rows) {
    if (row.review_status.toLowerCase() !== "approved") continue;
    const dimensions = keyOf(row);
    const groupKey = JSON.stringify(dimensions);
    let group = groups.get(groupKey);
    if (!group) { group = { dimensions, metrics: new Map() }; groups.set(groupKey, group); }
    const type = row.observation_type;
    let metric = group.metrics.get(type);
    if (!metric) { metric = { positive: 0, denominator: 0, failed: 0, blocked: 0, notMeasured: 0 }; group.metrics.set(type, metric); }
    const yes = (value: string) => TRUE.has(value.toLowerCase());
    if (yes(row.failed)) metric.failed += 1;
    else if (yes(row.blocked)) metric.blocked += 1;
    else if (yes(row.not_measured)) metric.notMeasured += 1;
    else if (yes(row.denominator_eligible) && row.result.trim() !== "") {
      const result = row.result.toLowerCase();
      if (!POSITIVE.has(result) && !NEGATIVE.has(result)) throw new Error(`result_invalid:${type}:${row.result}`);
      metric.denominator += 1;
      if (POSITIVE.has(result)) metric.positive += 1;
    }
  }
  return [...groups.values()].flatMap(({ dimensions, metrics }) => [...metrics].map(([observation_type, counts]) => ({
    ...dimensions, observation_type, positive: counts.positive, denominator: counts.denominator,
    rate: counts.denominator ? counts.positive / counts.denominator : null,
    failed: counts.failed, blocked: counts.blocked, not_measured: counts.notMeasured,
  })));
}
