import "server-only";
import { prisma } from "@/lib/prisma";
import {
  responseLatencyDimensionsSchema, responseLatencyOutcomeSchema, responseLatencyTimingsSchema,
  summarizeResponseLatency, type ResponseLatencySample,
  responseLatencyContext, responseLatencyContextSchema, storedResponseLatencyTimings,
  attributePairedClientLatency,
} from "@/lib/responseLatencyCore";

const RETENTION_MS = 7 * 86_400_000;
const MAX_ROWS = 1_500;

/** Best effort diagnostics, deliberately outside the response's critical path. */
export async function recordResponseLatency(id: string, sample: ResponseLatencySample) {
  if (process.env.E2E_DISABLE_DATABASE === "true") return true;
  try {
    const dimensions = responseLatencyDimensionsSchema.parse({
      product: sample.product, mode: sample.mode, modelId: sample.modelId, provider: sample.provider,
    });
    await prisma.responseLatencySample.createMany({
      data: [{ id, ...dimensions, source: sample.source,
        outcome: responseLatencyOutcomeSchema.parse(sample.outcome),
        timings: { ...responseLatencyTimingsSchema.parse(sample.timings),
          // Browser reports may arrive after a deployment. Never attribute the
          // ingestion server's build to an earlier browser turn.
          ...(sample.source === "server"
            ? { _context: responseLatencyContextSchema.parse(sample.context ?? responseLatencyContext(process.env)) }
            : {}) } }],
      skipDuplicates: true,
    });
    return true;
  } catch {
    console.warn(JSON.stringify({ event: "response_latency_record_failed", sampleId: id, source: sample.source }));
    return false;
  }
}

export async function readResponseLatencyEvidence(now = new Date()) {
  try {
    const since = new Date(now.getTime() - RETENTION_MS);
    const [rows, reviews] = await Promise.all([
      prisma.responseLatencySample.findMany({ where: { createdAt: { gte: since } },
        orderBy: { createdAt: "desc" }, take: MAX_ROWS + 1,
        select: { id: true, product: true, mode: true, source: true, modelId: true, provider: true, outcome: true, timings: true } }),
      prisma.comparisonReviewRun.findMany({ where: { startedAt: { gte: since } },
        orderBy: { startedAt: "desc" }, take: 501,
        select: { outcome: true, durationMs: true, primaryDurationMs: true, primaryStatus: true, primaryModelId: true, primaryProvider: true } }),
    ]);
    const samples: ResponseLatencySample[] = attributePairedClientLatency(rows.slice(0, MAX_ROWS).flatMap(row => {
      const dimensions = responseLatencyDimensionsSchema.safeParse({ product: row.product, mode: row.mode, modelId: row.modelId, provider: row.provider });
      const stored = storedResponseLatencyTimings(row.timings);
      const outcome = responseLatencyOutcomeSchema.safeParse(row.outcome);
      return dimensions.success && stored && outcome.success && ["server", "client"].includes(row.source)
        ? [{ id: row.id, ...dimensions.data, source: row.source as "server" | "client", outcome: outcome.data,
          timings: stored.timings, context: row.source === "server" ? stored.context : undefined }] : [];
    }));
    for (const row of reviews.slice(0, 500)) samples.push({
      product: "review", mode: "cross_review", source: "review", modelId: row.primaryModelId, provider: row.primaryProvider,
      outcome: row.outcome === "completed_dual" ? "completed" : row.outcome === "completed_primary_only" ? "primary_only" : row.outcome === "cached" ? "cached" : "failed",
      // An attempt's duration does not include earlier failed candidates, so it
      // must not be presented as submit-to-first-review.
      timings: { reviewMs: row.durationMs },
    });
    return { status: "available" as const, windowDays: 7,
      truncated: rows.length > MAX_ROWS || reviews.length > 500,
      ...summarizeResponseLatency(samples) };
  } catch {
    return { status: "unavailable" as const, windowDays: 7 };
  }
}

export async function purgeResponseLatencySamples(now = new Date()) {
  return prisma.responseLatencySample.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - RETENTION_MS) } } });
}
