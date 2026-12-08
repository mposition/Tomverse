#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseAiBaselineCsv, summarizeAiBaselineRows } from "../lib/aiBaselineSummaryCore.ts";

export async function summarizeAiBaselineFile(file) {
  return summarizeAiBaselineRows(parseAiBaselineCsv(await readFile(file, "utf8")));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: node --import tsx scripts/ai-baseline-summary.mjs <records.csv>");
    process.exitCode = 2;
  } else {
    try { console.log(JSON.stringify(await summarizeAiBaselineFile(file), null, 2)); }
    catch (error) { console.error(error instanceof Error ? error.message : "summary_failed"); process.exitCode = 1; }
  }
}
