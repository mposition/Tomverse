import type { TaskPull } from "../github-pr-contract";

/** An open pull request's badge is read again at most this often, on the timer. */
export const TASK_PULL_REFRESH_MS = 3 * 60_000;
/** A window focus reads badges older than this, so a state changed on GitHub shows soon after the person comes back. */
export const TASK_PULL_FOCUS_MS = 10_000;
/** A merged or closed pull request rarely changes again. */
export const TASK_PULL_SETTLED_MS = 60 * 60_000;
/** One pass reads at most this many pull requests; the rest wait for the next pass. */
export const TASK_PULL_READS_PER_PASS = 20;

export function taskPullDue(pull: TaskPull, now: number, reason: "timer" | "focus" | "linked") {
  if (pull.checkedAt === undefined || reason === "linked") return true;
  const settled = pull.state === "merged" || pull.state === "closed";
  return now - pull.checkedAt >= (settled ? TASK_PULL_SETTLED_MS : reason === "focus" ? TASK_PULL_FOCUS_MS : TASK_PULL_REFRESH_MS);
}

export type TaskPullRefreshDeps = {
  /** The badges of the open project's task rows: the task id and its newest pull request. */
  rows(): Array<{ id: string; pull: TaskPull }>;
  /** Reads one pull request with gh. "gh-missing" ends the pass; "gh-error" skips the row (signed out, offline, no access). */
  read(url: string): Promise<TaskPull | "gh-missing" | "gh-error">;
  /** Saves a read result for the task; the caller shows it. */
  save(id: string, pull: TaskPull): void;
  now?(): number;
};

/** Reads the open project's task pull requests with gh: one pass at a time, only rows that are due. */
export function createTaskPullRefresher(deps: TaskPullRefreshDeps) {
  let running: Promise<void> | null = null;
  let again: "timer" | "focus" | "linked" | null = null;
  const now = () => deps.now?.() ?? Date.now();
  async function pass(reason: "timer" | "focus" | "linked") {
    const due = deps.rows().filter(({ pull }) => taskPullDue(pull, now(), reason)).slice(0, TASK_PULL_READS_PER_PASS);
    for (const { id, pull } of due) {
      const result = await deps.read(pull.url).catch(() => "gh-error" as const);
      if (result === "gh-missing") return;
      if (result !== "gh-error") deps.save(id, result);
    }
  }
  return {
    /** Starts a pass, or queues one when a pass is running (a link made during a pass is read right after it). */
    refresh(reason: "timer" | "focus" | "linked"): Promise<void> {
      if (running) {
        const rank = { timer: 0, focus: 1, linked: 2 };
        if (!again || rank[reason] > rank[again]) again = reason;
        return running;
      }
      running = (async () => {
        try {
          await pass(reason);
          while (again) {
            const next = again;
            again = null;
            await pass(next);
          }
        } finally { running = null; }
      })();
      return running;
    },
  };
}

/**
 * Pull requests an agent opened from a task that runs next to the open one. The task's id is known at once for a run Desktop started; a
 * scheduled run's task gets its id only when it is saved, so its pull requests wait for that.
 */
export function createLanePullRecorder(deps: {
  /** The task the lane runs and the display file of its project, when the task's id is known now. */
  taskOf(lane: string): { task: string; file: string | null } | null;
  record(file: string | null, task: string, url: string): void;
}) {
  const waiting = new Map<string, string[]>();
  return {
    add(lane: string, url: string) {
      const target = deps.taskOf(lane);
      if (target) { deps.record(target.file, target.task, url); return; }
      waiting.set(lane, [...(waiting.get(lane) ?? []).filter((item) => item !== url), url].slice(-10));
    },
    /** The lane's task was saved (or the lane ended without one: `task` null). */
    saved(lane: string, task: string | null, file: string | null) {
      const urls = waiting.get(lane) ?? [];
      waiting.delete(lane);
      if (task) for (const url of urls) deps.record(file, task, url);
    },
    waiting: (lane: string) => [...(waiting.get(lane) ?? [])],
  };
}
