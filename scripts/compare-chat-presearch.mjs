// Run locally with Node --import tsx. See docs/ops/chat-presearch-comparison.md.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { latencyDistribution } from "../lib/responseLatencyCore.ts";
import { readSignedTimings } from "./read-chat-presearch-timings.mjs";

const count = z.number().int().nonnegative();
const labels = z.string().regex(/^[a-z0-9_.-]{1,100}$/i);
export const searchModelIdSchema = z.string().regex(/^[a-z0-9_.:/-]{1,120}$/i);
const search = z.object({
  flagEnabled: z.boolean(), selectionEligible: z.boolean(), planOffered: z.boolean(),
  plannedQueries: count, presearchEntered: z.boolean(), presearchBackendRequests: count,
  evidenceInjected: z.boolean(), injectedSources: count, modelCalls: count,
  groundedLookupStep: z.boolean().optional(),
  modelCallsWithSearchResults: count, finishedSteps: count, toolOnlySearchSteps: count, searchToolCalls: count,
  searchStepsAfterResults: count, answerBackendRequests: count, successfulBackendRequests: count,
  returnedSources: count, sourceCards: count.nullable(), mentionedSources: count.nullable(),
  mentionedInjectedSources: count.nullable(),
  presearchMs: count.nullable().optional(),
  answerProviderMs: count.nullable().optional(),
  firstProviderOutputMs: count.nullable().optional(),
});
const pairsSchema = z.array(z.object({ caseId: labels, repeat: count, off: z.uuid(), on: z.uuid() })).min(1);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const controlSwitches = z.record(
  z.string().regex(/^CHAT_[A-Z0-9_]{1,90}$/).refine(key => key !== "CHAT_ROUTER_PRESEARCH_ENABLED"),
  z.enum(["true", "false", "unset"]),
).transform(switches => Object.fromEntries(Object.entries(switches).sort(([a], [b]) => a.localeCompare(b))));
const qaArmSchema = z.object({
  deployment: labels,
  modelId: searchModelIdSchema,
  questionSha256: sha256,
  sourcesSha256: sha256,
  settingsSha256: sha256,
  switches: controlSwitches,
  answerReview: z.enum(["pass", "fail", "unreviewed"]),
}).strict();
const qaPairsSchema = z.array(pairsSchema.element.extend({
  qa: z.object({ off: qaArmSchema, on: qaArmSchema }).strict(),
})).min(1);
function validatePairs(value, qa = false) {
  const parsed = qa ? qaPairsSchema.safeParse(value) : pairsSchema.safeParse(value);
  if (!parsed.success) throw new Error("Invalid case/repeat/request-ID manifest.");
  const pairs = parsed.data;
  if (new Set(pairs.flatMap(pair => [pair.off, pair.on])).size !== 2 * pairs.length ||
      new Set(pairs.map(pair => JSON.stringify([pair.caseId, pair.repeat]))).size !== pairs.length)
    throw new Error("A request ID or a case/repeat appears more than once.");
  return pairs;
}
const eventSchema = z.object({
  event: z.literal("chat_turn_timing"), traceId: z.uuid(), modelId: searchModelIdSchema.nullable(),
  outcome: z.enum(["completed", "failed", "cancelled", "empty", "failed_before_stream"]),
  serverMsToFirstVisibleChunk: count.nullable(), serverMsToSettlement: count, search: search.optional(),
});
const timingSchema = z.object({ id: z.string(), source: z.literal("client"), product: z.literal("chat"),
  mode: z.literal("auto"), outcome: z.enum(["completed", "cancelled", "failed"]),
  timings: z.object({ firstContentMs: count.optional(), completionMs: count }) });
const serverTimingSchema = z.object({ id: z.string(), source: z.literal("server"), product: z.literal("chat"),
  mode: z.literal("auto"), modelId: searchModelIdSchema.nullable(),
  timings: z.object({ routingMs: count.optional(), presearchMs: count.optional(),
    preProviderMs: count.optional(), providerToContentMs: count.optional() }) });

