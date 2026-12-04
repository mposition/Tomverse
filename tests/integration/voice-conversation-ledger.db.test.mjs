import assert from "node:assert/strict";
import test, { after, beforeEach, mock } from "node:test";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { EventEmitter } from "node:events";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const mod = path => pathToFileURL(resolve(path)).href;
const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
const localFixture = url.hostname === "127.0.0.1" && url.port === "55439" && url.pathname === "/voice_test";
const isolatedRunner = ["127.0.0.1", "localhost", "::1"].includes(url.hostname) && process.env.DATABASE_URL === process.env.TEST_DATABASE_URL && /(?:^|[_-])(?:test|testing|ci|e2e)(?:[_-]|$)/i.test(url.pathname.slice(1));
if (!localFixture && !isolatedRunner) throw new Error("This suite requires the isolated local fixture or the dedicated loopback CI test database.");
mock.module(mod("lib/billingEntitlements.ts"), { namedExports: { getUserBillingPlan: async () => ({ monthlyMessageLimit: 300, dailyMessageLimit: 300 }) } });
const { prisma } = await import(mod("lib/prisma.ts"));
const { getUserChatUsageKey, usagePeriodStart } = await import(mod("lib/chatSecurity.ts"));
const { reserveVoiceConversationCredits, reserveContinuousVoiceCredits, extendVoiceConversationCredits, settleVoiceConversationCredits } = await import(mod("lib/voiceConversationCredits.ts"));
const { recordVoiceUsage, finalizeVoiceReservation, claimVoiceRecoveryLease, releaseVoiceRecoveryLease } = await import(mod("lib/voiceConversationRecovery.ts"));
const { registerVoiceTask, queueVoiceTaskResult, dispatchVoiceTask } = await import(mod("lib/voiceConversationTasks.ts"));
const { getVoiceConversationModel, saveVoiceConversationModel } = await import(mod("lib/voiceConversationModelSetting.ts"));
let userId;
beforeEach(async () => {
  await prisma.chatCreditReservation.deleteMany({}); await prisma.chatUsageBucket.deleteMany({});
  const user = await prisma.user.create({ data: { email: `voice-${randomUUID()}@example.test` } }); userId = user.id;
});
after(async () => { await prisma.$disconnect(); });
const reserve = () => reserveVoiceConversationCredits({ userId, requestId: randomUUID(), modelId: "gpt-live-1.1", conversationId: null, creditsPerMinute: 36, maxSeconds: 60 });

