import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../../../tomverse-cli/src/runtime.js";
import { codeHistoryTitle, sessionId } from "../contract";
import { githubPullUrl, taskPull, type TaskPull } from "../github-pr-contract";
import { savedIndependentReview } from "../independent-review-contract";

/**
 * The task's final independent review, kept for the account that ran it (owner: a digest of that account's review owner) and the
 * folder it reviewed. One that no longer reads drops on its own, never the rest of the task's display data.
 */
const savedTaskReview = z.object({ owner: z.string().regex(/^[0-9a-f]{64}$/), root: z.string().min(1).max(4_096), view: savedIndependentReview }).strict();
export type SavedTaskReview = z.infer<typeof savedTaskReview>;

export const MAX_TASK_PULLS = 5;

const historyDisplay = z.record(sessionId, z.object({
  title: codeHistoryTitle.optional(), pinnedAt: z.number().int().positive().optional(), titleRequested: z.literal(true).optional(),
  /** The pull requests the task opened, newest first. */
  pulls: z.array(taskPull).max(MAX_TASK_PULLS).optional(),
  independentReview: savedTaskReview.optional().catch(undefined),
}));
type HistoryDisplay = z.infer<typeof historyDisplay>;

export function readCodeHistoryDisplay(file: string | null): HistoryDisplay {
  if (!file) return {};
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.size > 4 * 1024 * 1024) return {};
    return historyDisplay.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch { return {}; }
}

export function writeCodeHistoryDisplay(file: string, entries: HistoryDisplay) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, JSON.stringify(entries));
}

/** Records a pull request the task opened, as the newest of its pulls. One it already had keeps its last read state. */
export function addTaskPull(file: string, id: string, url: string): TaskPull | null {
  const ref = githubPullUrl(url);
  if (!ref || !sessionId.safeParse(id).success) return null;
  const display = readCodeHistoryDisplay(file);
  const pulls = display[id]?.pulls ?? [];
  const pull = pulls.find((row) => row.url === ref.url) ?? { url: ref.url, number: ref.number };
  display[id] = { ...display[id], pulls: [pull, ...pulls.filter((row) => row.url !== ref.url)].slice(0, MAX_TASK_PULLS) };
  writeCodeHistoryDisplay(file, display);
  return pull;
}

/** Saves what gh read for one of the task's pulls. False when the task no longer has it (deleted, or the file changed). */
export function saveTaskPull(file: string, id: string, pull: TaskPull) {
  const display = readCodeHistoryDisplay(file);
  const pulls = display[id]?.pulls;
  if (!pulls?.some((row) => row.url === pull.url)) return false;
  display[id] = { ...display[id], pulls: pulls.map((row) => row.url === pull.url ? pull : row) };
  writeCodeHistoryDisplay(file, display);
  return true;
}

/** Keeps the task's final independent review with its display data, replacing the one an earlier run of the task left. */
export function saveTaskReview(file: string, id: string, review: SavedTaskReview) {
  if (!sessionId.safeParse(id).success) return false;
  const parsed = savedTaskReview.safeParse(review);
  if (!parsed.success) return false;
  const display = readCodeHistoryDisplay(file);
  display[id] = { ...display[id], independentReview: parsed.data };
  writeCodeHistoryDisplay(file, display);
  return true;
}

/** The account a saved review belongs to, as the display data keeps it: a digest, never the review owner itself. */
export const taskReviewOwner = (owner: string) => createHash("sha256").update(JSON.stringify(["independent-review", owner])).digest("hex");

/** The task's saved review, only for the account that ran it and the folder it reviewed. */
export function readTaskReview(file: string, id: string, owner: string, root: string) {
  const saved = readCodeHistoryDisplay(file)[id]?.independentReview;
  return saved && saved.owner === taskReviewOwner(owner) && saved.root === root ? saved.view : undefined;
}
