import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { safeLine, safeText } from "../../../tomverse-cli/src/display.js";
import { readFileTool } from "../../../tomverse-cli/src/tools.js";
import { same, Workspace } from "../../../tomverse-cli/src/workspace.js";
import type { CodeNativeAssignment, CodeTaskPlan } from "../contract";
import { initializeAcp, readCliFrames, type Frame } from "./cli-protocol";
import { hasCredential } from "./journal-view";
import type { NativePatchTool } from "./native-patches";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { acpRpcId, qwenAcpEdits } from "./qwen-acp-edits";

const shortId = z.string().regex(/^[\w.:-]{1,160}$/);
const phase = z.enum(["pending", "in_progress", "completed"]);
const plan = z.object({ entries: z.array(z.object({ content: z.string().trim().min(1).max(1600), status: phase,
  _meta: z.object({ qwenTodo: z.object({ id: z.string().regex(/^[\w.:-]{1,155}$/) }) }) })).max(24) });
const callUpdate = z.object({ toolCallId: shortId, status: z.enum(["pending", "in_progress", "completed", "failed"]).optional(),
  rawInput: z.object({ file_path: z.string().min(1).max(4096) }).optional().catch(undefined),
  _meta: z.object({ toolName: z.enum(["read_file", "write_file"]).optional() }).optional().catch(undefined) });
const sessionState = z.object({
  sessionId: z.uuid().optional(), modes: z.object({ currentModeId: z.enum(["plan", "default"]) }),
  models: z.object({ currentModelId: z.string(), availableModels: z.tuple([z.object({ modelId: z.string(),
    _meta: z.object({ authType: z.literal("openai"), baseModelId: shortId, baseUrl: z.url(), envKey: z.literal("OPENAI_API_KEY") }) })]) }),
});
const readInput = z.object({ path: z.string().min(1).max(4096), line: z.int().min(1).max(10_000_000).nullish(),
  limit: z.int().min(1).max(10_000).nullish() });
const stop = z.object({ stopReason: z.enum(["end_turn", "cancelled", "max_tokens", "max_turn_requests", "refusal"]) });
type Row = CodeTaskPlan["items"][number];
type Evidence = Row["evidence"][number];
type Call = { tool: "read_file" | "apply_patch"; evidence: Evidence; path?: string; read: boolean };
export type QwenAcpTurn = { session: CodeNativeAssignment; plan?: CodeTaskPlan; answer?: string;
  status?: "stopped" | "completed" | "failed" };
type TurnInput = { project: ProjectRoot; protectedRoots: string[]; connectionKey: string; version: string; clientVersion: string;
  model: string; origin: string; prompt: string; mode: "ask" | "plan" | "agent"; signal: AbortSignal;
  previous?: { session: CodeNativeAssignment; plan?: CodeTaskPlan }; patchTool?: NativePatchTool };

