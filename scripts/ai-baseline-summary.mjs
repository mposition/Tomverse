import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { parseAiBaselineCsv, summarizeAiBaseline } from "../lib/aiBaselineSummaryCore.ts";

export function runAiBaselineSummary(path) {
  const csv = readFileSync(path, "utf8");
  return summarizeAiBaseline(parseAiBaselineCsv(csv));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const path = process.argv[2];
    if (!path || process.argv.length !== 3) throw new Error("usage: node --import tsx scripts/ai-baseline-summary.mjs <records.csv>");
    process.stdout.write(`${JSON.stringify(runAiBaselineSummary(path), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "summary_failed"}\n`);
    process.exitCode = 1;
  }
}
