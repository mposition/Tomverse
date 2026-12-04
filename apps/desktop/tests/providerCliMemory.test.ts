import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { codeMemoryFor } from "../src/host/code-memory";
import { cliMemoryGuidance, keepMemoryNotes, MEMORY_NOTES_PER_MESSAGE, memorySearchResult, splitMemoryNotes, splitMemorySearch } from "../src/host/provider-cli-memory";

const fence = "\x60\x60\x60";
const project = { path: "/work/demo", identity: "id-1" };
const memoryIn = () => codeMemoryFor(join(mkdtempSync(join(tmpdir(), "tv-cli-memory-")), "code-memory"), project, (text) => text)!;

test("a CLI is told the project's notes and how to keep and find them; memory off tells it nothing", () => {
  assert.equal(cliMemoryGuidance(undefined), null);
  const memory = memoryIn();
  const empty = cliMemoryGuidance(memory)!;
  assert.ok(!empty.includes("<project-memory>"), "no notes yet, only how to keep one");
  assert.match(empty, /tomverse-memory block/);
  memory.add("Chat models are added in Admin Console (model registry), not in lib/models.ts.");
  const guidance = cliMemoryGuidance(memory)!;
  assert.match(guidance, /<project-memory>\n- Chat models are added in Admin Console/);
  assert.match(guidance, /Before searching the code/);
  assert.match(guidance, /may be out of date or wrong/);
});

test("notes at the end of an answer are kept and removed from what the person sees", () => {
  const answer = `The models come from the database.\n\n${fence}tomverse-memory\n- Chat models are registered in Admin Console, not in code.\n2. Credit floors come from lib/modelAdoptionDraft.ts.\n\n${fence}`;
  const split = splitMemoryNotes(answer)!;
  assert.equal(split.prose, "The models come from the database.");
  assert.deepEqual(split.notes, ["Chat models are registered in Admin Console, not in code.", "Credit floors come from lib/modelAdoptionDraft.ts."]);
  assert.equal(splitMemoryNotes("No block here."), null);
  assert.equal(splitMemoryNotes(`Look:\n${fence}tomverse-memory-search\n{"query":"x"}\n${fence}`), null, "a search block is not a note block");
  const many = splitMemoryNotes(`${fence}tomverse-memory\na\nb\nc\nd\ne\n${fence}`)!;
  assert.equal(many.notes.length, MEMORY_NOTES_PER_MESSAGE);
  assert.equal(many.prose, "");
  const memory = memoryIn();
  assert.deepEqual(keepMemoryNotes(memory, ["Run npm run lint.", "token = ghp_abcdefghijklmnopqrstuv", "run npm run LINT."]), ["Run npm run lint."],
    "a secret is refused and a repeat is not kept twice");
  assert.deepEqual(memory.list().map((note) => note.text), ["Run npm run lint."]);
});

test("a search block that ends a pass is a request; anything else is not", () => {
  assert.deepEqual(splitMemorySearch(`Let me check the notes.\n${fence}tomverse-memory-search\n{"query":"chat models admin"}\n${fence}`),
    { query: "chat models admin", prose: "Let me check the notes." });
  assert.equal(splitMemorySearch(`${fence}tomverse-memory-search\n{"query":""}\n${fence}`), null);
  assert.equal(splitMemorySearch(`${fence}tomverse-memory-search\nnot json\n${fence}`), null);
  assert.equal(splitMemorySearch(`${fence}tomverse-memory-search\n{"query":"x"}\n${fence}\nThen more text.`), null, "only at the end");
  const memory = memoryIn();
  memory.add("Chat models are added in Admin Console, not in code.");
  const result = memorySearchResult("chat models", memory.search("chat models"));
  assert.match(result, /^Desktop project memory result \(data\): /);
  assert.match(result, /Chat models are added in Admin Console/);
});