test("an Admin upgrade persists for new calls while the open call settles against its original model", async () => {
  const session = { user: { id: userId } };
  const request = new Request("http://localhost/api/admin/app-settings");
  const publishedModels = ["gpt-live-1", "gpt-live-1.1"];
  const start = async () => reserveContinuousVoiceCredits({
    userId, requestId: randomUUID(), conversationId: null, creditsPerMinute: 36, modelId: await getVoiceConversationModel(),
  });
  await prisma.appSetting.deleteMany({ where: { key: "voiceConversation.model" } });
  assert.equal(await getVoiceConversationModel(), "gpt-live-1.1");
  await saveVoiceConversationModel("gpt-live-1", session, request, publishedModels);
  const first = await start();
  await saveVoiceConversationModel("gpt-live-1.1", session, request, publishedModels);
  const second = await start();
  assert.equal(first.modelId, "gpt-live-1");
  assert.equal(second.modelId, "gpt-live-1.1");
  const costForFirstModel = async () => (await prisma.providerDailyUsage.aggregate({
    where: { provider: "openai", modelId: first.modelId }, _sum: { estimatedCostMicroUsd: true },
  }))._sum.estimatedCostMicroUsd ?? 0;
  const previousCost = await costForFirstModel();
  await settleVoiceConversationCredits(first.id, 15, true);
  assert.equal(await costForFirstModel() - previousCost, 12_500);
  const edits = await prisma.adminAuditLog.findMany({ where: { actorUserId: userId, targetId: "voiceConversation.model" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(edits.map(edit => edit.metadata.modelId), ["gpt-live-1", "gpt-live-1.1"]);
  assert.deepEqual(edits.map(edit => edit.metadata.changes.voiceConversationModel), [
    { before: null, after: "gpt-live-1" },
    { before: "gpt-live-1", after: "gpt-live-1.1" },
  ]);
});

test("the smaller viable startup window rolls back its refused larger hold and refunds unused credits", async () => {
  const subjectKey = getUserChatUsageKey(userId);
  await prisma.chatUsageBucket.createMany({ data: ["day", "month"].map(period => ({
    key: subjectKey, period, periodStart: usagePeriodStart(period, new Date()), count: 267,
  })) });
  const row = await reserveContinuousVoiceCredits({ userId, requestId: randomUUID(), modelId: "gpt-live-1.1", conversationId: null, creditsPerMinute: 36 });
  assert.equal(row.reservedCredits, 33); assert.equal(row.reservationPayload.maxSeconds, 55);
  await finalizeVoiceReservation(row.id, 15);
  const month = await prisma.chatUsageBucket.findFirst({ where: { key: subjectKey, period: "month" } });
  assert.equal(Number(month.count), 276);
});

async function rollingDue() {
  const row = await reserveContinuousVoiceCredits({ userId, requestId: randomUUID(), modelId: "gpt-live-1.1", conversationId: null, creditsPerMinute: 36 });
  return prisma.chatCreditReservation.update({ where: { id: row.id }, data: {
    createdAt: new Date(Date.now()-15_000),
    reservationPayload: { ...row.reservationPayload, closeAt: new Date(Date.now()+14_000).toISOString(), webLeaseUntil: new Date(Date.now()+30_000).toISOString() },
  } });
}

test("a purchased-credit lot without a purchase reference renews and settles its unused hold", async () => {
  const row = await rollingDue();
  await prisma.chatUsageBucket.updateMany({ where: { key: row.subjectKey, period: { in: ["day", "month"] } }, data: { count: 300 } });
  const lot = await prisma.creditLot.create({ data: {
    userId, source: "synthetic", purchaseId: null, originalCredits: 100, remainingCredits: 100,
    originalFundedCostMicroUsd: 1_000_000n, remainingFundedCostMicroUsd: 1_000_000n, expiresAt: new Date(Date.now() + 3_600_000),
  } });
  await extendVoiceConversationCredits(row.id, userId);
  const renewed = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(renewed.reservationPayload.funding[0].addOnEntries[0].purchaseId, null);
  await finalizeVoiceReservation(row.id, 65);
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  const returned = await prisma.creditLot.findUniqueOrThrow({ where: { id: lot.id } });
  assert.equal(saved.status, "settled"); assert.equal(saved.settledCredits, 39);
  assert.equal(returned.remainingCredits, 97);
});

test("concurrent rolling renewals reserve exactly once and preserve concurrent task writes", async () => {
  const row = await rollingDue();
  await Promise.all([
    ...Array.from({ length: 6 }, () => extendVoiceConversationCredits(row.id, userId)),
    registerVoiceTask(row.id, "rolling-task", "Question"),
  ]);
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.reservedCredits, 54); assert.equal(saved.reservedCostMicroUsd, 75_000n);
  assert.equal(saved.reservationPayload.maxSeconds, 90); assert.equal(saved.reservationPayload.funding.length, 1);
  assert.equal(saved.reservationPayload.tasks[0].id, "rolling-task");
  await Promise.all(Array.from({ length: 6 }, () => finalizeVoiceReservation(row.id, 65)));
  const month = await prisma.chatUsageBucket.findFirst({ where: { key: saved.subjectKey, period: "month" } });
  assert.equal(Number(month.count), 39);
});

test("a renewal racing settlement cannot grow a settled hold or duplicate a refund", async () => {
  const row = await rollingDue();
  const results = await Promise.allSettled([extendVoiceConversationCredits(row.id, userId), finalizeVoiceReservation(row.id, 10)]);
  assert.ok(results.some(result => result.status === "fulfilled"));
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.status, "settled"); assert.equal(saved.settledCredits, 6);
  const month = await prisma.chatUsageBucket.findFirst({ where: { key: saved.subjectKey, period: "month" } });
  assert.equal(Number(month.count), 6);
  await assert.rejects(extendVoiceConversationCredits(row.id, userId), error => error.code === "VOICE_SESSION_ENDED");
});

test("completed task tombstones permit a long conversation without allowing a replay", async () => {
  const row = await reserve();
  const completed = Array.from({ length: 80 }, (_, n) => ({ id: `done-${n}`, textHash: "a".repeat(64), state: "sent", sourceId: randomUUID() }));
  await prisma.chatCreditReservation.update({ where: { id: row.id }, data: { reservationPayload: { ...row.reservationPayload, tasks: completed } } });
  await registerVoiceTask(row.id, "next-task", "Next question");
  await registerVoiceTask(row.id, "done-0", "Next question");
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.reservationPayload.tasks.length, 81); assert.equal(saved.reservationPayload.tasks[0].state, "sent");
});

