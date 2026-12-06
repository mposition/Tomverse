import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { resetTestFixture } from "./resetTestFixture";

// The goodwill credit grant route, driven end to end against a real PostgreSQL
// (docs/policy/goodwill-credit-grants.md §9, release gate BILLING-04).
//
// What is pinned: one execution key writes one lot and one ledger entry even
// when the same request arrives twice at once; a different payload under the
// same key is refused; a second grant for the same incident needs an explicit
// acknowledgement; refusals leave no rows and no credits; and goodwill lots are
// spent after purchased lots.
//
// Runs in its own process under scripts/run-db-integration-tests.mjs, because
// mock.module is process-global and this file replaces next-auth.

const ROOT = resolve(import.meta.dirname, "..", "..");
const mod = (relativePath: string) =>
  pathToFileURL(resolve(ROOT, relativePath)).href;

const OWNER_EMAIL = "goodwill-owner@tomverse.test";
process.env.ADMIN_EMAILS = OWNER_EMAIL;
process.env.ADMIN_OWNER_EMAILS = OWNER_EMAIL;
process.env.ADMIN_AUDIT_INTEGRITY_KEY ||= "goodwill-grant-audit-test-key";
process.env.EMAIL_AUDIT_HASH_KEY = "goodwill-email-audit-key";
process.env.EMAIL_SNAPSHOT_KEYS = "v1:goodwill-snapshot-key";
process.env.EMAIL_SNAPSHOT_KEY_VERSION = "v1";
delete process.env.GOODWILL_CREDIT_APPROVAL_THRESHOLD;

let sessionOverride: unknown = null;
mock.module("next-auth/next", {
  namedExports: { getServerSession: async () => sessionOverride },
});

globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;

type RouteModule = {
  POST: (request: Request, context: { params: Promise<{ userId: string }> }) => Promise<Response>;
};

let prisma: (typeof import("@/lib/prisma"))["prisma"];
let route: RouteModule;
let reserveAddOnCredits: (typeof import("@/lib/creditLedger"))["reserveAddOnCredits"];
let getPurchasedCreditSummary: (typeof import("@/lib/creditLedger"))["getPurchasedCreditSummary"];

before(async () => {
  ({ prisma } = (await import(mod("lib/prisma.ts"))) as typeof import("@/lib/prisma"));
  ({ reserveAddOnCredits, getPurchasedCreditSummary } = (await import(
    mod("lib/creditLedger.ts")
  )) as typeof import("@/lib/creditLedger"));
  route = (await import(
    mod("app/api/admin/users/[userId]/goodwill-credits/route.ts")
  )) as RouteModule;
});

const reset = () =>
  resetTestFixture(prisma, `
    TRUNCATE TABLE
      "AdminAuditLog", "AdminActionApproval", "CreditLedgerEntry", "CreditLot",
      "CreditPurchase", "EmailDelivery", "User"
    RESTART IDENTITY CASCADE
  `);

beforeEach(async () => {
  await reset();
  const owner = await prisma.user.create({
    data: { email: OWNER_EMAIL, lastLoginAt: new Date() },
  });
  sessionOverride = {
    user: {
      id: owner.id,
      email: owner.email,
      name: "Goodwill Owner",
      authenticatedAt: new Date().toISOString(),
    },
    expires: new Date(Date.now() + 3_600_000).toISOString(),
  };
});

after(async () => {
  await reset();
  await prisma.$disconnect();
});

const createCustomer = (data: Record<string, unknown> = {}) =>
  prisma.user.create({
    data: { email: `goodwill-${randomUUID()}@example.test`, ...data },
  });

const grantBody = (overrides: Record<string, unknown> = {}) => ({
  credits: 500,
  reasonCode: "service_outage",
  reason: "Outage on 6 Dec, chat down for two hours",
  incidentKey: null,
  idempotencyKey: randomUUID(),
  acknowledgeDuplicateOf: null,
  confirmText: "GRANT CREDITS",
  ...overrides,
});

