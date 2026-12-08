import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { Session } from "next-auth";

import { assertRecentAdminAuthentication } from "@/lib/adminReauthentication";
import { prisma } from "@/lib/prisma";
import { loadCurrentAmuxContentKeys } from "./ideaKeyConfig.ts";
import { AmuxPortfolioError, amuxPortfolioOwnerId,
  writeAmuxPortfolioAssessmentInTx } from
  "./portfolioAssessmentService.ts";
import { amuxPortfolioScoreReadyInTx, writeAmuxPortfolioScoreInTx } from
  "./portfolioScoreService.ts";
import { amuxV4ScorePlanRowRequestId, isAmuxV4PlanRequestId } from "./portfolioPlanCore.ts";
import type { AmuxPortfolioAssessmentPayload } from "./portfolioScoreSchemas.ts";

export const AMUX_V4_SCORE_PLAN_MAX_ASSESSMENTS = 64;
export const AMUX_V4_SCORE_PLAN_MAX_TASKS = 32;
const ID = /^[A-Za-z0-9:_-]{8,128}$/;

export class AmuxV4ScorePlanError extends Error {
  constructor(readonly code: "outcome_unknown") {
    super(code);
    this.name = "AmuxV4ScorePlanError";
  }
}

export type AmuxV4ScorePlanAssessment = {
  subject: AmuxPortfolioAssessmentPayload["subject"];
  metrics: unknown;
  uncertainty: AmuxPortfolioAssessmentPayload["uncertainty"];
  evidenceRefs: string[];
  modelProposalDigest: string | null;
};

/**
 * Plan approval, score part (amux-intake.md v18 item 3): the assessments the
 * owner confirmed on the plan screen -- each subject once, so an Initiative
 * shared by several Tasks is assessed a single time -- and then the score of
 * every listed Task, all in ONE transaction. Each assessment and each score is
 * still its own row with its own owner audit entry, written by exactly the
 * writers the single portfolio route uses, and the score is still computed
 * deterministically from the latest assessments. A refusal of any one rolls
 * the whole plan back. The values written are the ones in this request, so
 * there is no separate preview digest to echo.
 *
 * `scoreIfReadyTaskIds` (owner decision 2026-12-08): Tasks the plan screen
 * could not list because a subject on their path was approved earlier. Each
 * is scored in the same transaction when every subject on its path already
 * has a current assessment, and is left for the score screen otherwise; it
 * never refuses the plan.
 */
export async function approveAmuxV4ScorePlan(session: Session, request: Request, input: {
  planRequestId: string; assessments: readonly AmuxV4ScorePlanAssessment[];
  taskIds: readonly string[]; scoreIfReadyTaskIds?: readonly string[];
}) {
  const prepared = await prepareAmuxV4ScorePlan(session, request, input);
  let callbackReturned = false;
  try {
    return await prisma.$transaction(async (tx) => {
      const written = await runAmuxV4ScorePlanInTx(tx, prepared);
      callbackReturned = true;
      return written;
    }, { isolationLevel: "Serializable", maxWait: 5_000, timeout: 60_000 });
  } catch (error) {
    // A refusal inside the callback rolled the whole plan back.
    if (!callbackReturned && error instanceof AmuxPortfolioError) throw error;
    throw new AmuxV4ScorePlanError("outcome_unknown");
  }
}

export type AmuxV4ScorePlanPrepared = Awaited<ReturnType<typeof prepareAmuxV4ScorePlan>>;

/** Everything the score part checks and reads before its transaction. With
 * allowEmpty, a plan with nothing to score yields an empty part. */
export async function prepareAmuxV4ScorePlan(session: Session, request: Request, input: {
  planRequestId: string; assessments: readonly AmuxV4ScorePlanAssessment[];
  taskIds: readonly string[]; scoreIfReadyTaskIds?: readonly string[];
}, options: { allowEmpty?: boolean } = {}) {
  amuxPortfolioOwnerId(session);
  await assertRecentAdminAuthentication(session);
  const empty = input.assessments.length + input.taskIds.length === 0;
  const subjects = input.assessments.map((entry) => entry.subject.id);
  const ifReady = input.scoreIfReadyTaskIds ?? [];
  const allTasks = [...input.taskIds, ...ifReady];
  if ((empty && !options.allowEmpty) ||
      input.assessments.length > AMUX_V4_SCORE_PLAN_MAX_ASSESSMENTS ||
      allTasks.length > AMUX_V4_SCORE_PLAN_MAX_TASKS ||
      new Set(subjects).size !== subjects.length ||
      new Set(allTasks).size !== allTasks.length ||
      !isAmuxV4PlanRequestId(input.planRequestId) ||
      [...subjects, ...allTasks].some((id) => !ID.test(id))) {
    throw new AmuxPortfolioError("invalid_input");
  }
  // "initial" for a subject never assessed, an owner override otherwise; the
  // writer refuses either if the fact changed before the transaction.
  const priors = await prisma.amuxPortfolioAssessment.findMany({
    where: { OR: [{ nodeId: { in: subjects } }, { cardId: { in: subjects } }] },
    select: { nodeId: true, cardId: true },
  });
  const assessed = new Set(priors.flatMap((row) => [row.nodeId, row.cardId]).filter(Boolean));
  const digestKey = loadCurrentAmuxContentKeys(process.env);
  // A second in the past, so the writer's "not in the future" check holds on either clock.
  const evidenceAsOf = new Date(Date.now() - 1_000).toISOString();
  return { session, request, input, assessed, digestKey, evidenceAsOf,
    actorUserId: amuxPortfolioOwnerId(session) };
}

