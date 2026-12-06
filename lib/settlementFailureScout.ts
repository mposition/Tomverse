import "server-only";
import { prisma } from "@/lib/prisma";
import {
  readScoutSettings,
  startScoutCall,
  settleScoutCall,
} from "./productResearchScoutSettings";
import { scoutLlmFor } from "./productResearchScoutLlm";
import { recentSuggestionTitles } from "./productResearchScoutStore";
import {
  SETTLEMENT_FAILURE_SUBJECT,
  SETTLEMENT_SYSTEM_PROMPT,
  groupSettlementFailures,
  previousBrisbaneDay,
  settlementFailureInput,
  verifiedSettlementIdeas,
  type SettlementFailureRow,
} from "./settlementFailureScoutCore";

/** Attempt usage sources whose cost is the provider's figure (lib/chatAttemptCostLedger.ts attemptUsageSource). */
const PROVIDER_FIGURES = new Set(["provider_usage_metadata", "provider_response_cost"]);
/** Usage sources that are Tomverse's own estimate, not the provider's figure. */
const ESTIMATE_SOURCES = new Set(["fallback_estimator", "crash_reconciliation"]);

const usageSourceOf = (snapshot: unknown) =>
  snapshot && typeof snapshot === "object" && "usageSource" in snapshot
    ? String((snapshot as { usageSource: unknown }).usageSource)
    : null;

/**
 * Rows read per day. A bound on one route call (120 s, one query's parameter
 * list), not on what is worth knowing: a day past it is reported as a lower
 * bound, and a day that large is an incident the groups already show.
 */
export const SETTLEMENT_FAILURE_READ_MAX = 5000;

/**
 * The failed settlements of the previous Brisbane day, read-only. Selected by
 * when they settled (a reconciliation settles too), not when they were reserved: a turn
 * reserved before midnight that fails after it, or one the sweep reconciles
 * days later, lands in the day it ended and is never skipped.
 */
export async function readSettlementFailures(
  window: { start: Date; end: Date },
): Promise<{ rows: SettlementFailureRow[]; readLimited: boolean }> {
  const during = { gte: window.start, lt: window.end };
  const reservations = await prisma.chatCreditReservation.findMany({
    where: {
      OR: [{ outcome: null }, { outcome: { not: "cancelled" } }],
      AND: [
        // Settled in the window. A row only marked reconciled (a guest hold
        // whose outcome is unknown) still holds its credits: not a settlement.
        { settledAt: during },
        {
          OR: [
            { status: "refunded" },
            { outcome: { in: ["failed", "empty"] } },
            { reconciledAt: { not: null } },
          ],
        },
      ],
    },
    // In the order they ended, the same clock the window uses: past the bound
    // the day's last failures are the ones left out.
    orderBy: [{ settledAt: "asc" }, { id: "asc" }],
    take: SETTLEMENT_FAILURE_READ_MAX + 1,
    select: {
      traceId: true,
      source: true,
      modelId: true,
      status: true,
      outcome: true,
      lastError: true,
      providerRequestId: true,
      settledCostMicroUsd: true,
      // Provider cost is every attempt, at its own rates (docs/policy/tomverse-chat-routing.md §7).
      attemptUsage: {
        select: {
          costMicroUsd: true,
          usageSource: true,
          costSource: true,
          adjustments: { select: { costDeltaMicroUsd: true } },
        },
      },
      pricingSnapshot: true,
      reconciledAt: true,
      // An external API request records why it failed on its receipt, not on
      // the reservation (lib/externalApiInference.ts recordReceipt).
      externalApiRequest: { select: { errorCode: true } },
    },
  });
  const readLimited = reservations.length > SETTLEMENT_FAILURE_READ_MAX;
  if (readLimited) reservations.length = SETTLEMENT_FAILURE_READ_MAX;
  if (!reservations.length) return { rows: [], readLimited };
  const runs = await prisma.routingRun.findMany({
    where: { traceId: { in: [...new Set(reservations.map((r) => r.traceId))] } },
    select: {
      traceId: true,
      routingAttempts: {
        orderBy: { attemptIndex: "asc" },
        select: {
          outcome: true,
          failureLayer: true,
          errorClass: true,
          dispatchStartedAt: true,
          dispatchedAt: true,
        },
      },
    },
  });
  const attemptsByTrace = new Map<string, SettlementFailureRow["attempts"]>();
  for (const run of runs)
    attemptsByTrace.set(run.traceId, [
      ...(attemptsByTrace.get(run.traceId) ?? []),
      ...run.routingAttempts.map((a) => ({
        outcome: a.outcome,
        failureLayer: a.failureLayer,
        errorClass: a.errorClass,
        dispatched: a.dispatchStartedAt !== null || a.dispatchedAt !== null,
      })),
    ]);
  const rows = reservations.map((r) => ({
    traceId: r.traceId,
    source: r.source,
    modelId: r.modelId,
    status: r.status,
    outcome: r.outcome,
    lastError: r.lastError ?? r.externalApiRequest?.errorCode ?? null,
    hasProviderRequest: r.providerRequestId !== null,
    providerCosts: r.attemptUsage.length
      ? r.attemptUsage.map((a) => ({
          costMicroUsd:
            Number(a.costMicroUsd) +
            a.adjustments.reduce((sum, d) => sum + Number(d.costDeltaMicroUsd), 0),
          usageSource: a.usageSource,
          costSource: a.costSource,
          providerReported:
            PROVIDER_FIGURES.has(a.usageSource) || a.adjustments.length > 0,
        }))
      : [
          {
            costMicroUsd: Number(r.settledCostMicroUsd),
            usageSource: usageSourceOf(r.pricingSnapshot),
            costSource: "reservation_settlement",
            // Only a snapshot that names an estimate counts as one: a voice
            // session's snapshot names no usage source at all, and calling
            // its cost an estimate would claim what nobody recorded.
            providerReported: !ESTIMATE_SOURCES.has(usageSourceOf(r.pricingSnapshot) ?? ""),
          },
        ],
    reconciled: r.reconciledAt !== null,
    attempts: attemptsByTrace.get(r.traceId) ?? [],
  }));
  return { rows, readLimited };
}

