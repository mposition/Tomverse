/**
 * Goodwill credits: credits an administrator grants a user as compensation,
 * with no purchase behind them (docs/policy/goodwill-credit-grants.md).
 *
 * Pure and client-safe: the Admin Console reads the reason list and the limit
 * from here, and the server module and tests read the same values.
 */

export const GOODWILL_LOT_SOURCE = "goodwill";
export const GOODWILL_LEDGER_TYPE = "goodwill_grant";

/** Owner decision 2026-12-06: at most 10,000 credits per grant, no period cap. */
export const GOODWILL_MAX_CREDITS_PER_GRANT = 10_000;
/** Owner decision 2026-12-06: a grant expires 365 days after it is written. */
export const GOODWILL_VALIDITY_DAYS = 365;
/**
 * A grant at or above this many credits runs through `runWithAdminApproval`
 * (recent re-authentication and the sole-approver audit record), like a refund
 * above `ADMIN_REFUND_APPROVAL_THRESHOLD_CENTS`. A separate variable because
 * refunds are counted in cents and grants in credits.
 */
export const goodwillApprovalThresholdCredits = (value: string | undefined) => {
  const parsed = Number(value || 2_000);
  if (!Number.isFinite(parsed)) return 2_000;
  return Math.min(
    GOODWILL_MAX_CREDITS_PER_GRANT,
    Math.max(1, Math.trunc(parsed))
  );
};

/**
 * The reasons an administrator picks from. Stable codes: the email shows the
 * user a translated label for the code, never the administrator's own note.
 * The list follows what marketplaces and subscription apps usually credit for.
 */
export const GOODWILL_REASON_CODES = [
  "service_outage",
  "failed_response",
  "response_quality",
  "billing_error",
  "feature_issue",
  "support_delay",
  "customer_satisfaction",
  "bug_report_reward",
  "event_reward",
  "other",
] as const;

export type GoodwillReasonCode = (typeof GOODWILL_REASON_CODES)[number];

export const isGoodwillReasonCode = (value: unknown): value is GoodwillReasonCode =>
  typeof value === "string" &&
  (GOODWILL_REASON_CODES as readonly string[]).includes(value);

/**
 * The order credit lots are spent in. Owner decision 2026-12-06: plan credits
 * first (the chat allocator already spends them before any lot), then
 * purchased credits, then goodwill credits. Within each group the caller's
 * order stands -- earliest expiry, then oldest, then id.
 */
export const orderLotsForConsumption = <T extends { source: string }>(
  lots: T[]
): T[] => [
  ...lots.filter((lot) => lot.source !== GOODWILL_LOT_SOURCE),
  ...lots.filter((lot) => lot.source === GOODWILL_LOT_SOURCE),
];

/**
 * The AI cost allowance a goodwill lot carries.
 *
 * Every reservation draws cost allowance from the lots as well as credits
 * (`reserveAddOnCredits`), so a lot with none could not be spent. A goodwill
 * credit carries the lowest allowance per credit any pack carries: Tomverse
 * funds it, and it should buy no more model cost than a purchased credit.
 */
export const goodwillFundedCostMicroUsd = (
  credits: number,
  packs: ReadonlyArray<{ credits: number; fundedCostMicroUsd: number }>
) => {
  const perCredit = Math.min(
    ...packs.map((pack) => Math.floor(pack.fundedCostMicroUsd / pack.credits))
  );
  if (!Number.isSafeInteger(perCredit) || perCredit <= 0) {
    throw new Error("No credit pack defines a cost allowance per credit.");
  }
  return BigInt(credits) * BigInt(perCredit);
};

export const goodwillExpiresAt = (grantedAt: Date) =>
  new Date(grantedAt.getTime() + GOODWILL_VALIDITY_DAYS * 86_400_000);
