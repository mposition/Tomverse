import "server-only";

import { Prisma } from "@prisma/client";

import { takeAuditChainLock, writeSystemAuditLog } from "@/lib/adminAudit";
import { AMUX_SYSTEM_AUDIT_ACTOR } from "@/lib/amux/auditContract";
import { AMUX_DM_PENDING_SCAN, AMUX_DM_TICK_LIMIT } from "@/lib/amux/decisionMakerCore";
import { BoardImportError } from "@/lib/amux/boardImportCore";
import { readDecisionMakerSwitchesOrThrow } from "@/lib/amux/decisionMakerSwitchStore";
import { readAmuxCardTitle } from "./adminExecutionRead.ts";
import { AMUX_OWNER_QUEUE_DM_RESENDABLE_HANDOFF } from "./ownerQueueDmRequestCore.ts";
import { amuxDatabaseDiagnosticCode } from "./readFailureCore.ts";
import {
  AMUX_DM_OWNER_SETTLEMENT_DECISIONS, amuxDmOwnerSettlementCard, amuxDmOwnerSettlementId,
  amuxDmOwnerSettlementKind, amuxDmOwnerSettlementMoved, amuxDmOwnerSettlementRemakeRequestId,
  isAmuxDmOwnerSettlementId,
  type AmuxDmOwnerSettlementAnswer, type AmuxDmOwnerSettlementKind,
} from "./dmOwnerSettlementCore.ts";
import {
  readAmuxDmOwnerSettlementApprovalFacts, readAmuxDmOwnerSettlementPullEvidence,
  scanAmuxDmOwnerSettlementCandidates,
} from "./dmOwnerSettlementRead.ts";
import {
  AMUX_DM_OWNER_SETTLEMENT_RESOLVER, closeAmuxStoppedCardAsSystemWithin,
  completeAmuxStoppedCardAsSystemWithin, type AmuxStoppedCardLockedFacts,
} from "./legacyCardSystemService.ts";
import { amuxDmT2MergeEnabled, amuxDmT2MergePatchGate } from "./dmT2MergeCore.ts";
import { qaReleaseDmMergeScope } from "../qaReleaseMergeLaneExclusionCore.ts";
import { parseAmuxV22Conclusion } from "./v22ConclusionCore.ts";
import { openCompletionCriteria } from "./v22ResultReviewService.ts";
import { openAmuxV22TaskResultRow, v22TaskResultIdeaId } from "./v22TaskResultStore.ts";
import { AMUX_V52_REJECTED_REVIEWS_PRISMA_CALLS, openAmuxV52RejectedReviewEntries,
  readAmuxV52RejectedReviews, type AmuxV52ReviewHistoryRow } from "./v52ReviewFindingsStore.ts";

/**
 * The AMUX owner queue through the Decision Maker (owner decision 2026-11-13).
 * The relay's v22 question tick files each stopped v22 Task no other Decision
 * Maker path holds (dmOwnerSettlementRead.ts) as one settlement row per human
 * escalation, then as a typed-ask card in the shape of a v22 question, so the
 * bridge needs no change. The walk over confirmations and the DM approver
 * apply the answer here; the escalation stays open beside it, so a person who
 * answers first wins and the settlement is cancelled.
 *
 * An approval of a review pull request is recorded only -- the binding, its
 * verified head and diff digest -- for the merge lane's next stage; the Task
 * and its escalation stay as they are.
 */

const CARD_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Statements the sync makes for the rejected reviews' findings: every rejection of every pending Task. */
export const AMUX_DM_OWNER_SETTLEMENT_REVIEW_PRISMA_CALLS = AMUX_V52_REJECTED_REVIEWS_PRISMA_CALLS;
/** New settlements filed per tick, and cards handed to the relay per tick. */
export const AMUX_DM_OWNER_SETTLEMENT_SYNC_LIMIT = AMUX_DM_TICK_LIMIT;
/** Pending settlements read per tick, so a few that cannot be filed never hide the rest. */
export const AMUX_DM_OWNER_SETTLEMENT_PENDING_SCAN = AMUX_DM_PENDING_SCAN;
const SIBLINGS_READ = 8;
export const AMUX_DM_OWNER_SETTLEMENT_APPLIED_ACTION = "amux.dm_owner_settlement.applied";
export const AMUX_DM_OWNER_SETTLEMENT_HANDED_OFF_ACTION = "amux.dm_owner_settlement.handed_off";
export const AMUX_DM_OWNER_SETTLEMENT_REMAKE_CLAIMED_ACTION = "amux.dm_owner_settlement.remake_claimed";

type SealedTitle = { cardTitle: string; sourceSystem: string; sourceSnapshot: Prisma.JsonValue;
  v4TitleCiphertext: Uint8Array<ArrayBuffer> | null; v4TitleKeyId: string | null;
  v4TitleKeyVersion: number | null; v4TitleDigest: string | null; v4TitleDigestKeyId: string | null };

type PendingSettlement = SealedTitle & {
  settlementId: string; kind: AmuxDmOwnerSettlementKind; taskId: string; attemptId: string | null;
  bindingId: string | null; taskStatus: string; reason: string; taskLabel: string;
  role: string | null; grade: string | null;
  bodyCiphertext: Uint8Array | null; bodyKeyId: string | null; bodyKeyVersion: number | null;
  bodyDigest: string | null; bodyDigestKeyId: string | null;
  hasResult: boolean; resultIdeaId: string | null; keyId: string | null;
  keyVersion: number | null; digest: string | null; digestKeyId: string | null;
  sourceSha256: string | null; bodyPurgedAt: Date | null; rejections: number;
};

type SiblingRow = SealedTitle & { forTaskId: string; id: string; label: string; status: string;
  waitsOnThis: boolean; total: number };

