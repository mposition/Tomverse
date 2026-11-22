import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { same, sha256, writeFileAtomic } from "../../../tomverse-cli/src/runtime.js";
import { sessionId, type Task } from "../contract";
import { codexFixtureExecution } from "../code-execution";
import type { CodexFixtureInput } from "./codex-fixture-input";
import { desktopCodeNotice } from "./desktop-notice";

const nativeId = z.string().regex(/^[\w.:-]{1,160}$/);
const assignment = z.object({ threadId: nativeId, turnId: nativeId, model: nativeId });
const plan = z.object({ activeId: z.null(), items: z.array(z.object({
  id: nativeId, title: z.string().max(1600), complete: z.boolean(), cancelled: z.boolean(),
  completionUnverified: z.boolean().optional(), nativeAssignment: assignment.optional(), evidenceStart: z.number().int().min(0).max(64).optional(),
  evidence: z.array(z.object({ tool: z.literal("run_command"), state: z.enum(["succeeded", "failed", "unconfirmed"]),
    assignment, nativeItemId: nativeId.optional() })).max(64),
}).refine((row) => {
  const start = row.evidenceStart ?? 0;
  if (start > row.evidence.length) return false;
  if (!row.complete) return true;
  const current = row.evidence.slice(start);
  return !row.cancelled && current.length > 0 && current.every(({ state }) => state === "succeeded") &&
    row.evidence.every(({ state }) => state !== "unconfirmed");
})).max(24) });
const entry = z.union([z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(24_000) }), z.object({ role: z.literal("plan") })]);
const checkpoint = z.object({
  version: z.literal(1), id: sessionId, root: z.string().max(4096), title: z.string().max(80), mode: z.enum(["ask", "plan"]),
  status: z.enum(["completed", "stopped", "failed", "unknown"]), entries: z.array(entry).max(80),
  plan: plan.optional(), nativeSession: assignment.optional(),
});

export function codexHistoryHome(apiHistoryHome: string, fixture: CodexFixtureInput) {
  const scope = sha256(JSON.stringify([apiHistoryHome, fixture.executable, fixture.version, fixture.model, fixture.origin]));
  return join(dirname(apiHistoryHome), `codex-${scope}`);
}

export const codexSessionDirectory = (home: string, id: string) => join(home, "sessions", sessionId.parse(id));
const checkpointPath = (directory: string) => join(directory, "session.json");
const limit = 8 * 1024 * 1024;

function ensureLocalDirectory(directory: string) {
  if (!existsSync(directory)) {
    ensureLocalDirectory(dirname(directory));
    mkdirSync(directory, { mode: 0o700 });
  }
  if (!lstatSync(directory).isDirectory() || !same(realpathSync(directory), directory)) throw new Error("The Codex history folder changed.");
}

export function saveCodexHistory(home: string, task: Task, mode: "ask" | "plan", starting = false) {
  const id = sessionId.parse(task.id);
  const directory = codexSessionDirectory(home, id);
  ensureLocalDirectory(directory);
  const entries = task.entries.filter(({ role }) => role !== "event");
  const recent = entries.slice(-78);
  if (entries.length > recent.length && !recent.some(({ role }) => role === "plan") && task.plan) recent.unshift({ role: "plan" });
  if (entries.length > 78 && entries[0]) recent.unshift(entries[0]);
  const data = checkpoint.parse({
    version: 1, id, root: task.root, title: task.title, mode, status: starting ? "unknown" : task.status,
    entries: recent.map((entry) => entry.role === "plan" ? entry : { ...entry, text: entry.text.slice(0, 24_000) }),
    plan: task.plan && { activeId: null, items: task.plan.items.map((row) => ({
      ...row, evidence: row.evidence.map((item) => item.state === "running" ? { ...item, state: "unconfirmed" } : item),
      ...(starting && !row.complete && !row.cancelled ? { completionUnverified: true } : {}),
    })) },
    nativeSession: task.nativeSession,
  });
  writeFileAtomic(checkpointPath(directory), JSON.stringify(data));
}

export function readCodexHistory(home: string, id: string, root: string) {
  try {
    const directory = codexSessionDirectory(home, id);
    if (!same(realpathSync(directory), directory)) return null;
    const path = checkpointPath(directory);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > limit || !same(realpathSync(path), path)) return null;
    const result = checkpoint.parse(JSON.parse(readFileSync(path, "utf8")));
    return result.id === id && result.root === root ? result : null;
  } catch { return null; }
}

export function listCodexHistory(home: string, root: string) {
  try {
    const directory = join(home, "sessions");
    if (!same(realpathSync(directory), directory)) return [];
    return readdirSync(directory).flatMap((id) => {
      const saved = readCodexHistory(home, id, root);
      return saved ? [{ id, title: saved.title, status: saved.status }] : [];
    });
  } catch { return []; }
}

export function restoredCodexTask(saved: z.infer<typeof checkpoint>): Task {
  const entries: Task["entries"] = [...saved.entries];
  if (saved.status === "unknown") entries.push(desktopCodeNotice("runUnknown"));
  if (saved.status === "failed") entries.push(desktopCodeNotice("runtimeFailed"));
  return {
    id: saved.id, root: saved.root, title: saved.title, status: saved.status, entries, plan: saved.plan,
    readOnly: true, savedLocally: true, execution: codexFixtureExecution, nativeSession: saved.nativeSession,
    model: saved.nativeSession?.model, canResume: saved.status === "stopped" && !!saved.nativeSession,
    canCheckRecovery: saved.status === "unknown" && !!saved.nativeSession,
    changes: [], checks: [], transmission: [],
  };
}
