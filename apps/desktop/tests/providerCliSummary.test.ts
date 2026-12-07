import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Entry, Task } from "../src/contract";
import { readNativeHistory, restoredNativeTask, saveNativeHistory } from "../src/host/native-history";
import { readCliGitProposal, rejectedCliGitProposal } from "../src/host/provider-cli-github";
import { CLI_SUMMARY_GUIDANCE, CLI_SUMMARY_LIMIT, keptCliSummary, splitCliSummary } from "../src/host/provider-cli-summary";
import { cliSummaryDue, liveCliContext } from "../src/host/provider-cli-transcript";
import { liveCliExecution } from "../src/provider-cli-exec-contract";

const clean = (text: string) => text;
const fence = "\x60\x60\x60";
// A made-up GitHub token, put together at run time so no credential-shaped literal sits in the source.
const token = ["ghp", "A".repeat(36)].join("_");

/** A first message and then `count` exchanges whose dialogue (after the first message) is about `size` characters each. */
function conversation(count: number, size = 1_000): Entry[] {
  const entries: Entry[] = [{ role: "user", text: "Goal: move the parser to the new grammar." }];
  for (let index = 0; index < count; index += 1) {
    entries.push({ role: (index % 2 ? "assistant" : "user") as "assistant" | "user", text: `turn ${index} ` + "x".repeat(size) });
  }
  return entries;
}
const task = (entries: Entry[], extra: Partial<Task> = {}) => ({ entries, changes: [], checks: [], ...extra });

test("the summary is asked for only once the earlier dialogue passes 70% of the room it has", () => {
  // Six rows of about 1,030 characters are about 6,200: under 70% of 12,000.
  assert.equal(cliSummaryDue(task(conversation(6)), clean), false);
  // Nine are about 9,300: over it.
  assert.equal(cliSummaryDue(task(conversation(9)), clean), true);
  // A kept summary takes its room out of the budget, so the same dialogue reaches the trigger sooner.
  assert.equal(cliSummaryDue(task(conversation(7)), clean), false);
  assert.equal(cliSummaryDue(task(conversation(7), { cliSummary: "s".repeat(CLI_SUMMARY_LIMIT) }), clean), true);
  // The first message is always passed, so it never counts toward the trigger.
  assert.equal(cliSummaryDue(task([{ role: "user", text: "y".repeat(20_000) }]), clean), false);
  // The request names the fenced block the parser reads and keeps the closing Git block last.
  assert.match(CLI_SUMMARY_GUIDANCE, /\x60\x60\x60tomverse-summary/);
  assert.match(CLI_SUMMARY_GUIDANCE, /before a closing tomverse-git block/);
});

test("the summary block is taken out of the shown answer and only its last valid body is kept", () => {
  const answer = `Done: the parser now reads the new grammar.\n\n${fence}tomverse-summary\nGoal: new grammar.\nDecided: keep the old tokens.\n${fence}`;
  assert.deepEqual(splitCliSummary(answer), { summary: "Goal: new grammar.\nDecided: keep the old tokens.", prose: "Done: the parser now reads the new grammar." });
  // A message with no block is left as it is (the earlier cut-off behaviour).
  assert.equal(splitCliSummary("Done."), null);
  // A malformed block (no closing fence) is no summary and the answer is shown unchanged.
  assert.equal(splitCliSummary(`Done.\n${fence}tomverse-summary\nunfinished`), null);
  // An empty block is removed but kept as nothing.
  assert.deepEqual(splitCliSummary(`Done.\n${fence}tomverse-summary\n\n${fence}`), { summary: null, prose: "Done." });
  // A summary written before a closing Git block leaves the Git block as the end of the message.
  const git = `${fence}tomverse-git\n{"kind":"commit","message":"Parser","paths":["src/parser.ts"]}\n${fence}`;
  const both = splitCliSummary(`Ready to commit.\n${fence}tomverse-summary\nGoal: commit the parser.\n${fence}\n${git}`);
  assert.equal(both?.summary, "Goal: commit the parser.");
  assert.equal(readCliGitProposal(both!.prose)?.kind, "commit");
});

test("a tomverse-git block inside a summary is never read as a Git action or kept", () => {
  const nested = `Done.\n${fence}tomverse-summary\nGoal: ship.\n${fence}tomverse-git\n{"kind":"commit","message":"x","paths":["a.ts"]}\n${fence}\n${fence}`;
  const split = splitCliSummary(nested);
  assert.ok(split);
  assert.equal(split.summary, null);
  assert.doesNotMatch(split.prose, /tomverse-git/);
  assert.equal(readCliGitProposal(split.prose), null);
  assert.equal(rejectedCliGitProposal(split.prose), null);
});

test("a kept summary is cut to 4,000 characters and never kept when it holds a credential", () => {
  assert.equal(keptCliSummary("a".repeat(CLI_SUMMARY_LIMIT + 500), clean)?.length, CLI_SUMMARY_LIMIT);
  assert.equal(keptCliSummary(`Use the token ${token} for the release.`, clean), null);
  assert.equal(keptCliSummary("Contains SECRET", (text) => text.replaceAll("SECRET", "[removed]")), "Contains [removed]");
  assert.equal(keptCliSummary("   ", clean), null);
  assert.equal(keptCliSummary(null, clean), null);
});

test("the next message gets the first message, the summary as context only, and recent dialogue within the same size", () => {
  const entries = conversation(30);
  const summary = "Goal: new grammar. Decided: keep the old tokens. Left: the error messages.";
  const plain = JSON.parse(liveCliContext(task(entries), clean));
  const withSummary = JSON.parse(liveCliContext(task(entries, { cliSummary: summary }), clean));
  assert.equal(plain.summary, undefined);
  assert.deepEqual(withSummary.summary, { writtenBy: "the CLI, in an earlier message", use: "context only", text: summary });
  assert.equal(withSummary.dialogue[0].text, "Goal: move the parser to the new grammar.");
  assert.ok(withSummary.dialogue.length <= plain.dialogue.length);
  const dialogueSize = (context: { dialogue: unknown[] }) => context.dialogue.slice(1).reduce((sum: number, row) => sum + JSON.stringify(row).length, 0);
  assert.ok(dialogueSize(withSummary) + JSON.stringify(summary).length <= 12_000);
  // A summary that reads as a credential is not passed on; the routing path never gets one.
  assert.equal(JSON.parse(liveCliContext(task(entries, { cliSummary: `token ${token}` }), clean)).summary, undefined);
  assert.equal(JSON.parse(liveCliContext(task(entries, { cliSummary: summary }), clean, true)).summary, undefined);
});

test("the summary is saved with the task and reopens with it", async () => {
  const home = await mkdtemp(join(tmpdir(), "tomverse-cli-summary-home-"));
  const root = await mkdtemp(join(tmpdir(), "tomverse-cli-summary-root-"));
  try {
    const id = "s-20261207-120000-5a1b2c";
    const saved: Task = { id, root, title: "Grammar", status: "completed", entries: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Hello" }],
      execution: liveCliExecution("anthropic"), liveCli: true, liveCliModel: null, liveCliSelection: "provider-cli:anthropic:local:default",
      readOnly: false, changes: [], checks: [], transmission: [], cliSummary: "Goal: new grammar." };
    saveNativeHistory(home, saved, "agent");
    const read = readNativeHistory(home, id, root, { liveHome: "anthropic" });
    assert.ok(read && !("unreadable" in read && read.unreadable));
    assert.equal(restoredNativeTask(read as Parameters<typeof restoredNativeTask>[0]).cliSummary, "Goal: new grammar.");
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
