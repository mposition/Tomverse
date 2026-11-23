import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { Journal } from "../../tomverse-cli/src/runtime.js";
import { nativePatches, verifiedContinuationEdits } from "../src/host/native-patches";
import { bindProjectRoot } from "../src/host/project-root";

async function setup(context: TestContext, approve: Parameters<typeof nativePatches>[0]["approve"]) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "tomverse-codex-patch-")));
  const root = join(temp, "workspace");
  const directory = join(temp, "profile");
  await Promise.all([mkdir(root), mkdir(directory)]);
  const controller = new AbortController();
  const patch = nativePatches({
    directory, project: bindProjectRoot(root), protectedRoots: [directory], id: Journal.newId(), model: "codex-fixture",
    connectionKey: "tvk_abcdefgh_fixture_key_for_patch_test", signal: controller.signal, approve,
  });
  context.after(async () => { patch.journal.release(); await rm(temp, { recursive: true, force: true }); });
  return { ...patch, root, controller };
}

test("the Codex patch bridge applies only the approved call and refuses a duplicate or stale edit", async (context) => {
  let approvals = 0;
  const { root, tool, journal, controller } = await setup(context, async () => ++approvals === 1);
  const args = { edits: [{ path: "approved.txt", action: "create", content: "Approved contents.\n" }] };
  assert.equal((await tool.invoke("approved", args, controller.signal)).success, true);
  assert.deepEqual(verifiedContinuationEdits(journal), [{ path: "approved.txt", action: "create" }]);
  const binding = journal.state.approvals[0]?.binding.files?.[0];
  assert.ok(binding);
  binding.preimage = "different-preimage";
  assert.throws(() => verifiedContinuationEdits(journal), /does not have a verified outcome/);
  binding.preimage = null;
  assert.equal((await tool.invoke("approved", args, controller.signal)).success, false);
  assert.equal((await tool.invoke("outside", { edits: [{ path: "../out.txt", action: "create", content: "Outside" }] }, controller.signal)).success, false);
  assert.equal((await tool.invoke("declined", { edits: [{ path: "declined.txt", action: "create", content: "Declined" }] }, controller.signal)).success, false);
  assert.equal(approvals, 2);
  assert.equal(journal.state.tools.length, 1);
  assert.equal(await readFile(join(root, "approved.txt"), "utf8"), "Approved contents.\n");
  await assert.rejects(readFile(join(root, "declined.txt")), { code: "ENOENT" });
  await writeFile(join(root, "approved.txt"), "User changed this file.\n");
  assert.throws(() => verifiedContinuationEdits(journal), /changed after it was applied/);
});

test("a drifted preimage cannot be written or treated as a confirmed continuation", async (context) => {
  const { root, tool, journal, controller } = await setup(context, async (view) => {
    const approvedPath = view.patch?.[0]?.absolute;
    assert.ok(approvedPath);
    await writeFile(approvedPath, "Original text.\nChanged by the user.\n");
    return true;
  });
  const file = join(root, "tracked.txt");
  await writeFile(file, "Original text.\n");
  const result = await tool.invoke("edited-after-confirmation", { edits: [{ path: "tracked.txt", action: "update",
    replacements: [{ old: "Original text.", new: "Replacement text." }] }] }, controller.signal);
  assert.equal(result.success, false);
  assert.equal(await readFile(file, "utf8"), "Original text.\nChanged by the user.\n");
  assert.throws(() => verifiedContinuationEdits(journal), /does not have a verified outcome/);
});
