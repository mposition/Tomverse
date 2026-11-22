import { spawn, type ChildProcessByStdio } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
type Versions = { client: string; executable: string };
type AcpProvider = Extract<CliProtocolProvider, "google" | "xai">;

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
const acpInit = z.object({ jsonrpc: z.literal("2.0"), result: z.object({
  protocolVersion: z.literal(1),
  agentInfo: z.object({ name, version: name }).optional(),
  authMethods: z.array(z.object({ id })).max(32).optional(),
}) });
const grokMcpUpdate = z.object({
  jsonrpc: z.literal("2.0"), method: z.literal("_x.ai/mcp/servers_updated"),
  params: z.object({ mcpServers: z.tuple([]) }),
}).strict();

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

async function inspectAcp(io: ProtocolIo, provider: AcpProvider, versions: Versions): Promise<VerifiedProtocol> {
  io.send({ jsonrpc: "2.0", method: "initialize", id: 1, params: {
    protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "tomverse-desktop", title: "Tomverse Desktop", version: versions.client },
  } });
  const { result } = acpInit.parse(await io.read((message) => message.id === 1));
  const expectedAgent = provider === "google"
    ? result.agentInfo?.name === "Antigravity ACP Server" && result.agentInfo.version === versions.executable
    : result.authMethods?.some((method) => method.id === "grok.com") &&
      (!result.agentInfo || result.agentInfo.version === versions.executable);
  if (!expectedAgent) {
    throw new Error("The ACP agent identity did not match the verified CLI.");
  }
  // Account-specific model options are returned during session setup.
  return { status: "verified", protocol: "acp", protocolVersion: result.protocolVersion, models: null };
}

function uniqueModels(models: CliProtocolModel[]) {
  if (new Set(models.map(({ id }) => id)).size !== models.length) throw new Error("The CLI advertised a duplicate model ID.");
  return models;
}

export async function inspectCliProcess(child: ChildProcessByStdio<Writable, Readable, null>, provider: CliProtocolProvider,
    profile: string, versions: Versions, signal: AbortSignal): Promise<VerifiedProtocol> {
  const closed = new Promise<number | null>((resolve) => child.once("close", resolve));
  let streamFailed = false;
  const fail = () => { streamFailed = true; };
  child.on("error", fail);
  child.stdin.on("error", fail);
  const acp = provider === "google" || provider === "xai";
  let sawGrokMcpUpdate = false;
  function isGrokStartupUpdate(message: Frame) {
    if (provider !== "xai" || sawGrokMcpUpdate || !grokMcpUpdate.safeParse(message).success) return false;
    sawGrokMcpUpdate = true;
    return true;
  }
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
        if (acp && !isGrokStartupUpdate(message)) throw new Error("The ACP agent returned an unexpected message during initialization.");
      }
    },
  };
  try {
    const result = await (provider === "openai" ? inspectCodex(io, profile, versions.client)
      : provider === "anthropic" ? inspectClaude(io) : inspectAcp(io, provider, versions));
    child.stdin.end();
    for await (const message of incoming) {
      if (isGrokStartupUpdate(message)) continue;
      if (acp || message.type === "control_request" || message.type === "control_response" || Object.hasOwn(message, "id")) {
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

function acpEnvironment(env: NodeJS.ProcessEnv, profile: string) {
  return commandEnv([], { SystemRoot: env.SystemRoot, WINDIR: env.WINDIR, ComSpec: env.ComSpec, OS: env.OS,
    PROCESSOR_ARCHITECTURE: env.PROCESSOR_ARCHITECTURE, PATH: profile, HOME: profile, USERPROFILE: profile,
    APPDATA: profile, LOCALAPPDATA: profile, TEMP: profile, TMP: profile, TMPDIR: profile });
}

async function protocolLaunch(provider: CliProtocolProvider, profile: string, base: string) {
  const env = commandEnv();
  switch (provider) {
    case "openai":
      return { args: ["app-server", "--listen", "stdio://", "--disable", "remote_control", "-c", `openai_base_url=${JSON.stringify(`${base}/v1`)}`],
        env: { ...env, CODEX_HOME: profile, OPENAI_BASE_URL: `${base}/v1` } };
    case "anthropic":
      return { args: ["--print", "--bare", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-mode", "plan",
        "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence"],
        env: { ...env, CLAUDE_CONFIG_DIR: profile, ANTHROPIC_BASE_URL: base, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } };
    case "google":
      return { args: ["acp", "--disable-telemetry", "--include-default-customizations=false", "--gemini-dir", join(profile, "gemini"),
        "--app-data-dir", join(profile, "app"), "--log-file", join(profile, "acp.log"), "--cloud_code_endpoint", base],
        env: { ...acpEnvironment(env, profile), AGY_CLI_DISABLE_AUTO_UPDATE: "true" } };
    case "xai":
      await writeFile(join(profile, "config.toml"), "[features]\nremote_fetch = false\nmanaged_config = false\ntelemetry = false\n");
      return { args: ["--no-auto-update", "agent", "stdio"], env: {
        ...acpEnvironment(env, profile), GROK_HOME: profile, GROK_TELEMETRY_ENABLED: "false",
      } };
  }
}

export async function probeIsolatedCliProtocol(provider: CliProtocolProvider, executable: string, versions: Versions,
    cancel: AbortSignal): Promise<CliProtocolCheck> {
  if (cancel.aborted) return { status: "cancelled" };
  const profile = await mkdtemp(join(tmpdir(), "tomverse-cli-protocol-"));
  let unexpectedRequest = false;
  // Give each provider a closed local API destination during the handshake.
  const endpoint = createServer((request, response) => {
    if (provider !== "anthropic" || request.method !== "HEAD" || request.url !== "/api/hello") unexpectedRequest = true;
    response.writeHead(404).end();
  });
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(8000)]);
  try {
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening", { signal });
    const address = endpoint.address();
    if (!address || typeof address === "string") return { status: "failed" };
    const { args, env } = await protocolLaunch(provider, profile, `http://127.0.0.1:${address.port}`);
    const child = spawn(executable, args, { cwd: profile, env, signal, killSignal: "SIGKILL", windowsHide: true, shell: false, stdio: ["pipe", "pipe", "ignore"] });
    const result = await inspectCliProcess(child, provider, profile, versions, signal);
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
