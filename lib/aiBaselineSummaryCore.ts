const HEADER = ["record_id", "question_id", "intent_brand", "intent_question", "question_language",
  "question_region", "observation_method", "service", "engine", "question_set_version",
  "observation_type", "result", "denominator_eligible", "failed", "blocked", "not_measured",
  "observation_date_utc", "evidence_reference", "review_status"];
const DIMENSIONS = ["observation_type", "observation_method", "intent_brand", "intent_question",
  "question_language", "question_region", "service", "engine", "question_set_version"];

export function parseBaselineCsv(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("csv_unclosed_quote");
  row.push(field);
  if (row.some((cell) => cell !== "")) rows.push(row);
  if (!rows.length || rows[0].some((name, index) => name !== HEADER[index]) || rows[0].length !== HEADER.length)
    throw new Error("csv_header_invalid");
  return rows.slice(1).map((cells) => {
    if (cells.length !== HEADER.length) throw new Error("csv_row_invalid");
    return Object.fromEntries(HEADER.map((name, index) => [name, cells[index]]));
  });
}

const flag = (value: string) => {
  if (["true", "yes", "1"].includes(value.trim().toLowerCase())) return true;
  if (["false", "no", "0", ""].includes(value.trim().toLowerCase())) return false;
  throw new Error("csv_flag_invalid");
};

export function summarizeAiBaseline(rows: Record<string, string>[]) {
  const groups = new Map<string, any>();
  for (const row of rows) {
    if (row.review_status.trim().toLowerCase() !== "approved") continue;
    const dimensions = Object.fromEntries(DIMENSIONS.map((key) => [key, row[key].trim()]));
    const key = JSON.stringify(dimensions);
    if (!groups.has(key)) groups.set(key, { ...dimensions, positive: 0, denominator: 0,
      failed: 0, blocked: 0, not_measured: 0 });
    const group = groups.get(key);
    const failed = flag(row.failed);
    const blocked = flag(row.blocked);
    const notMeasured = flag(row.not_measured);
    if (failed) group.failed += 1;
    if (blocked) group.blocked += 1;
    if (notMeasured) group.not_measured += 1;
    if (failed || blocked || notMeasured || !flag(row.denominator_eligible)) continue;
    const result = row.result.trim().toLowerCase();
    if (!result) continue;
    if (!["present", "absent", "observed", "unobserved", "yes", "no"].includes(result))
      throw new Error("result_invalid");
    group.denominator += 1;
    if (["present", "observed", "yes"].includes(result)) group.positive += 1;
  }
  return [...groups.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    .map((group) => ({ ...group, rate: group.denominator === 0 ? null : group.positive / group.denominator }));
}