/**
 * One tick's read, one transaction: settlements whose Task moved, or whose
 * escalation a person resolved (amuxDmOwnerSettlementMoved), are cancelled first; while the switch is on,
 * up to three new stopped Tasks are filed, and the open settlements with no
 * card yet are read with the rows their cards are opened from; the cards of
 * settlements no longer open that the relay has not closed come back to be
 * closed. While the switch is off, the settlements the owner asked for from
 * the owner queue are read and opened the same way. At most nine statements
 * past the boundary's own (the ninth reads the pending Tasks' rejected
 * reviews, every one, owner decision 2026-11-15).
 */
export async function readAmuxDmOwnerSettlementSyncRows(tx: Prisma.TransactionClient) {
  // Up to fifty open or claimed settlements a tick, at random so none is
  // missed for good, judged as every other step judges them.
  const live = await tx.$queryRaw<SettlementFacts[]>`${SETTLEMENT_FACTS}
    WHERE s."state" IN ('open', 'claimed') ORDER BY random() LIMIT ${CANCEL_SWEEP}`;
  const moved = live.flatMap((row) => {
    const reason = amuxDmOwnerSettlementMoved(row);
    return reason ? [{ id: row.settlementId, reason }] : [];
  });
  if (moved.length > 0) await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" s SET "state" = 'cancelled', "cancelReason" = x."reason",
      "updatedAt" = (clock_timestamp() AT TIME ZONE 'UTC')
    FROM jsonb_to_recordset(${JSON.stringify(moved)}::jsonb) AS x("id" text, "reason" text)
    WHERE s."id" = x."id" AND s."state" IN ('open', 'claimed')`;
  let pending: PendingSettlement[] = [];
  let siblings: SiblingRow[] = [];
  let pulls: Awaited<ReturnType<typeof readAmuxDmOwnerSettlementPullEvidence>> = [];
  let reviews: AmuxV52ReviewHistoryRow[] = [];
  const found = await scanAmuxDmOwnerSettlementCandidates(tx, AMUX_DM_OWNER_SETTLEMENT_SYNC_LIMIT);
  const filed = found.flatMap((row) => {
    const kind = amuxDmOwnerSettlementKind({ openBinding: row.bindingId ? "review_draft" : null,
      engineeringInFlight: false });
    return kind ? [{ id: amuxDmOwnerSettlementId(row.escalationId), taskId: row.taskId,
      escalationId: row.escalationId, attemptId: row.attemptId, kind,
      taskStatus: row.taskStatus, bindingId: row.bindingId }] : [];
  });
  if (filed.length > 0) await tx.$executeRaw`
    INSERT INTO "AmuxDmOwnerSettlement" ("id", "taskId", "escalationId", "attemptId", "kind",
      "taskStatus", "bindingId", "updatedAt")
    SELECT x."id", x."taskId", x."escalationId", x."attemptId", x."kind", x."taskStatus",
      x."bindingId", (clock_timestamp() AT TIME ZONE 'UTC')
    FROM jsonb_to_recordset(${JSON.stringify(filed)}::jsonb) AS x("id" text, "taskId" text,
      "escalationId" text, "attemptId" text, "kind" text, "taskStatus" text, "bindingId" text)
    ON CONFLICT DO NOTHING`;
  pending = await tx.$queryRaw<PendingSettlement[]>`
    SELECT s."id" AS "settlementId", s."kind", s."taskId", s."attemptId", s."bindingId",
      s."taskStatus", e."reason", coalesce(w."displayKey", w."id") AS "taskLabel",
      w."taskRole" AS "role", w."executionGrade" AS "grade",
      w."title" AS "cardTitle", w."sourceSystem", w."sourceSnapshot",
      w."v4TitleCiphertext", w."v4TitleKeyId", w."v4TitleKeyVersion", w."v4TitleDigest",
      w."v4TitleDigestKeyId",
      w."v4BodyCiphertext" AS "bodyCiphertext", w."v4BodyKeyId" AS "bodyKeyId",
      w."v4BodyKeyVersion" AS "bodyKeyVersion", w."v4BodyDigest" AS "bodyDigest",
      w."v4BodyDigestKeyId" AS "bodyDigestKeyId",
      r."attemptId" IS NOT NULL AS "hasResult", r."ideaId" AS "resultIdeaId",
      r."keyId", r."keyVersion", r."digest", r."digestKeyId", r."sourceSha256", r."bodyPurgedAt",
      (SELECT count(*)::int FROM "AmuxV52ReviewRecord" v
        WHERE v."taskId" = s."taskId" AND v."verdict" = 'reject') AS "rejections"
    FROM "AmuxDmOwnerSettlement" s
    JOIN "AmuxWorkItem" w ON w."id" = s."taskId"
    JOIN "AmuxHumanEscalation" e ON e."id" = s."escalationId"
    LEFT JOIN "AmuxV22TaskResult" r ON r."attemptId" = s."attemptId" AND r."taskId" = s."taskId"
    WHERE s."state" = 'open' AND s."localCardId" IS NULL AND s."handoffAt" IS NULL
    ORDER BY s."createdAt", s."id"
    LIMIT ${AMUX_DM_OWNER_SETTLEMENT_PENDING_SCAN}`;
  const taskIds = [...new Set(pending.map((row) => row.taskId))];
  if (taskIds.length > 0) siblings = await tx.$queryRaw<SiblingRow[]>`
    SELECT * FROM (
      SELECT p."id" AS "forTaskId", o."id", coalesce(o."displayKey", o."id") AS "label",
        o."status", o."title" AS "cardTitle", o."sourceSystem", o."sourceSnapshot",
        o."v4TitleCiphertext", o."v4TitleKeyId", o."v4TitleKeyVersion", o."v4TitleDigest",
        o."v4TitleDigestKeyId",
        EXISTS (SELECT 1 FROM "AmuxWorkDependency" d
          WHERE d."taskId" = o."id" AND d."dependencyId" = p."id") AS "waitsOnThis",
        count(*) OVER (PARTITION BY p."id")::int AS "total",
        row_number() OVER (PARTITION BY p."id" ORDER BY EXISTS (SELECT 1 FROM "AmuxWorkDependency" d
          WHERE d."taskId" = o."id" AND d."dependencyId" = p."id") DESC,
          o."displayKey" NULLS LAST, o."id") AS "position"
      FROM "AmuxWorkItem" p
      JOIN "AmuxWorkItem" o ON o."id" <> p."id" AND o."archivedAt" IS NULL AND o."cardType" = 'task'
        AND ((p."parentStoryCardId" IS NOT NULL AND o."parentStoryCardId" = p."parentStoryCardId") OR
          (p."parentStoryCardId" IS NULL AND p."parentFeatureNodeId" IS NOT NULL AND
            o."parentStoryCardId" IS NULL AND o."parentFeatureNodeId" = p."parentFeatureNodeId"))
      WHERE p."id" = ANY(${taskIds})
    ) x WHERE x."position" <= ${SIBLINGS_READ}
    ORDER BY x."forTaskId", x."position"`;
  const bindingIds = pending.flatMap((row) => row.bindingId ? [row.bindingId] : []);
  pulls = await readAmuxDmOwnerSettlementPullEvidence(tx, bindingIds);
  // Why the review server rejected each Task's runs: FINDINGS.md, after the run's report.
  reviews = await readAmuxV52RejectedReviews(tx, taskIds);
  const closing = await tx.$queryRaw<Array<{ questionId: string; cardId: string }>>`
    SELECT s."id" AS "questionId", s."localCardId" AS "cardId"
    FROM "AmuxDmOwnerSettlement" s
    WHERE (s."state" <> 'open' OR s."handoffAt" IS NOT NULL) AND s."localCardId" IS NOT NULL
      AND s."localCardClosedAt" IS NULL
    ORDER BY s."updatedAt", s."id"
    LIMIT ${AMUX_DM_OWNER_SETTLEMENT_SYNC_LIMIT}`;
  return { pending, siblings, pulls, reviews, closing };
}

const sealedTitle = (row: SealedTitle & { id: string }) => readAmuxCardTitle({ id: row.id,
  title: row.cardTitle, sourceSystem: row.sourceSystem, sourceSnapshot: row.sourceSnapshot,
  v4TitleCiphertext: row.v4TitleCiphertext, v4TitleKeyId: row.v4TitleKeyId,
  v4TitleKeyVersion: row.v4TitleKeyVersion, v4TitleDigest: row.v4TitleDigest,
  v4TitleDigestKeyId: row.v4TitleDigestKeyId }).catch(() => null);

/**
 * The cards the relay files, opened outside the DB transaction. A settlement
 * whose evidence cannot be read -- its completion criteria, or a run result
 * that exists but cannot be opened -- or does not fit a card whole, is not put
 * to the Decision Maker and comes back in `unfilable`, to be handed to the
 * person, so it never holds back the ones behind it.
 */
export async function openAmuxDmOwnerSettlementCards(rows: Awaited<ReturnType<
  typeof readAmuxDmOwnerSettlementSyncRows>>) {
  const cards = [];
  const unfilable: string[] = [];
  for (const row of rows.pending) {
    if (cards.length >= AMUX_DM_OWNER_SETTLEMENT_SYNC_LIMIT) break;
    let card: ReturnType<typeof amuxDmOwnerSettlementCard> = null;
    try {
      const ideaId = v22TaskResultIdeaId(row.sourceSnapshot);
      const criteria = ideaId ? await openCompletionCriteria({ ideaId, taskId: row.taskId,
        bodyCiphertext: row.bodyCiphertext, bodyKeyId: row.bodyKeyId,
        bodyKeyVersion: row.bodyKeyVersion, bodyDigest: row.bodyDigest,
        bodyDigestKeyId: row.bodyDigestKeyId }) : null;
      let findings: string | null = null;
      let readable = criteria !== null;
      if (readable && row.hasResult) {
        const text = row.attemptId && row.resultIdeaId && row.digest && row.digestKeyId &&
          row.sourceSha256 ? await openAmuxV22TaskResultRow(row.attemptId, { ideaId: row.resultIdeaId,
            keyId: row.keyId, keyVersion: row.keyVersion,
            digest: row.digest, digestKeyId: row.digestKeyId, bodyPurgedAt: row.bodyPurgedAt,
            sourceSha256: row.sourceSha256 }) : null;
        // A result that was kept and is gone or unreadable now is missing evidence.
        if (text === null) readable = false;
        else findings = parseAmuxV22Conclusion(text)?.findings ?? text;
      }
      if (readable && criteria) {
        // The rejected runs' findings, opened here outside the transaction. A
        // body that cannot be read leaves its run out and is counted instead.
        const reviews = await openAmuxV52RejectedReviewEntries(
          rows.reviews.filter((review) => review.taskId === row.taskId));
        const mine = rows.siblings.filter((sibling) => sibling.forTaskId === row.taskId);
        const titles = await Promise.all([sealedTitle({ ...row, id: row.taskId }),
          ...mine.map((sibling) => sealedTitle(sibling))]);
        const pull = row.bindingId ? rows.pulls.find((entry) => entry.bindingId === row.bindingId) : null;
        card = amuxDmOwnerSettlementCard({ settlementId: row.settlementId, kind: row.kind,
          taskLabel: row.taskLabel, title: titles[0] ?? null, role: row.role, grade: row.grade,
          taskStatus: row.taskStatus, reason: row.reason, criteria, findings,
          rejections: row.rejections,
          reviews,
          siblings: mine.map((sibling, index) => ({ label: sibling.label, title: titles[index + 1] ?? null,
            status: sibling.status, waitsOnThis: sibling.waitsOnThis })),
          siblingTotal: mine[0]?.total ?? 0,
          pull: row.kind === "t2_pr" ? pull ? { number: pull.prNumber, patch: pull.patchBody } : null : null });
      }
    } catch { card = null; }
    if (card) cards.push(card);
    else unfilable.push(row.settlementId);
  }
  return { cards, unfilable };
}

/** Hands settlements the relay could not file to the person, once each, with
 * one system audit: the open escalation already waits for them. */
export async function recordAmuxDmOwnerSettlementsUnfilable(tx: Prisma.TransactionClient,
  input: { settlementIds: string[]; now: Date }) {
  const ids = input.settlementIds.filter(isAmuxDmOwnerSettlementId);
  if (ids.length === 0) return { recorded: 0 };
  await takeAuditChainLock(tx);
  const at = input.now.toISOString();
  const changed = await tx.$queryRaw<Array<{ id: string }>>`
    UPDATE "AmuxDmOwnerSettlement" SET "handoffReason" = 'evidence_unavailable',
      "handoffAt" = (${at}::timestamptz AT TIME ZONE 'UTC'),
      "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = ANY(${ids}) AND "state" = 'open' AND "handoffAt" IS NULL
    RETURNING "id"`;
  const handed = changed.map((row) => row.id).sort();
  if (handed.length > 0)
    await writeSystemAuditLog({ tx, systemActor: AMUX_SYSTEM_AUDIT_ACTOR,
      action: AMUX_DM_OWNER_SETTLEMENT_HANDED_OFF_ACTION, targetType: "AmuxDmOwnerSettlement",
      targetId: handed[0]!,
      summary: "Left stopped v22 Tasks to a person: their evidence could not be read or did not fit a card whole.",
      metadata: { settlementIds: handed, reason: "evidence_unavailable" } });
  return { recorded: handed.length };
}

/** Names the local card of a settlement, once. Null when no such settlement exists. */
export async function recordAmuxDmOwnerSettlementLocalCard(tx: Prisma.TransactionClient,
  input: { questionId: string; cardId: string }) {
  if (!isAmuxDmOwnerSettlementId(input.questionId) || !CARD_ID.test(input.cardId)) return null;
  const changed = await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "localCardId" = ${input.cardId},
      "updatedAt" = (clock_timestamp() AT TIME ZONE 'UTC')
    WHERE "id" = ${input.questionId} AND "localCardId" IS NULL`;
  if (changed === 1) return { recorded: true as const };
  const rows = await tx.$queryRaw<Array<{ localCardId: string | null }>>`
    SELECT "localCardId" FROM "AmuxDmOwnerSettlement" WHERE "id" = ${input.questionId}`;
  if (rows.length === 0) return null;
  if (rows[0]!.localCardId !== input.cardId) throw new BoardImportError("card_conflict", 409);
  return { recorded: true as const };
}