function indexUnique(map, key, row) {
  if (map.has(key) && JSON.stringify(map.get(key)) !== JSON.stringify(row))
    throw new Error("Conflicting observations for a request. Check the exports.");
  map.set(key, row);
}

function distribution(values) {
  const { count, p50Ms, p95Ms } = latencyDistribution(values);
  return { count, p50: p50Ms, p95: p95Ms };
}
/**
 * @template {string} Left, Right, Delta
 * @param {Array<Record<string, any>>} rows
 * @param {Left} left
 * @param {Right} right
 * @param {Delta} delta
 * @returns {Record<string, Record<Left | Right | Delta, ReturnType<typeof distribution>> &
 *   { within10s?: Record<Left | Right | "observedPairs", number> }>}
 */
export function summarizeMatchedSearch(rows, left, right, delta) {
  const keys = ["firstMs", "completionMs", "serverFirstMs", "serverSettlementMs",
    "presearchMs", "answerProviderMs", "firstProviderOutputMs",
    "modelCalls", "modelCallsWithSearchResults", "finishedSteps", "toolOnlySearchSteps", "searchStepsAfterResults",
    "answerBackendRequests", "sourceCards", "mentionedSources"];
  return Object.fromEntries(keys.map(key => {
    const value = row => row[key] ?? row.search[key];
    const observed = rows.filter(r => Number.isFinite(value(r[left])) && Number.isFinite(value(r[right])));
    const target = key === "firstMs" || key === "completionMs" ? {
      within10s: {
        observedPairs: observed.length,
        [left]: observed.filter(row => value(row[left]) <= 10_000).length,
        [right]: observed.filter(row => value(row[right]) <= 10_000).length,
      },
    } : {};
    return [key, { [left]: distribution(observed.map(r => value(r[left]))), [right]: distribution(observed.map(r => value(r[right]))),
      [delta]: distribution(observed.map(r => value(r[right]) - value(r[left]))), ...target }];
  }));
}

const presearchMetrics = rows => summarizeMatchedSearch(rows, "off", "on", "onMinusOff");

function armCompletion(arms) {
  const completed = arms.filter(arm => !arm.issue && arm.completionMs !== null);
  const failed = new Set(arms.filter(arm => arm.clientOutcome === "failed" ||
    ["failed", "failed_before_stream", "empty"].includes(arm.outcome)));
  const cancelled = arms.filter(arm => !failed.has(arm) &&
    (arm.clientOutcome === "cancelled" || arm.outcome === "cancelled"));
  const within10s = completed.filter(arm => arm.firstMs !== null && arm.completionMs <= 10_000).length;
  return {
    attempted: arms.length,
    failed: failed.size,
    cancelled: cancelled.length,
    unverified: arms.length - completed.length - failed.size - cancelled.length,
    missingBrowser: arms.filter(arm => arm.clientOutcome === null).length,
    browserCompletionMs: distribution(completed.map(arm => arm.completionMs)),
    completedWithin10s: { count: within10s, rate: within10s / arms.length },
  };
}

