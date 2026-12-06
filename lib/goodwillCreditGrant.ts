import "server-only";

import { Prisma } from "@prisma/client";
import type { Session } from "next-auth";
import { approvalPayloadHash } from "@/lib/adminApprovalCore";
import { takeAuditChainLock, writeAdminAuditLog } from "@/lib/adminAudit";
import type { AdminApprovalContext } from "@/lib/adminSoleApproverExecution";
import { lockCreditAccount } from "@/lib/creditDebt";
import { CREDIT_PACKS } from "@/lib/creditPacks";
import { GOODWILL_CREDITS_GRANTED_TEMPLATE } from "@/lib/emailTemplateDefinitions";
import {
  GOODWILL_LEDGER_TYPE,
  GOODWILL_LOT_SOURCE,
  goodwillExpiresAt,
  goodwillFundedCostMicroUsd,
  type GoodwillReasonCode,
} from "@/lib/goodwillCreditGrantCore";
import { prisma } from "@/lib/prisma";
import { enqueueRefused, enqueueStandardEmail } from "@/lib/standardEmailLane";

/** The email event names the ledger entry it announces. */
const GOODWILL_EMAIL_REFERENCE_TYPE = "CreditLedgerEntry";

export type GoodwillGrantInput = {
  userId: string;
  credits: number;
  reasonCode: GoodwillReasonCode;
  /** The administrator's own note. Internal: audit and Admin Console only. */
  reason: string;
  incidentKey: string | null;
  idempotencyKey: string;
  acknowledgeDuplicateOf: string | null;
};

export type GoodwillGrantSummary = {
  id: string;
  credits: number;
  reasonCode: string;
  reason: string;
  incidentKey: string | null;
  grantedByEmail: string | null;
  expiresAt: string;
  createdAt: string;
};

export type GoodwillGrantResult = {
  replayed: boolean;
  grant: GoodwillGrantSummary;
  /** Whether the user's notice is in the outbox. False only for an account with no address. */
  emailQueued: boolean;
};

export type GoodwillGrantErrorCode =
  | "GOODWILL_GRANT_PAYLOAD_MISMATCH"
  | "GOODWILL_USER_NOT_FOUND"
  | "GOODWILL_ACCOUNT_NOT_ACTIVE"
  | "GOODWILL_ACCOUNT_HAS_CREDIT_DEBT"
  | "GOODWILL_DUPLICATE_INCIDENT";

export class GoodwillGrantError extends Error {
  constructor(
    public readonly code: GoodwillGrantErrorCode,
    public readonly status: number,
    message: string,
    public readonly existingGrant?: GoodwillGrantSummary
  ) {
    super(message);
    this.name = "GoodwillGrantError";
  }
}

/** What a retry must repeat byte-for-byte to be a retry rather than a new grant. */
export const goodwillPayloadHash = (input: GoodwillGrantInput) =>
  approvalPayloadHash({
    userId: input.userId,
    credits: input.credits,
    reasonCode: input.reasonCode,
    reason: input.reason,
    incidentKey: input.incidentKey,
    acknowledgeDuplicateOf: input.acknowledgeDuplicateOf,
  });

const grantEntrySelect = {
  id: true,
  userId: true,
  creditsDelta: true,
  metadata: true,
  createdAt: true,
  creditLot: { select: { expiresAt: true } },
} satisfies Prisma.CreditLedgerEntrySelect;

type GrantEntry = Prisma.CreditLedgerEntryGetPayload<{
  select: typeof grantEntrySelect;
}>;

const metadataOf = (entry: GrantEntry) =>
  (entry.metadata && typeof entry.metadata === "object" && !Array.isArray(entry.metadata)
    ? entry.metadata
    : {}) as Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" ? value : null);

export const summarizeGoodwillGrant = (entry: GrantEntry): GoodwillGrantSummary => {
  const metadata = metadataOf(entry);
  return {
    id: entry.id,
    credits: entry.creditsDelta,
    reasonCode: text(metadata.reasonCode) || "other",
    reason: text(metadata.reason) || "",
    incidentKey: text(metadata.incidentKey),
    grantedByEmail: text(metadata.grantedByEmail),
    expiresAt: entry.creditLot.expiresAt.toISOString(),
    createdAt: entry.createdAt.toISOString(),
  };
};

