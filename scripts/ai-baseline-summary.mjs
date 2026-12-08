import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseAiBaselineCsv, summarizeAiBaselineRows } from "../lib/aiBaselineSummaryCore.ts";

export function summarizeAiBaselineCsv(csv) {
  return summarizeAiBaselineRows(parseAiBaselineCsv(csv));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error("usage: node --import tsx scripts/ai-baseline-summary.mjs <records.csv>"); process.exitCode = 2; }
  else {
    try { process.stdout.write(`${JSON.stringify(summarizeAiBaselineCsv(readFileSync(file, "utf8")), null, 2)}\n`); }
    catch (error) { console.error(error instanceof Error ? error.message : "summary_failed"); process.exitCode = 1; }
  }
}