/** Trace IDs join local inputs; the returned observations contain whitelisted metrics. */
export function indexMatchedSearch(ids, logs, timings) {
  const events = new Map(), clients = new Map();
  for (const log of logs) {
    let raw = log;
    if (log?.event !== "chat_turn_timing" && typeof log?.message === "string") {
      try { raw = JSON.parse(log.message); } catch { continue; }
    }
    if (raw?.event !== "chat_turn_timing" || !ids.has(raw.traceId)) continue;
    const event = eventSchema.safeParse(raw);
    if (!event.success) throw new Error("Invalid timing event for a matched request.");
    indexUnique(events, raw.traceId, event.data);
  }
  for (const timing of timings) {
    const row = timingSchema.safeParse(timing);
    if (!row.success || !row.data.id.endsWith(":client")) continue;
    const id = row.data.id.slice(0, -":client".length);
    if (ids.has(id)) indexUnique(clients, id, row.data);
  }
  return function arm(id, enabled) {
    const event = events.get(id), client = clients.get(id);
    const search = event?.search ?? null;
    const issue = !event ? "missing_event" : !search ? "no_search_observation"
      : search.flagEnabled !== enabled ? "flag_mismatch" : !search.selectionEligible ? "selection_ineligible"
      : event.outcome !== "completed" ? "not_completed"
      : search.modelCalls === 0 || search.finishedSteps === 0 ? "no_completed_sdk_step" : null;
    return { issue, modelId: event?.modelId ?? null, outcome: event?.outcome ?? null,
      serverFirstMs: event?.serverMsToFirstVisibleChunk ?? null, serverSettlementMs: event?.serverMsToSettlement ?? null,
      clientOutcome: client?.outcome ?? null, firstMs: client?.outcome === "completed" ? client.timings.firstContentMs ?? null : null,
      completionMs: client?.outcome === "completed" ? client.timings.completionMs : null, search };
  };
}

export function comparePresearch(pairsInput, logs, timings) {
  const pairs = validatePairs(pairsInput);
  const arm = indexMatchedSearch(new Set(pairs.flatMap(pair => [pair.off, pair.on])), logs, timings);
  const rows = pairs.map(pair => ({ caseId: pair.caseId, repeat: pair.repeat, off: arm(pair.off, false), on: arm(pair.on, true) }));
  const matched = rows.filter(r => !r.off.issue && !r.on.issue);
  const sameModel = matched.filter(r => r.off.modelId && r.off.modelId === r.on.modelId);
  const sameModelWithPresearch = sameModel.filter(r => r.on.search.presearchEntered);
  return { pairs: pairs.length, eligibleCompletedPairs: matched.length, sameModelPairs: sameModel.length,
    injectedWithSourcesPairs: matched.filter(r => r.on.search.injectedSources > 0).length,
    fewerModelCallsPairs: matched.filter(r => r.on.search.modelCalls < r.off.search.modelCalls).length,
    byArm: { off: armCompletion(rows.map(row => row.off)), on: armCompletion(rows.map(row => row.on)) },
    matched: presearchMetrics(matched), matchedSameModel: presearchMetrics(sameModel),
    sameModelWithPresearchPairs: sameModelWithPresearch.length,
    matchedSameModelWithPresearch: presearchMetrics(sameModelWithPresearch), rows };
}

function summarizeQaArm(arms) {
  const completed = arms.filter(arm => !arm.issue && arm.completionMs !== null);
  const slow = completed.filter(arm => arm.completionMs > 10_000);
  const first = arm => arm.firstMs !== null && arm.firstMs <= arm.completionMs ? arm.firstMs : null;
  const stage = get => distribution(slow.map(get));
  return {
    ...armCompletion(arms.map(arm => ({ ...arm, firstMs: first(arm) }))),
    browserFirstMs: distribution(completed.map(first)),
    enteredPresearch: arms.filter(arm => arm.search?.presearchEntered).length,
    answerReview: Object.fromEntries(["pass", "fail", "unreviewed"].map(result =>
      [result, arms.filter(arm => arm.answerReview === result).length])),
    over10s: {
      count: slow.length,
      firstContentOver10s: slow.filter(arm => first(arm) > 10_000).length,
      firstContentWithin10s: slow.filter(arm => first(arm) !== null && first(arm) <= 10_000).length,
      firstContentUnknown: slow.filter(arm => first(arm) === null).length,
      routingMs: stage(arm => arm.server?.routingMs),
      presearchMs: stage(arm => arm.search?.presearchMs ?? arm.server?.presearchMs),
      preProviderMs: stage(arm => arm.server?.preProviderMs),
      providerToContentMs: stage(arm => arm.server?.providerToContentMs),
      firstProviderOutputMs: stage(arm => arm.search?.firstProviderOutputMs),
      answerProviderMs: stage(arm => arm.search?.answerProviderMs),
      browserContentToEndMs: stage(arm => first(arm) === null ? null : arm.completionMs - first(arm)),
    },
  };
}

