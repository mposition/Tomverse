import { z } from "zod";

const duration = z.number().int().min(0).max(3_600_000);
export const clientLatencyStagesSchema = z.object({
  submitHandoffMs: duration.optional(),
  attachmentPrepareMs: duration.optional(),
  conversationPrepareMs: duration.optional(),
  modelSyncMs: duration.optional(),
  preflightMs: duration.optional(),
  contextPrepareMs: duration.optional(),
  draftPrepareMs: duration.optional(),
  refinerPrepareMs: duration.optional(),
  messageSaveMs: duration.optional(),
  panelHandoffMs: duration.optional(),
  locationMs: duration.optional(),
  locationIntentMs: duration.optional(),
  freshLocationOverlapMs: duration.optional(),
  responseHeadersMs: duration.optional(),
  dispatchToContentMs: duration.optional(),
  contentToEndMs: duration.optional(),
  clientFinalizeMs: duration.optional(),
}).strict();
export type ClientLatencyStages = z.infer<typeof clientLatencyStagesSchema>;
export const responseLatencyTimingsSchema = z.object({
  ...clientLatencyStagesSchema.shape,
  prepareMs: duration.optional(),
  firstContentMs: duration.optional(),
  completionMs: duration.optional(),
  settlementMs: duration.optional(),
  routingMs: duration.optional(),
  presearchMs: duration.optional(),
  contextMs: duration.optional(),
  preProviderMs: duration.optional(),
  beforeRoutingMs: duration.optional(),
  afterRoutingMs: duration.optional(),
  providerToContentMs: duration.optional(),
  firstReviewMs: duration.optional(),
  reviewMs: duration.optional(),
}).strict();
export type ResponseLatencyTimings = z.infer<typeof responseLatencyTimingsSchema>;
const configuredFlag = z.enum(["true", "false", "unset", "other"]);
export const responseLatencyContextSchema = z.object({
  build: z.string().regex(/^[a-f0-9]{40}$/).nullable(),
  routerPresearch: configuredFlag,
  parallelContextPrecheck: configuredFlag,
  compactSearchMenu: configuredFlag,
  refinerRouterPreparation: z.enum(["overlap", "sequential"]).optional(),
  refinerRouterPath: z.literal("text").optional(),
  trivialRouterArm: z.enum(["fast_path", "control"]).optional(),
  reviewExperiment: z.object({
    executionMode: z.enum(["parallel", "sequential"]),
    deadlineMode: z.enum(["per_reviewer", "per_request"]),
  }).strict().optional(),
}).strict();
export type ResponseLatencyContext = z.infer<typeof responseLatencyContextSchema>;

/** An allowlist of configuration states, never arbitrary environment values. */
export function responseLatencyContext(env: Record<string, string | undefined>): ResponseLatencyContext {
  const flag = (value: string | undefined) => value === undefined ? "unset" : value === "true" || value === "false" ? value : "other";
  return {
    build: /^[a-f0-9]{40}$/.test(env.RAILWAY_GIT_COMMIT_SHA ?? "") ? env.RAILWAY_GIT_COMMIT_SHA! : null,
    routerPresearch: flag(env.CHAT_ROUTER_PRESEARCH_ENABLED),
    parallelContextPrecheck: flag(env.CHAT_ROUTER_PARALLEL_CONTEXT_PRECHECK_ENABLED),
    compactSearchMenu: flag(env.CHAT_ROUTER_COMPACT_SEARCH_MENU_ENABLED),
  };
}

