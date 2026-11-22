import assert from "node:assert/strict";
import test from "node:test";
import { verificationBasis } from "../src/renderer/verificationBasis";

test("only execution records with an ordinary exit status can show a successful command", () => {
  assert.deepEqual(verificationBasis([
    { tool: "run_command", state: "ok", exitCode: 0 },
    { tool: "run_command", state: "ok", exitCode: 1 },
    { tool: "run_command", state: "timeout" },
    { tool: "run_command", state: "cancelled", exitCode: 0 },
    { tool: "run_command", state: "started" },
    { tool: "run_command", state: "ok" },
  ]), { passed: 1, failed: 2, unconfirmed: 3 });
});