/** QA uses per-arm controls from the capture and never pools distinct deployments, models or switches. */
export function comparePresearchQa(input, logs, timings) {
  const pairs = validatePairs(input, true);
  const ids = new Set(pairs.flatMap(pair => [pair.off, pair.on]));
  const readArm = indexMatchedSearch(ids, logs, timings);
  const servers = new Map();
  for (const value of timings) {
    const row = serverTimingSchema.safeParse(value);
    if (!row.success || !row.data.id.endsWith(":server")) continue;
    const id = row.data.id.slice(0, -":server".length);
    if (ids.has(id)) indexUnique(servers, id, row.data);
  }
  const cohorts = new Map();
  const rejectedPairs = [];
  for (const pair of pairs) {
    const { off, on } = pair.qa;
    const offArm = readArm(pair.off, false);
    const onArm = readArm(pair.on, true);
    const evidenceIssues = ["questionSha256", "sourcesSha256"].filter(key => off[key] !== on[key]);
    const issues = [...evidenceIssues,
      ...["deployment", "modelId", "settingsSha256"].filter(key => off[key] !== on[key])];
    if (JSON.stringify(off.switches) !== JSON.stringify(on.switches)) issues.push("switches");
    const observedIssues = new Set();
    for (const [side, arm] of [["off", offArm], ["on", onArm]]) {
      const { deployment, modelId, settingsSha256, switches, answerReview } = pair.qa[side];
      const wrongModel = arm.modelId !== null && arm.modelId !== modelId;
      const wrongFlag = arm.issue === "flag_mismatch";
      if (wrongModel) observedIssues.add("observedModel");
      if (wrongFlag) observedIssues.add("observedFlag");
      if (evidenceIssues.length || wrongModel || wrongFlag) continue;
      const key = JSON.stringify([deployment, modelId, settingsSha256, switches]);
      if (!cohorts.has(key)) cohorts.set(key, { deployment, modelId, settingsSha256, switches, off: [], on: [] });
      const sample = servers.get(pair[side]);
      const server = sample?.modelId === modelId ? sample.timings : null;
      cohorts.get(key)[side].push({ ...arm, server, answerReview: arm.issue ? "unreviewed" : answerReview });
    }
    issues.push(...observedIssues);
    if (issues.length) rejectedPairs.push({ caseId: pair.caseId, repeat: pair.repeat, issues });
  }
  return {
    pairs: pairs.length, rejectedPairs,
    cohorts: [...cohorts.values()].map(({ off, on, ...labels }) =>
      ({ ...labels, byFlag: { off: off.length ? summarizeQaArm(off) : null, on: on.length ? summarizeQaArm(on) : null } })),
  };
}

export async function readRecords(path) {
  const text = (await readFile(path, "utf8")).replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  try { return text.startsWith("[") ? JSON.parse(text) : text.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
  catch { throw new Error("Expected a JSON array or JSON lines."); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: { pairs: { type: "string" }, logs: { type: "string" },
    timings: { type: "string" }, db: { type: "boolean" }, qa: { type: "boolean" } } });
  if (!values.pairs || !values.logs || Boolean(values.timings) === Boolean(values.db))
    throw new Error("Use --pairs manifest.json --logs logs.jsonl with either --timings timings.json or --db.");
  const pairs = validatePairs(await readRecords(values.pairs), values.qa);
  const timings = values.db ? await readSignedTimings(pairs, values.qa) : await readRecords(values.timings);
  const compare = values.qa ? comparePresearchQa : comparePresearch;
  console.log(JSON.stringify(compare(pairs, await readRecords(values.logs), timings), null, 2));
}
