import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mock, test } from "node:test";

// Owner decision 2026-12-08: a plan approval scores a Task whose path runs
// through an earlier approval when the whole path is already assessed. The
// check reads only, answers false for a path that is not ready, and throws
// any other refusal.

const ROOT = resolve(import.meta.dirname, "..", "..");
const mod = (relative: string) => pathToFileURL(resolve(ROOT, relative)).href;

mock.module(mod("lib/prisma.ts"), { namedExports: { prisma: {} } });

const digestKey = { digestKeyId: "digest-key-01", digestKey: Buffer.alloc(32, 7) };
const digest = "d".repeat(64);
const node = (id: string, level: string, parentId: string | null) => ({
  id, level, state: "active", parentId, revision: 1,
  contentDigest: digest, contentDigestKeyId: "digest-key-01" });
const nodes: Record<string, ReturnType<typeof node>> = {
  "node-feature": node("node-feature", "feature", "node-epic"),
  "node-epic": node("node-epic", "epic", "node-initiative"),
  "node-initiative": node("node-initiative", "initiative", null),
};
const task = { id: "card-task", cardType: "task", status: "backlog",
  sourceSystem: "admin-idea-v4", revision: 0, v4BodyDigest: digest,
  v4BodyDigestKeyId: "digest-key-01", v4SourceApprovalId: "decision-1",
  parentFeatureNodeId: "node-feature", parentStoryCardId: null };
const assessment = (subject: string, metrics: Record<string, number>,
  revision = 1) => ({ id: `assessment-${subject}`, nodeId: subject, cardId: null,
  subjectRevision: revision, subjectDigest: digest, subjectDigestKeyId: "digest-key-01",
  metrics, uncertainty: "low", evidenceAsOf: new Date("2026-11-21T12:00:00Z"),
  confirmationDigest: digest, assessmentVersion: 1 });
const taskMetrics = { contribution: 4, urgency: 2, dependencyUnlock: 1,
  workerCoverage: 2, effort: 2, deliveryRisk: 1 };

let assessments: Record<string, ReturnType<typeof assessment> | null>;
let writes: string[];
const fakeTx = () => ({
  amuxWorkItem: { findUnique: async ({ where }: { where: { id: string } }) =>
    where.id === task.id ? task : null },
  amuxIdeaUnitDecision: { findUnique: async () => ({ state: "consumed",
    action: "register_card", registeredWorkItemId: task.id }) },
  amuxPortfolioNode: { findUnique: async ({ where }: { where: { id: string } }) =>
    nodes[where.id] ?? null },
  amuxPortfolioAssessment: {
    findFirst: async ({ where }: { where: { nodeId?: string; cardId?: string } }) =>
      assessments[where.nodeId ?? where.cardId!] ?? null,
    create: async () => { writes.push("assessment"); },
  },
  amuxPortfolioScoreSnapshot: { create: async () => { writes.push("score"); } },
  adminAuditLog: { create: async () => { writes.push("audit"); } },
});
const reset = () => {
  writes = [];
  assessments = {
    "node-initiative": assessment("node-initiative", { value: 3 }),
    "node-epic": assessment("node-epic", { value: 3 }),
    "node-feature": assessment("node-feature", { value: 3 }),
    "card-task": assessment("card-task", taskMetrics, 0),
  };
};

const ready = async (taskId = task.id) => {
  const { amuxPortfolioScoreReadyInTx } = await import(mod("lib/amux/portfolioScoreService.ts"));
  return amuxPortfolioScoreReadyInTx(fakeTx() as never,
    { actorUserId: "owner-1", taskId, digestKey });
};

test("a Task whose whole path is assessed is ready, and nothing is written", async () => {
  reset();
  assert.equal(await ready(), true);
  assert.deepEqual(writes, []);
});

test("a path subject with no current assessment is not ready", async () => {
  reset();
  assessments["node-epic"] = null;
  assert.equal(await ready(), false);
  reset();
  // An assessment of an older revision of the Feature is not current.
  assessments["node-feature"] = assessment("node-feature", { value: 3 }, 0);
  assert.equal(await ready(), false);
  reset();
  assert.equal(await ready("card-missing"), false);
  assert.deepEqual(writes, []);
});

test("a refusal other than not_ready is thrown, not read as not ready", async () => {
  reset();
  assessments["node-initiative"] = assessment("node-initiative", { value: 9 });
  await assert.rejects(ready(), (error: { code?: string }) =>
    error.code === "integrity_unavailable");
});
