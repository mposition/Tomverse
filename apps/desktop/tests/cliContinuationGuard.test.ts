import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCliContinuationGuard } from "../src/host/cli-continuation-guard";
import { readNativeHistory, restoredNativeTask, saveNativeHistory } from "../src/host/native-history";
import { liveCliExecution } from "../src/provider-cli-exec-contract";
import type { Task } from "../src/contract";
import { desktopNativeCopy } from "../../../locales/desktopNative";

const request = (command: string) => ({ proposals: { local: { command }, ssh: null, write: null, git: null, gitRejected: null, memorySearch: null }, acp: [] });

test("a CLI turn keeps going through any number of distinct host requests", () => {
  const guard = createCliContinuationGuard();
  // The AEO-03 intake needed more than six host runs in one turn; a fixed cap stopped it before the submit.
  for (let pass = 0; pass < 40; pass++) assert.equal(guard.repeats(request(`npm run amux:idea -- step-${pass}`), 0), false);
});

test("a CLI turn stops when it asks again for the same request with nothing changed since", () => {
  const guard = createCliContinuationGuard();
  assert.equal(guard.repeats(request("npm test"), 0), false);
  assert.equal(guard.repeats(request("npm run lint"), 0), false);
  assert.equal(guard.repeats(request("npm test"), 0), true);
});

test("the same request again after a file change is progress, not a loop", () => {
  const guard = createCliContinuationGuard();
  assert.equal(guard.repeats(request("npm test"), 0), false);
  assert.equal(guard.repeats(request("npm test"), 2), false);
  assert.equal(guard.repeats(request("npm test"), 2), true);
});

test("a task Desktop stopped on a repeated request reopens as stopped with the reason", async () => {
  const home = await mkdtemp(join(tmpdir(), "tomverse-cli-repeat-home-"));
  const root = await mkdtemp(join(tmpdir(), "tomverse-cli-repeat-root-"));
  try {
    const task = (id: string, extra: Partial<Task>): Task => ({ id, root, title: "Submit to AMUX", status: "stopped",
      entries: [{ role: "user", text: "Analyse this and submit it." }, { role: "assistant", text: "Submitting the checked plan." }],
      execution: liveCliExecution("anthropic"), liveCli: true, liveCliModel: "Claude Sonnet 5.5", liveCliSelection: "provider-cli:anthropic:claude-sonnet-5-5",
      readOnly: false, changes: [], checks: [], transmission: [], ...extra });

    saveNativeHistory(home, task("s-20261207-101500-a1b2c3", { stopNotice: "cliRepeatedRequest" }), "agent");
    const restored = restoredNativeTask(readNativeHistory(home, "s-20261207-101500-a1b2c3", root, { liveHome: "anthropic" }) as Parameters<typeof restoredNativeTask>[0]);
    assert.equal(restored.status, "stopped");
    assert.deepEqual(restored.entries.at(-1), { role: "event", text: desktopNativeCopy.en.cliRepeatedRequest, notice: "cliRepeatedRequest" });

    // A task the person stopped, or one that finished, carries no stale reason.
    saveNativeHistory(home, task("s-20261207-101600-d4e5f6", { status: "completed", stopNotice: "cliRepeatedRequest" }), "agent");
    const completed = readNativeHistory(home, "s-20261207-101600-d4e5f6", root, { liveHome: "anthropic" }) as Record<string, unknown>;
    assert.equal(completed.stopNotice, undefined);
    saveNativeHistory(home, task("s-20261207-101700-0a1b2c", {}), "agent");
    const byPerson = restoredNativeTask(readNativeHistory(home, "s-20261207-101700-0a1b2c", root, { liveHome: "anthropic" }) as Parameters<typeof restoredNativeTask>[0]);
    assert.equal(byPerson.entries.some((entry) => entry.role === "event" && entry.notice === "cliRepeatedRequest"), false);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
