/** Pure CSV parsing and aggregation for the human approved AI visibility baseline. */

export const AI_BASELINE_HEADERS = [
  "record_id", "question_id", "intent_brand", "intent_question", "question_language",
  "question_region", "observation_method", "service", "engine", "question_set_version",
  "observation_type", "result", "denominator_eligible", "failed", "blocked",
  "not_measured", "observation_date_utc", "evidence_reference", "review_status",
] as const;

export type AiBaselineRow = Record<(typeof AI_BASELINE_HEADERS)[number], string>;

const DIMENSIONS = ["observation_type", "intent_brand", "intent_question", "question_language",
  "question_region", "observation_method", "service", "engine", "question_set_version"] as const;
const POSITIVE: Record<string, ReadonlySet<string>> = {
  citation: new Set(["있음", "yes"]), mention: new Set(["있음", "yes"]),
  recommendation: new Set(["있음", "yes"]), visit: new Set(["관측", "observed"]),
  conversion: new Set(["관측", "observed"]),
};
const NEGATIVE: Record<string, ReadonlySet<string>> = {
  citation: new Set(["없음", "no"]), mention: new Set(["없음", "no"]),
  recommendation: new Set(["없음", "no"]), visit: new Set(["미관측", "unobserved", "unobserved first-party"]),
  conversion: new Set(["미관측", "unobserved"]),
};

function parseCsvRecords(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((cell) => cell.length > 0)) records.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("csv_invalid");
  if (field.length || row.length) { row.push(field); if (row.some((cell) => cell.length > 0)) records.push(row); }
  return records;
}

export function parseAiBaselineCsv(input: string): AiBaselineRow[] {
  const [headers, ...records] = parseCsvRecords(input);
  if (!headers || headers.length !== AI_BASELINE_HEADERS.length || headers.some((h, i) => h !== AI_BASELINE_HEADERS[i])) {
    throw new Error("csv_header_invalid");
  }
  return records.map((cells) => {
    if (cells.length !== headers.length) throw new Error("csv_row_invalid");
    return Object.fromEntries(AI_BASELINE_HEADERS.map((header, i) => [header, cells[i]!.trim()])) as AiBaselineRow;
  });
}

function readBoolean(value: string): boolean {
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error("boolean_invalid");
}

export type AiBaselineSummary = {
  groups: Array<Record<string, string | number | null>>;
  total_approved: number;
  unapproved: number;
};

export function summarizeAiBaseline(rows: readonly AiBaselineRow[]): AiBaselineSummary {
  const groups = new Map<string, { dimensions: Record<string, string>; total: number; judgeable: number;
    positive: number; failed: number; blocked: number; notMeasured: number; excluded: number; empty: number }>();
  let unapproved = 0;
  for (const row of rows) {
    if (row.review_status !== "approved") { unapproved += 1; continue; }
    const failed = readBoolean(row.failed), blocked = readBoolean(row.blocked);
    const notMeasured = readBoolean(row.not_measured), eligible = readBoolean(row.denominator_eligible);
    if (failed && blocked) throw new Error("record_status_invalid");
    if (!Object.hasOwn(POSITIVE, row.observation_type)) throw new Error("observation_type_invalid");
    const dimensions = Object.fromEntries(DIMENSIONS.map((key) => [key, row[key]]));
    const key = JSON.stringify(dimensions);
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = { dimensions, total: 0, judgeable: 0, positive: 0, failed: 0, blocked: 0,
        notMeasured: 0, excluded: 0, empty: 0 };
      groups.set(key, bucket);
    }
    bucket.total += 1;
    if (failed) { bucket.failed += 1; continue; }
    if (blocked) { bucket.blocked += 1; continue; }
    if (notMeasured) { bucket.notMeasured += 1; continue; }
    const result = row.result.trim().toLowerCase();
    if (!result) { bucket.empty += 1; continue; }
    if (!POSITIVE[row.observation_type]!.has(result) && !NEGATIVE[row.observation_type]!.has(result)) {
      throw new Error("result_invalid");
    }
    if ((row.observation_type === "visit" || row.observation_type === "conversion") &&
        NEGATIVE[row.observation_type]!.has(result)) { bucket.notMeasured += 1; continue; }
    if (!eligible) { bucket.excluded += 1; continue; }
    bucket.judgeable += 1;
    if (POSITIVE[row.observation_type]!.has(result)) bucket.positive += 1;
  }
  return {
    groups: [...groups.values()].map((b) => ({ ...b.dimensions,
      count_approved: b.total, count_denominator: b.judgeable,
      count_positive: b.judgeable ? b.positive : null,
      rate: b.judgeable && b.dimensions.observation_type !== "visit" && b.dimensions.observation_type !== "conversion"
        ? b.positive / b.judgeable : null,
      count_failed: b.failed, count_blocked: b.blocked, count_not_measured: b.notMeasured,
      count_reviewer_excluded: b.excluded, count_empty_response: b.empty,
    })),
    total_approved: rows.length - unapproved, unapproved,
  };
}