/** Records that the relay closed a settlement's local card, once. Null when no such settlement exists. */
export async function recordAmuxDmOwnerSettlementLocalCardClosed(tx: Prisma.TransactionClient,
  input: { questionId: string; cardId: string; now: Date }) {
  if (!isAmuxDmOwnerSettlementId(input.questionId) || !CARD_ID.test(input.cardId)) return null;
  const at = input.now.toISOString();
  const changed = await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "localCardClosedAt" = (${at}::timestamptz AT TIME ZONE 'UTC'),
      "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = ${input.questionId} AND "localCardId" = ${input.cardId}
      AND ("state" <> 'open' OR "handoffAt" IS NOT NULL) AND "localCardClosedAt" IS NULL`;
  if (changed === 1) return { recorded: true as const };
  const rows = await tx.$queryRaw<Array<{ localCardId: string | null; closed: boolean }>>`
    SELECT "localCardId", "localCardClosedAt" IS NOT NULL AS "closed"
    FROM "AmuxDmOwnerSettlement" WHERE "id" = ${input.questionId}`;
  if (rows.length === 0) return null;
  if (rows[0]!.localCardId !== input.cardId || !rows[0]!.closed)
    throw new BoardImportError("not_closable", 409);
  return { recorded: true as const };
}

/** The open settlement of a local card, for the walk and the approver; one
 * handed to the person is not the Decision Maker's any more. One statement. */
export async function readOpenAmuxDmOwnerSettlementOfCard(tx: Prisma.TransactionClient,
  cardId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; kind: AmuxDmOwnerSettlementKind }>>`
    SELECT "id", "kind" FROM "AmuxDmOwnerSettlement"
    WHERE "localCardId" = ${cardId} AND "state" = 'open' AND "handoffAt" IS NULL LIMIT 1`;
  return rows[0] ?? null;
}

type SettlementFacts = AmuxStoppedCardLockedFacts & {
  settlementId: string; state: string; handedOff: boolean; kind: AmuxDmOwnerSettlementKind;
  taskId: string; escalationId: string; attemptId: string | null; bindingId: string | null;
  taskStatus: string; escalationOpen: boolean;
  answerSource: string | null; requestId: string | null; remakeRequestId: string | null;
  remakeIdeaId: string | null;
  lastAttempt: { id: string; attemptNumber: number; endedAt: string | null; outcome: string | null;
    reason: string | null } | null;
  /** The card's review attempt, which a review pull request's settlement is judged against. */
  reviewAttempt: { id: string } | null;
};
type LockedSettlement = SettlementFacts;

const CANCEL_SWEEP = 50;

/** The facts a settlement is judged on, one row per settlement: what
 * amuxDmOwnerSettlementMoved reads, and what the owner's close judges. */
const SETTLEMENT_FACTS = Prisma.sql`
    SELECT s."id" AS "settlementId", s."state", s."handoffAt" IS NOT NULL AS "handedOff", s."kind",
      s."taskId", s."escalationId", s."attemptId", s."bindingId", s."taskStatus",
      s."answerSource", s."requestId", s."remakeRequestId", s."remakeIdeaId",
      w."id", w."displayKey", w."sourceSystem", w."cardType", w."status", w."revision", w."archivedAt",
      w."v22ReceiptId"::text AS "v22ReceiptId", w."taskRole", w."executionGrade",
      EXISTS (SELECT 1 FROM "AmuxWorkDelivery" d WHERE d."taskId" = w."id"
        AND d."status" IN ('queued', 'leased')) AS "activeDelivery",
      EXISTS (SELECT 1 FROM "AmuxExecutionAttempt" a WHERE a."taskId" = w."id"
        AND a."endedAt" IS NULL) AS "liveAttempt",
      EXISTS (SELECT 1 FROM "AmuxHumanEscalation" e WHERE e."taskId" = w."id"
        AND e."status" IN ('open', 'acknowledged')) AS "openEscalation",
      EXISTS (SELECT 1 FROM "AmuxHumanEscalation" e WHERE e."id" = s."escalationId"
        AND e."status" IN ('open', 'acknowledged')) AS "escalationOpen",
      (SELECT json_build_object('id', a."id", 'attemptNumber', a."attemptNumber",
          'endedAt', a."endedAt", 'outcome', a."outcome", 'reason', a."reason")
        FROM "AmuxExecutionAttempt" a WHERE a."taskId" = w."id"
        ORDER BY a."taskRevision" DESC, a."startedAt" DESC, a."id" DESC LIMIT 1) AS "lastAttempt",
      (SELECT json_build_object('id', a."id") FROM "AmuxExecutionAttempt" a WHERE a."taskId" = w."id"
          AND a."outcome" = 'succeeded' AND a."toStatus" = 'review'
        ORDER BY a."attemptNumber" DESC NULLS LAST, a."startedAt" DESC, a."id" DESC LIMIT 1) AS "reviewAttempt"
    FROM "AmuxDmOwnerSettlement" s
    JOIN "AmuxWorkItem" w ON w."id" = s."taskId"`;

/** The settlement and its card, locked without waiting (a worker's writers
 * lock the card and then the chain), with the facts a settlement is judged on. */
async function lockSettlement(tx: Prisma.TransactionClient, settlementId: string) {
  const rows = await tx.$queryRaw<LockedSettlement[]>`${SETTLEMENT_FACTS}
    WHERE s."id" = ${settlementId}
    FOR UPDATE OF s, w NOWAIT`;
  return rows[0] ?? null;
}

export type AmuxDmOwnerSettlementOutcome =
  | "handed_off" | "cancelled" | "todo" | "done" | "closed" | "remade" | "approved" | "remake_claimed";

export type AmuxDmOwnerSettlementApplied = {
  applied: boolean; outcome: AmuxDmOwnerSettlementOutcome | null;
  /** A claimed remake: the idea request id it is filed under, before its cards close. */
  remakeRequestId?: string;
};

/** The writes every applier shares, over one locked settlement. */
function settlementWrites(tx: Prisma.TransactionClient, row: LockedSettlement, input: {
  decision: string; source: string; requestId: string; now: Date; reason?: string }) {
  const at = input.now.toISOString();
  return {
    cancel: async (reason: string, remakeIdeaId: string | null = null) => {
      await tx.$executeRaw`
        UPDATE "AmuxDmOwnerSettlement" SET "state" = 'cancelled', "cancelReason" = ${reason},
          "remakeIdeaId" = coalesce(${remakeIdeaId}::text, "remakeIdeaId"),
          "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
        WHERE "id" = ${row.settlementId} AND "state" IN ('open', 'claimed')`;
      return { applied: true, outcome: "cancelled" as const };
    },
    handOff: async (reason: string, extra: Record<string, unknown> = {}) => {
      const handed = await tx.$executeRaw`
        UPDATE "AmuxDmOwnerSettlement" SET "handoffReason" = ${reason},
          "handoffAt" = (${at}::timestamptz AT TIME ZONE 'UTC'),
          "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
        WHERE "id" = ${row.settlementId} AND "state" IN ('open', 'claimed') AND "handoffAt" IS NULL`;
      if (handed === 1)
        await writeSystemAuditLog({ tx, systemActor: AMUX_SYSTEM_AUDIT_ACTOR,
          action: AMUX_DM_OWNER_SETTLEMENT_HANDED_OFF_ACTION, targetType: "AmuxDmOwnerSettlement",
          targetId: row.settlementId,
          summary: "Left a stopped v22 Task to a person: the Decision Maker's answer could not be applied.",
          metadata: { taskId: row.taskId, requestId: input.requestId, reason,
            decision: input.decision, source: input.source, ...extra } });
      return { applied: false, outcome: "handed_off" as const };
    },
    audit: (summary: string, metadata: Record<string, unknown> = {}) => ({
      action: AMUX_DM_OWNER_SETTLEMENT_APPLIED_ACTION, summary,
      metadata: { settlementId: row.settlementId, kind: row.kind, decision: input.decision,
        source: input.source, requestId: input.requestId, escalationId: row.escalationId,
        ...(input.reason ? { reason: input.reason } : {}), ...metadata } }),
    // The reason rides in the resolution: the card shows it, and the Task's
    // next run and the Tasks after it read it (readAmuxV22OwnerNotes).
    resolution: `Decision Maker settlement (${input.source}): ${input.decision}` +
      (input.reason ? `. Reason: ${input.reason}` : ""),
  };
}

/** The audit chain lock, the kill switch read under it, then the settlement
 * and its card. Null under the kill switch or when it cannot be read. */
async function lockUnderKillSwitch(tx: Prisma.TransactionClient, settlementId: string) {
  await takeAuditChainLock(tx);
  let killSwitch: boolean | null;
  try { killSwitch = (await readDecisionMakerSwitchesOrThrow(tx)).killSwitch; }
  catch { killSwitch = null; }
  if (killSwitch !== false) return null;
  return { row: await lockSettlement(tx, settlementId) };
}

/**
 * Applies a Decision Maker answer to a settlement: the audit chain lock, the
 * kill switch under it, then the settlement and its card locked together. A
 * Task that moved (its status, a new run, an archive, something running) or an
 * escalation a person resolved cancels the settlement instead. retry returns
 * the Task to todo (an ordinary card has no attempt bound since 2026-11-18);
 * complete and close are the owner's settlement done by the system
 * (legacyCardSystemService.ts); approve records the pull request's verified
 * head and diff digest and changes nothing else.
 *
 * A remake is only claimed here: the settlement becomes `claimed`, with the
 * idea request id its idea will be filed under, in the transaction that holds
 * the request -- the approver's claim of it, or after the operator's judgment
 * -- so no idea is ever filed for an answer a person decided first, or under
 * the kill switch. The caller files the idea and then closes the cards
 * (dmOwnerSettlementRemake.ts). Every write past the judgment is audited once
 * through the chain writer. At most ten statements: lock, switches, the locked
 * rows, the approval read or the card and escalation writes, the settlement,
 * canonical audit 4.
 */
export async function applyAmuxDmOwnerSettlementDecision(tx: Prisma.TransactionClient, input: {
  settlementId: string; answer: AmuxDmOwnerSettlementAnswer; source: "dm" | "dm_confirmed";
  requestId: string; now: Date;
  /** The environment the develop merge switch is read from; the process's by default. */
  env?: Readonly<Record<string, string | undefined>>;
}): Promise<AmuxDmOwnerSettlementApplied> {
  const locked = await lockUnderKillSwitch(tx, input.settlementId);
  if (!locked) return { applied: false, outcome: null };
  const { row } = locked;
  if (!row || row.state !== "open") return { applied: false, outcome: null };
  // Handed to the person: no later Decision Maker answer decides it.
  if (row.handedOff) return { applied: false, outcome: "handed_off" };
  const { decision } = input.answer;
  const { cancel, handOff, audit, resolution } = settlementWrites(tx, row, { decision,
    source: input.source, requestId: input.requestId, now: input.now,
    reason: "reason" in input.answer ? input.answer.reason : undefined });
  const moved = amuxDmOwnerSettlementMoved(row);
  if (moved) return cancel(moved);
  if (!(AMUX_DM_OWNER_SETTLEMENT_DECISIONS[row.kind] as readonly string[]).includes(decision))
    return handOff("answer_unreadable");
  const at = input.now.toISOString();
  const record = (extra: { approvedHeadSha?: string; approvedDiffDigest?: string } = {}) => tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "state" = 'applied', "decision" = ${decision},
      "answerSource" = ${input.source}, "requestId" = ${input.requestId},
      "approvedHeadSha" = ${extra.approvedHeadSha ?? null},
      "approvedDiffDigest" = ${extra.approvedDiffDigest ?? null},
      "decidedAt" = (${at}::timestamptz AT TIME ZONE 'UTC'),
      "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = ${row.settlementId} AND "state" = 'open' AND "handoffAt" IS NULL`;

  if (input.answer.decision === "remake") {
    const remakeRequestId = amuxDmOwnerSettlementRemakeRequestId(row.settlementId, input.answer.ideaText);
    await tx.$executeRaw`
      UPDATE "AmuxDmOwnerSettlement" SET "state" = 'claimed', "decision" = 'remake',
        "answerSource" = ${input.source}, "requestId" = ${input.requestId},
        "remakeRequestId" = ${remakeRequestId},
        "decidedAt" = (${at}::timestamptz AT TIME ZONE 'UTC'),
        "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
      WHERE "id" = ${row.settlementId} AND "state" = 'open' AND "handoffAt" IS NULL`;
    const entry = audit("Claimed a Decision Maker remake of a stopped v22 Task: its idea is filed next, then its cards close.",
      { remakeRequestId, taskStatus: row.status, revision: row.revision });
    await writeSystemAuditLog({ tx, systemActor: AMUX_SYSTEM_AUDIT_ACTOR,
      action: AMUX_DM_OWNER_SETTLEMENT_REMAKE_CLAIMED_ACTION, targetType: "AmuxWorkItem",
      targetId: row.taskId, summary: entry.summary, metadata: entry.metadata });
    return { applied: true, outcome: "remake_claimed", remakeRequestId };
  }

  if (decision === "approve") {
    const facts = row.bindingId && row.attemptId ?
      await readAmuxDmOwnerSettlementApprovalFacts(tx, { bindingId: row.bindingId, attemptId: row.attemptId }) :
      null;
    // The pull request it was asked about is no longer the open one of this run.
    if (!facts) return cancel("binding_moved");
    // Behind the develop merge switch (owner decisions 2026-11-13, 2026-11-15):
    // an approval of a change its merge scope leaves to a person -- a path, or
    // in the block list scope a line -- or whose paths cannot be read is not
    // recorded; the person merges it.
    const env = input.env ?? process.env;
    if (amuxDmT2MergeEnabled(env)) {
      const gate = amuxDmT2MergePatchGate(facts.patchBody, qaReleaseDmMergeScope(env));
      if (!gate.pass) return handOff(gate.reason, { bindingId: row.bindingId, paths: gate.paths });
    }
    await record({ approvedHeadSha: facts.verifiedHeadSha, approvedDiffDigest: facts.diffDigest });
    const entry = audit("Recorded a Decision Maker approval of a v22 Task's review pull request for the merge lane; nothing else changed.",
      { bindingId: row.bindingId, approvedHeadSha: facts.verifiedHeadSha,
        approvedDiffDigest: facts.diffDigest, taskStatus: row.status, revision: row.revision });
    await writeSystemAuditLog({ tx, systemActor: AMUX_SYSTEM_AUDIT_ACTOR, action: entry.action,
      targetType: "AmuxWorkItem", targetId: row.taskId, summary: entry.summary, metadata: entry.metadata });
    return { applied: true, outcome: "approved" };
  }

  if (decision === "retry") {
    // No count of attempts or repeat of a failure stops a card (owner
    // direction 2026-11-18, executionBudgetCore.ts); the claim only waits
    // longer between tries. A paid retry keeps its own bound at its start.
    const changed = await tx.amuxWorkItem.updateMany({
      where: { id: row.taskId, revision: row.revision, status: row.status, archivedAt: null },
      data: { status: "todo", owner: null, claimedAt: null, reviewPrNumber: null,
        revision: { increment: 1 } } });
    if (changed.count !== 1) return cancel("task_moved");
    const resolved = await tx.amuxHumanEscalation.updateMany({ where: { taskId: row.taskId,
      status: { in: ["open", "acknowledged"] } }, data: { status: "resolved",
      resolutionOutcome: "retry", resolution, resolvedById: AMUX_DM_OWNER_SETTLEMENT_RESOLVER,
      resolvedByEmail: null, resolvedAt: input.now } });
    await record();
    const entry = audit("Applied a Decision Maker settlement to a stopped v22 Task: it runs again.",
      { displayKey: row.displayKey, fromStatus: row.status, previousRevision: row.revision,
        toStatus: "todo", escalationsResolved: resolved.count });
    await writeSystemAuditLog({ tx, systemActor: AMUX_SYSTEM_AUDIT_ACTOR, action: entry.action,
      targetType: "AmuxWorkItem", targetId: row.taskId, summary: entry.summary, metadata: entry.metadata });
    return { applied: true, outcome: "todo" };
  }

  if (decision === "complete") {
    const done = await completeAmuxStoppedCardAsSystemWithin(tx, { card: row, now: input.now, resolution,
      audit: audit("Applied a Decision Maker settlement to a stopped v22 Task: it is done.") });
    if (done.outcome !== "completed") return handOff("complete_refused");
    await record();
    return { applied: true, outcome: "done" };
  }

  const closed = await closeAmuxStoppedCardAsSystemWithin(tx, { card: row, now: input.now, resolution,
    waitingToo: false,
    audit: audit("Applied a Decision Maker settlement to a stopped v22 Task: its card was closed.") });
  if (closed.outcome !== "closed") return handOff("close_refused");
  await record();
  return { applied: true, outcome: "closed" };
}