/** Backward-compatible storage in the existing JSON column; not a timing stage. */
export function storedResponseLatencyTimings(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { _context, ...durations } = value as Record<string, unknown>;
  const timings = responseLatencyTimingsSchema.safeParse(durations);
  const context = responseLatencyContextSchema.safeParse(_context);
  return timings.success ? { timings: timings.data, context: context.success ? context.data : undefined } : null;
}
export const responseLatencyDimensionsSchema = z.object({
  product: z.enum(["chat", "review", "unknown"]),
  mode: z.enum(["auto", "manual", "cross_review", "unknown"]),
  modelId: z.string().max(120).nullable(),
  provider: z.string().max(40).nullable(),
}).strict();
export type ResponseLatencyDimensions = z.infer<typeof responseLatencyDimensionsSchema>;
export const responseLatencyOutcomeSchema = z.enum(["completed", "cancelled", "failed", "empty", "failed_before_stream", "primary_only", "cached"]);
type ResponseLatencyOutcome = z.infer<typeof responseLatencyOutcomeSchema>;
type ResponseLatencyOutcomeCounts = Partial<Record<ResponseLatencyOutcome, number>>;
export type ResponseLatencySample = ResponseLatencyDimensions & {
  source: "server" | "client" | "review";
  outcome: ResponseLatencyOutcome;
  timings: ResponseLatencyTimings;
  context?: ResponseLatencyContext;
};

/** Attribute browser timing to the request's server sample, never ingestion time. */
export function attributePairedClientLatency(rows: (ResponseLatencySample & { id: string })[]): ResponseLatencySample[] {
  const servers = new Map(rows.filter(row => row.source === "server" && typeof row.id === "string" && row.id.endsWith(":server"))
    .map(row => [row.id.slice(0, -7), row]));
  return rows.map(({ id, ...sample }) => {
    if (sample.source !== "client" || typeof id !== "string" || !id.endsWith(":client")) return sample;
    const server = servers.get(id.slice(0, -7));
    const context = responseLatencyContextSchema.safeParse(server?.context);
    if (!server || !context.success || server.product !== sample.product || server.mode !== sample.mode) return { ...sample, context: undefined };
    return { ...sample, modelId: server.modelId, provider: server.provider, context: context.data };
  });
}
/** Closed labels for what the browser observed. These do not assert a provider cause. */
export const clientLatencyFailureSchema = z.enum([
  "stream_broken_before_content", "stream_broken_after_content", "ended_without_content", "ended_after_content",
  "client_deadline", "server_deadline", "server_reported_failure", "missing_response_body", "response_persistence",
]);
export type ClientLatencyFailure = z.infer<typeof clientLatencyFailureSchema>;
export const clientLatencyBodySchema = z.object({
  token: z.string().min(1).max(2_048),
  outcome: z.enum(["completed", "cancelled", "failed"]),
  failure: clientLatencyFailureSchema.optional(),
  prepareMs: duration,
  firstContentMs: duration.nullable(),
  completionMs: duration,
  stages: clientLatencyStagesSchema.optional(),
}).strict().refine(value => (value.failure === undefined || value.outcome === "failed") &&
  value.prepareMs <= value.completionMs &&
  (value.firstContentMs === null || (value.firstContentMs >= value.prepareMs && value.firstContentMs <= value.completionMs)) &&
  Object.values(value.stages ?? {}).every(ms => ms <= value.completionMs) &&
  (value.stages?.freshLocationOverlapMs === undefined ||
    (value.stages.locationIntentMs !== undefined && value.stages.freshLocationOverlapMs <= value.stages.locationIntentMs)),
  "Timing events must follow submission order.");

