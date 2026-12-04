import assert from "node:assert/strict";
import test from "node:test";
import { nextStep } from "../src/renderer/nextStep";

const base: Parameters<typeof nextStep>[0] = { id: "task", status: "completed", changes: [], checks: [] };
const change = { path: "a.ts" } as never;

test("a finished task proposes the follow-up that fits its evidence", () => {
  assert.equal(nextStep({ ...base, status: "failed" }), "retry");
  assert.equal(nextStep({ ...base, status: "unknown" }), "retry");
  assert.equal(nextStep({ ...base, status: "blocked" }), "retry");
  assert.equal(nextStep({ ...base, status: "stopped" }), "continueStopped");
  assert.equal(nextStep(base), "planNext");
  assert.equal(nextStep({ ...base, changes: [change], readOnly: true }), "planNext");
  assert.equal(nextStep({ ...base, changes: [change] }), "runChecks");
  assert.equal(nextStep({ ...base, changes: [change], checks: [{ state: "ok", exitCode: 1 }] as never }), "fixChecks");
  assert.equal(nextStep({ ...base, changes: [change], checks: [{ state: "ok", exitCode: 0 }, { state: "started" }] as never }), "runChecks");
  assert.equal(nextStep({ ...base, changes: [change], checks: [{ state: "ok", exitCode: 0 }] as never }), "reviewChanges");
});

test("no suggestion while a task is active, waiting for the user, or not saved", () => {
  for (const status of ["starting", "running", "approval", "stopping", "clarification"] as const) assert.equal(nextStep({ ...base, status }), null);
  assert.equal(nextStep({ ...base, id: null }), null);
  assert.equal(nextStep({ ...base, unreadable: true }), null);
  assert.equal(nextStep({ ...base, status: "blocked", quota: { source: "tomverse_api" } as never }), null);
});