const post = (userId: string, body: unknown) =>
  route.POST(
    new Request(`https://tomverse.test/api/admin/users/${userId}/goodwill-credits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ userId }) }
  );

const goodwillEmails = (userId: string) =>
  prisma.emailDelivery.count({
    where: { userId, templateVersion: { template: { key: "goodwill_credits_granted" } } },
  });
const goodwillLots = (userId: string) =>
  prisma.creditLot.findMany({ where: { userId, source: "goodwill" } });
const goodwillEntries = (userId: string) =>
  prisma.creditLedgerEntry.findMany({ where: { userId, type: "goodwill_grant" } });

test("a grant writes a goodwill lot, its ledger entry and an audit row", async () => {
  const customer = await createCustomer();
  const before = Date.now();
  const response = await post(customer.id, grantBody());
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.replayed, false);
  assert.equal(data.emailQueued, true);
  assert.equal(data.grant.credits, 500);

  const [lot] = await goodwillLots(customer.id);
  assert.equal(lot.purchaseId, null);
  assert.equal(lot.originalCredits, 500);
  assert.equal(lot.remainingCredits, 500);
  // The lowest allowance per credit any pack carries (1,500 micro-USD by default).
  assert.equal(lot.originalFundedCostMicroUsd, BigInt(500 * 1_500));
  const days = (lot.expiresAt.getTime() - before) / 86_400_000;
  assert.ok(days > 364.99 && days < 365.01, `expires after ${days} days`);

  const [entry] = await goodwillEntries(customer.id);
  assert.equal(entry.creditLotId, lot.id);
  assert.equal(entry.creditsDelta, 500);
  assert.equal((entry.metadata as Record<string, unknown>).reasonCode, "service_outage");

  const audit = await prisma.adminAuditLog.findMany({
    where: { action: "goodwill.credits_granted", targetId: customer.id },
  });
  assert.equal(audit.length, 1);
  assert.equal(await goodwillEmails(customer.id), 1);
});

test("a retry with the same key replays the first grant", async () => {
  const customer = await createCustomer();
  const body = grantBody();
  assert.equal((await post(customer.id, body)).status, 200);
  const retry = await post(customer.id, body);
  assert.equal(retry.status, 200);
  const replay = await retry.json();
  assert.equal(replay.replayed, true);
  // The replay reports the notice the first grant queued.
  assert.equal(replay.emailQueued, true);
  assert.equal((await goodwillLots(customer.id)).length, 1);
  assert.equal((await goodwillEntries(customer.id)).length, 1);
  // A replay sends no second notice.
  assert.equal(await goodwillEmails(customer.id), 1);
});

test("an account with no address still gets the grant, reported as unannounced", async () => {
  const customer = await createCustomer({ email: null });
  const response = await post(customer.id, grantBody());
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.replayed, false);
  assert.equal(data.emailQueued, false);
  assert.equal((await goodwillLots(customer.id)).length, 1);
  assert.equal(await goodwillEmails(customer.id), 0);
});

test("two concurrent requests with one key write one lot and one entry", async () => {
  const customer = await createCustomer();
  const body = grantBody();
  const responses = await Promise.all([post(customer.id, body), post(customer.id, body)]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  const replayed = await Promise.all(responses.map((response) => response.json()));
  assert.deepEqual(replayed.map((data) => data.replayed).sort(), [false, true]);
  assert.equal((await goodwillLots(customer.id)).length, 1);
  assert.equal((await goodwillEntries(customer.id)).length, 1);
});

test("the same key with a different payload is refused", async () => {
  const customer = await createCustomer();
  const body = grantBody();
  assert.equal((await post(customer.id, body)).status, 200);
  const changed = await post(customer.id, { ...body, credits: 900 });
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).code, "GOODWILL_GRANT_PAYLOAD_MISMATCH");
  assert.equal((await goodwillLots(customer.id)).length, 1);
});

test("a second grant for one incident needs an acknowledgement", async () => {
  const customer = await createCustomer();
  const first = await post(customer.id, grantBody({ incidentKey: "TICKET-42" }));
  const firstGrant = (await first.json()).grant;

  const second = await post(customer.id, grantBody({ incidentKey: "TICKET-42" }));
  assert.equal(second.status, 409);
  const refusal = await second.json();
  assert.equal(refusal.code, "GOODWILL_DUPLICATE_INCIDENT");
  assert.equal(refusal.existingGrant.id, firstGrant.id);
  assert.equal((await goodwillLots(customer.id)).length, 1);

  const acknowledged = await post(
    customer.id,
    grantBody({ incidentKey: "TICKET-42", acknowledgeDuplicateOf: firstGrant.id })
  );
  assert.equal(acknowledged.status, 200);
  assert.equal((await goodwillLots(customer.id)).length, 2);
});

test("refusals leave no rows and no credits", async () => {
  const inDebt = await createCustomer({ creditDebtCredits: 10 });
  const debtResponse = await post(inDebt.id, grantBody());
  assert.equal(debtResponse.status, 409);
  assert.equal((await debtResponse.json()).code, "GOODWILL_ACCOUNT_HAS_CREDIT_DEBT");

  const leaving = await createCustomer({ accountStatus: "pending_deletion" });
  const leavingResponse = await post(leaving.id, grantBody());
  assert.equal(leavingResponse.status, 409);
  assert.equal((await leavingResponse.json()).code, "GOODWILL_ACCOUNT_NOT_ACTIVE");

  const customer = await createCustomer();
  assert.equal((await post(customer.id, grantBody({ credits: 10_001 }))).status, 400);
  assert.equal((await post(customer.id, grantBody({ credits: 0 }))).status, 400);
  assert.equal((await post(customer.id, grantBody({ reasonCode: "made_up" }))).status, 400);

  assert.equal(await prisma.creditLot.count(), 0);
  assert.equal(await prisma.creditLedgerEntry.count(), 0);
  assert.equal(
    await prisma.adminAuditLog.count({ where: { action: "goodwill.credits_granted" } }),
    0
  );
});

test("a grant at the threshold runs through the sole-administrator record", async () => {
  const customer = await createCustomer();
  const response = await post(customer.id, grantBody({ credits: 10_000 }));
  assert.equal(response.status, 200);
  const executed = await prisma.adminAuditLog.findMany({
    where: { action: "admin_sole_approver.executed", targetId: customer.id },
  });
  assert.equal(executed.length, 1);
  const [entry] = await goodwillEntries(customer.id);
  assert.ok((entry.metadata as Record<string, unknown>).authorizationAuditLogId);
});

test("purchased credits are spent before goodwill credits", async () => {
  const customer = await createCustomer();
  // The goodwill lot expires first, so expiry order alone would spend it first.
  assert.equal((await post(customer.id, grantBody({ credits: 100 }))).status, 200);
  const purchased = await prisma.creditLot.create({
    data: {
      userId: customer.id,
      source: "add_on",
      originalCredits: 100,
      remainingCredits: 100,
      originalFundedCostMicroUsd: BigInt(150_000),
      remainingFundedCostMicroUsd: BigInt(150_000),
      expiresAt: new Date(Date.now() + 400 * 86_400_000),
    },
  });

  const entries = await prisma.$transaction((tx) =>
    reserveAddOnCredits(tx, {
      userId: customer.id,
      reservationId: randomUUID(),
      credits: 150,
      fundedCostMicroUsd: 150 * 1_500,
    })
  );
  assert.equal(entries[0].lotId, purchased.id);
  assert.equal(entries[0].credits, 100);
  assert.equal(entries[1].credits, 50);
  const [goodwill] = await goodwillLots(customer.id);
  assert.equal(entries[1].lotId, goodwill.id);
  assert.equal(goodwill.remainingCredits, 50);

  // The user sees the goodwill part of their balance on its own.
  const summary = await getPurchasedCreditSummary(customer.id);
  assert.equal(summary.remainingCredits, 50);
  assert.equal(summary.goodwillRemainingCredits, 50);
});
