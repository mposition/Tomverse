import { randomUUID } from "node:crypto";
import { normalize } from "node:path";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { safeLine, safeText } from "../../../tomverse-cli/src/display.js";
import { taskAnalysisSchema, type TaskAnalysis } from "../../../tomverse-cli/src/task-plan.js";
import { readFileTool } from "../../../tomverse-cli/src/tools.js";
import { sha256 } from "../../../tomverse-cli/src/session.js";
import { same, Workspace } from "../../../tomverse-cli/src/workspace.js";
import { kimiNativeSessionId, MAX_CODE_PROMPT_CHARACTERS, type CodeNativeAssignment, type CodeTaskPlan } from "../contract";
import { initializeAcp, readCliFrames, type Frame } from "./cli-protocol";
import { hasCredential } from "./journal-view";
import type { NativePatchTool } from "./native-patches";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { acpEdits, acpRpcId, kimiWriteInput } from "./acp-edits";

const shortId = z.string().regex(/^[\w.:-]{1,160}$/);
const phase = z.enum(["pending", "in_progress", "completed"]);
const maxPlanItems = 24;
const plan = z.object({ entries: z.array(z.object({ content: z.string().trim().min(1).max(1600), status: phase,
  _meta: z.object({ qwenTodo: z.object({ id: z.string().regex(/^[\w.:-]{1,155}$/) }) }).optional() })).max(maxPlanItems) });
const analyzedEntry = z.object({ title: z.string().trim().min(1).max(160), turnId: z.uuid(), analysis: taskAnalysisSchema }).strict();
function readAnalyzedEntry(content: string) {
  if (content.startsWith("{")) {
    try {
      const parsed = analyzedEntry.safeParse(JSON.parse(content));
      if (parsed.success) return parsed.data;
    } catch { /* Plain task titles do not carry analysis. */ }
  }
}
const callUpdate = z.object({ toolCallId: shortId, status: z.enum(["pending", "in_progress", "completed", "failed"]).optional(),
  rawInput: z.object({ file_path: z.string().min(1).max(4096) }).optional().catch(undefined),
  _meta: z.object({ toolName: z.enum(["read_file", "write_file"]).optional() }).optional().catch(undefined) });
const qwenSession = z.object({
  sessionId: z.uuid().optional(), modes: z.object({ currentModeId: z.enum(["plan", "default"]) }),
  models: z.object({ currentModelId: z.string(), availableModels: z.tuple([z.object({ modelId: z.string(),
    _meta: z.object({ authType: z.literal("openai"), baseModelId: shortId, baseUrl: z.url(), envKey: z.literal("OPENAI_API_KEY") }) })]) }),
});
const kimiOptions = z.object({ configOptions: z.array(z.object({ id: z.string(), currentValue: z.unknown(),
  options: z.array(z.object({ value: z.string(), name: z.string() })) })).max(8) });
const kimiSession = kimiOptions.extend({ sessionId: kimiNativeSessionId.optional(),
  modes: z.object({ currentModeId: z.enum(["plan", "default"]) }) });
const kimiArgsChunk = z.object({ content: z.tuple([z.object({ type: z.literal("content"),
  content: z.object({ type: z.literal("text"), text: z.string().max(256 * 1024) }) })]) });
const kimiStart = z.object({ title: z.enum(["Read", "Write"]), kind: z.enum(["read", "edit"]) });
const kimiPath = z.object({ path: z.string().max(4096) });
const readInput = z.object({ path: z.string().min(1).max(4096), line: z.int().min(1).max(10_000_000).nullish(),
  limit: z.int().min(1).max(10_000).nullish() });
const stop = z.object({ stopReason: z.enum(["end_turn", "cancelled", "max_tokens", "max_turn_requests", "refusal"]) });
type Row = CodeTaskPlan["items"][number];
type Evidence = Row["evidence"][number];
type ActiveAnalysis = { rowId: string; content: string; summary: TaskAnalysis };
type Call = { tool: "read_file" | "apply_patch"; evidence: Evidence; path?: string; read: boolean;
  proposed?: z.infer<typeof kimiWriteInput>; confirmed?: boolean; analysis?: ActiveAnalysis };
