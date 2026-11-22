import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import type { CliProtocolProvider } from "../src/code-execution";
import { inspectCliProcess } from "../src/host/cli-protocol";

const profile = resolve("test-cli-profile");
const fixture = String.raw`
  import assert from "node:assert/strict";
  import { createInterface } from "node:readline";
  const [provider, scenario, profile] = process.argv.slice(1);
  const reply = (frame) => process.stdout.write(JSON.stringify(frame) + "\n");
  const codexModel = { id: "demo-codex", displayName: "Demo Codex", supportedReasoningEfforts: [{ reasoningEffort: "high" }] };
  const received = [];
  for await (const line of createInterface({ input: process.stdin })) {
    const frame = JSON.parse(line);
    if (scenario === "hold") continue;
    if (scenario === "oversize") { process.stdout.write("x".repeat(256 * 1024 + 1)); continue; }
    if (scenario === "truncated") { process.stdout.write('{"id":1', () => process.exit(0)); continue; }
    if (provider === "openai") {
      received.push(frame.method);
      if (frame.method === "initialize") {
        assert.equal(frame.params.clientInfo.name, "tomverse_desktop");
        if (scenario === "early") { reply({ id: 2, result: { data: [codexModel], nextCursor: null } }); continue; }
        reply({ id: 1, result: { codexHome: profile, platformOs: "windows" },
          ...(scenario === "contradictory" ? { error: { code: -32603 } } : {}) });
        reply({ method: "remoteControl/status/changed", params: {} });
      } else if (frame.method === "model/list") {
        reply({ id: 2, result: { data: scenario === "duplicate" ? [codexModel, codexModel] : [codexModel], nextCursor: null } });
      }
    } else {
      assert.equal(frame.type, "control_request");
      assert.equal(frame.request.subtype, "initialize");
      received.push(frame.request.subtype);
      if (scenario === "tool") { reply({ type: "control_request", request_id: "unexpected", request: { subtype: "can_use_tool" } }); continue; }
      reply({ type: "control_response", response: { subtype: "success", request_id: frame.request_id,
        response: { current_permission_mode: "plan", models: [{ value: "opus[1m]", displayName: "Opus (1M)", supportedEffortLevels: ["max"] }],
          account: { token: "fixture-token-not-for-renderer" } } } });
    }
  }
  if (scenario === "success") assert.deepEqual(received, provider === "openai" ? ["initialize", "initialized", "model/list"] : ["initialize"]);
`;

function start(provider: CliProtocolProvider, scenario: string, abort?: AbortSignal) {
  const signal = abort ? AbortSignal.any([abort, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000);
  const child = spawn(process.execPath, ["--input-type=module", "--eval", fixture, provider, scenario, profile], {
    signal, killSignal: "SIGKILL", shell: false, windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
  });
  return { child, result: inspectCliProcess(child, provider, profile, "0.1.14", signal) };
}

test("CLI transport performs each official initialization and returns model metadata only", async () => {
  const [codex, claude] = await Promise.all([start("openai", "success").result, start("anthropic", "success").result]);
  assert.deepEqual(codex, { status: "verified", protocol: "codex_app_server", catalogComplete: true,
    models: [{ id: "demo-codex", name: "Demo Codex", efforts: ["high"] }] });
  assert.deepEqual(claude, { status: "verified", protocol: "claude_control", catalogComplete: true,
    models: [{ id: "opus[1m]", name: "Opus (1M)", efforts: ["max"] }] });
});

test("CLI transport rejects out-of-order, duplicate, unsolicited and invalid replies", async () => {
  await Promise.all([
    assert.rejects(start("openai", "early").result, /unexpected response/),
    assert.rejects(start("openai", "duplicate").result, /duplicate model ID/),
    assert.rejects(start("openai", "contradictory").result, /reported a protocol error/),
    assert.rejects(start("anthropic", "tool").result, /requested an action/),
    assert.rejects(start("openai", "oversize").result, /output limit/),
    assert.rejects(start("openai", "truncated").result, /incomplete message/),
  ]);
});

test("Cancelling a protocol check waits for the owned process to close", async () => {
  const controller = new AbortController();
  const check = start("anthropic", "hold", controller.signal);
  controller.abort();
  await assert.rejects(check.result);
  assert.equal(check.child.signalCode, "SIGKILL");
});
