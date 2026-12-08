/** Pure CSV parsing and aggregation for the human-reviewed AI baseline records. */
export const AI_BASELINE_HEADERS = ["record_id", "question_id", "intent_brand", "intent_question", "question_language", "question_region", "observation_method", "service", "engine", "question_set_version", "observation_type", "result", "denominator_eligible", "failed", "blocked", "not_measured", "observation_date_utc", "evidence_reference", "review_status"] as const;

export function parseAiBaselineCsv(input: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { row.push(field); field = ""; if (row.some((v) => v !== "")) rows.push(row); row = []; if (c === "\r" && input[i + 1] === "\n") i++; }
    else field += c;
  }
  if (quoted) throw new Error("csv_unclosed_quote");
  row.push(field); if (row.some((v) => v !== "")) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift()!.map((v, i) => i === 0 ? v.replace(/^\uFEFF/, "") : v);
  if (headers.length !== AI_BASELINE_HEADERS.length || headers.some((h, i) => h !== AI_BASELINE_HEADERS[i])) throw new Error("csv_headers_invalid");
  return rows.map((values) => {
    if (values.length !== headers.length) throw new Error("csv_row_invalid");
    return Object.fromEntries(headers.map((header, i) => [header, values[i]!]));
  });
}

const truthy = (v: string) => ["true", "yes", "1"].includes(v.trim().toLowerCase());
const GROUP = ["observation_type", "intent_brand", "intent_question", "question_language", "question_region", "observation_method", "service", "engine", "question_set_version"] as const;

export function summarizeAiBaselineRows(rows: readonly Record<string, string>[]) {
  const groups = new Map<string, { dimensions: Record<string, string>; positive: number; denominator: number; failed: number; blocked: number; not_measured: number }>();
  for (const row of rows) {
    if (row.review_status?.trim().toLowerCase() !== "approved") continue;
    const key = JSON.stringify(GROUP.map((name) => row[name] ?? ""));
    let group = groups.get(key);
    if (!group) { group = { dimensions: Object.fromEntries(GROUP.map((name) => [name, row[name] ?? ""])), positive: 0, denominator: 0, failed: 0, blocked: 0, not_measured: 0 }; groups.set(key, group); }
    if (truthy(row.failed ?? "")) { group.failed++; continue; }
    if (truthy(row.blocked ?? "")) { group.blocked++; continue; }
    if (truthy(row.not_measured ?? "") || !(row.result ?? "").trim()) { group.not_measured++; continue; }
    const eligible = truthy(row.denominator_eligible ?? "");
    if (!eligible) continue;
    const result = row.result!.trim().toLowerCase();
    if (!["yes", "no", "observed", "unobserved"].includes(result)) throw new Error("result_invalid");
    group.denominator++;
    if (result === "yes" || result === "observed") group.positive++;
  }
  return [...groups.values()].sort((a, b) => JSON.stringify(a.dimensions).localeCompare(JSON.stringify(b.dimensions))).map((g) => ({
    ...g.dimensions, positive: g.positive, denominator: g.denominator,
    rate: g.denominator ? g.positive / g.denominator : null,
    failed: g.failed, blocked: g.blocked, not_measured: g.not_measured,
  }));
}
