import test from "node:test";
import assert from "node:assert/strict";
import { codeTurnAnswers } from "../src/renderer/codeTurnAnswers";
import type { Entry } from "../src/contract";

const user = (text: string): Entry => ({ role: "user", text });
const answer = (text: string): Entry => ({ role: "assistant", text });
const event = (text: string): Entry => ({ role: "event", text }) as Entry;

test("one copy per finished turn holds every answer of that turn, under the turn's last answer", () => {
  const entries = [
    user("Fix the build"), answer("Looking at the failure."), event("Ran npm test"), answer("It was a missing import."), event("Edited a file"),
    user("Thanks, now the docs"), answer("Updated the README."),
  ];
  const turns = codeTurnAnswers(entries, new Map(), false);
  assert.deepEqual([...turns], [
    [3, "Looking at the failure.\n\nIt was a missing import."],
    [6, "Updated the README."],
  ]);
});

test("the turn still running gets no copy yet; earlier turns keep theirs", () => {
  const entries = [user("First"), answer("Done."), user("Second"), answer("Working on it")];
  assert.deepEqual([...codeTurnAnswers(entries, new Map(), true)], [[1, "Done."]]);
});

test("an answer's reported task list is left out, and empty answers or turns have no copy", () => {
  const entries = [user("Plan it"), answer("```tasks\n...\n```\nHere is the result."), answer("   "), user("Again"), event("Stopped")];
  const turns = codeTurnAnswers(entries, new Map([[1, "Here is the result."]]), false);
  assert.deepEqual([...turns], [[1, "Here is the result."]]);
  assert.equal(codeTurnAnswers(entries, new Map([[1, ""]]), false).size, 0);
});