/**
 * One Scout call over the previous Brisbane day's failed settlements. Its
 * suggestions are ordinary Scout suggestions, so the daily product agent claims
 * them. Shares the Scout's model, daily call cap and switch.
 */
export async function proposeSettlementFailureFixes(now = new Date()) {
  const { day, start, end } = previousBrisbaneDay(now);
  const { modelId } = await readScoutSettings();
  if (!modelId) return { judged: false, reason: "model_off" as const, day };
  const { rows, readLimited } = await readSettlementFailures({ start, end });
  const { submission, shown } = settlementFailureInput(
    day,
    groupSettlementFailures(rows),
    readLimited,
  );
  if (!shown.length)
    return { judged: false, reason: "nothing_to_triage" as const, day };
  const llm = await scoutLlmFor(modelId);
  if (!llm) return { judged: false, reason: "model_off" as const, day };
  const existing = await recentSuggestionTitles(SETTLEMENT_FAILURE_SUBJECT);
  const grant = await startScoutCall({
    modelId,
    subject: `${SETTLEMENT_FAILURE_SUBJECT}.${day}`,
    // One review per Brisbane day, whatever UTC day a repeat call lands on.
    onceForSubject: true,
  });
  if ("refused" in grant) return { judged: false, reason: grant.refused, day };
  const judgement = await llm.judge(submission, existing, SETTLEMENT_SYSTEM_PROMPT);
  if (!judgement.suggestions) {
    await settleScoutCall(grant.id, {
      ok: false,
      inputTokens: judgement.inputTokens,
      outputTokens: judgement.outputTokens,
      kept: null,
    });
    return { judged: false, reason: "model_failed" as const, day };
  }
  const ideas = verifiedSettlementIdeas(day, shown, judgement.suggestions, existing);
  const stored = await prisma.$transaction(async (tx) => {
    if (ideas.length)
      await tx.productResearchSuggestion.createMany({
        data: ideas.map((suggestion) => ({
          kind: "catalogue",
          subject: SETTLEMENT_FAILURE_SUBJECT,
          modelId,
          ...suggestion,
        })),
      });
    await tx.productResearchScoutLlmCall.update({
      where: { id: grant.id },
      data: {
        outcome: "ok",
        inputTokens: judgement.inputTokens,
        outputTokens: judgement.outputTokens,
        kept: ideas.length,
      },
    });
    return ideas.length;
  });
  return { judged: true, stored, groups: shown.length, readLimited, day };
}