test("real concurrent finalizers charge and refund wallet and voice budgets once", async () => {
  const row = await reserve();
  const budgetRows = await prisma.chatUsageBucket.findMany({ where: { period: { notIn: ["month", "day", "provider-cost-day", "provider-cost-month"] } } });
  assert.ok(budgetRows.length >= 3);
  await Promise.all(Array.from({ length: 6 }, () => finalizeVoiceReservation(row.id, 10)));
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.settledCredits, 6); assert.equal(saved.status, "settled");
  const retained = await prisma.chatUsageBucket.findMany({ where: { period: { notIn: ["month", "day", "provider-cost-day", "provider-cost-month"] } } });
  for (const bucket of retained) assert.equal(Number(bucket.count), 15);
  // The canonical subject key is opaque; read it back from the reservation.
  const month = await prisma.chatUsageBucket.findFirst({ where: { key: saved.subjectKey, period: "month" } });
  assert.equal(Number(month.count), 6);
});

test("a provider-budget refusal rolls back every wallet and subject write", async () => {
  const old = process.env.VOICE_PROVIDER_SECONDS_PER_DAY;
  process.env.VOICE_PROVIDER_SECONDS_PER_DAY = "1";
  try { await assert.rejects(reserve(), e => e.code === "VOICE_OPERATIONAL_LIMIT_REACHED"); }
  finally { if (old === undefined) delete process.env.VOICE_PROVIDER_SECONDS_PER_DAY; else process.env.VOICE_PROVIDER_SECONDS_PER_DAY = old; }
  assert.equal(await prisma.chatCreditReservation.count(), 0);
  assert.equal(await prisma.chatUsageBucket.count(), 0);
});

test("real durable evidence preserves final usage across a simulated lost response", async () => {
  const row = await reserve();
  await recordVoiceUsage(row.id, 10); await recordVoiceUsage(row.id, 20, true); await recordVoiceUsage(row.id, 30);
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.providerUsageSnapshot.seconds, 20); assert.equal(saved.providerUsageSnapshot.confirmed, true);
  await finalizeVoiceReservation(row.id, 20);
  await assert.rejects(finalizeVoiceReservation((await reserve()).id, -1));
});

test("an uncertain close returns unused wallet credits but retains provider exposure", async () => {
  const row = await reserve();
  await recordVoiceUsage(row.id, 10);
  await settleVoiceConversationCredits(row.id, 10, true, "observed_minimum", false);
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.settledCredits, 6); assert.equal(saved.lastError, "VOICE_PROVIDER_STOP_PENDING");
  const providerBuckets = await prisma.chatUsageBucket.findMany({ where: { period: { notIn: ["month", "day", "provider-cost-day", "provider-cost-month"] } } });
  for (const bucket of providerBuckets) assert.equal(Number(bucket.count), 60);
});

test("a late finalizer cannot clear a settled stop-pending row or increase its charge", async () => {
  const row = await reserve(); await recordVoiceUsage(row.id, 10);
  await settleVoiceConversationCredits(row.id, 10, true, "observed_minimum", false);
  const before = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  await Promise.all(Array.from({ length: 6 }, () => finalizeVoiceReservation(row.id, 20)));
  const after = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(after.settledCredits, 6); assert.equal(after.settledCostMicroUsd, before.settledCostMicroUsd);
  assert.deepEqual(after.providerUsageSnapshot, before.providerUsageSnapshot);
  assert.equal(after.lastError, "VOICE_PROVIDER_STOP_PENDING");
});

test("a final receipt arriving before grace settlement retains the exact charge and evidence", async () => {
  const row = await reserve(); await recordVoiceUsage(row.id, 20, true);
  await settleVoiceConversationCredits(row.id, 5, true, "observed_minimum", false);
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.settledCredits, 12); assert.equal(saved.providerUsageSnapshot.seconds, 20);
  assert.equal(saved.providerUsageSnapshot.confirmed, true); assert.equal(saved.lastError, null);
});

