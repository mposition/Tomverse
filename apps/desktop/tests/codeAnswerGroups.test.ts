import assert from "node:assert/strict";
import test from "node:test";
import { showCodeAnswerSource } from "../src/code-answer-groups";
import type { Entry } from "../src/contract";

test("answer source appears once per turn and when the model changes", () => {
  const source = { cli: "Claude Code", model: "Haiku" } as const;
  const other = { cli: "Claude Code", model: "Sonnet" } as const;
  const entries: Entry[] = [
    { role: "user", text: "Start" },
    { role: "assistant", text: "First", source },
    { role: "plan" },
    { role: "assistant", text: "Next", source },
    { role: "assistant", text: "Changed", source: other },
    { role: "user", text: "Continue" },
  ];
  assert.equal(showCodeAnswerSource(entries, 1, source), true);
  assert.equal(showCodeAnswerSource(entries, 3, source), false);
  assert.equal(showCodeAnswerSource(entries, 4, other), true);
  assert.equal(showCodeAnswerSource(entries, 6, other), true);
});