const replayOrRefuse = async (
  client: Prisma.TransactionClient | typeof prisma,
  existing: GrantEntry,
  input: GoodwillGrantInput,
  payloadHash: string
): Promise<GoodwillGrantResult> => {
  if (
    existing.userId !== input.userId ||
    metadataOf(existing).payloadHash !== payloadHash
  ) {
    throw new GoodwillGrantError(
      "GOODWILL_GRANT_PAYLOAD_MISMATCH",
      409,
      "This request key was already used for a different grant. Reload and submit again."
    );
  }
  // The notice committed with the grant, so a replay reports what is there
  // and never queues a second one.
  const email = await client.emailEvent.findFirst({
    where: { referenceType: GOODWILL_EMAIL_REFERENCE_TYPE, referenceId: existing.id },
    select: { id: true },
  });
  return {
    replayed: true,
    grant: summarizeGoodwillGrant(existing),
    emailQueued: Boolean(email),
  };
};

/**
 * A retry of a grant that already committed, found before any approval or
 * lock. The caller returns it as-is, so a double-click on a large grant does
 * not ask for re-authentication twice. The same check runs again under the
 * lock, which is the one that decides.
 */
export async function findGoodwillReplay(input: GoodwillGrantInput) {
  const existing = await prisma.creditLedgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    select: grantEntrySelect,
  });
  return existing
    ? replayOrRefuse(prisma, existing, input, goodwillPayloadHash(input))
    : null;
}

/**
 * Grants goodwill credits in one transaction
 * (docs/policy/goodwill-credit-grants.md §7). The credit-account lock is the
 * first statement and the idempotency lookup comes after it: looked up outside
 * the lock, two concurrent retries would both read "none" and both grant.
 */