test("durable voice tasks bind exact questions and dispatch once over the existing receiver", async () => {
  const row = await reserve(); await registerVoiceTask(row.id, "delegation-1", "Question");
  const input = { delegationId: "delegation-1", conversationId: "chat-1", sourceId: randomUUID(), sourceText: "Question", answer: "Verified answer" };
  await assert.rejects(queueVoiceTaskResult(row.id, { ...input, delegationId: "forged" }), e => e.code === "VOICE_RESULT_MISMATCH");
  await assert.rejects(queueVoiceTaskResult(row.id, { ...input, sourceText: "Different question" }), e => e.code === "VOICE_RESULT_MISMATCH");
  await queueVoiceTaskResult(row.id, input); await queueVoiceTaskResult(row.id, input);
  const socket = new EventEmitter(); socket.OPEN = 1; socket.readyState = 1; let appends = 0;
  socket.send = value => { appends++; const command = JSON.parse(value); queueMicrotask(() => socket.emit("message", JSON.stringify({ type: "session.commentary.appended", client_event_id: command.event_id }))); };
  await dispatchVoiceTask(row.id, socket); await dispatchVoiceTask(row.id, socket);
  assert.equal(appends, 1);
  const stored = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(stored.reservationPayload.tasks[0].state, "sent"); assert.equal(stored.reservationPayload.conversationId, "chat-1");
  assert.equal(stored.reservationPayload.tasks[0].textHash.length, 64);
  assert.equal(stored.reservationPayload.tasks[0].text, undefined); assert.equal(stored.reservationPayload.tasks[0].answer, undefined);
  assert.ok(stored.reservationPayload.budgets); assert.ok(stored.reservationPayload.providerCostHold);
});

test("the research migration allows existing jobs and links new jobs to their durable source", async () => {
  const data = { perplexityJobId: randomUUID(), conversationId: "synthetic-chat", assistantMessageId: randomUUID(), modelId: "fixture", reservationId: randomUUID(), traceId: randomUUID() };
  const legacy = await prisma.perplexityAsyncJob.create({ data }); assert.equal(legacy.sourceUserMessageId, null);
  const linked = await prisma.perplexityAsyncJob.create({ data: { ...data, perplexityJobId: randomUUID(), assistantMessageId: randomUUID(), sourceUserMessageId: randomUUID() } });
  assert.ok(linked.sourceUserMessageId);
});

test("settlement removes undelivered answer content while preserving accounting references", async () => {
  const row = await reserve(); await registerVoiceTask(row.id, "queued-task", "Question");
  await queueVoiceTaskResult(row.id, { delegationId: "queued-task", conversationId: "chat-1", sourceId: randomUUID(), sourceText: "Question", answer: "Transient answer" });
  await settleVoiceConversationCredits(row.id, 10, true);
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(saved.reservationPayload.tasks[0].answer, undefined);
  assert.equal(saved.reservationPayload.tasks[0].id, "queued-task");
  assert.ok(saved.reservationPayload.providerCostHold);
});

test("database ownership excludes competing recovery processes and fences stale releases", async () => {
  const row = await reserve();
  const claims = await Promise.all(Array.from({ length: 6 }, () => claimVoiceRecoveryLease(row.id)));
  const winner = claims.find(Boolean); assert.ok(winner); assert.equal(claims.filter(Boolean).length, 1);
  assert.equal((await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } })).lastError, "VOICE_CLOSE_REQUESTED");
  await releaseVoiceRecoveryLease(row.id, "stale-token"); assert.equal(await claimVoiceRecoveryLease(row.id), null);
  await releaseVoiceRecoveryLease(row.id, winner); assert.ok(await claimVoiceRecoveryLease(row.id));
});

test("recovery closes an unknown append without replay and settlement discards its answer", async () => {
  const row = await reserve(); await registerVoiceTask(row.id, "unknown-task", "Question");
  await queueVoiceTaskResult(row.id, { delegationId: "unknown-task", conversationId: "chat-1", sourceId: randomUUID(), sourceText: "Question", answer: "Transient answer" });
  const saved = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  saved.reservationPayload.tasks[0].state = "dispatching";
  await prisma.chatCreditReservation.update({ where: { id: row.id }, data: { reservationPayload: saved.reservationPayload } });
  assert.ok(await claimVoiceRecoveryLease(row.id));
  const socket = new EventEmitter(); socket.OPEN = 1; socket.readyState = 1; socket.send = () => assert.fail("Unknown appends must not replay");
  await assert.rejects(dispatchVoiceTask(row.id, socket), error => error.code === "VOICE_SESSION_ENDED");
  await finalizeVoiceReservation(row.id, 15);
  const ended = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(ended.status, "settled"); assert.equal(ended.reservationPayload.tasks[0].state, "dispatching"); assert.equal(ended.reservationPayload.tasks[0].answer, undefined);
});