export function latencyDistribution(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return { count: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

/** Arithmetic only. The existing optimizer LLM interprets the evidence. */
export function summarizeResponseLatency(samples: ResponseLatencySample[]) {
  const groups = new Map<string, ResponseLatencySample[]>();
  const outcomeCounts: ResponseLatencyOutcomeCounts = {};
  for (const sample of samples) {
    outcomeCounts[sample.outcome] = (outcomeCounts[sample.outcome] ?? 0) + 1;
    const parsed = responseLatencyContextSchema.safeParse(sample.context);
    const context = parsed.success ? parsed.data : undefined;
    const key = JSON.stringify([sample.product, sample.mode, sample.source, sample.modelId, sample.outcome, context]);
    groups.set(key, [...(groups.get(key) ?? []), sample]);
  }
  const sorted = [...groups.values()].sort((a, b) => b.length - a.length);
  return {
    sampleCount: samples.length,
    outcomeCounts,
    omittedGroups: Math.max(0, sorted.length - 24),
    groups: sorted.slice(0, 24).map(rows => ({
      product: rows[0].product, mode: rows[0].mode, source: rows[0].source,
      modelId: rows[0].modelId, outcome: rows[0].outcome, count: rows.length,
      context: responseLatencyContextSchema.safeParse(rows[0].context).data,
      evidence: rows.length < 30 ? "small_sample" : "observational",
      outcomes: Object.fromEntries([...new Set(rows.map(row => row.outcome))].map(outcome =>
        [outcome, rows.filter(row => row.outcome === outcome).length])),
      timings: Object.fromEntries(Object.keys(responseLatencyTimingsSchema.shape).map(key => [key,
        latencyDistribution(rows.flatMap(row => {
          const value = row.timings[key as keyof ResponseLatencyTimings];
          return value === undefined ? [] : [value];
        })),
      ])),
    })),
  };
}

export const RESPONSE_LATENCY_ANALYSIS_RULE =
  "responseLatency is content-free observational timing evidence, not a causal benchmark. " +
  "Compare only the same product, mode, source, model, outcome and recorded deployment/configuration context. Missing historical context is unknown. " +
  "Context records configured environment states, not proof that a request used an experiment. chatPresearchLatency windows are not split by deployment/configuration. " +
  "refinerRouterPreparation identifies the observed arm. refinerRouterPath=text identifies ordinary Auto text turns; an arm without that field belongs to the location fusion experiment. Compare these paths separately. " +
  "trivialRouterArm identifies eligible standalone probes. Compare fast_path and control within the same build and mode. Control follows ordinary routing. " +
  "Client timings are untrusted browser reports; " +
  "Client firstContentMs ends when text reaches UI state, not actual browser paint; completionMs ends when the client handler finishes. " +
  "Review firstReviewMs and reviewMs start at service entry and exclude route persistence. Sample count counts measurements, not unique requests. " +
  "For the Review experiment, match executionMode comparisons on deadlineMode, build, reviewer pair and input set. Review reservation refusals can take the ordinary sequential retry path. " +
  "server firstContentMs starts at API receipt and settlementMs is not completion. " +
  "Parallel timings overlap: never sum them or subtract unrelated percentiles. Missing measurements are unknown. " +
  "chatPresearchLatency covers only Smart Adaptive attempts with an app presearch timer, not all search. Its 24h and 7d windows overlap. " +
  "Use completed browser p95 and the fraction of all recorded attempts confirmed complete with content within 10s together. Report missing clients and sample size. " +
  "missingClientNoToken attempts failed before a stream and never get a browser token; missingClientServerCompleted attempts finished on the server without a browser report. " +
  "withinTenSecondsRate is the confirmed share. withinTenSecondsRateUpperBound assumes every server completion without browser duration met the target. " +
  "completionP95Ms describes the completed browser timings only. Report completed as its sample count and completionTimingCoverage alongside it. " +
  "These aggregates alone cannot identify a slow model, establish answer quality or justify a routing change; propose a matched test with the same questions and official sources. " +
  "contextPrepareMs and draftPrepareMs run together. locationIntentMs may overlap new conversation preparation or refinerPrepareMs. freshLocationOverlapMs measures the portion of a reused new conversation intent request that elapsed before the saved turn needed its result. locationMs includes remaining intent, device and human permission waits. " +
  "Report sample counts; small samples cannot prove a model is faster. Keep failed/cancelled/primary-only outcomes visible. " +
  "Use outcomeCounts for all observed samples, including outcomes outside the displayed timing groups. " +
  "Recommend concrete code or setting experiments that reduce waiting while preserving selected models, both reviewers, " +
  "grounding, tools, memory, authorization, credits and quality. Distinguish earlier display from faster final completion. " +
  "Do not change live settings or claim measured savings from these observations alone. Use the existing report recommendations.";

export type ResponseLatencyEvidence =
  | { status: "unavailable"; windowDays: number }
  | ({ status: "available"; windowDays: number; truncated: boolean; outcomeCounts?: ResponseLatencyOutcomeCounts } &
    Omit<ReturnType<typeof summarizeResponseLatency>, "outcomeCounts">);