function completedRow(row: Row) {
  const current = row.evidence.slice(row.evidenceStart ?? 0);
  return !row.cancelled && row.nativeStatus === "completed" && current.length > 0 &&
    current.every(({ state }) => state === "succeeded") &&
    !row.evidence.some(({ state }) => state === "running" || state === "unconfirmed");
}
export type AcpTurn = { session: CodeNativeAssignment; plan?: CodeTaskPlan; answer?: string;
  messages: Array<{ role: "user" | "assistant"; text: string }>; pendingFollowUp?: string;
  status?: "stopped" | "completed" | "failed" };
type QueueFollowUp = (text: string) => Promise<boolean>;
type TurnInput = { project: ProjectRoot; protectedRoots: string[]; connectionKey: string; version: string; clientVersion: string;
  model: string; origin: string; prompt: string; mode: "ask" | "plan" | "agent"; signal: AbortSignal;
  previous?: { session: CodeNativeAssignment; plan?: CodeTaskPlan }; patchTool?: NativePatchTool;
  beforeFollowUp?: () => void; provider: "qwen" | "moonshot" };

export async function observeAcpTurn(child: { stdout: Readable; stdin: Writable }, input: TurnInput,
  publish: (turn: AcpTurn) => void, registerFollowUp?: (queue: QueueFollowUp) => void) {
  const incoming = readCliFrames(child.stdout, 2 * 1024 * 1024);
  const local = new AbortController();
  const signal = AbortSignal.any([local.signal, input.signal]);
  const workspace = new Workspace(input.project.path, input.protectedRoots);
  const kimi = input.provider === "moonshot";
  const samePath = (first: string, second: string) => same(normalize(first), normalize(second));
  const send = (frame: Frame) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
  const request = (id: number, method: string, params: Frame) => send({ id, method, params });
  const refuse = (id: z.infer<typeof acpRpcId>) => send({ id, error: { code: -32602, message: "Desktop did not authorize this action." } });
  const calls = new Map<string, Call>();
  const previousRows = input.previous?.plan?.items ?? [];
  const previousCallIds = new Set(previousRows.flatMap(({ evidence }) => evidence.map(({ nativeItemId }) => nativeItemId)));
  let activeAnalysis: ActiveAnalysis | undefined;
  let analysis: TaskAnalysis | undefined;
  let followUp: { text: string; resolve: (sent: boolean) => void } | undefined;
  let cancelRequested = false;
  const edits = acpEdits(workspace, input.patchTool, signal, (id, result) => send({ id, result }), refuse,
    (id) => {
      const call = calls.get(id);
      return !followUp && !!activeAnalysis && call?.tool === "apply_patch" && call.analysis === activeAnalysis && call.evidence.state === "running";
    },
    kimi ? (id) => calls.get(id)?.proposed : undefined);
  let rows = new Map(previousRows.map((row) => [row.id, row]));
  let planAccepted = false;
  let session: CodeNativeAssignment;
  const messages: AcpTurn["messages"] = [];
  let answer = "";
  let streaming = false;
  let promptId = 6;
  // Kimi's native plan mode uses a private plan file. Desktop publishes the plan via TodoList with read-only tools.
  const expectedMode = kimi || input.mode === "agent" ? "default" : "plan";
  let modelId: string | undefined;
  let modeConfirmed = false;
  function checkKimiModel(options: z.infer<typeof kimiOptions>["configOptions"]) {
    const option = options.find(({ id }) => id === "model");
    return option?.currentValue === "local" && option.options.length === 1 &&
      option.options[0]?.value === "local" && option.options[0].name === input.model;
  }
  const activeRow = () => {
    if (!planAccepted) return undefined;
    const active = [...rows.values()].filter((row) => !row.cancelled && row.nativeStatus === "in_progress" &&
      row.nativeAssignment?.turnId === session.turnId);
    return active.length === 1 ? active[0] : undefined;
  };
  const snapshot = (cancelled = false): AcpTurn => ({
    session, answer: answer ? safeText(answer) : undefined,
    messages: [...messages], pendingFollowUp: followUp?.text,
    plan: rows.size ? { activeId: streaming ? activeRow()?.id ?? null : null, analysis,
      items: [...rows.values()].map((row) => {
        const complete = completedRow(row);
        return { ...row, complete, cancelled: row.cancelled || (cancelled && row.nativeStatus !== "completed"),
          completionUnverified: row.nativeStatus === "completed" && !complete,
          evidence: row.evidence.map((record) => !streaming && record.state === "running" ? { ...record, state: "unconfirmed" } : { ...record }) };
      }),
    } : undefined,
  });
  const hasInFlightTools = () => edits.pending() || [...calls.values()].some(({ evidence }) => evidence.state === "running");
  const onCancel = () => {
    if (cancelRequested || !streaming) return;
    cancelRequested = true;
    send({ method: "session/cancel", params: { sessionId: session.threadId } });
  };
  const next = async () => {
    const result = await incoming.next();
    if (result.done || result.value.jsonrpc !== "2.0") throw new Error("The ACP connection closed or changed its protocol.");
    return result.value;
  };
  const rejectPlan = () => {
    planAccepted = false;
    activeAnalysis = undefined;
    publish(snapshot());
  };
  const notification = (frame: Frame) => {
    if (!kimi && (frame.method === "qwen/notify/session/last-user-prompt" || frame.method === "qwen/notify/session/title-update" ||
        frame.method === "qwen/notify/session/sources-changed" || frame.method === "qwen/notify/session/goal-changed")) {
      z.object({ sessionId: z.literal(session.threadId) }).parse(frame.params);
      return;
    }
    if (!kimi && (frame.method === "qwen/notify/session/model-update" || frame.method === "qwen/notify/session/mode-update")) {
      const scope = z.object({ sessionId: z.literal(session.threadId), currentModelId: z.string().optional(),
        currentModeId: z.string().optional() }).parse(frame.params);
      if (frame.method.endsWith("/model-update") ? scope.currentModelId !== modelId : scope.currentModeId !== expectedMode) {
        throw new Error("The ACP agent changed the approved session configuration.");
      }
      return;
    }
    if (frame.method !== "session/update") throw new Error(`Unexpected ACP notification: ${safeLine(String(frame.method)).slice(0, 100)}.`);
    const { update } = z.object({ sessionId: z.literal(session.threadId), update: z.record(z.string(), z.unknown()) }).parse(frame.params);
    if (update.sessionUpdate === "current_mode_update" || update.sessionUpdate === "config_option_update") {
      if (!kimi) throw new Error("The ACP agent changed the approved session configuration.");
      if (update.sessionUpdate === "current_mode_update") {
        if (update.currentModeId !== expectedMode) throw new Error("Kimi Code changed the approved session mode.");
        modeConfirmed = true;
      } else {
        const { configOptions } = kimiOptions.parse(update);
        if (!checkKimiModel(configOptions) || configOptions.find(({ id }) => id === "mode")?.currentValue !== expectedMode) {
          throw new Error("Kimi Code changed the approved session configuration.");
        }
      }
      return;
    }
    if (!streaming) return;
    if (update.sessionUpdate === "agent_message_chunk") {
      const content = z.object({ type: z.literal("text"), text: z.string() }).safeParse(update.content);
      if (content.success && !signal.aborted) answer += content.data.text.slice(0, Math.max(0, 24_000 - answer.length));
      publish(snapshot());
    } else if (update.sessionUpdate === "plan") {
      if (followUp) return;
      const parsed = plan.safeParse(update);
      if (!parsed.success || parsed.data.entries.filter(({ status }) => status === "in_progress").length > 1) {
        rejectPlan();
        return;
      }
      const updated = new Map<string, Row>();
      let firstAnalysis: TaskAnalysis | undefined;
      let currentAnalysis: ActiveAnalysis | undefined;
      for (const { content, status, _meta } of parsed.data.entries) {
        const analyzed = readAnalyzedEntry(content);
        const label = analyzed?.title ?? content;
        const id = kimi ? `kimi-${sha256(label).slice(0, 32)}` : `qwen-${_meta?.qwenTodo.id ?? ""}`;
        const title = safeLine(label).trim();
        if (!title || updated.has(id) || (!kimi && !_meta)) {
          rejectPlan();
          return;
        }
        const previous = rows.get(id);
        const freshAnalysis = analyzed?.turnId === session.turnId;
        const currentAssignment = previous?.nativeAssignment?.turnId === session.turnId;
        const reopeningSavedRow = status === "in_progress" && freshAnalysis && !currentAssignment;
        if (previous?.nativeStatus === "completed" && !previous.cancelled && previous.title === title &&
            status !== "completed" && !reopeningSavedRow) {
          updated.set(id, previous);
          continue;
        }
        if (freshAnalysis) {
          firstAnalysis ??= analyzed.analysis;
          if (status === "in_progress") currentAnalysis = { rowId: id, content, summary: analyzed.analysis };
        }
        const evidence = previous?.evidence ?? [];
        const freshWork = previous && (previous.cancelled || previous.title !== title ||
          (status === "in_progress" && (!currentAssignment || previous.nativeStatus === "completed")) ||
          (status === "pending" && previous.nativeStatus === "in_progress"));
        updated.set(id, { id, title, segmentId: session.threadId, nativeStatus: status, evidence,
          nativeAssignment: status === "in_progress" ? session : !freshWork ? previous?.nativeAssignment : undefined,
          evidenceStart: freshWork ? evidence.length : previous?.evidenceStart, complete: false, cancelled: false });
      }
      for (const [id, row] of rows) {
        if (!updated.has(id)) updated.set(id, { ...row, cancelled: !completedRow(row) });
      }
      if (updated.size > maxPlanItems) {
        rejectPlan();
        return;
      }
      rows = updated;
      planAccepted = true;
      if (activeRow()?.id !== currentAnalysis?.rowId) currentAnalysis = undefined;
      analysis = currentAnalysis?.summary ?? firstAnalysis ?? analysis;
      if (activeAnalysis?.rowId !== currentAnalysis?.rowId || activeAnalysis?.content !== currentAnalysis?.content) {
        activeAnalysis = currentAnalysis;
      }
      publish(snapshot());
    } else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      const parsed = callUpdate.safeParse(update);
      if (!parsed.success || previousCallIds.has(parsed.data.toolCallId)) return;
      const item = parsed.data;
      let call = calls.get(item.toolCallId);
      const nativeStart = kimi ? kimiStart.safeParse(update) : undefined;
      const name = nativeStart?.success ? nativeStart.data.title === "Read" ? "read_file" : "write_file" : item._meta?.toolName;
      if (!call && name && (item.status === "pending" || (kimi && item.status === "in_progress"))) {
        if (calls.size >= 64) throw new Error("The ACP agent exceeded the turn's tool limit.");
        const tool = name === "read_file" ? "read_file" : "apply_patch";
        const row = activeRow();
        const analysis = tool === "apply_patch" ? activeAnalysis : undefined;
        const evidence: Evidence = { tool, state: "running", assignment: session, nativeItemId: item.toolCallId };
        if (row && row.evidence.length < 64 && (tool === "read_file" || analysis)) row.evidence.push(evidence);
        call = { tool, evidence, read: false, analysis };
        calls.set(item.toolCallId, call);
      }
      if (call?.evidence.state === "running") {
        if (kimi) {
          const receivedPath = kimiPath.safeParse(update.rawInput);
          if (receivedPath.success) call.path ??= receivedPath.data.path;
          if (call.tool === "apply_patch" && update.rawInput === undefined && !call.confirmed) {
            const chunk = kimiArgsChunk.safeParse(update);
            if (chunk.success) {
              try {
                const args = kimiWriteInput.safeParse(JSON.parse(chunk.data.content[0].content.text));
                call.proposed = args.success ? args.data : undefined;
              } catch {
                call.proposed = undefined;
              }
            }
          } else if (call.tool === "apply_patch" && update.rawInput !== undefined) {
            const current = kimiWriteInput.safeParse(update.rawInput);
            call.confirmed = current.success && !!call.proposed && samePath(current.data.path, call.proposed.path) &&
              current.data.content === call.proposed.content;
          }
        } else call.path ??= item.rawInput?.file_path;
        if (item.status === "failed") call.evidence.state = "failed";
        if (item.status === "completed") {
          const verified = call.tool === "read_file" ? call.read : edits.written(item.toolCallId);
          if (!verified) throw new Error("The ACP agent reported a tool result without a confirmed Desktop operation.");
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
        call.evidence.state === "running" && samePath(call.path, path));
      if (candidates.length === 1) candidates[0]!.read = true;
      send({ id, result: { content: result.text } });
    } catch {
      if (kimi) send({ id, error: { code: -32002, message: "The file is unavailable in the Desktop workspace." } });
      else refuse(id);
    }
  };
  try {
    const initialize = await initializeAcp({ send, read: async (matches) => {
      const frame = await next();
      if (!matches(frame) || frame.error || frame.method) throw new Error("Unexpected ACP initialization response.");
      return frame;
    } }, input.provider, { client: input.clientVersion, executable: input.version }, { fs: { readTextFile: true, writeTextFile: true } });
    if (!kimi) {
      if (input.previous && initialize.agentCapabilities?.loadSession !== true) throw new Error("Qwen Code cannot load the saved session.");
      if (initialize.authMethods?.length !== 1 || initialize.authMethods[0]?.id !== "openai") {
        throw new Error("The Qwen Code loopback authentication method changed.");
      }
      signal.throwIfAborted();
      request(2, "authenticate", { methodId: "openai" });
      const auth = await next();
      if (auth.id !== 2 || auth.method || auth.error || !auth.result) throw new Error("The Qwen Code loopback profile was not authenticated.");
    }
    signal.throwIfAborted();
    const previous = input.previous;
    if (previous) session = { ...previous.session, turnId: randomUUID() };
    request(3, previous ? (kimi ? "session/resume" : "session/load") : "session/new", { cwd: input.project.path, mcpServers: [],
      ...(previous && { sessionId: previous.session.threadId }) });
    let ready: unknown;
    for (;;) {
      const frame = await next();
      if (frame.id === 3 && !frame.error && !frame.method) {
        ready = frame.result;
        break;
      }
      if (!previous || Object.hasOwn(frame, "id") || frame.method !== "session/update") {
        throw new Error("Unexpected ACP session startup frame.");
      }
      notification(frame);
    }
    let threadId: string;
    let switchMode = false;
    if (kimi) {
      const state = kimiSession.parse(ready);
      threadId = kimiNativeSessionId.parse(state.sessionId ?? previous?.session.threadId);
      if (!checkKimiModel(state.configOptions) ||
          state.configOptions.find(({ id }) => id === "mode")?.currentValue !== state.modes.currentModeId) {
        throw new Error("The Kimi Code session configuration changed.");
      }
      switchMode = state.modes.currentModeId !== expectedMode;
    } else {
      const state = qwenSession.parse(ready);
      threadId = z.uuid().parse(state.sessionId ?? previous?.session.threadId);
      const [model] = state.models.availableModels;
      if (state.models.currentModelId !== model.modelId || model._meta.baseModelId !== input.model ||
          model._meta.baseUrl !== `${input.origin}/v1` || state.modes.currentModeId !== expectedMode) {
        throw new Error("The Qwen Code session configuration changed.");
      }
      modelId = model.modelId;
    }
    if (previous && previous.session.threadId !== threadId) throw new Error("The ACP agent changed the saved session ID.");
    session = { provider: input.provider, model: input.model, threadId, turnId: previous ? session!.turnId : randomUUID() };
    const acknowledge = async (id: number) => {
      for (;;) {
        const frame = await next();
        if (frame.id === id && !frame.method && !frame.error && z.object({}).safeParse(frame.result).success) return;
        if (Object.hasOwn(frame, "id")) throw new Error("Unexpected ACP response.");
        notification(frame);
      }
    };
    if (switchMode) {
      request(5, "session/set_mode", { sessionId: threadId, modeId: expectedMode });
      await acknowledge(5);
      if (!modeConfirmed) throw new Error("Kimi Code did not confirm the approved session mode.");
    }
    const startPrompt = (text: string) => {
      signal.throwIfAborted();
      assertProjectRoot(input.project);
      const analysisInstruction = `Inspect relevant project files read-only first. To publish the analysis, use the native task list tool with this JSON string in the first work item's title or content, replacing the examples with actual analysis: {"title":"Short task title","turnId":"${session.turnId}","analysis":{"objective":"Goal","verifiedFacts":[],"assumptions":[],"scope":"Scope","verification":"Verification","completion":"Done when"}}. Keep the JSON under 1500 characters.`;
      const editInstruction = "A simple answer does not need a task list. Before proposing an edit, publish the analysis in the active work item as described and mark the row in_progress. Keep the row active until the file operation returns. Publish fresh analysis after resuming or receiving a new instruction. Every edit needs Desktop approval.";
      const instruction = input.mode === "agent" ? `${analysisInstruction} ${editInstruction}` :
        input.mode === "plan" ? `${analysisInstruction} Publish the ordered task list and stop before implementation.` : undefined;
      const prompt = instruction ? `${text}\n\nDesktop instructions:\n${instruction}` : text;
      streaming = true;
      cancelRequested = false;
      request(++promptId, "session/prompt", { sessionId: threadId, prompt: [{ type: "text", text: prompt }] });
      publish(snapshot());
    };
    registerFollowUp?.((text) => {
      const trimmed = text.trim();
      if (!streaming || signal.aborted || followUp || edits.pending() || !trimmed ||
          trimmed.length > MAX_CODE_PROMPT_CHARACTERS || /^[\/!]/.test(trimmed) || hasCredential(trimmed, input.connectionKey)) {
        return Promise.resolve(false);
      }
      return new Promise((resolve) => {
        followUp = { text: trimmed, resolve };
        publish(snapshot());
        if (!hasInFlightTools()) onCancel();
      });
    });
    startPrompt(input.prompt);
    input.signal.addEventListener("abort", onCancel, { once: true });
    for (;;) {
      const frame = await next();
      if (frame.id === promptId && !frame.method) {
        const { stopReason } = stop.parse(frame.result);
        if (hasInFlightTools()) {
          throw new Error("The ACP agent stopped before confirming the outcome of its tools.");
        }
        streaming = false;
        if (answer) messages.push({ role: "assistant", text: safeText(answer) });
        answer = "";
        if (followUp && !signal.aborted && (stopReason === "end_turn" || stopReason === "cancelled" && cancelRequested)) {
          input.beforeFollowUp?.();
          const instruction = followUp;
          for (const id of calls.keys()) previousCallIds.add(id);
          calls.clear();
          for (const [id, row] of rows) {
            if (completedRow(row) || row.cancelled) continue;
            rows.set(id, { ...row, nativeStatus: "pending", evidenceStart: row.evidence.length, nativeAssignment: undefined });
          }
          session = { ...session, turnId: randomUUID() };
          planAccepted = false;
          activeAnalysis = undefined;
          analysis = undefined;
          messages.push({ role: "user", text: instruction.text });
          followUp = undefined;
          try {
            startPrompt(instruction.text);
            instruction.resolve(true);
          } catch (error) {
            instruction.resolve(false);
            throw error;
          }
          continue;
        }
        followUp?.resolve(false);
        followUp = undefined;
        if (kimi) {
          request(6, "session/close", { sessionId: threadId });
          await acknowledge(6);
        }
        const stopped = stopReason === "cancelled" && signal.aborted;
        return { ...snapshot(stopped), status: stopped ? "stopped" as const :
          stopReason === "end_turn" && !signal.aborted ? "completed" as const : "failed" as const };
      }
      if (typeof frame.method !== "string") throw new Error("Unexpected ACP response.");
      if (!Object.hasOwn(frame, "id")) {
        notification(frame);
        if (followUp && !hasInFlightTools()) onCancel();
        continue;
      }
      const id = acpRpcId.parse(frame.id);
      z.object({ sessionId: z.literal(threadId) }).parse(frame.params);
      if (frame.method === "fs/read_text_file") read(id, frame.params);
      else if (frame.method === "session/request_permission") {
        if (followUp) send({ id, result: { outcome: { outcome: "cancelled" } } });
        else edits.permission(id, frame.params);
      }
      else if (frame.method === "fs/write_text_file") {
        const actual = kimiWriteInput.strip().safeParse(frame.params);
        const confirmed = !kimi || (actual.success && [...calls.values()].some(({ confirmed, evidence, proposed }) =>
          confirmed && evidence.state === "running" && proposed &&
          samePath(proposed.path, actual.data.path) && proposed.content === actual.data.content));
        edits.write(id, confirmed ? frame.params : undefined);
      }
      else refuse(id);
    }
  } finally {
    followUp?.resolve(false);
    input.signal.removeEventListener("abort", onCancel);
    local.abort();
    await edits.close();
  }
}