export async function observeQwenAcpTurn(child: { stdout: Readable; stdin: Writable }, input: TurnInput,
  publish: (turn: QwenAcpTurn) => void) {
  const incoming = readCliFrames(child.stdout, 2 * 1024 * 1024);
  const local = new AbortController();
  const signal = AbortSignal.any([local.signal, input.signal]);
  const workspace = new Workspace(input.project.path, input.protectedRoots);
  const send = (frame: Frame) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
  const request = (id: number, method: string, params: Frame) => send({ id, method, params });
  const refuse = (id: z.infer<typeof acpRpcId>) => send({ id, error: { code: -32602, message: "Desktop did not authorize this action." } });
  const calls = new Map<string, Call>();
  const edits = qwenAcpEdits(workspace, input.patchTool, signal, (id, result) => send({ id, result }), refuse,
    (id) => calls.get(id)?.tool === "apply_patch" && calls.get(id)?.evidence.state === "running");
  const rows = new Map<string, Row>();
  let session: CodeNativeAssignment;
  let answer = "";
  let streaming = false;
  const expectedMode = input.mode === "agent" ? "default" : "plan";
  let modelId: string | undefined;
  const activeRow = () => {
    const active = [...rows.values()].filter((row) => row.nativeStatus === "in_progress");
    return active.length === 1 ? active[0] : undefined;
  };
  const snapshot = (cancelled = false): QwenAcpTurn => ({
    session, answer: answer ? safeText(answer) : undefined,
    plan: rows.size ? { activeId: streaming ? activeRow()?.id ?? null : null,
      items: [...rows.values()].map((row) => {
        const current = row.evidence.slice(row.evidenceStart ?? 0);
        const complete = row.nativeStatus === "completed" && current.length > 0 &&
          current.every(({ state }) => state === "succeeded");
        return { ...row, complete, cancelled: cancelled && row.nativeStatus !== "completed",
          completionUnverified: row.nativeStatus === "completed" && !complete,
          evidence: row.evidence.map((record) => !streaming && record.state === "running" ? { ...record, state: "unconfirmed" } : { ...record }) };
      }),
    } : undefined,
  });
  const onCancel = () => send({ method: "session/cancel", params: { sessionId: session.threadId } });
  const next = async () => {
    const result = await incoming.next();
    if (result.done || result.value.jsonrpc !== "2.0") throw new Error("The ACP connection closed or changed its protocol.");
    return result.value;
  };
  const notification = (frame: Frame) => {
    if (frame.method === "qwen/notify/session/last-user-prompt" || frame.method === "qwen/notify/session/title-update" ||
        frame.method === "qwen/notify/session/sources-changed" || frame.method === "qwen/notify/session/goal-changed") {
      z.object({ sessionId: z.literal(session.threadId) }).parse(frame.params);
      return;
    }
    if (frame.method === "qwen/notify/session/model-update" || frame.method === "qwen/notify/session/mode-update") {
      const scope = z.object({ sessionId: z.literal(session.threadId), currentModelId: z.string().optional(),
        currentModeId: z.string().optional() }).parse(frame.params);
      if (frame.method.endsWith("/model-update") ? scope.currentModelId !== modelId : scope.currentModeId !== expectedMode) {
        throw new Error("Qwen Code changed the approved session configuration.");
      }
      return;
    }
    if (frame.method !== "session/update") throw new Error(`Unexpected ACP notification: ${safeLine(String(frame.method)).slice(0, 100)}.`);
    const { update } = z.object({ sessionId: z.literal(session.threadId), update: z.record(z.string(), z.unknown()) }).parse(frame.params);
    if (update.sessionUpdate === "current_mode_update" || update.sessionUpdate === "config_option_update") {
      throw new Error("Qwen Code changed the approved session configuration.");
    }
    if (!streaming) return;
    if (update.sessionUpdate === "agent_message_chunk") {
      const content = z.object({ type: z.literal("text"), text: z.string() }).safeParse(update.content);
      if (content.success && !signal.aborted) answer += content.data.text.slice(0, Math.max(0, 24_000 - answer.length));
      publish(snapshot());
    } else if (update.sessionUpdate === "plan") {
      const { entries } = plan.parse(update);
      const old = new Map(rows);
      rows.clear();
      for (const { content, status, _meta: { qwenTodo } } of entries) {
        const id = `qwen-${qwenTodo.id}`;
        if (rows.has(id)) throw new Error("Qwen Code returned duplicate plan IDs.");
        const title = safeLine(content);
        const previous = old.get(id);
        const retain = previous?.title === title && (previous.nativeStatus !== "completed" || status === "completed");
        const row = retain ? previous : { id, title, segmentId: session.threadId, evidence: [],
          nativeAssignment: session, complete: false, cancelled: false };
        rows.set(id, { ...row, nativeStatus: status });
      }
      publish(snapshot());
    } else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      const item = callUpdate.parse(update);
      let call = calls.get(item.toolCallId);
      const name = item._meta?.toolName;
      if (!call && name && item.status === "pending") {
        if (calls.size >= 64) throw new Error("Qwen Code exceeded the turn's tool limit.");
        const tool = name === "read_file" ? "read_file" : "apply_patch";
        const row = activeRow();
        const evidence: Evidence = { tool, state: "running", assignment: session, nativeItemId: item.toolCallId };
        if (row && row.evidence.length < 64) row.evidence.push(evidence);
        call = { tool, evidence, read: false };
        calls.set(item.toolCallId, call);
      }
      if (call) {
        call.path ??= item.rawInput?.file_path;
        if (item.status === "failed") call.evidence.state = "failed";
        if (item.status === "completed") {
          const verified = call.tool === "read_file" ? call.read : edits.written(item.toolCallId);
          if (!verified) throw new Error("Qwen Code reported a tool result without a confirmed Desktop operation.");
          call.evidence.state = "succeeded";
        }
        publish(snapshot());
      }
    }
  };
  const read = (id: z.infer<typeof acpRpcId>, params: unknown) => {
    try {
      assertProjectRoot(input.project);
      signal.throwIfAborted();
      const { path, line, limit } = readInput.parse(params);
      const startLine = line ?? 1;
      const result = readFileTool({ workspace, readByteLimit: 256 * 1024 }, {
        path, startLine, endLine: limit ? startLine + limit - 1 : undefined,
      });
      if (result.status !== "ok" || typeof result.text !== "string" || hasCredential(result.text, input.connectionKey)) {
        throw new Error("The file could not be read.");
      }
      const candidates = [...calls.values()].filter((call) => call.tool === "read_file" && call.path &&
        call.evidence.state === "running" && same(call.path, path));
      if (candidates.length === 1) candidates[0]!.read = true;
      send({ id, result: { content: result.text } });
    } catch {
      refuse(id);
    }
  };
  try {
    const initialize = await initializeAcp({ send, read: async (matches) => {
      const frame = await next();
      if (!matches(frame) || frame.error || frame.method) throw new Error("Unexpected ACP initialization response.");
      return frame;
    } }, "qwen", { client: input.clientVersion, executable: input.version }, { fs: { readTextFile: true, writeTextFile: true } });
    if (input.previous && initialize.agentCapabilities?.loadSession !== true) throw new Error("Qwen Code cannot load the saved session.");
    if (initialize.authMethods?.length !== 1 || initialize.authMethods[0]?.id !== "openai") {
      throw new Error("The Qwen Code loopback authentication method changed.");
    }
    signal.throwIfAborted();
    request(2, "authenticate", { methodId: "openai" });
    const auth = await next();
    if (auth.id !== 2 || auth.method || auth.error || !auth.result) throw new Error("The Qwen Code loopback profile was not authenticated.");
    signal.throwIfAborted();
    const previous = input.previous;
    if (previous) session = { ...previous.session, turnId: randomUUID() };
    request(3, previous ? "session/load" : "session/new", { cwd: input.project.path, mcpServers: [],
      ...(previous && { sessionId: previous.session.threadId }) });
    let ready: z.infer<typeof sessionState>;
    for (;;) {
      const frame = await next();
      if (frame.id === 3 && !frame.error && !frame.method) {
        ready = sessionState.parse(frame.result);
        break;
      }
      if (!previous || Object.hasOwn(frame, "id") || frame.method !== "session/update") {
        throw new Error("Unexpected ACP session startup frame.");
      }
      notification(frame);
    }
    const threadId = z.uuid().parse(ready.sessionId ?? previous?.session.threadId);
    const [model] = ready.models.availableModels;
    if (ready.models.currentModelId !== model.modelId || model._meta.baseModelId !== input.model ||
        model._meta.baseUrl !== `${input.origin}/v1` || ready.modes.currentModeId !== expectedMode ||
        (previous && previous.session.threadId !== threadId)) throw new Error("The Qwen Code session scope changed.");
    modelId = model.modelId;
    session = { provider: "qwen", model: input.model, threadId, turnId: previous ? session!.turnId : randomUUID() };
    for (const row of previous?.plan?.items ?? []) {
      rows.set(row.id, row.nativeStatus === "completed" ? row :
        { ...row, evidenceStart: row.evidence.length, nativeAssignment: session });
    }
    signal.throwIfAborted();
    assertProjectRoot(input.project);
    streaming = true;
    publish(snapshot());
    request(4, "session/prompt", { sessionId: threadId, prompt: [{ type: "text", text: input.prompt }] });
    input.signal.addEventListener("abort", onCancel, { once: true });
    for (;;) {
      const frame = await next();
      if (frame.id === 4 && !frame.method) {
        const { stopReason } = stop.parse(frame.result);
        if (edits.pending() || [...calls.values()].some(({ evidence }) => evidence.state === "running")) {
          throw new Error("Qwen Code stopped before confirming the outcome of its tools.");
        }
        streaming = false;
        const stopped = stopReason === "cancelled" && signal.aborted;
        return { ...snapshot(stopped), status: stopped ? "stopped" as const :
          stopReason === "end_turn" && !signal.aborted ? "completed" as const : "failed" as const };
      }
      if (typeof frame.method !== "string") throw new Error("Unexpected ACP response.");
      if (!Object.hasOwn(frame, "id")) {
        notification(frame);
        continue;
      }
      const id = acpRpcId.parse(frame.id);
      z.object({ sessionId: z.literal(threadId) }).parse(frame.params);
      if (frame.method === "fs/read_text_file") read(id, frame.params);
      else if (frame.method === "session/request_permission") edits.permission(id, frame.params);
      else if (frame.method === "fs/write_text_file") edits.write(id, frame.params);
      else refuse(id);
    }
  } finally {
    input.signal.removeEventListener("abort", onCancel);
    local.abort();
    await edits.close();
  }
}