/** A settlement a person decides once the Decision Maker's path handed it to them. */
export const AMUX_DM_OWNER_SETTLEMENT_PERSON_DECIDED = "person_decided";

export type AmuxHandedOffSettlementRetry =
  | { retried: true; fromStatus: string; previousRevision: number; escalationsResolved: number }
  | { retried: false; reason: "not_handed_off" | "resendable" | "task_moved" | "escalation_resolved" };

/**
 * A person runs again the Task of a settlement the Decision Maker's path handed
 * to them (owner decision 2026-12-05, AMUX-PUBLIC-006). A handed-off settlement
 * takes no later Decision Maker answer, and a review Task with a pull request
 * has no other retry: the review decision offers one only without a pull
 * request. The Task write is the Decision Maker retry's above; the settlement
 * ends `cancelled` (`person_decided`), since `applied` records a Decision
 * Maker answer only. The caller holds the audit chain lock and writes the
 * person's own audit entry. A row whose evidence could not be read and that
 * has no card is sent to the Decision Maker again instead (the resend), never
 * run here. Five statements: the lock, the handoff's reason, the Task, the
 * escalations, the settlement.
 */
export async function retryAmuxHandedOffDmOwnerSettlementWithin(tx: Prisma.TransactionClient, input: {
  settlementId: string; taskId: string; actorId: string; actorEmail: string | null; now: Date;
}): Promise<AmuxHandedOffSettlementRetry> {
  const row = await lockSettlement(tx, input.settlementId);
  if (!row || row.taskId !== input.taskId || row.state !== "open" || !row.handedOff)
    return { retried: false, reason: "not_handed_off" };
  const [handoff] = await tx.$queryRaw<Array<{ resendable: boolean }>>`
    SELECT ("localCardId" IS NULL AND "handoffReason" = ${AMUX_OWNER_QUEUE_DM_RESENDABLE_HANDOFF}) AS "resendable"
    FROM "AmuxDmOwnerSettlement" WHERE "id" = ${row.settlementId}`;
  if (handoff?.resendable !== false) return { retried: false, reason: "resendable" };
  const moved = amuxDmOwnerSettlementMoved(row);
  if (moved) return { retried: false, reason: moved };
  const changed = await tx.amuxWorkItem.updateMany({
    where: { id: row.taskId, revision: row.revision, status: row.status, archivedAt: null },
    data: { status: "todo", owner: null, claimedAt: null, reviewPrNumber: null,
      revision: { increment: 1 } } });
  if (changed.count !== 1) return { retried: false, reason: "task_moved" };
  const resolved = await tx.amuxHumanEscalation.updateMany({ where: { taskId: row.taskId,
    status: { in: ["open", "acknowledged"] } }, data: { status: "resolved",
    resolutionOutcome: "retry",
    resolution: "Owner queue: run again after the Decision Maker settlement was handed to a person",
    resolvedById: input.actorId, resolvedByEmail: input.actorEmail, resolvedAt: input.now } });
  const at = input.now.toISOString();
  await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "state" = 'cancelled',
      "cancelReason" = ${AMUX_DM_OWNER_SETTLEMENT_PERSON_DECIDED},
      "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = ${row.settlementId} AND "state" = 'open'`;
  return { retried: true, fromStatus: row.status, previousRevision: row.revision,
    escalationsResolved: resolved.count };
}

