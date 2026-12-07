import type { Language } from "../../../../lib/language";
import { desktopIndependentReviewCopy } from "../../../../locales/desktopIndependentReview";
import { desktopProgressCopy } from "../../../../locales/desktopTaskList";
import { desktopTaskPanelCopy } from "../../../../locales/desktopTaskPanel";
import type { Task } from "../contract";
import { progressFor } from "./ReportedTaskList";

/** Whether the Code tab's task status panel is shown beside the conversation; the person's choice, kept on this computer. */
export const TASK_PANEL_PREFERENCE = "tomverse.codeTaskPanel";
/** Below this width the panel no longer takes a column: it opens over the conversation and starts closed. */
export const TASK_PANEL_DRAWER_QUERY = "(max-width: 959px)";

export type TaskPanelMode = "column" | "drawer";
export type TaskPanelSection = "tasks" | "chapters" | "changes" | "pulls" | "review";

/** Open unless the person closed it. */
export function readTaskPanelOpen(storage: Pick<Storage, "getItem">) {
  try { return storage.getItem(TASK_PANEL_PREFERENCE) !== "closed"; } catch { return true; }
}

export function writeTaskPanelOpen(storage: Pick<Storage, "setItem">, open: boolean) {
  try { storage.setItem(TASK_PANEL_PREFERENCE, open ? "open" : "closed"); } catch { /* the choice lasts for this session */ }
}

/** A narrow window, or one already sharing its width with the browser, shows the panel as a drawer over the conversation. */
export function taskPanelMode(narrow: boolean, browserOpen: boolean): TaskPanelMode {
  return narrow || browserOpen ? "drawer" : "column";
}

/** Done and total steps, from a native plan's rows or a CLI's reported steps. */
export function planCounts(rows: readonly ({ complete: boolean } | { status: string })[]) {
  return { done: rows.filter((row) => "complete" in row ? row.complete : row.status === "completed").length, total: rows.length };
}

/** "Planned the work · 3/6", with the numbers in the reader's language. */
export function plannedLabel(template: string, rows: Parameters<typeof planCounts>[0], language: string) {
  const { done, total } = planCounts(rows);
  return template.replace("{done}", done.toLocaleString(language)).replace("{total}", total.toLocaleString(language));
}

const activeStatuses: readonly Task["status"][] = ["starting", "running", "approval", "stopping", "clarification"];

/** The task's latest list: the native plan, or what a CLI reported for the newest request (none while it asks a question). */
export function taskListState(task: Task) {
  const progress = progressFor(task);
  const native = task.plan?.items.length ? task.plan : undefined;
  const reported = !native && progress.latestUser >= 0 && task.status !== "clarification"
    ? { rows: progress.reports.get(progress.latestUser), requested: progress.requests.get(progress.latestUser) } : undefined;
  return { native, reported, active: activeStatuses.includes(task.status) };
}

/** The text of the conversation's line for the task list, or nothing when there is nothing worth a line. */
export function taskListLine(task: Task, language: Language) {
  const { native, reported, active } = taskListState(task);
  const panel = desktopTaskPanelCopy(language);
  const [, waiting, , , , , , requestLabel] = desktopProgressCopy[language];
  if (native) return plannedLabel(panel.planned, native.items, language);
  if (reported?.rows) return plannedLabel(panel.planned, reported.rows, language);
  if (reported?.requested) return requestLabel;
  return reported && active ? waiting : null;
}

export function reviewLine(view: NonNullable<Task["independentReview"]>, language: Language) {
  const copy = desktopIndependentReviewCopy[language];
  const state = view.status === "running" ? copy.running
    : view.status === "skipped" ? copy.skipped
    : view.status === "failed" ? copy.reasons[view.reason]
    : view.result.findings.length ? `${copy.findings} · ${view.result.findings.length.toLocaleString(language)}` : copy.noFindings;
  return `${copy.title} · ${state}`;
}