export async function grantGoodwillCredits({
  session,
  request,
  input,
  approval,
}: {
  session: Session;
  request: Request;
  input: GoodwillGrantInput;
  approval?: AdminApprovalContext;
}): Promise<GoodwillGrantResult> {
  const payloadHash = goodwillPayloadHash(input);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockCreditAccount(tx, input.userId);

      const existing = await tx.creditLedgerEntry.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: grantEntrySelect,
      });
      if (existing) return replayOrRefuse(tx, existing, input, payloadHash);

      const user = await tx.user.findUnique({
        where: { id: input.userId },
        select: {
          email: true,
          accountStatus: true,
          creditDebtCredits: true,
          creditDebtCostMicroUsd: true,
          settings: { select: { language: true } },
        },
      });
      if (!user) {
        throw new GoodwillGrantError("GOODWILL_USER_NOT_FOUND", 404, "User not found.");
      }
      if (user.accountStatus !== "active") {
        throw new GoodwillGrantError(
          "GOODWILL_ACCOUNT_NOT_ACTIVE",
          409,
          "Credits are granted only to active accounts."
        );
      }
      // Goodwill does not pay down debt: debt is what a refunded or disputed
      // purchase left behind, and settling it with credits nobody paid for
      // would hide that loss. Resolve the debt first.
      if (user.creditDebtCredits > 0 || user.creditDebtCostMicroUsd > BigInt(0)) {
        throw new GoodwillGrantError(
          "GOODWILL_ACCOUNT_HAS_CREDIT_DEBT",
          409,
          "This account has outstanding credit debt. Resolve it before granting credits."
        );
      }

      if (input.incidentKey) {
        const prior = await tx.creditLedgerEntry.findFirst({
          where: {
            userId: input.userId,
            type: GOODWILL_LEDGER_TYPE,
            metadata: { path: ["incidentKey"], equals: input.incidentKey },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: grantEntrySelect,
        });
        if (prior && input.acknowledgeDuplicateOf !== prior.id) {
          throw new GoodwillGrantError(
            "GOODWILL_DUPLICATE_INCIDENT",
            409,
            "Credits were already granted for this incident. Confirm to grant again.",
            summarizeGoodwillGrant(prior)
          );
        }
      }

      // The audit chain lock before the rows the audit entry names, as
      // takeAuditChainLock requires: taken after them, this transaction would
      // hold the User row's key-share lock while waiting for the chain, the
      // reverse of a writer that takes the chain first and then touches it.
      await takeAuditChainLock(tx);

      const grantedAt = new Date();
      const expiresAt = goodwillExpiresAt(grantedAt);
      const fundedCostMicroUsd = goodwillFundedCostMicroUsd(input.credits, CREDIT_PACKS);
      const lot = await tx.creditLot.create({
        data: {
          userId: input.userId,
          purchaseId: null,
          source: GOODWILL_LOT_SOURCE,
          originalCredits: input.credits,
          remainingCredits: input.credits,
          originalFundedCostMicroUsd: fundedCostMicroUsd,
          remainingFundedCostMicroUsd: fundedCostMicroUsd,
          expiresAt,
          createdAt: grantedAt,
        },
      });
      const entry = await tx.creditLedgerEntry.create({
        data: {
          userId: input.userId,
          creditLotId: lot.id,
          type: GOODWILL_LEDGER_TYPE,
          creditsDelta: input.credits,
          fundedCostMicroUsdDelta: fundedCostMicroUsd,
          balanceAfterCredits: input.credits,
          balanceAfterFundedCostMicroUsd: fundedCostMicroUsd,
          idempotencyKey: input.idempotencyKey,
          createdAt: grantedAt,
          metadata: {
            reasonCode: input.reasonCode,
            reason: input.reason,
            incidentKey: input.incidentKey,
            acknowledgedDuplicateOf: input.acknowledgeDuplicateOf,
            grantedById: session.user?.id || null,
            grantedByEmail: session.user?.email || null,
            payloadHash,
            approvalId: approval?.approvalId ?? null,
            authorizationAuditLogId: approval?.authorizationAuditLogId ?? null,
          },
        },
        select: grantEntrySelect,
      });
      await writeAdminAuditLog({
        tx,
        session,
        request,
        action: "goodwill.credits_granted",
        targetType: "User",
        targetId: input.userId,
        summary: `Granted ${input.credits} goodwill credits (${input.reasonCode}).`,
        metadata: {
          ledgerEntryId: entry.id,
          creditLotId: lot.id,
          credits: input.credits,
          fundedCostMicroUsd: fundedCostMicroUsd.toString(),
          reasonCode: input.reasonCode,
          reason: input.reason,
          incidentKey: input.incidentKey,
          acknowledgedDuplicateOf: input.acknowledgeDuplicateOf,
          expiresAt: expiresAt.toISOString(),
        },
      });
      // The notice is owed by the grant, so its outbox row commits with it: a
      // crash after commit cannot leave a grant nobody was told about, and an
      // outbox that cannot be written rolls the grant back. An account with no
      // address is the one case that commits without a notice, and it is
      // reported rather than hidden.
      const email = await enqueueStandardEmail({
        tx,
        templateKey: GOODWILL_CREDITS_GRANTED_TEMPLATE,
        emailAddress: user.email,
        userId: input.userId,
        language: user.settings?.language ?? null,
        payload: {
          credits: input.credits,
          reasonCode: input.reasonCode,
          expiresAt: expiresAt.toISOString(),
        },
        referenceType: GOODWILL_EMAIL_REFERENCE_TYPE,
        referenceId: entry.id,
      });
      return {
        replayed: false,
        grant: summarizeGoodwillGrant(entry),
        emailQueued: !enqueueRefused(email),
      };
    });
  } catch (error) {
    // The same key on another account: the per-account lock does not
    // serialize the two, so the unique index is what refuses the second.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new GoodwillGrantError(
        "GOODWILL_GRANT_PAYLOAD_MISMATCH",
        409,
        "This request key was already used for a different grant. Reload and submit again."
      );
    }
    throw error;
  }
}

/** The latest grants for one account, for the Admin Console user detail. */
export async function listGoodwillGrants(userId: string) {
  const entries = await prisma.creditLedgerEntry.findMany({
    where: { userId, type: GOODWILL_LEDGER_TYPE },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 20,
    select: {
      ...grantEntrySelect,
      creditLot: { select: { expiresAt: true, remainingCredits: true, status: true } },
    },
  });
  return entries.map((entry) => ({
    ...summarizeGoodwillGrant(entry),
    remainingCredits: entry.creditLot.remainingCredits,
    lotStatus: entry.creditLot.status,
  }));
}
