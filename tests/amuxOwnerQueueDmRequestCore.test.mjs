import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { adminAmuxOwnerQueueMessages } from "../lib/adminMessages/amuxOwnerQueue.ts";
import {
  AMUX_OWNER_QUEUE_DM_STATES,
  amuxDmRelayView,
  amuxOwnerQueueDmButton,
  amuxOwnerQueueDmView,
} from "../lib/amux/ownerQueueDmRequestCore.ts";
import { amuxOwnerQueueDmRequestResult } from "../lib/amux/ownerQueueDmRequestCore.ts";
import { amuxOwnerQueueWithDmStatus } from "../lib/amux/ownerQueueCore.ts";
import { AMUX_DM_RELAY_SILENT_MS, judgeAmuxDmRelayLiveness } from "../lib/amux/dmRelayHeartbeatCore.ts";

const read = (path) => readFileSync(path, "utf8");
const on = { killSwitch: false };
const facts = (over = {}) => ({
  question: null, review: null, t2: null, settlement: null, escalationId: null, settlementEligible: false, ...over,
});
const question = (over = {}) => ({ id: "q1", localCardId: null, request: null, parked: true, taskBlocked: true,
  bodyAvailable: true, providerKnown: true, ...over });
const live = { state: "live", lastSeenAt: "2026-11-14T00:00:00.000Z" };
const stale = { state: "stale", lastSeenAt: "2026-11-09T00:30:00.000Z" };

test("the screen draws the relay from the alert's own judgment", () => {
  const now = new Date("2026-11-14T03:00:00.000Z");
  const at = (ms) => new Date(now.getTime() - ms);
  assert.deepEqual(amuxDmRelayView(judgeAmuxDmRelayLiveness(null, null, now)), { state: "never", lastSeenAt: null });
  assert.equal(amuxDmRelayView(judgeAmuxDmRelayLiveness(at(30_000), null, now)).state, "live");
  assert.equal(amuxDmRelayView(judgeAmuxDmRelayLiveness(at(AMUX_DM_RELAY_SILENT_MS), null, now)).state, "live");
  assert.deepEqual(amuxDmRelayView(judgeAmuxDmRelayLiveness(at(AMUX_DM_RELAY_SILENT_MS + 1), null, now)),
    { state: "stale", lastSeenAt: at(AMUX_DM_RELAY_SILENT_MS + 1).toISOString() });
  // Waiting on a question it handed to the broker: not stopped.
  assert.equal(amuxDmRelayView(judgeAmuxDmRelayLiveness(at(20 * 60_000), at(10 * 60_000), now)).state, "asking");
});

test("a worker question says how far it got and why it has no card", () => {
  assert.equal(amuxOwnerQueueDmView(facts({ question: question() }), on).state, "waiting_relay");
  for (const [over, reason] of [[{ parked: false }, "question_not_parked"], [{ taskBlocked: false }, "task_not_blocked"],
    [{ bodyAvailable: false }, "result_body_gone"], [{ providerKnown: false }, "provider_unknown"]]) {
    const dm = amuxOwnerQueueDmView(facts({ question: question(over) }), on);
    assert.deepEqual([dm.state, dm.reason, dm.action], ["not_eligible", reason, null]);
  }
  const filed = amuxOwnerQueueDmView(facts({ question: question({ localCardId: "card-1" }) }), on);
  assert.equal(filed.state, "card_filed");
  const asked = amuxOwnerQueueDmView(facts({ question: question({ localCardId: "card-1",
    request: { requestId: "r1", result: null } }) }), on);
  assert.deepEqual([asked.state, asked.requestId], ["asked", "r1"]);
  const proposed = amuxOwnerQueueDmView(facts({ question: question({ localCardId: "card-1",
    request: { requestId: "r1", result: "proposal" } }) }), on);
  assert.equal(proposed.state, "proposed");
  // No question can be sent again from here: the button is never offered.
  assert.equal(amuxOwnerQueueDmView(facts({ question: question() }), on).action, null);
});

