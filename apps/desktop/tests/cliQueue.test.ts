import assert from "node:assert/strict";
import test from "node:test";
import { CLI_QUEUE_LIMIT, changeCliQueue, cliQueueStep, newCliQueueId, readCliQueue, writeCliQueue, type CliQueueItem } from "../src/renderer/cli-queue";

const ids = (...values: string[]) => { let at = 0; return () => values[at++] ?? "q-ffffffff"; };
const texts = (items: CliQueueItem[] | null) => items?.map(({ text }) => text);

test("messages written during a CLI turn keep their order through edits, moves and removals", () => {
  let items: CliQueueItem[] = [];
  items = changeCliQueue(items, { kind: "add", text: "first" }, ids("q-00000001"))!;
  items = changeCliQueue(items, { kind: "add", text: "second" }, ids("q-00000002"))!;
  items = changeCliQueue(items, { kind: "add", text: "third" }, ids("q-00000003"))!;
  assert.deepEqual(texts(items), ["first", "second", "third"]);
  assert.deepEqual(texts(changeCliQueue(items, { kind: "edit", itemId: "q-00000002", text: "second, edited" })), ["first", "second, edited", "third"]);
  assert.deepEqual(texts(changeCliQueue(items, { kind: "move", itemId: "q-00000003", direction: -1 })), ["first", "third", "second"]);
  assert.deepEqual(texts(changeCliQueue(items, { kind: "remove", itemId: "q-00000001" })), ["second", "third"]);
  // "Send now" puts one message first; the rest keep their order behind it.
  assert.deepEqual(texts(changeCliQueue(items, { kind: "front", itemId: "q-00000003" })), ["third", "first", "second"]);
  assert.deepEqual(texts(changeCliQueue(items, { kind: "front", itemId: "q-00000001" })), ["first", "second", "third"]);
});

test("a change that does not apply leaves the queue as it was", () => {
  const items = [{ id: "q-00000001", text: "first" }, { id: "q-00000002", text: "second" }];
  assert.equal(changeCliQueue(items, { kind: "add", text: "   " }), null);
  assert.equal(changeCliQueue(items, { kind: "edit", itemId: "q-00000001", text: "" }), null);
  assert.equal(changeCliQueue(items, { kind: "edit", itemId: "q-0000000f", text: "other" }), null);
  assert.equal(changeCliQueue(items, { kind: "move", itemId: "q-00000001", direction: -1 }), null);
  assert.equal(changeCliQueue(items, { kind: "move", itemId: "q-00000002", direction: 1 }), null);
  assert.equal(changeCliQueue(items, { kind: "remove", itemId: "q-0000000f" }), null);
  const full = Array.from({ length: CLI_QUEUE_LIMIT }, (_, index) => ({ id: `q-${index.toString(16).padStart(8, "0")}`, text: String(index) }));
  assert.equal(changeCliQueue(full, { kind: "add", text: "one more" }), null);
  // A new id never repeats one already queued.
  assert.deepEqual(changeCliQueue(items, { kind: "add", text: "third" }, ids("q-00000001", "q-00000003"))?.map(({ id }) => id),
    ["q-00000001", "q-00000002", "q-00000003"]);
  assert.match(newCliQueueId(), /^q-[0-9a-f]{8}$/);
});

test("the queue continues only after a turn that completed, or after the person asked to send now", () => {
  const ready = { items: 2, running: false, armed: true, released: false, status: "completed", canContinue: true };
  assert.equal(cliQueueStep(ready), "send");
  assert.equal(cliQueueStep({ ...ready, items: 0 }), "wait");
  assert.equal(cliQueueStep({ ...ready, running: true }), "wait", "nothing is sent while the CLI still runs its turn");
  assert.equal(cliQueueStep({ ...ready, canContinue: false }), "wait", "a moment without a model to continue with is not a decision");
  for (const status of ["stopped", "failed", "unknown"]) {
    assert.equal(cliQueueStep({ ...ready, status }), "hold", `a ${status} turn keeps the queue for the person`);
    assert.equal(cliQueueStep({ ...ready, status, released: true }), "send", `send now continues after the ${status} turn`);
  }
  assert.equal(cliQueueStep({ ...ready, armed: false }), "hold", "a queue left from an earlier window is not sent by itself");
});

test("the queue is saved with the drafts and a damaged entry is ignored", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); } };
  const global = globalThis as { localStorage?: unknown };
  const previous = global.localStorage;
  global.localStorage = storage;
  try {
    const items = [{ id: "q-00000001", text: "first" }, { id: "q-00000002", text: "second" }];
    writeCliQueue("account", "project:s-20261204-101010-abcdef", items);
    assert.deepEqual(readCliQueue("account", "project:s-20261204-101010-abcdef"), items);
    assert.deepEqual(readCliQueue("other-account", "project:s-20261204-101010-abcdef"), []);
    const [key] = [...values.keys()];
    values.set(key!, JSON.stringify([{ id: "bad", text: "x" }, { id: "q-00000003", text: "" }, { id: "q-00000004", text: "kept" }, "junk"]));
    assert.deepEqual(readCliQueue("account", "project:s-20261204-101010-abcdef"), [{ id: "q-00000004", text: "kept" }]);
    values.set(key!, "{not json");
    assert.deepEqual(readCliQueue("account", "project:s-20261204-101010-abcdef"), []);
    writeCliQueue("account", "project:s-20261204-101010-abcdef", []);
    assert.equal(values.size, 0, "an empty queue leaves nothing behind");
  } finally { global.localStorage = previous; }
});
