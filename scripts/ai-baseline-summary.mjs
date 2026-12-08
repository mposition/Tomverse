import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { parseAiBaselineCsv, summarizeAiBaseline } from "../lib/aiBaselineSummaryCore.ts";

export function runAiBaselineSummary(args) {
  if (args.length !== 1 || args[0].startsWith("--")) throw new Error("usage: ai-baseline-summary <records.csv>");
  const rows = parseAiBaselineCsv(readFileSync(args[0], "utf8"));
  return summarizeAiBaseline(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.stdout.write(`${JSON.stringify(runAiBaselineSummary(process.argv.slice(2)), null, 2)}\n`); }
  catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "summary_failed"}\n`);
    process.exitCode = 1;
  }
}