test("the kill switch, or unreadable switches hold every path", () => {
  for (const [switches, reason] of [[{ killSwitch: true }, "kill_switch"], [{ killSwitch: null }, "switches_unreadable"]]) {
    for (const f of [facts({ question: question() }),
      facts({ review: { id: "v1", localCardId: null, request: null, handoffReason: null } }),
      facts({ escalationId: "e1", settlementEligible: true })]) {
      const dm = amuxOwnerQueueDmView(f, switches);
      assert.deepEqual([dm.state, dm.reason, dm.action], ["switch_off", reason, null]);
    }
  }
});

test("a result review sent back only when its evidence could not be read and it has no card", () => {
  const review = (over) => facts({ review: { id: "v1", localCardId: null, request: null, handoffReason: null, ...over } });
  const unreadable = amuxOwnerQueueDmView(review({ handoffReason: "evidence_unavailable" }), on);
  assert.deepEqual([unreadable.state, unreadable.action, unreadable.sourceId], ["unfilable", "resend", "v1"]);
  assert.equal(amuxOwnerQueueDmView(review({ handoffReason: "dm_undecided" }), on).action, null);
  // Not offered where the tick would not file it.
  assert.equal(amuxOwnerQueueDmView(review({ handoffReason: "evidence_unavailable" }), { ...on, killSwitch: true }).action, null);
  assert.equal(amuxOwnerQueueDmView(review({ localCardId: "c" }), on).state, "card_filed");
});

test("a T2 draft whose patch does not fit is never offered again", () => {
  const dm = amuxOwnerQueueDmView(facts({ t2: { workItemId: "w1", localCardId: null, request: null, unfilable: true } }), on);
  assert.deepEqual([dm.state, dm.reason, dm.action], ["unfilable", "patch_does_not_fit", null]);
  assert.equal(amuxOwnerQueueDmView(facts({ t2: { workItemId: "w1", localCardId: null, request: null, unfilable: false } }), on).state,
    "waiting_relay");
});

test("an escalation with no settlement waits for the relay", () => {
  const eligible = facts({ escalationId: "e1", settlementEligible: true });
  assert.deepEqual([amuxOwnerQueueDmView(eligible, on).state, amuxOwnerQueueDmView(eligible, on).action],
    ["waiting_relay", null]);
  const held = amuxOwnerQueueDmView(facts({ escalationId: "e1", settlementEligible: false }), on);
  assert.deepEqual([held.state, held.reason, held.action], ["not_eligible", "settlement_not_eligible", null]);
  assert.equal(amuxOwnerQueueDmView(facts(), on).state, "none");
});

test("a settlement row: an open one waits, unreadable is sent again, cancelled and applied are settled", () => {
  const row = (over) => facts({ escalationId: "e1", settlement: { id: "s1", state: "open", localCardId: null,
    request: null, handoffReason: null, cancelReason: null, ...over } });
  assert.deepEqual([amuxOwnerQueueDmView(row({}), on).state, amuxOwnerQueueDmView(row({}), on).action], ["waiting_relay", null]);
  assert.equal(amuxOwnerQueueDmView(row({ handoffReason: "evidence_unavailable" }), on).action, "resend");
  assert.equal(amuxOwnerQueueDmView(row({ handoffReason: "evidence_unavailable" }), { killSwitch: true }).action, null);
  // Handed to a person for any other reason: no DM answer settles it, so the person runs it again,
  // with or without a filed card, and the kill switch does not hold the person's own decision.
  for (const over of [{ handoffReason: "dm_undecided" }, { handoffReason: "answer_unreadable", localCardId: "c",
    request: { requestId: "r", result: "proposal" } }]) {
    for (const switches of [on, { killSwitch: true }]) {
      const dm = amuxOwnerQueueDmView(row(over), switches);
      assert.deepEqual([dm.action, dm.reason, dm.sourceId], ["retry", over.handoffReason, "s1"]);
      assert.equal(amuxOwnerQueueDmButton(dm, stale), "retry", "the person's retry waits for no relay");
    }
  }
  // A result review handed to a person has no such path here.
  assert.equal(amuxOwnerQueueDmView(facts({ review: { id: "v1", localCardId: null, request: null,
    handoffReason: "answer_unreadable" } }), on).action, null);
  assert.deepEqual([amuxOwnerQueueDmView(row({ state: "cancelled", cancelReason: "task_moved" }), on).state,
    amuxOwnerQueueDmView(row({ state: "cancelled", cancelReason: "task_moved" }), on).reason], ["settled", "task_moved"]);
  assert.equal(amuxOwnerQueueDmView(row({ state: "applied" }), on).reason, "applied");
  assert.equal(amuxOwnerQueueDmView(row({ localCardId: "c", request: { requestId: "r", result: "proposal" } }), on).state,
    "proposed");
});

