import assert from "node:assert/strict";
import test from "node:test";
import { createTranscript } from "../src/host/provider-cli-transcript";
import { splitTaskProposals, TASK_PROPOSAL_GUIDANCE } from "../src/host/provider-cli-task";

const NL = String.fromCharCode(10);
const block = (value: unknown) => ["```tomverse-task", typeof value === "string" ? value : JSON.stringify(value), "```"].join(NL);

test("a tomverse-task block becomes a proposal and leaves the answer text", () => {
  const message = ["Fixed the button.", "", block({ title: "Widen the sidebar", prompt: "Fix the sidebar width in code-projects.css." })].join(NL);
  assert.deepEqual(splitTaskProposals(message), {
    text: "Fixed the button.", newTasks: [{ title: "Widen the sidebar", prompt: "Fix the sidebar width in code-projects.css." }],
  });
});

test("an invalid block stays visible and only three proposals become cards", () => {
  for (const bad of ["{not json", { title: "", prompt: "x" }, { title: "t", prompt: "p", start: true }, { title: "x".repeat(81), prompt: "p" }]) {
    const message = "Answer" + NL + block(bad);
    assert.deepEqual(splitTaskProposals(message), { text: message, newTasks: [] });
  }
  const four = ["Answer", ...[1, 2, 3, 4].map((n) => block({ title: "Task " + n, prompt: "Brief " + n }))].join(NL);
  const split = splitTaskProposals(four);
  assert.equal(split.newTasks.length, 3);
  assert.match(split.text, /Task 4/);
  assert.deepEqual(splitTaskProposals("No block here."), { text: "No block here.", newTasks: [] });
});

test("the transcript keeps proposals on the assistant entry and cleans their text", () => {
  const transcript = createTranscript((text) => text.replaceAll("SECRET", "[removed]"));
  transcript.apply({ type: "message", id: "m1", text: block({ title: "Rotate SECRET", prompt: "Use SECRET nowhere." }) });
  assert.deepEqual(transcript.entries, [{ role: "assistant", text: "", newTasks: [{ title: "Rotate [removed]", prompt: "Use [removed] nowhere." }] }]);
});

test("the guidance tells the agent the person starts the task", () => {
  assert.match(TASK_PROPOSAL_GUIDANCE, /tomverse-task/);
  assert.match(TASK_PROPOSAL_GUIDANCE, /nothing starts until the person opens it/);
});
