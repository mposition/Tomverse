import assert from "node:assert/strict";
import test from "node:test";

import { amuxCardBodyTexts, parseAmuxCardBody, withAmuxCardBodyTexts } from "../lib/amux/cardBodyCore.ts";

// Owner decision 2026-12-05: the worker's brief.md and the DM's CONTEXT.md
// carry the Task's approved card body, whole (lib/amux/cardBodyCore.ts).

test("a card body keeps its four fields and drops what is not text", () => {
  assert.deepEqual(parseAmuxCardBody({ problem: " Why. ", scopeIn: ["a", "", 3, "b"], scopeOut: "x",
    completionCriteria: ["done"], extra: true }),
  { problem: "Why.", scopeIn: ["a", "b"], scopeOut: [], completionCriteria: ["done"] });
  for (const value of [null, "text", [], {}, { problem: " ", scopeIn: [] }]) assert.equal(parseAmuxCardBody(value), null);
});

test("the texts go out and come back in the same order, so a plan id resolves in every field", () => {
  const body = { problem: null, scopeIn: ["see c1"], scopeOut: ["not c2"], completionCriteria: ["c1 and c2"] };
  const texts = amuxCardBodyTexts(body);
  assert.deepEqual(texts, ["", "see c1", "not c2", "c1 and c2"]);
  assert.deepEqual(withAmuxCardBodyTexts(body, texts.map((text) => text.replaceAll("c1", "AMUX-1"))),
    { problem: null, scopeIn: ["see AMUX-1"], scopeOut: ["not c2"], completionCriteria: ["AMUX-1 and c2"] });
});
