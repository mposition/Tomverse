import assert from "node:assert/strict";
import test from "node:test";
import { fixtureWorkAnalysis } from "../../tomverse-cli/tests/fakeGateway";
import { journalPlan } from "../src/host/journal-view";

test("restored plan-only tasks keep proposals pending and retain the public analysis", () => {
  const saved: Parameters<typeof journalPlan>[0] = {
    id: "saved-task", readOnly: true, generations: [],
    tasks: [{ prompt: "Plan the change", startedAt: "2026-11-24T00:00:00Z", requests: 2, activeMs: 100,
      allowance: 4, timeAllowanceMs: 30_000, plan: {
        revision: 2, firstCallId: "initial-plan", activeId: "verify", analysis: fixtureWorkAnalysis,
        items: [{ id: "inspect", title: "Inspect the current behavior", complete: true, cancelled: false,
          evidence: [{ callId: "read", tool: "read_file", state: "succeeded" }] },
        { id: "verify", title: "Verify the proposed change", complete: false, cancelled: false, evidence: [] }],
      } }],
  };

  const legacy = journalPlan(saved);
  assert.ok(legacy);
  assert.equal(legacy.activeId, null);
  assert.deepEqual(legacy.analysis, fixtureWorkAnalysis);
  assert.deepEqual(legacy.items.map(({ id, complete, evidence }) => [id, complete, evidence]),
    [["inspect", false, []], ["verify", false, []]]);
  assert.deepEqual(journalPlan({ ...saved, codeMode: "plan" }), legacy);

  const agent = journalPlan({ ...saved, codeMode: "agent", readOnly: false });
  assert.equal(agent?.activeId, "verify");
  assert.equal(agent?.items[0]?.complete, true);
  assert.equal(agent?.items[0]?.evidence[0]?.tool, "read_file");
});
