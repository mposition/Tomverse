import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { combineJudgeOrders } from "../lib/autoRouterOptimizerCore.ts";
import { getModel } from "../lib/models.ts";
import { latencyDistribution, responseLatencyOutcomeSchema, storedResponseLatencyTimings } from "../lib/responseLatencyCore.ts";

const version = "standard-chat-candidates-v1";
const questions = JSON.parse(await readFile(new URL("./standard-chat-candidate-cases.json", import.meta.url), "utf8"));
const hash = text => createHash("sha256").update(text, "utf8").digest("hex");
export const standardCandidatePlan = {
  version,
  suggestedModels: { a: "gpt-6-luna", b: "gemini-2-5-flash" },
  cases: questions.map(testCase => {
    const prompt = [testCase.question, "Use the following official source excerpts and cite the supplied links.",
      ...testCase.sources.map(({ url, excerpt }) => `${excerpt}\n${url}`)].join("\n\n");
    return { ...testCase, prompt, promptSha256: hash(prompt) };
  }),
};
const casesById = new Map(standardCandidatePlan.cases.map(row => [row.id, row]));
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stamp = z.iso.datetime({ offset: true });
const modelId = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,119}$/);
const capture = z.object({
  traceId: z.uuid(), promptSha256: digest, settingsSha256: digest,
  webSearchMode: z.enum(["off", "auto", "always"]), answerSha256: digest.nullable(),
}).strict();
const grade = z.object({ answerSha256: digest, checks: z.record(z.string(), z.boolean()) }).strict();
const choice = z.enum(["A", "B", "equal"]);
const manifest = z.object({
  version: z.literal(version),
  origin: z.enum(["recorded", "fixture"]),
  cycleStartsAt: stamp,
  build: z.string().regex(/^[a-f0-9]{40}$/),
  settingsSha256: digest,
  models: z.object({ a: modelId, b: modelId }).strict(),
  pairs: z.array(z.object({
    caseId: z.string(), repeat: z.number().int().nonnegative(), a: capture, b: capture,
    review: z.object({ reviewedAt: stamp, a: grade, b: grade, ab: choice, ba: choice }).strict().optional(),
  }).strict()).min(1).max(500),
}).strict();
const sample = z.object({
  id: z.string(), createdAt: stamp, source: z.enum(["server", "client"]),
  product: z.string(), mode: z.string(), modelId: modelId.nullable(),
  outcome: responseLatencyOutcomeSchema, timings: z.unknown(),
});

function qualityOf(pair, testCase, cutoff, afterAnswers) {
  const review = pair.review;
  if (!review || !pair.a.answerSha256 || !pair.b.answerSha256) return { verdict: "undecided", issue: "missing_review_or_answer" };
  if (Date.parse(review.reviewedAt) < afterAnswers || Date.parse(review.reviewedAt) >= cutoff)
    return { verdict: "undecided", issue: "review_outside_window" };
  if (review.a.answerSha256 !== pair.a.answerSha256 || review.b.answerSha256 !== pair.b.answerSha256)
    return { verdict: "undecided", issue: "review_answer_mismatch" };
  const criteria = Object.keys(testCase.checks);
  const passed = Object.fromEntries(["a", "b"].map(arm => {
    const checks = review[arm].checks;
    const complete = criteria.length === Object.keys(checks).length && criteria.every(key => Object.hasOwn(checks, key));
    return [arm, complete ? criteria.every(key => checks[key]) : null];
  }));
  if (passed.a === null || passed.b === null) return { verdict: "undecided", issue: "incomplete_checks", passed };
  const combined = combineJudgeOrders(review.ab, review.ba);
  if (combined === "incumbent" && passed.a) return { verdict: "a", issue: null, passed };
  if (combined === "candidate" && passed.b) return { verdict: "b", issue: null, passed };
  if (review.ab === "equal" && review.ba === "equal" && passed.a && passed.b) return { verdict: "tie", issue: null, passed };
  return { verdict: "undecided", issue: "quality_not_established", passed };
}

function armOf(rows, capture, expectedModel, build) {
  const server = rows.get(`${capture.traceId}:server`);
  const client = rows.get(`${capture.traceId}:client`);
  const serverTiming = storedResponseLatencyTimings(server?.timings);
  const browser = storedResponseLatencyTimings(client?.timings)?.timings;
  const isManualChat = (row, source) => row?.source === source && row.product === "chat" && row.mode === "manual";
  const controlIssue = !server ? "missing_pre_cycle_server_sample"
    : !isManualChat(server, "server") || server.modelId !== expectedModel ? "dispatch_mismatch"
    : serverTiming?.context?.build !== build ? "build_mismatch"
    : serverTiming.timings.presearchMs !== undefined ? "presearch_observed"
    : null;
  const browserIssue = !isManualChat(client, "client") ? "missing_browser_sample"
    : client.outcome !== "completed" ? "browser_not_completed"
    : browser?.firstContentMs === undefined || browser.completionMs === undefined ||
      browser.firstContentMs > browser.completionMs ? "incomplete_browser_timing"
    : null;
  const eligible = controlIssue === null && server?.outcome === "completed" && browserIssue === null;
  return {
    controlIssue, browserIssue, serverOutcome: server?.outcome ?? null,
    browserOutcome: isManualChat(client, "client") ? client.outcome : null,
    firstContentMs: eligible ? browser.firstContentMs : null, completionMs: eligible ? browser.completionMs : null,
  };
}

