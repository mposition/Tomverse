-- Owner decision 2026-12-06: administrators can grant goodwill credits from the
-- Admin Console. A grant is a CreditLot (source 'goodwill', no purchase) and a
-- CreditLedgerEntry of type 'goodwill_grant'. The entry carries the
-- client-made idempotency key, so a retried request replays the first grant
-- instead of writing a second one (docs/policy/goodwill-credit-grants.md §5).
-- Additive only: a nullable column, its unique index and a lookup index.

ALTER TABLE "CreditLedgerEntry" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "CreditLedgerEntry_idempotencyKey_key"
  ON "CreditLedgerEntry"("idempotencyKey");

CREATE INDEX "CreditLedgerEntry_userId_type_createdAt_idx"
  ON "CreditLedgerEntry"("userId", "type", "createdAt");