/**
 * The last step of a claimed remake, once its idea is filed (and named on the
 * claim by the intake's own commit): under the audit
 * chain lock and the kill switch, the claimed settlement and its card locked,
 * the card and the unstarted cards waiting on it closed in one write, and the
 * settlement applied with the idea's id. A Task that moved since the claim
 * cancels the settlement and keeps the idea's id. Under the kill switch
 * nothing changes and the claim waits for resumeAmuxDmOwnerSettlementRemake.
 * At most ten statements, as an answer's.
 */
export async function applyAmuxDmOwnerSettlementRemake(tx: Prisma.TransactionClient, input: {
  settlementId: string; ideaId: string; now: Date;
}): Promise<AmuxDmOwnerSettlementApplied> {
  const locked = await lockUnderKillSwitch(tx, input.settlementId);
  if (!locked) return { applied: false, outcome: null };
  const { row } = locked;
  if (!row || row.state !== "claimed") return { applied: false, outcome: null };
  if (row.handedOff) return { applied: false, outcome: "handed_off" };
  const writes = settlementWrites(tx, row, { decision: "remake", source: row.answerSource ?? "dm",
    requestId: row.requestId ?? "", now: input.now });
  const moved = amuxDmOwnerSettlementMoved(row);
  if (moved) return writes.cancel(moved, input.ideaId);
  const closed = await closeAmuxStoppedCardAsSystemWithin(tx, { card: row, now: input.now,
    resolution: `${writes.resolution}; remade as AMUX idea ${input.ideaId}`, waitingToo: true,
    audit: writes.audit("Applied a Decision Maker settlement to a stopped v22 Task: it and the unstarted cards waiting on it were closed for one new idea.",
      { remakeIdeaId: input.ideaId, remakeRequestId: row.remakeRequestId }) });
  if (closed.outcome !== "closed") return writes.handOff("remake_refused");
  const at = input.now.toISOString();
  await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "state" = 'applied', "remakeIdeaId" = ${input.ideaId},
      "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = ${row.settlementId} AND "state" = 'claimed' AND "handoffAt" IS NULL`;
  return { applied: true, outcome: "remade" };
}