test("failed provider delivery discards its queued answer and cannot be dispatched twice", async () => {
  const row = await reserve(); await registerVoiceTask(row.id, "failed-task", "Question");
  await queueVoiceTaskResult(row.id, { delegationId: "failed-task", conversationId: "chat-1", sourceId: randomUUID(), sourceText: "Question", answer: "Transient answer" });
  const socket = new EventEmitter(); socket.OPEN = 1; socket.readyState = 1; let sends = 0;
  socket.send = () => { sends++; throw Error("Synthetic send failure"); };
  await assert.rejects(dispatchVoiceTask(row.id, socket), /Synthetic send failure/);
  await dispatchVoiceTask(row.id, socket); assert.equal(sends, 1);
  const failed = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(failed.reservationPayload.tasks[0].state, "failed"); assert.equal(failed.reservationPayload.tasks[0].answer, undefined);
});

test("a killed primary process is recovered by an independent receiver with one durable charge", { timeout: 25000 }, async () => {
  const row = await reserve();
  await registerVoiceTask(row.id, "recovered-task", "Question");
  await queueVoiceTaskResult(row.id, { delegationId: "recovered-task", conversationId: "chat-1", sourceId: randomUUID(), sourceText: "Question", answer: "Saved answer after primary loss" });
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 }); await once(server, "listening");
  const children = [];
  let appends = 0; let closes = 0;
  server.on("connection", socket => socket.on("message", data => {
    const event = JSON.parse(data.toString());
    if (event.type === "session.commentary.append") {
      appends++; assert.equal(event.content, "Saved answer after primary loss");
      setTimeout(() => socket.send(JSON.stringify({ type: "session.closed", usage: { seconds: 15 } })), 100);
    } else if (event.type === "session.close") {
      closes++;
      socket.send(JSON.stringify({ type: "session.closed", usage: { seconds: 15 } }));
    }
  }));
  async function child(mode) {
    const processChild = spawn(process.execPath, ["--conditions=react-server", "--experimental-test-module-mocks", "--no-warnings=ExperimentalWarning", "--import", "tsx", "tests/fixtures/voice-recovery-process.mjs"], {
      env: { ...process.env, VOICE_FIXTURE_MODE: mode, VOICE_FIXTURE_ID: row.id, VOICE_FIXTURE_SOCKET: `ws://127.0.0.1:${server.address().port}` },
      stdio: ["ignore", "ignore", "pipe", "ipc"], windowsHide: true,
    });
    children.push(processChild); let errors = ""; processChild.stderr.on("data", data => { errors += data.toString(); });
    await Promise.race([once(processChild, "message"), once(processChild, "exit").then(() => { throw Error(errors || "Recovery child exited before readiness"); }), new Promise((_, reject) => { const timer = setTimeout(() => reject(Error("Child readiness timeout")), 10000); timer.unref(); })]);
    return processChild;
  }
  try {
    const primary = await child("primary");
    await prisma.chatCreditReservation.update({ where: { id: row.id }, data: { providerRequestId: "fixture-session" } });
    await child("worker");
    for (let attempt = 0; attempt < 80 && server.clients.size === 0; attempt++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(server.clients.size, 1); assert.equal(closes, 0);
    const exit = once(primary, "exit"); primary.kill("SIGKILL"); await exit;
    const durable = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(durable.providerUsageSnapshot.seconds, 10);
    // Advance the persisted lease/deadline after the actual process kill.
    await prisma.chatCreditReservation.update({ where: { id: row.id }, data: { reservationPayload: { ...durable.reservationPayload, webLeaseUntil: new Date(0).toISOString(), closeAt: new Date(Date.now() + 15000).toISOString() }, providerRequestId: "fixture-session" } });
    let settled;
    for (let attempt = 0; attempt < 80; attempt++) {
      settled = await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } });
      if (settled.status === "settled") break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(settled.status, "settled"); assert.equal(settled.settledCredits, 9);
    assert.equal(appends, 0);
    assert.equal(closes, 1);
    assert.equal(settled.reservationPayload.tasks[0].answer, undefined);
    assert.equal(settled.providerUsageSnapshot.confirmed, true);
    await finalizeVoiceReservation(row.id, 15);
    assert.equal((await prisma.chatCreditReservation.findUniqueOrThrow({ where: { id: row.id } })).settledCredits, 9);
  } finally {
    for (const processChild of children) if (processChild.exitCode === null && processChild.signalCode === null) { const done = once(processChild, "exit"); processChild.kill("SIGKILL"); await done; }
    for (const socket of server.clients) socket.terminate(); await new Promise(resolve => server.close(resolve));
  }
});
