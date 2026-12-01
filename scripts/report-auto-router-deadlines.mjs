import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { readRecords } from "./compare-chat-presearch.mjs";

const label = z.string().regex(/^[a-z0-9_.+-]{1,240}$/i);
const ms = z.number().int().min(0).max(3_600_000);
const outcome = z.enum(["picked", "invalid", "error", "timeout"]);
const statusCode = z.number().int().min(100).max(599);
const shared = z.object({ traceId: label, routerModelId: label, outcome, timeoutMs: ms.positive().nullable().optional() });
const callEvent = shared.extend({
  event: z.literal("chat_auto_llm_router"), version: label, latencyMs: ms,
  taskKind: label.optional(), rewriteAsked: z.boolean().optional(), combinedImageIntent: z.boolean().optional(),
  searchPlanAsked: z.boolean().optional(), routerLocationScope: z.enum(["fresh", "existing"]).nullable().optional(),
  reasoningEffort: z.enum(["none", "minimal", "low", "medium", "high", "xhigh"]).nullable().optional(),
  failure: z.object({ kind: label, statusCode: statusCode.optional() }).optional(),
});
const failureEvent = shared.extend({
  event: z.literal("auto_llm_router_call_failed"), source: z.literal("live"),
  abortSource: z.enum(["router_deadline", "caller"]).optional(), statusCode: statusCode.optional(),
});

function unpack(row) {
  if (typeof row?.event === "string") return row;
  if (Array.isArray(row?.attributes)) {
    const attributes = Object.fromEntries(row.attributes.filter(entry => typeof entry?.key === "string")
      .map(({ key, value }) => {
        try { return [key, JSON.parse(value)]; } catch { return [key, value]; }
      }));
    if (typeof attributes.event === "string") return attributes;
  }
  if (typeof row?.message === "string") {
    try { return JSON.parse(row.message); } catch { return null; }
  }
  return null;
}

const identity = row => JSON.stringify([row.traceId, row.routerModelId]);

function addUnique(map, key, row, error) {
  if (map.has(key) && JSON.stringify(map.get(key)) !== JSON.stringify(row)) throw new Error(error);
  map.set(key, row);
}

function distribution(values) {
  values.sort((a, b) => a - b);
  const at = p => values[Math.ceil(values.length * p) - 1] ?? null;
  return { count: values.length, p50Ms: at(0.5), p90Ms: at(0.9), p95Ms: at(0.95) };
}

function causeOf(call, detail) {
  if (call.outcome === "picked") return null;
  if (detail?.abortSource) return detail.abortSource;
  if ((detail?.statusCode ?? call.failure?.statusCode ?? 0) >= 400) return "provider_http";
  if (call.outcome === "timeout") return "timeout_cause_unknown";
  return call.outcome === "invalid" ? "invalid_output" : "other_error";
}

/** Aggregate existing log fields. Trace IDs are join keys and are never emitted. */
export function summarizeAutoRouterDeadlines(records) {
  const calls = new Map(), failures = new Map();
  let invalidRecords = 0;
  for (const line of records) {
    const row = unpack(line);
    if (row?.event === "chat_auto_llm_router") {
      const parsed = callEvent.safeParse(row);
      if (!parsed.success) { invalidRecords += 1; continue; }
      addUnique(calls, identity(parsed.data), parsed.data, "Conflicting router call records.");
    } else if (row?.event === "auto_llm_router_call_failed" && row.source === "live") {
      const parsed = failureEvent.safeParse(row);
      if (!parsed.success) { invalidRecords += 1; continue; }
      const key = JSON.stringify([identity(parsed.data), parsed.data.outcome]);
      addUnique(failures, key, parsed.data, "Conflicting router failure records.");
    }
  }

  let deadlineKnown = 0, deadlineFromFailure = 0;
  const groups = new Map();
  for (const [key, call] of calls) {
    const failure = failures.get(JSON.stringify([key, call.outcome]));
    const detail = call.timeoutMs == null || failure?.timeoutMs == null || call.timeoutMs === failure.timeoutMs ? failure : undefined;
    const deadlineMs = call.timeoutMs ?? detail?.timeoutMs ?? null;
    if (deadlineMs !== null) {
      deadlineKnown += 1;
      if (call.timeoutMs == null) deadlineFromFailure += 1;
    }
    const dimensions = {
      deadlineMs, routerModelId: call.routerModelId, version: call.version,
      surface: !call.taskKind ? "unknown" : call.taskKind === "external_api" ? "external_api" : "chat",
      rewrite: call.rewriteAsked ?? null, combinedImage: call.combinedImageIntent ?? null, searchPlan: call.searchPlanAsked ?? null,
      location: call.routerLocationScope === null ? "none" : call.routerLocationScope ?? "unknown",
      reasoningEffort: call.reasoningEffort ?? null,
    };
    const groupKey = JSON.stringify(dimensions);
    if (!groups.has(groupKey)) groups.set(groupKey, { dimensions, rows: [] });
    groups.get(groupKey).rows.push({ latencyMs: call.latencyMs, outcome: call.outcome, cause: causeOf(call, detail) });
  }
  return {
    calls: calls.size, invalidRecords, deadlineKnown, deadlineUnknown: calls.size - deadlineKnown, deadlineFromFailure,
    groups: [...groups.values()].sort((a, b) => b.rows.length - a.rows.length).map(({ dimensions, rows }) => {
      const outcomes = { picked: 0, invalid: 0, error: 0, timeout: 0 };
      const causes = {};
      for (const row of rows) {
        outcomes[row.outcome] += 1;
        if (row.cause) causes[row.cause] = (causes[row.cause] ?? 0) + 1;
      }
      const latency = distribution(rows.map(row => row.latencyMs));
      const pickedLatency = distribution(rows.filter(row => row.outcome === "picked").map(row => row.latencyMs));
      const p90MarginMs = dimensions.deadlineMs === null || pickedLatency.p90Ms === null
        ? null : dimensions.deadlineMs - pickedLatency.p90Ms;
      return { ...dimensions, outcomes, causes, latency, pickedLatency, p90MarginMs };
    }),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: { logs: { type: "string" } } });
  if (!values.logs) throw new Error("Use --logs with a local JSON or JSONL log export.");
  console.log(JSON.stringify(summarizeAutoRouterDeadlines(await readRecords(values.logs)), null, 2));
}