/**
 * The guard of a remake's idea, run inside the idea intake's own commit
 * transaction before the idea or its analysis reservation is written
 * (ideaSessionSubmissionService.ts, AmuxIdeaSessionSubmissionGuard). The
 * audit chain lock first: a person's settlement of the card, a review
 * decision, an escalation's resolution and a kill switch change all write the
 * chain, so they are ordered against this commit. Then the kill switch under
 * it, then the settlement and its card locked without waiting (a writer that
 * holds the card -- a retry, a review decision -- makes this refuse as busy),
 * the claim still this settlement's under the same idea request id, and the
 * Task judged by the one rule (amuxDmOwnerSettlementMoved). `true` lets the
 * idea be written; anything else is the reason nothing was.
 */
export async function guardAmuxDmOwnerSettlementRemakeIntake(tx: Prisma.TransactionClient, input: {
  settlementId: string; remakeRequestId: string;
}): Promise<true | string> {
  await takeAuditChainLock(tx);
  let killSwitch: boolean | null;
  try { killSwitch = (await readDecisionMakerSwitchesOrThrow(tx)).killSwitch; }
  catch { killSwitch = null; }
  if (killSwitch !== false) return "kill_switch";
  let row: LockedSettlement | null;
  try { row = await lockSettlement(tx, input.settlementId); }
  catch (error) {
    if (amuxDatabaseDiagnosticCode(error) === "55P03") return "busy";
    throw error;
  }
  if (!row || row.state !== "claimed" || row.handedOff || row.remakeIdeaId !== null ||
      row.remakeRequestId !== input.remakeRequestId) return "not_claimed";
  return amuxDmOwnerSettlementMoved(row) ?? true;
}