/** The score part inside the caller's transaction: assessments, then scores. */
export async function runAmuxV4ScorePlanInTx(tx: Prisma.TransactionClient,
  prepared: AmuxV4ScorePlanPrepared) {
  const { session, request, input, assessed, digestKey, evidenceAsOf, actorUserId } = prepared;
  const assessments = [];
  for (const entry of input.assessments) {
    const written = await writeAmuxPortfolioAssessmentInTx(tx, {
      session, request, digestKey, confirmationDigest: null,
      payload: { id: randomUUID(),
        requestId: amuxV4ScorePlanRowRequestId(input.planRequestId, "assessment", entry.subject.id),
        subject: entry.subject,
        metrics: entry.metrics, uncertainty: entry.uncertainty,
        evidenceRefs: entry.evidenceRefs, evidenceAsOf,
        reasonCode: assessed.has(entry.subject.id) ? "operator_override" : "initial",
        modelProposalDigest: entry.modelProposalDigest },
    });
    assessments.push({ subject: entry.subject, assessmentId: written.assessmentId,
      assessmentVersion: written.assessmentVersion });
  }
  const scores = [];
  const ready = [];
  for (const taskId of input.scoreIfReadyTaskIds ?? []) {
    if (await amuxPortfolioScoreReadyInTx(tx, { actorUserId, taskId, digestKey })) ready.push(taskId);
  }
  for (const taskId of [...input.taskIds, ...ready]) {
    const written = await writeAmuxPortfolioScoreInTx(tx, {
      session, request, digestKey, confirmationDigest: null,
      payload: { id: randomUUID(),
        requestId: amuxV4ScorePlanRowRequestId(input.planRequestId, "score", taskId), taskId },
    });
    scores.push({ taskId, scoreId: written.scoreId, total: written.score.total });
  }
  return { assessments, scores };
}

/**
 * Exact read-back after an unknown outcome: the client derives nothing; it
 * sends the plan request id and the subjects it sent, and the rows found by
 * their derived request ids say whether the plan committed. The plan is all
 * or nothing, so every row is present or none is.
 */
export async function readAmuxV4ScorePlan(session: Session, input: {
  planRequestId: string; subjectIds: readonly string[]; taskIds: readonly string[];
}) {
  const actorUserId = amuxPortfolioOwnerId(session);
  if (!isAmuxV4PlanRequestId(input.planRequestId) ||
      input.subjectIds.length > AMUX_V4_SCORE_PLAN_MAX_ASSESSMENTS ||
      input.taskIds.length > AMUX_V4_SCORE_PLAN_MAX_TASKS ||
      [...input.subjectIds, ...input.taskIds].some((id) => !ID.test(id))) {
    throw new AmuxPortfolioError("invalid_input");
  }
  // One snapshot for both reads: a plan committing between them must not
  // look half there.
  const [assessments, scores] = await prisma.$transaction(async (tx) => [
    await tx.amuxPortfolioAssessment.findMany({
      where: { approvedByUserId: actorUserId, requestId: { in: input.subjectIds.map((id) =>
        amuxV4ScorePlanRowRequestId(input.planRequestId, "assessment", id)) } },
      select: { id: true, nodeId: true, cardId: true, assessmentVersion: true },
    }),
    await tx.amuxPortfolioScoreSnapshot.findMany({
      where: { approvedByUserId: actorUserId, requestId: { in: input.taskIds.map((id) =>
        amuxV4ScorePlanRowRequestId(input.planRequestId, "score", id)) } },
      select: { id: true, taskId: true, scoreTotal: true },
    }),
  ] as const, { isolationLevel: "RepeatableRead", maxWait: 2_000, timeout: 8_000 });
  const expected = input.subjectIds.length + input.taskIds.length;
  const found = assessments.length + scores.length;
  return { state: found === 0 ? "not_visible" as const : found === expected ?
    "committed" as const : "inconsistent" as const, retryWrite: false as const,
    assessments, scores };
}
