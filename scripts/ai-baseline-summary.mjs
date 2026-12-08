import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseBaselineCsv, summarizeAiBaseline } from "../lib/aiBaselineSummaryCore.ts";

export function buildAiBaselineSummary(csv) {
  return summarizeAiBaseline(parseBaselineCsv(csv));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const inputPath = process.argv[2];
  if (!inputPath || process.argv.length !== 3) {
    console.error("usage: node scripts/ai-baseline-summary.mjs <records.csv>");
    process.exitCode = 2;
  } else {
    try {
      process.stdout.write(`${JSON.stringify(buildAiBaselineSummary(readFileSync(inputPath, "utf8")), null, 2)}\n`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : "summary_failed");
      process.exitCode = 1;
    }
  }
}
