import assert from "node:assert/strict";
import test from "node:test";
import { settlePlanEvidence, startPlanEvidence, taskPlanInput, taskPlanSchema, toolPlanOutcome, updateTaskPlan } from "../src/task-plan";

const inspect = { id: "inspect", title: "Inspect the implementation" };
const check = { id: "verify", title: "Verify the change" };

test("Order and completion follow the revision and evidence from the active task", () => {
    const input = { revision: 0, items: [inspect, check], activeId: "inspect" };
    assert.equal(taskPlanInput.safeParse({ ...input, model: "invented" }).success, false);
    assert.equal(updateTaskPlan(undefined, { ...input, items: [inspect, inspect] }, "call_first").plan, undefined);
    const plan = updateTaskPlan(undefined, input, "call_first").plan!;
    const completedUpdate = { revision: 1, items: [check, inspect], activeId: "verify", completeId: "inspect" };
    assert.equal(updateTaskPlan(plan, { ...completedUpdate, revision: 0 }, "call_stale").plan, undefined);
    assert.equal(updateTaskPlan(plan, completedUpdate, "call_without_evidence").plan, undefined);
    assert.equal(startPlanEvidence(plan, "call_read", "read_file", "running", { model: "actual-model", requestSeq: 1 }), true);
    assert.equal(settlePlanEvidence(plan, "call_not_issued", "succeeded"), false);
    assert.equal(settlePlanEvidence(plan, "call_read", "succeeded"), true);
    assert.equal(settlePlanEvidence(plan, "call_read", "failed"), false);
    const updated = updateTaskPlan(plan, completedUpdate, "call_complete").plan!;
    assert.deepEqual(updated.items.map(({ id, complete }) => [id, complete]), [["verify", false], ["inspect", true]]);
    assert.deepEqual(updated.items[1]!.evidence[0]!.assignment, { model: "actual-model", requestSeq: 1 });
    assert.equal(startPlanEvidence(updated, "call_read", "read_file", "running"), false);
    const shortened = updateTaskPlan(updated, { revision: 2, items: [inspect], activeId: null }, "call_cancel").plan!;
    assert.equal(shortened.items[1]!.cancelled, true);
    assert.equal(taskPlanSchema.safeParse({ ...shortened, items: [shortened.items[0], shortened.items[0]] }).success, false);
});

test("Command errors and an unconfirmed process tree cannot complete a task", () => {
    const plan = updateTaskPlan(undefined, { revision: 0, items: [check], activeId: "verify" }, "call_plan").plan!;
    const completion = { revision: 1, items: [check], activeId: null, completeId: "verify" };
    assert.equal(startPlanEvidence(plan, "call_command", "run_command", "approval"), true);
    assert.equal(updateTaskPlan(plan, completion, "call_waiting").plan, undefined);
    assert.equal(settlePlanEvidence(plan, "call_command", toolPlanOutcome("run_command", { status: "ok", exitCode: 7 })), true);
    assert.equal(updateTaskPlan(plan, completion, "call_failed").plan, undefined);
    assert.equal(startPlanEvidence(plan, "call_read", "read_file", "running"), true);
    assert.equal(settlePlanEvidence(plan, "call_read", "succeeded"), true);
    assert.equal(updateTaskPlan(plan, completion, "call_incomplete").plan, undefined);
    assert.equal(toolPlanOutcome("run_command", { status: "ok", exitCode: 0, residualProcesses: [123] }), "unconfirmed");
    assert.equal(toolPlanOutcome("run_command", { status: "ok", exitCode: 0, processTreeChecked: false }), "unconfirmed");
});