/** In the same transaction, once the idea and its reservation are written:
 * the claim names its idea, so no idea exists that its settlement does not
 * name. A claim that changed rolls the idea back with it. */
export async function recordAmuxDmOwnerSettlementRemakeIdea(tx: Prisma.TransactionClient, input: {
  settlementId: string; ideaId: string;
}) {
  const changed = await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "remakeIdeaId" = ${input.ideaId},
      "updatedAt" = (clock_timestamp() AT TIME ZONE 'UTC')
    WHERE "id" = ${input.settlementId} AND "state" = 'claimed' AND "handoffAt" IS NULL
      AND "remakeIdeaId" IS NULL`;
  if (changed !== 1) throw new Error("amux_dm_owner_settlement_claim_changed");
}

/**
 * Cancels a claimed remake whose Task moved, or whose escalation a person
 * resolved, before its idea was filed: the settlement and its card locked
 * and judged again by the same rule. Two statements.
 */
export async function cancelMovedAmuxDmOwnerSettlementClaim(tx: Prisma.TransactionClient, input: {
  settlementId: string; now: Date;
}): Promise<AmuxDmOwnerSettlementApplied> {
  const row = await lockSettlement(tx, input.settlementId);
  if (!row || row.state !== "claimed" || row.handedOff) return { applied: false, outcome: null };
  const moved = amuxDmOwnerSettlementMoved(row);
  if (!moved) return { applied: false, outcome: null };
  return settlementWrites(tx, row, { decision: "remake", source: row.answerSource ?? "dm",
    requestId: row.requestId ?? "", now: input.now }).cancel(moved);
}

/** One remake claimed more than two minutes ago that never finished (a lost
 * answer, a held close), for the tick to finish or hand over. One statement. */
export async function readStaleAmuxDmOwnerSettlementRemake(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<Array<{ settlementId: string; remakeRequestId: string; requestId: string;
    remakeIdeaId: string | null }>>`
    SELECT "id" AS "settlementId", "remakeRequestId", "requestId", "remakeIdeaId" FROM "AmuxDmOwnerSettlement"
    WHERE "state" = 'claimed' AND "handoffAt" IS NULL
      AND "decidedAt" < (clock_timestamp() AT TIME ZONE 'UTC') - INTERVAL '2 minutes'
    ORDER BY "decidedAt", "id" LIMIT 1`;
  return rows[0] ?? null;
}

/** An answer that is none of the settlement's words, or a claimed remake whose
 * idea could not be filed, changes nothing more; the settlement stays with the
 * person's escalation, and this says why, once. */
export async function recordAmuxDmOwnerSettlementHandoff(tx: Prisma.TransactionClient,
  input: { settlementId: string; requestId: string; reason: string; now: Date }) {
  await takeAuditChainLock(tx);
  const at = input.now.toISOString();
  const changed = await tx.$executeRaw`
    UPDATE "AmuxDmOwnerSettlement" SET "handoffReason" = ${input.reason},
      "handoffAt" = (${at}::timestamptz AT TIME ZONE 'UTC'),
      "updatedAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = ${input.settlementId} AND "state" IN ('open', 'claimed') AND "handoffAt" IS NULL`;
  if (changed !== 1) return { recorded: false as const };
  await writeSystemAuditLog({ tx, systemActor: AMUX_SYSTEM_AUDIT_ACTOR,
    action: AMUX_DM_OWNER_SETTLEMENT_HANDED_OFF_ACTION, targetType: "AmuxDmOwnerSettlement",
    targetId: input.settlementId,
    summary: "Left a stopped v22 Task to a person: the Decision Maker's answer did not decide it.",
    metadata: { requestId: input.requestId, reason: input.reason } });
  return { recorded: true as const };
}
