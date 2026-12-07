import assert from "node:assert/strict";
import { test } from "node:test";
import { workspaceRendererLost } from "../src/host/workspace-recovery";

const open = { windowClosing: false, appQuitting: false };

test("a renderer that crashes while the window stays open brings up the recovery dialog", () => {
  for (const reason of ["crashed", "oom", "killed", "abnormal-exit", "launch-failed", "integrity-failure"]) {
    assert.equal(workspaceRendererLost(reason, open), true, reason);
  }
});

test("quitting or closing the window ends the renderer without an error dialog", () => {
  for (const reason of ["crashed", "killed", "clean-exit"]) {
    assert.equal(workspaceRendererLost(reason, { windowClosing: false, appQuitting: true }), false, `quit: ${reason}`);
    assert.equal(workspaceRendererLost(reason, { windowClosing: true, appQuitting: false }), false, `close: ${reason}`);
  }
  assert.equal(workspaceRendererLost("clean-exit", open), false);
});
