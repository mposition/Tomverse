// Read-only report for fixed-evidence runs. See docs/ops/chat-presearch-comparison.md.
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { indexMatchedSearch, readRecords, searchModelIdSchema, summarizeMatchedSearch } from "./compare-chat-presearch.mjs";

const slug = z.string().regex(/^[a-z0-9_.-]{1,100}$/i);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const armSchema = z.object({
  traceId: z.uuid(),
  modelId: searchModelIdSchema,
  build: z.string().regex(/^[a-f0-9]{40}$/),
  questionSha256: digest,
  evidenceSha256: digest,
  searchSettingsSha256: digest,
  presearchEnabled: z.boolean(),
}).strict();
const manifestSchema = z.array(z.object({
  caseId: slug, repeat: z.number().int().nonnegative(), a: armSchema, b: armSchema,
}).strict()).min(1);

function matchingIssue(pair, a, b) {
  if (pair.a.build !== pair.b.build) return "build_mismatch";
  if (pair.a.questionSha256 !== pair.b.questionSha256) return "question_mismatch";
  if (pair.a.evidenceSha256 !== pair.b.evidenceSha256) return "evidence_mismatch";
  if (pair.a.searchSettingsSha256 !== pair.b.searchSettingsSha256 ||
      pair.a.presearchEnabled !== pair.b.presearchEnabled) return "search_settings_mismatch";
  if (a.issue || b.issue) return "ineligible_turn";
  if (a.modelId !== pair.a.modelId || b.modelId !== pair.b.modelId) return "model_mismatch";
  if (a.search.presearchEntered !== b.search.presearchEntered ||
      a.search.evidenceInjected !== b.search.evidenceInjected ||
      a.search.injectedSources !== b.search.injectedSources ||
      a.search.returnedSources === 0 || a.search.returnedSources !== b.search.returnedSources ||
      Boolean(a.search.groundedLookupStep) !== Boolean(b.search.groundedLookupStep)) return "search_path_mismatch";
  return null;
}

/** The manifest binds local captures. Timing exports independently confirm dispatch and search path. */
export function compareAnswerModels(manifest, logs, timings) {
  const parsed = manifestSchema.safeParse(manifest);
  if (!parsed.success) throw new Error("Invalid model comparison manifest.");
  const pairs = parsed.data;
  const [{ a: firstA, b: firstB }] = pairs;
  if (firstA.modelId === firstB.modelId || pairs.some(
    ({ a, b }) => a.modelId !== firstA.modelId || b.modelId !== firstB.modelId || a.build !== firstA.build ||
      a.searchSettingsSha256 !== firstA.searchSettingsSha256 || a.presearchEnabled !== firstA.presearchEnabled,
  )) throw new Error("Use one build, one search configuration and the same two distinct models in fixed A/B roles.");
  const ids = new Set(pairs.flatMap(({ a, b }) => [a.traceId, b.traceId]));
  if (ids.size !== pairs.length * 2 || new Set(pairs.map(({ caseId, repeat }) => JSON.stringify([caseId, repeat]))).size !== pairs.length)
    throw new Error("A request ID or a case/repeat appears more than once.");

  const arm = indexMatchedSearch(ids, logs, timings);
  const rows = pairs.map(pair => {
    const a = arm(pair.a.traceId, pair.a.presearchEnabled);
    const b = arm(pair.b.traceId, pair.b.presearchEnabled);
    return { caseId: pair.caseId, repeat: pair.repeat, issue: matchingIssue(pair, a, b), a, b };
  });
  const matched = rows.filter(row => row.issue === null);
  return {
    build: firstA.build,
    models: { a: firstA.modelId, b: firstB.modelId },
    pairs: pairs.length,
    matchedPairs: matched.length,
    matched: summarizeMatchedSearch(matched, "a", "b", "bMinusA"),
    rows,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: {
    pairs: { type: "string" }, logs: { type: "string" }, timings: { type: "string" },
  } });
  if (!values.pairs || !values.logs || !values.timings)
    throw new Error("Use --pairs manifest.json --logs logs.jsonl --timings timings.json.");
  const [pairs, logs, timings] = await Promise.all([values.pairs, values.logs, values.timings].map(readRecords));
  console.log(JSON.stringify(compareAnswerModels(pairs, logs, timings), null, 2));
}