function pairedTimings(rows, key) {
  const pairs = rows.filter(row => !row.issue && row.a[key] !== null && row.b[key] !== null);
  return { a: latencyDistribution(pairs.map(row => row.a[key])), b: latencyDistribution(pairs.map(row => row.b[key])),
    bMinusA: latencyDistribution(pairs.map(row => row.b[key] - row.a[key])) };
}

export function compareStandardChatCandidates(input, exportedSamples) {
  const run = manifest.parse(input);
  const fixed = Object.values(run.models).map(getModel);
  if (run.models.a === run.models.b ||
      fixed.some(model => !model || !model.enabled || model.status !== "enabled" || model.usageClass !== "standard"))
    throw new Error("Choose two distinct enabled standard-tier models.");
  const ids = new Set(run.pairs.flatMap(pair => [pair.a.traceId, pair.b.traceId]));
  if (ids.size !== run.pairs.length * 2 ||
      new Set(run.pairs.map(pair => JSON.stringify([pair.caseId, pair.repeat]))).size !== run.pairs.length)
    throw new Error("A trace ID or case/repeat appears more than once.");
  const rowsById = new Map();
  const cutoff = Date.parse(run.cycleStartsAt);
  for (const raw of exportedSamples) {
    if (typeof raw?.id !== "string" || !ids.has(raw.id.replace(/:(?:server|client)$/, ""))) continue;
    const row = sample.parse(raw);
    if (Date.parse(row.createdAt) >= cutoff) continue;
    if (rowsById.has(row.id)) throw new Error("The timing export repeats a sample ID.");
    rowsById.set(row.id, row);
  }
  const rows = run.pairs.map(pair => {
    const testCase = casesById.get(pair.caseId);
    if (!testCase) throw new Error("Unknown fixed-evidence case ID.");
    const a = armOf(rowsById, pair.a, run.models.a, run.build);
    const b = armOf(rowsById, pair.b, run.models.b, run.build);
    const issue = pair.a.promptSha256 !== testCase.promptSha256 || pair.b.promptSha256 !== testCase.promptSha256 ? "prompt_mismatch"
      : [pair.a, pair.b].some(arm => arm.webSearchMode !== "off" || arm.settingsSha256 !== run.settingsSha256) ? "search_or_settings_mismatch"
      : a.controlIssue ?? b.controlIssue;
    const bothAnswered = !issue && a.serverOutcome === "completed" && b.serverOutcome === "completed";
    const afterAnswers = bothAnswered ? Math.max(Date.parse(rowsById.get(`${pair.a.traceId}:server`).createdAt),
      Date.parse(rowsById.get(`${pair.b.traceId}:server`).createdAt)) : cutoff;
    const quality = bothAnswered ? qualityOf(pair, testCase, cutoff, afterAnswers)
      : { verdict: "undecided", issue: "controls_or_answer_outcome" };
    return { caseId: pair.caseId, repeat: pair.repeat, kind: testCase.kind, issue, quality, a, b };
  });
  const preCycleComparisons = run.origin === "recorded" ? [...new Set(rows.map(row => row.caseId))].flatMap(caseId => {
    const repeats = rows.filter(row => row.caseId === caseId);
    const { kind, quality: { verdict } } = repeats[0];
    const qualified = verdict !== "undecided" && repeats.every(row => !row.issue &&
      row.quality.verdict === verdict && row.a.completionMs !== null && row.b.completionMs !== null);
    return qualified ? [{ caseId, kind, ...run.models, verdict, repetitions: repeats.length }] : [];
  }) : [];
  return {
    version, origin: run.origin, build: run.build, cycleStartsAt: run.cycleStartsAt, models: run.models,
    settingsSha256: run.settingsSha256,
    latency: { firstContentMs: pairedTimings(rows, "firstContentMs"), completionMs: pairedTimings(rows, "completionMs") },
    preCycleComparisons, rows,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: { plan: { type: "boolean" }, manifest: { type: "string" }, timings: { type: "string" } } });
  if (values.plan && !values.manifest && !values.timings) console.log(JSON.stringify(standardCandidatePlan, null, 2));
  else if (!values.plan && values.manifest && values.timings) {
    const [input, samples] = await Promise.all([values.manifest, values.timings].map(async path =>
      JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""))));
    console.log(JSON.stringify(compareStandardChatCandidates(input, samples), null, 2));
  } else throw new Error("Use --plan or --manifest captured-pairs.json --timings timing-export.json.");
}
