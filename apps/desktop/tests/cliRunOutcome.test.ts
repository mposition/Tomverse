import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { cliErrorText, cliRunWithoutAnswer, cliStderrSummary, declinedRequestLabel } from "../src/host/cli-run-outcome";
import { cleanText } from "../src/host/journal-view";
import { readNativeHistory, restoredNativeTask, saveNativeHistory } from "../src/host/native-history";
import { runProviderCli, type CliApproval } from "../src/host/provider-cli-exec";
import { acpSafety } from "../src/host/provider-cli-acp";
import { createTranscript } from "../src/host/provider-cli-transcript";
import { liveCliExecution, liveCliNames } from "../src/provider-cli-exec-contract";
import type { Entry, Task } from "../src/contract";
import { desktopNativeCopy } from "../../../locales/desktopNative";

const fakeAgent = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-acp-agent.mjs");
const clean = (text: string) => text;
const answer = (text: string): Entry => ({ role: "assistant", text });

test("A turn with an answer is not a run without one; a turn with only events or a task list is", () => {
  const base = { cli: "Antigravity", exitCode: 0, stderr: "", clean };
  assert.equal(cliRunWithoutAnswer({ ...base, turn: [{ role: "event", text: "⚙ Read ✓" }, answer("Done: the panel now switches at once.")] }), null);
  const silent = cliRunWithoutAnswer({ ...base, turn: [{ role: "event", text: "⚙ Read ✓" }, { role: "event", text: "$ rg -n x ✓" }] });
  assert.match(silent ?? "", /^Antigravity ended the turn without an answer\.\nExit code: 0$/);
  const listOnly = cliRunWithoutAnswer({ ...base, turn: [answer("```tomverse-tasks\n[~] Find the switch\n[ ] Change it\n```")] });
  assert.match(listOnly ?? "", /without an answer/);
  assert.equal(cliRunWithoutAnswer({ ...base, turn: [answer("```tomverse-tasks\n[x] Find the switch\n```\nChanged it.")] }), null);
  // A message saved through the app's clean has its carriage returns written as a visible marker: a CRLF list alone is no answer.
  for (const text of ["```tomverse-tasks\r\n[~] Find the switch\r\n```", "```tomverse-tasks\r\n[~] Find the switch\r\n```\r\n", "\r\n```tomverse-tasks\r\n[ ] A\r\n```\r\n\r\n"]) {
    assert.match(cliRunWithoutAnswer({ ...base, turn: [answer(cleanText(text))] }) ?? "", /without an answer/, JSON.stringify(text));
  }
  assert.equal(cliRunWithoutAnswer({ ...base, turn: [answer(cleanText("```tomverse-tasks\r\n[x] A\r\n```\r\nDone.\r\n"))] }), null);
  assert.match(cliRunWithoutAnswer({ ...base, turn: [], exitCode: null }) ?? "", /Exit code: none/);
});

test("The failure names the declined request and the end of the error output, and withholds what looks like a credential", () => {
  const detail = cliRunWithoutAnswer({ cli: "Antigravity", turn: [], declined: 'rg -n "credentialStartCard" apps/desktop/src/', exitCode: 1,
    stderr: "line 1\n\nline 2\nwarning: slow\n", clean });
  assert.equal(detail, [
    "Antigravity ended the turn without an answer.",
    'It stopped after this request was declined: rg -n "credentialStartCard" apps/desktop/src/',
    "Exit code: 1",
    "Error output:\nline 1\nline 2\nwarning: slow",
  ].join("\n"));
  const secret = "AKIA" + "ABCDEFGHIJKLMNOP";
  assert.equal(cliStderrSummary(`auth failed for ${secret}\n`, clean), "[error output withheld: it looks like it holds a credential]");
  assert.equal(cliStderrSummary("", clean), "");
  assert.equal(cliStderrSummary(Array.from({ length: 20 }, (_, index) => `line ${index}`).join("\n"), clean).split("\n").length, 6);
  assert.ok(cliStderrSummary("x".repeat(5_000), clean).length <= 601);
  assert.equal(cliStderrSummary("token sk-live-value", (text) => text.replace("sk-live-value", "[key]")), "token [key]");
  assert.equal(declinedRequestLabel({ tool: "Bash", input: { command: `curl -H "x: ${secret}" example.test` } }, clean), "Bash (withheld: it looks like it holds a credential)");
  assert.equal(declinedRequestLabel({ tool: "Bash", input: { command: "rg   -n\n x" } }, clean), "rg -n x");
  assert.equal(declinedRequestLabel({ tool: "Write", input: { file_path: "a" } }, clean), "Write");
  assert.equal(declinedRequestLabel({ tool: "Bash", input: { command: "y".repeat(400) } }, clean).length, 301);
  // An ACP request with no command is named by its title, which the CLI chose: a title holding a credential is withheld whole.
  assert.equal(declinedRequestLabel({ tool: `Upload with ${secret}`, input: { kind: "fetch" } }, clean), "A request (withheld: it looks like it holds a credential)");
  // The CLI's own error message is saved with the failure: one that looks like it holds a credential is withheld whole.
  assert.equal(cliErrorText(`auth failed for ${secret}`, clean), "[error withheld: it looks like it holds a credential]");
  assert.equal(cliErrorText("The CLI exited early.", clean), "The CLI exited early.");
});

