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
  groupSettlementFailures,
  previousBrisbaneDay,
  settlementFailureInput,
  verifiedSettlementIdeas,
  type SettlementFailureRow,
} from "./settlementFailureScoutCore";

const usageSourceOf = (snapshot: unknown) =>
  snapshot && typeof snapshot === "object" && "usageSource" in snapshot
    ? String((snapshot as { usageSource: unknown }).usageSource)
    : null;

/** The previous Brisbane day's failed settlements, read-only. */
export async function readSettlementFailures(
  window: { start: Date; end: Date },
): Promise<SettlementFailureRow[]> {
  const reservations = await prisma.chatCreditReservation.findMany({
    where: {
      createdAt: { gte: window.start, lt: window.end },
      OR: [{ outcome: null }, { outcome: { not: "cancelled" } }],
      AND: [
        {
          OR: [
            { status: "refunded" },
            { outcome: { in: ["failed", "empty"] } },
            { reconciledAt: { not: null } },
          ],
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: {
      traceId: true,
      source: true,
      modelId: true,
      status: true,
      outcome: true,
      lastError: true,
      providerRequestId: true,
      reservedCostMicroUsd: true,
      settledCostMicroUsd: true,
      pricingSnapshot: true,
      reconciledAt: true,
    },
  });
  if (!reservations.length) return [];
  const runs = await prisma.routingRun.findMany({
    where: { traceId: { in: [...new Set(reservations.map((r) => r.traceId))] } },
    select: {
      traceId: true,
      routingAttempts: {
        orderBy: { attemptIndex: "asc" },
        select: { outcome: true, failureLayer: true, errorClass: true },
      },
    },
  });
  const attemptsByTrace = new Map<string, SettlementFailureRow["attempts"]>();
  for (const run of runs)
    attemptsByTrace.set(run.traceId, [
      ...(attemptsByTrace.get(run.traceId) ?? []),
      ...run.routingAttempts,
    ]);
  return reservations.map((r) => ({
    traceId: r.traceId,
    source: r.source,
    modelId: r.modelId,
    status: r.status,
    outcome: r.outcome,
    lastError: r.lastError,
    hasProviderRequest: r.providerRequestId !== null,
    reservedCostMicroUsd: r.reservedCostMicroUsd,
    settledCostMicroUsd: r.settledCostMicroUsd,
    usageSource: usageSourceOf(r.pricingSnapshot),
    reconciled: r.reconciledAt !== null,
    attempts: attemptsByTrace.get(r.traceId) ?? [],
  }));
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
  const groups = groupSettlementFailures(
    await readSettlementFailures({ start, end }),
  );
  if (!groups.length)
    return { judged: false, reason: "nothing_to_triage" as const, day };
  const llm = await scoutLlmFor(modelId);
  if (!llm) return { judged: false, reason: "model_off" as const, day };
  const existing = await recentSuggestionTitles(SETTLEMENT_FAILURE_SUBJECT);
  const grant = await startScoutCall({
    modelId,
    subject: `${SETTLEMENT_FAILURE_SUBJECT}.${day}`,
    onceOnUtcDay: now.toISOString().slice(0, 10),
  });
  if ("refused" in grant) return { judged: false, reason: grant.refused, day };
  const judgement = await llm.judge(settlementFailureInput(day, groups), existing);
  if (!judgement.suggestions) {
    await settleScoutCall(grant.id, {
      ok: false,
      inputTokens: judgement.inputTokens,
      outputTokens: judgement.outputTokens,
      kept: null,
    });
    return { judged: false, reason: "model_failed" as const, day };
  }
  const ideas = verifiedSettlementIdeas(day, groups, judgement.suggestions, existing);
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
  return { judged: true, stored, groups: groups.length, day };
}
