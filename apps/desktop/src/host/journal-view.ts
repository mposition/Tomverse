import { codeReferenceKind, codeReferencePath, MAX_CODE_REFERENCES, type Change, type Entry, type RunStatus,
  type Transmission, type Verification } from "../contract";
import { hasUnconfirmedToolOutcome, safeText, type SessionState } from "../../../tomverse-cli/src/runtime.js";

const credentialPattern = /tvk_[A-Za-z0-9_-]{12,}/;

export function hasCredential(text: string, key: string): boolean {
  return text.includes(key) || credentialPattern.test(text);
}

export function cleanText(text: string, key?: string) {
  const withoutKey = key ? text.replaceAll(key, "[credential removed]") : text;
  return safeText(withoutKey.replace(/tvk_[A-Za-z0-9_-]{12,}/g, "[credential removed]"));
}

export function journalEntries(state: SessionState, key?: string): Entry[] {
  return state.messages.slice(-80).flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") return [];
    const text = message.role === "user" && state.tasks.length === 1 && Array.isArray(state.tasks[0]?.references) && state.tasks[0].references.length
      ? state.tasks[0].prompt : typeof message.content === "string"
      ? message.content
      : message.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("");
    if (!text) return [];
    return [{ role: message.role, text: cleanText(text.slice(0, 24_000), key) }];
  });
}

export function journalReferences(state: SessionState, key?: string) {
  const references = state.tasks[0]?.references;
  if (!Array.isArray(references)) return [];
  return references.slice(0, MAX_CODE_REFERENCES).flatMap((reference) => {
    const kind = codeReferenceKind.safeParse(reference?.kind);
    const path = codeReferencePath.safeParse(reference?.path);
    return kind.success && path.success ? [{ kind: kind.data, path: cleanText(path.data, key) }] : [];
  });
}

export function journalStatus(state: SessionState): RunStatus {
  if (state.tools.some(hasUnconfirmedToolOutcome)) return "unknown";
  switch (state.status) {
    case "completed": return "completed";
    case "cancelled": return "stopped";
    case "unknown_outcome": return "unknown";
    case "error": return "failed";
    case "idle":
    case "running": return "unknown";
    default: return "blocked";
  }
}

export function journalChanges(state: SessionState): Change[] {
  const rows: Change[] = state.changes.map((change) => ({
    id: change.changeId, path: cleanText(change.path), kind: change.kind, current: change.state,
  }));
  state.tools.forEach((tool, toolIndex) => {
    if (tool.toolName !== "apply_patch" || !tool.output || typeof tool.output !== "object" ||
        !("files" in tool.output) || !Array.isArray(tool.output.files)) return;
    tool.output.files.forEach((file, fileIndex) => {
      if (typeof file?.path !== "string" || typeof file?.action !== "string" ||
          !["failed", "not_attempted"].includes(file?.status)) return;
      if (state.changes.some((change) => change.toolCallId === tool.toolCallId && change.path === file.path)) return;
      rows.push({ id: `result-${toolIndex}-${fileIndex}`, path: cleanText(file.path), kind: file.action, current: file.status });
    });
  });
  return rows.slice(-80);
}

export function journalTransmission(state: SessionState): Transmission[] {
  return state.generations.slice(-80).map((generation) => ({
    seq: generation.seq, purpose: generation.purpose, state: generation.state,
    model: generation.routedModel ?? generation.receipt?.modelId,
    httpStatus: generation.httpStatus, receipt: generation.receipt?.status, contents: generation.transmission,
  }));
}

export function journalChecks(state: SessionState): Verification[] {
  return state.tools.filter((tool) => tool.toolName === "run_command").slice(-80).map((tool) => {
    const output = tool.output;
    const exitCode = output && typeof output === "object" && "exitCode" in output ? output.exitCode : undefined;
    const status = hasUnconfirmedToolOutcome(tool) ? "unconfirmed" : output && typeof output === "object" && "status" in output ? output.status : undefined;
    return { tool: tool.toolName, state: typeof status === "string" ? status : tool.state, ...(typeof exitCode === "number" ? { exitCode } : {}) };
  });
}