test("An Antigravity-like agent that stops at a declined request reports end_turn with no answer, and the turn becomes a failure that says why", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tomverse-cli-outcome-"));
  const record = join(directory, "..", `acp-record-${Date.now()}-declined.json`);
  try {
    await writeFile(join(directory, "notes.txt"), "Project notes\n");
    const transcript = createTranscript(clean, () => ({ cli: liveCliNames.google }));
    const asked: CliApproval[] = [];
    let declined: string | undefined;
    const session = { modes: { current: "default", available: [...acpSafety.google.known] } };
    const result = await runProviderCli({ provider: "google", file: process.execPath, argsPrefix: [fakeAgent, JSON.stringify({ scenario: "auto", record, session })],
      cwd: directory, prompt: "Move between tasks at once [declined-stop]", mode: "allow_all", env: { ...process.env, NODE_OPTIONS: "" },
      signal: new AbortController().signal, onEvent: (event) => transcript.apply(event),
      // The person declines the card; as the runner does, the declined request is named in the failure that follows.
      approve: async (approval) => { asked.push(approval); declined = declinedRequestLabel(approval, clean); return false; } });
    const seen = JSON.parse(await readFile(record, "utf8")) as { outcomes: Array<{ name: string; outcome: { outcome: string; optionId?: string } }> };
    // The adapter's view: the CLI said end_turn, so the protocol turn completed, but nothing was answered.
    assert.equal(result.status, "completed");
    assert.equal(asked.length, 1);
    assert.deepEqual([asked[0]?.refused, asked[0]?.credentialNamed], [undefined, true], "the search names a credential-like word, so it reaches the card with that reason");
    assert.deepEqual(seen.outcomes[0]?.outcome, { outcome: "selected", optionId: "reject" });
    assert.ok(transcript.entries.every((entry) => entry.role !== "assistant"));
    const detail = cliRunWithoutAnswer({ cli: liveCliNames.google, turn: transcript.entries, declined, exitCode: result.exitCode, stderr: result.stderr, clean });
    assert.match(detail ?? "", /^Antigravity ended the turn without an answer\.\nIt stopped after this request was declined: rg -n "credentialStartCard\|approvalRequestFor" src\n/);
  } finally {
    await rm(record, { force: true });
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test("A failed live CLI task is saved with its reason and reopens with it, not as an empty task", async () => {
  const home = await mkdtemp(join(tmpdir(), "tomverse-cli-outcome-home-"));
  try {
    const root = await mkdtemp(join(tmpdir(), "tomverse-cli-outcome-root-"));
    const task = (id: string, extra: Partial<Task>): Task => ({ id, root, title: "Move between tasks", status: "failed",
      entries: [{ role: "user", text: "Let me switch tasks while one starts." }, { role: "event", text: "⚙ Read ✓" }],
      execution: liveCliExecution("google"), liveCli: true, liveCliModel: "Gemini 4 Hydrogen", liveCliSelection: "provider-cli:google:local:gemini-4-hydrogen",
      readOnly: false, changes: [], checks: [], transmission: [], ...extra });
    const detail = "Antigravity ended the turn without an answer.\nIt stopped after this request was declined: rg -n x\nExit code: 0";

    saveNativeHistory(home, task("s-20261206-113018-1a6280", { failureDetail: detail, failureNotice: "cliEndedWithoutAnswer" }), "agent");
    const saved = readNativeHistory(home, "s-20261206-113018-1a6280", root, { liveHome: "google" });
    assert.ok(saved && !("unreadable" in saved && saved.unreadable));
    const restored = restoredNativeTask(saved as Parameters<typeof restoredNativeTask>[0]);
    assert.equal(restored.status, "failed");
    assert.deepEqual(restored.entries.slice(1), [
      { role: "event", text: desktopNativeCopy.en.cliEndedWithoutAnswer, notice: "cliEndedWithoutAnswer" },
      { role: "event", text: detail },
    ]);

    // A save from before the reason was kept reopens with the general notice, as it did.
    saveNativeHistory(home, task("s-20261206-112901-c1d088", {}), "agent");
    const older = restoredNativeTask(readNativeHistory(home, "s-20261206-112901-c1d088", root, { liveHome: "google" }) as Parameters<typeof restoredNativeTask>[0]);
    const last = older.entries.at(-1);
    assert.equal(last?.role === "event" ? last.notice : undefined, "runtimeFailed");

    // A completed or still-starting task never carries a stale reason.
    saveNativeHistory(home, task("s-20261206-113920-76af24", { status: "completed", failureDetail: detail, entries: [{ role: "user", text: "Hi" }, answer("Hello")] }), "agent");
    const completed = readNativeHistory(home, "s-20261206-113920-76af24", root, { liveHome: "google" }) as Record<string, unknown>;
    assert.equal(completed.failureDetail, undefined);
    await rm(root, { recursive: true, force: true });
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
