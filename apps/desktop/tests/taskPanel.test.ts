import assert from "node:assert/strict";
import test from "node:test";
import type { Task } from "../src/contract";
import {
  planCounts, plannedLabel, readTaskPanelOpen, reviewLine, TASK_PANEL_PREFERENCE, taskListLine, taskListState, taskPanelMode, writeTaskPanelOpen,
} from "../src/renderer/task-panel";

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), values };
}

function task(fields: Record<string, unknown>): Task {
  return { status: "completed", entries: [], transmission: [], changes: [], checks: [], ...fields } as unknown as Task;
}

const plan = (complete: boolean[]) => ({ items: complete.map((done, index) => ({ id: String(index), title: "Step " + index, complete: done, evidence: [] })) });

test("the task status panel starts open and keeps the person's choice", () => {
  const storage = memoryStorage();
  assert.equal(readTaskPanelOpen(storage), true);
  writeTaskPanelOpen(storage, false);
  assert.equal(storage.values.get(TASK_PANEL_PREFERENCE), "closed");
  assert.equal(readTaskPanelOpen(storage), false);
  writeTaskPanelOpen(storage, true);
  assert.equal(readTaskPanelOpen(storage), true);
  // Storage that refuses (a locked-down profile) leaves the panel open and does not throw.
  const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.equal(readTaskPanelOpen(refusing), true);
  assert.doesNotThrow(() => writeTaskPanelOpen(refusing, false));
});

test("a narrow window or an open browser turns the panel into a drawer", () => {
  assert.equal(taskPanelMode(false, false), "column");
  assert.equal(taskPanelMode(true, false), "drawer");
  assert.equal(taskPanelMode(false, true), "drawer");
});

test("plan progress counts native rows and reported steps alike", () => {
  assert.deepEqual(planCounts([{ complete: true }, { complete: false }, { status: "completed" }, { status: "in_progress" }]), { done: 2, total: 4 });
  assert.equal(plannedLabel("Planned the work · {done}/{total}", [{ complete: true }, { complete: false }], "en"), "Planned the work · 1/2");
});

test("the conversation keeps one line for the task list, in the reader's language", () => {
  const native = task({ plan: plan([true, true, true, false, false, false]) });
  assert.equal(taskListLine(native, "ko"), "계획을 세웠습니다 · 3/6");
  assert.equal(taskListLine(native, "en"), "Planned the work · 3/6");
  assert.ok(taskListState(native).native);

  const reported = task({ entries: [
    { role: "user", text: "Fix the search" },
    { role: "assistant", text: "```tomverse-tasks\n[x] Read the code\n[~] Fix the query\n[ ] Run the tests\n```\nWorking on it." },
  ] });
  assert.equal(taskListLine(reported, "en"), "Planned the work · 1/3");
  assert.equal(taskListState(reported).reported?.rows?.length, 3);

  // A finished request with no list says nothing in the conversation; a running one says it is waiting.
  const bare = task({ entries: [{ role: "user", text: "Explain this file" }] });
  assert.equal(taskListLine(bare, "en"), null);
  assert.equal(taskListLine({ ...bare, status: "running" }, "en"), "Waiting for the task list");
  // A question to the person has no list line.
  assert.equal(taskListLine({ ...reported, status: "clarification" }, "en"), null);
});

test("the review's line says where it stands", () => {
  assert.equal(reviewLine({ status: "running", route: "api" }, "en"), "Independent code review · Reviewing changes…");
  assert.equal(reviewLine({ status: "skipped", route: "api" }, "en"), "Independent code review · Review skipped.");
  const result = { summary: "", findings: [{ file: "a.ts", severity: "high", description: "Bug" }] };
  assert.equal(reviewLine({ status: "done", route: "cli", reviewer: "Codex", result } as never, "en"), "Independent code review · Findings · 1");
  assert.equal(reviewLine({ status: "done", route: "cli", reviewer: "Codex", result: { summary: "", findings: [] } } as never, "en"),
    "Independent code review · The reviewer reported no issues.");
});
