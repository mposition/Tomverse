import assert from "node:assert/strict";
import test from "node:test";

import {
  GOODWILL_LOT_SOURCE,
  GOODWILL_MAX_CREDITS_PER_GRANT,
  GOODWILL_REASON_CODES,
  GOODWILL_VALIDITY_DAYS,
  goodwillApprovalThresholdCredits,
  goodwillExpiresAt,
  goodwillFundedCostMicroUsd,
  isGoodwillReasonCode,
  orderLotsForConsumption,
} from "../lib/goodwillCreditGrantCore.ts";
import { CREDIT_PACKS } from "../lib/creditPacks.ts";
import { buildGoodwillCreditsGrantedEmail } from "../lib/billingEmails.ts";
import { EMAIL_COPY_LANGUAGES } from "../lib/language.ts";
import {
  GOODWILL_CREDITS_GRANTED_TEMPLATE,
  emailTemplateDefinition,
  templateDefinitionProblems,
} from "../lib/emailTemplateDefinitions.ts";
import { adminUsersMessages } from "../lib/adminMessages/users.ts";

test("owner decisions of 2026-12-06 are the constants", () => {
  assert.equal(GOODWILL_MAX_CREDITS_PER_GRANT, 10_000);
  assert.equal(GOODWILL_VALIDITY_DAYS, 365);
  const grantedAt = new Date("2026-12-06T00:00:00Z");
  assert.equal(goodwillExpiresAt(grantedAt).toISOString(), "2027-12-06T00:00:00.000Z");
});

test("goodwill lots are spent after every other lot, keeping order within each group", () => {
  const lots = [
    { id: "g1", source: GOODWILL_LOT_SOURCE },
    { id: "p1", source: "add_on" },
    { id: "g2", source: GOODWILL_LOT_SOURCE },
    { id: "m1", source: "mobile_store_purchase" },
  ];
  assert.deepEqual(
    orderLotsForConsumption(lots).map((lot) => lot.id),
    ["p1", "m1", "g1", "g2"]
  );
});

test("a goodwill credit carries the lowest cost allowance per credit of any pack", () => {
  const perCredit = Math.min(
    ...CREDIT_PACKS.map((pack) => Math.floor(pack.fundedCostMicroUsd / pack.credits))
  );
  assert.ok(perCredit > 0);
  assert.equal(goodwillFundedCostMicroUsd(1_000, CREDIT_PACKS), BigInt(1_000 * perCredit));
  assert.throws(() => goodwillFundedCostMicroUsd(10, []));
});

test("the approval threshold parses like the refund threshold and stays in range", () => {
  assert.equal(goodwillApprovalThresholdCredits(undefined), 2_000);
  assert.equal(goodwillApprovalThresholdCredits("500"), 500);
  assert.equal(goodwillApprovalThresholdCredits("nonsense"), 2_000);
  assert.equal(goodwillApprovalThresholdCredits("0"), 1);
  assert.equal(goodwillApprovalThresholdCredits("99999"), GOODWILL_MAX_CREDITS_PER_GRANT);
});

test("every reason code has an Admin label in each admin language", () => {
  assert.equal(new Set(GOODWILL_REASON_CODES).size, GOODWILL_REASON_CODES.length);
  assert.ok(isGoodwillReasonCode("billing_error"));
  assert.ok(!isGoodwillReasonCode("free_money"));
  for (const [language, messages] of Object.entries(adminUsersMessages)) {
    for (const code of GOODWILL_REASON_CODES) {
      assert.ok(messages.detail.goodwill.reasons[code], `${language}:${code}`);
    }
  }
});

test("the email names credits, reason label and expiry in every email language", () => {
  for (const language of EMAIL_COPY_LANGUAGES) {
    const email = buildGoodwillCreditsGrantedEmail({
      credits: 1500,
      reasonCode: "service_outage",
      expiresAt: "2027-12-06T00:00:00.000Z",
      language,
    });
    assert.ok(email.subject.length > 0, language);
    assert.match(email.text, /1[,.\s ]?500/, language);
    assert.doesNotMatch(email.html, /undefined/, language);
  }
  const english = buildGoodwillCreditsGrantedEmail({
    credits: 10,
    reasonCode: "billing_error",
    expiresAt: null,
    language: "en",
  });
  assert.match(english.text, /A billing error/);
  // An unknown code reads as the generic reason, never as the raw code.
  const unknown = buildGoodwillCreditsGrantedEmail({
    credits: 10,
    reasonCode: "<script>",
    expiresAt: null,
    language: "en",
  });
  assert.doesNotMatch(unknown.html, /<script>/);
  assert.match(unknown.text, /A note from the Tomverse team/);
});

test("rendering is deterministic, which the idempotency key depends on", () => {
  const payload = { credits: 300, reasonCode: "support_delay", expiresAt: "2027-01-01T00:00:00.000Z", language: "ko" };
  assert.deepEqual(
    buildGoodwillCreditsGrantedEmail(payload),
    buildGoodwillCreditsGrantedEmail(payload)
  );
});

test("the goodwill template is a transactional billing mail with no unsubscribe link", () => {
  const definition = emailTemplateDefinition(GOODWILL_CREDITS_GRANTED_TEMPLATE);
  assert.equal(definition.senderRole, "billing");
  assert.equal(definition.classification, "transactional");
  assert.equal(definition.purpose, null);
  assert.equal(definition.requiresUnsubscribe, false);
  assert.deepEqual(templateDefinitionProblems(definition), []);
  assert.ok(definition.render(definition.placeholderPayload, "en").subject.length > 0);
});