test("a question goes before a review, a draft and a settlement", () => {
  const all = facts({ question: question(), review: { id: "v", localCardId: null, request: null, handoffReason: null },
    t2: { workItemId: "w", localCardId: null, request: null, unfilable: false }, escalationId: "e", settlementEligible: true });
  assert.equal(amuxOwnerQueueDmView(all, on).source, "question");
  assert.equal(amuxOwnerQueueDmView({ ...all, question: null }, on).source, "result_review");
  assert.equal(amuxOwnerQueueDmView({ ...all, question: null, review: null }, on).source, "t2_draft");
});

test("while the relay is not calling, the button gives way to the relay check", () => {
  const ask = amuxOwnerQueueDmView(facts({ review: { id: "v1", localCardId: null, request: null,
    handoffReason: "evidence_unavailable" } }), on);
  assert.equal(amuxOwnerQueueDmButton(ask, live), "resend");
  assert.equal(amuxOwnerQueueDmButton(ask, stale), "relay_check");
  assert.equal(amuxOwnerQueueDmButton(ask, { state: "never", lastSeenAt: null }), "relay_check");
  assert.equal(amuxOwnerQueueDmButton(ask, { state: "asking", lastSeenAt: null }), "resend");
  const waiting = amuxOwnerQueueDmView(facts({ question: question() }), on);
  assert.equal(amuxOwnerQueueDmButton(waiting, live), null);
  assert.equal(amuxOwnerQueueDmButton(waiting, stale), "relay_check");
  // Nothing the relay could change: no check, no button.
  const gone = amuxOwnerQueueDmView(facts({ question: question({ bodyAvailable: false }) }), on);
  assert.equal(amuxOwnerQueueDmButton(gone, stale), null);
});

test("the queue carries the view per card and says the relay is unknown when the read failed", () => {
  const queue = { items: [{ taskId: "a" }, { taskId: "b" }], total: 2, processedToday: 0, generatedAt: "x" };
  const view = amuxOwnerQueueDmView(facts(), on);
  const attached = amuxOwnerQueueWithDmStatus(queue, { relay: live, byTask: new Map([["a", view]]) });
  assert.deepEqual(attached.items[0].dmStatus, view);
  assert.equal("dmStatus" in attached.items[1], false);
  assert.deepEqual(attached.dmRelay, live);
  assert.equal(amuxOwnerQueueWithDmStatus(queue, null).dmRelay, null);
});

test("every state and reason the core names has words in both languages", () => {
  for (const locale of ["en", "ko"]) {
    const dm = adminAmuxOwnerQueueMessages[locale].dmRequest;
    for (const state of AMUX_OWNER_QUEUE_DM_STATES) assert.equal(typeof dm.state[state], "string", `${locale} ${state}`);
  }
  const core = read("lib/amux/ownerQueueDmRequestCore.ts");
  const reasons = new Set([...core.matchAll(/reason: "([a-z_]+)"/g)].map((match) => match[1]));
  for (const code of ["kill_switch", "switches_unreadable", "evidence_unavailable", "task_moved",
    "question_not_parked", "task_not_blocked", "result_body_gone", "provider_unknown", "escalation_resolved",
    "applied", "claimed"]) reasons.add(code);
  for (const code of reasons) {
    assert.equal(typeof adminAmuxOwnerQueueMessages.en.dmRequest.reason[code], "string", code);
    assert.equal(typeof adminAmuxOwnerQueueMessages.ko.dmRequest.reason[code], "string", code);
  }
});

