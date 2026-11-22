import { spawn, type ChildProcessByStdio } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { commandEnv } from "../../../tomverse-cli/src/env.js";
import type { CliProtocolCheck, CliProtocolModel, CliProtocolProvider } from "../code-execution";

const maxOutputBytes = 256 * 1024;
type Frame = Record<string, unknown>;
type ProtocolIo = { send: (frame: Frame) => void; read: (match: (frame: Frame) => boolean) => Promise<Frame> };
type VerifiedProtocol = Extract<CliProtocolCheck, { status: "verified" }>;

const frameSchema = z.record(z.string(), z.unknown());
const id = z.string().min(1).max(160).regex(/^[\w.:/[\]-]+$/);
const name = z.string().trim().min(1).max(160);
const effort = z.string().min(1).max(24).regex(/^[a-z][a-z0-9_-]*$/);
const codexInit = z.object({ codexHome: z.string(), platformOs: z.literal("windows") });
const codexModels = z.object({
  data: z.array(z.object({ id, displayName: name, hidden: z.boolean().optional(),
    supportedReasoningEfforts: z.array(z.object({ reasoningEffort: effort })).max(12).optional() })).max(20),
  nextCursor: z.string().max(4096).nullable(),
});
const claudeControl = z.object({ subtype: z.literal("success"), request_id: z.string(), response: z.object({
  current_permission_mode: z.literal("plan"),
  models: z.array(z.object({ value: id, displayName: name, supportedEffortLevels: z.array(effort).max(12).optional() })).max(64),
}) });

async function* frames(stream: Readable) {
  let buffer = "";
  let bytes = 0;
  stream.setEncoding("utf8");
  for await (const chunk of stream as AsyncIterable<string>) {
    bytes += Buffer.byteLength(chunk);
    if (bytes > maxOutputBytes) throw new Error("The CLI protocol response exceeded its output limit.");
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield frameSchema.parse(JSON.parse(line));
    }
  }
  if (buffer.trim()) throw new Error("The CLI protocol ended with an incomplete message.");
}

async function inspectCodex(io: ProtocolIo, profile: string, version: string): Promise<VerifiedProtocol> {
  io.send({ method: "initialize", id: 1, params: { clientInfo: { name: "tomverse_desktop", title: "Tomverse Desktop", version } } });
  const init = codexInit.parse((await io.read((message) => message.id === 1)).result);
  if (normalize(init.codexHome).toLowerCase() !== normalize(profile).toLowerCase()) throw new Error("Codex did not use the isolated profile.");
  io.send({ method: "initialized" });
  io.send({ method: "model/list", id: 2, params: { limit: 20, includeHidden: false } });
  const catalog = codexModels.parse((await io.read((message) => message.id === 2)).result);
  const models = catalog.data.filter((model) => !model.hidden).map((model) => ({ id: model.id, name: model.displayName,
    efforts: model.supportedReasoningEfforts?.map(({ reasoningEffort }) => reasoningEffort) ?? [] }));
  return { status: "verified", protocol: "codex_app_server", models: uniqueModels(models), catalogComplete: catalog.nextCursor === null };
}

async function inspectClaude(io: ProtocolIo): Promise<VerifiedProtocol> {
  const requestId = randomUUID();
  io.send({ type: "control_request", request_id: requestId, request: { subtype: "initialize" } });
  const message = await io.read((frame) => frame.type === "control_response");
  const reply = claudeControl.parse(message.response);
  if (reply.request_id !== requestId) throw new Error("Claude Code returned an unrelated control response.");
  const models = reply.response.models.map((model) => ({ id: model.value, name: model.displayName, efforts: model.supportedEffortLevels ?? [] }));
  return { status: "verified", protocol: "claude_control", models: uniqueModels(models), catalogComplete: true };
}

function uniqueModels(models: CliProtocolModel[]) {
  if (new Set(models.map(({ id }) => id)).size !== models.length) throw new Error("The CLI advertised a duplicate model ID.");
  return models;
}

export async function inspectCliProcess(child: ChildProcessByStdio<Writable, Readable, null>, provider: CliProtocolProvider,
    profile: string, version: string, signal: AbortSignal): Promise<VerifiedProtocol> {
  const closed = new Promise<number | null>((resolve) => child.once("close", resolve));
  let streamFailed = false;
  const fail = () => { streamFailed = true; };
  child.on("error", fail);
  child.stdin.on("error", fail);
  const incoming = frames(child.stdout);
  const io: ProtocolIo = {
    send: (frame) => { child.stdin.write(`${JSON.stringify(frame)}\n`); },
    async read(match) {
      while (true) {
        const next = await incoming.next();
        if (next.done) throw new Error("The CLI closed before completing its handshake.");
        const message = next.value;
        if (message.type === "control_request" || (typeof message.method === "string" && Object.hasOwn(message, "id"))) {
          throw new Error("The CLI requested an action during its connection check.");
        }
        if (match(message)) {
          if (Object.hasOwn(message, "error")) throw new Error("The CLI reported a protocol error.");
          return message;
        }
        if (Object.hasOwn(message, "id") || message.type === "control_response") throw new Error("The CLI returned an unexpected response.");
      }
    },
  };
  try {
    const result = provider === "openai" ? await inspectCodex(io, profile, version) : await inspectClaude(io);
    child.stdin.end();
    for await (const message of incoming) {
      if (message.type === "control_request" || message.type === "control_response" || Object.hasOwn(message, "id")) {
        throw new Error("Unexpected response while closing the CLI.");
      }
    }
    if (await closed !== 0 || signal.aborted || streamFailed) throw new Error("The CLI did not close its protocol check cleanly.");
    return result;
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    // Release unread stdout before waiting for all of the child's stdio to close.
    try {
      await incoming.return(undefined);
    } finally {
      await closed;
    }
  }
}

export async function probeIsolatedCliProtocol(provider: CliProtocolProvider, executable: string, version: string, cancel: AbortSignal): Promise<CliProtocolCheck> {
  if (cancel.aborted) return { status: "cancelled" };
  const profile = await mkdtemp(join(tmpdir(), "tomverse-cli-protocol-"));
  let unexpectedRequest = false;
  // Both providers get a closed local API destination during the handshake.
  const endpoint = createServer((request, response) => {
    if (request.method !== "HEAD" || request.url !== "/api/hello") unexpectedRequest = true;
    response.writeHead(404).end();
  });
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(8000)]);
  try {
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening", { signal });
    const address = endpoint.address();
    if (!address || typeof address === "string") return { status: "failed" };
    const base = `http://127.0.0.1:${address.port}`;
    const codex = provider === "openai";
    const args = codex ? ["app-server", "--listen", "stdio://", "--disable", "remote_control", "-c", `openai_base_url=${JSON.stringify(`${base}/v1`)}`]
      : ["--print", "--bare", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-mode", "plan",
        "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence"];
    const env = { ...commandEnv(), ...(codex ? { CODEX_HOME: profile, OPENAI_BASE_URL: `${base}/v1` }
      : { CLAUDE_CONFIG_DIR: profile, ANTHROPIC_BASE_URL: base, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" }) };
    const child = spawn(executable, args, { cwd: profile, env, signal, killSignal: "SIGKILL", windowsHide: true, shell: false, stdio: ["pipe", "pipe", "ignore"] });
    const result = await inspectCliProcess(child, provider, profile, version, signal);
    return unexpectedRequest ? { status: "failed" } : result;
  } catch {
    return { status: cancel.aborted ? "cancelled" : "failed" };
  } finally {
    await new Promise<void>((resolve) => {
      endpoint.close(() => resolve());
      endpoint.closeAllConnections();
    });
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