test("the screen reads the relay record the alert writes", () => {
  const route = read("app/api/internal/amux/decision-maker/v22-questions/sync/route.ts");
  assert.equal((route.match(/recordAmuxDmRelaySync\(/g) ?? []).length, 1, "one writer: the heartbeat's");
  const status = read("lib/amux/ownerQueueDmStatusRead.ts");
  assert.match(status, /readAmuxDmRelayLastSyncAt\(\), readAmuxDmRelayLastQuestionAt\(now\)/);
  assert.match(status, /judgeAmuxDmRelayLiveness\(sync, question, now\)/);
  assert.doesNotMatch(route, /settlementOn|amuxDmOwnerSettlementEnabled/);
});

test("the owner's press is one transaction under the audit chain lock, with the person's audit entry", () => {
  const service = read("lib/amux/ownerQueueDmRequestService.ts");
  assert.match(service, /takeAuditChainLock\(tx\)/);
  assert.equal((service.match(/await audit\(/g) ?? []).length, 5);
  // A retry only runs a settlement handed to a person, under its row lock, and closes it as the person's decision.
  assert.match(service, /input\.action === "retry"[^]*retryAmuxHandedOffDmOwnerSettlementWithin\(tx,/);
  const settlement = read("lib/amux/dmOwnerSettlementService.ts");
  const retry = settlement.slice(settlement.indexOf("export async function retryAmuxHandedOffDmOwnerSettlementWithin"));
  assert.match(retry, /lockSettlement\(tx, input\.settlementId\)[^]*!row\.handedOff\)\s*return/);
  assert.match(retry, /"cancelReason" = \$\{AMUX_DM_OWNER_SETTLEMENT_PERSON_DECIDED\}/);
  assert.match(service, /writeAdminAuditLog\(\{ tx, session: input\.session/);
  // A resend only clears a once-unreadable handoff on a row with no card.
  assert.equal((service.match(/"localCardId" IS NULL AND "handoffReason" = \$\{AMUX_OWNER_QUEUE_DM_RESENDABLE_HANDOFF\}/g) ?? []).length, 2);
  const route = read("app/api/admin/amux/owner-queue/dm-request/route.ts");
  assert.match(route, /hasAdminPermission\(session, "ops:write"\)/);
  assert.match(route, /hasValidMutationOrigin\(request\)/);
});

test("only an unjudged proposal is one to confirm; any other ending is closed", () => {
  assert.equal(amuxOwnerQueueDmRequestResult({ resultKind: null, judged: false }), null);
  assert.equal(amuxOwnerQueueDmRequestResult({ resultKind: "proposal", judged: false }), "proposal");
  assert.equal(amuxOwnerQueueDmRequestResult({ resultKind: "proposal", judged: true }), "closed");
  assert.equal(amuxOwnerQueueDmRequestResult({ resultKind: "escalation", judged: false }), "closed");
  assert.equal(amuxOwnerQueueDmRequestResult({ resultKind: "failed", judged: false }), "closed");
  const closed = amuxOwnerQueueDmView(facts({ question: question({ localCardId: "c",
    request: { requestId: "r9", result: "closed" } }) }), on);
  assert.deepEqual([closed.state, closed.requestId], ["dm_closed", "r9"]);
});

test("a relay read that failed is unknown: it neither hides the button nor claims the relay is down", () => {
  const ask = amuxOwnerQueueDmView(facts({ review: { id: "v1", localCardId: null, request: null,
    handoffReason: "evidence_unavailable" } }), on);
  assert.equal(amuxOwnerQueueDmButton(ask, null), "resend");
  const read = readFileSync("lib/amux/ownerQueueDmStatusRead.ts", "utf8");
  assert.match(read, /\.then\(\(\[sync, question\]\) => amuxDmRelayView\(judgeAmuxDmRelayLiveness\(sync, question, now\)\), \(\) => null\)/);
});

test("the DM approver never applies a settlement or result review the owner sent from the owner queue", () => {
  const auto = readFileSync("lib/amux/dmAutoApplyService.ts", "utf8");
  const body = auto.slice(auto.indexOf("export async function readAmuxDmAutoApplyCandidate"));
  assert.ok(body.indexOf("readAmuxOwnerQueueDmAskedAmong(tx, {") <
    body.indexOf("readNextDecisionMakerOpenProposal(tx"), "filtered before a proposal is picked");
  assert.match(body, /const cards = sampled\.filter\(\(card\) => !ownerAsked\.has\(card\.id\)\);/);
  assert.match(readFileSync("lib/amux/dbBoundary.ts", "utf8"),
    /decisionMakerAutoApplyRead: \{\s+operation: "decision_maker_auto_apply_read",\s+prismaCallCeiling: 10,/);
});
