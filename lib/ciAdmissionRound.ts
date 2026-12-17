import type { Prisma } from "@prisma/client";

import {
  CI_ADMISSION_MAX_EVENTS,
  CI_ADMISSION_QUEUE_LABEL,
  CI_ADMISSION_STATE_SETTING_KEY,
  ciAdmissionDraftsToCheck,
  ciAdmissionReleaseRefusal,
  evaluateCiAdmission,
  parseCiAdmissionMode,
  parseCiAdmissionState,
  type CiAdmissionAction,
  type CiAdmissionCheck,
  type CiAdmissionDeploy,
  type CiAdmissionEvent,
  type CiAdmissionMode,
  type CiAdmissionPull,
  type CiAdmissionState,
  type CiRunnerOwner,
} from "@/lib/ciAdmissionCore";
import { amuxDmT2MergeEnabled, amuxDmT2MergeRoomBesideLine } from "@/lib/amux/dmT2MergeCore";
import type { AmuxDmT2MergeReadyPorts } from "@/lib/amux/dmT2MergeService";
import { readCiFixView } from "@/lib/ciAdmissionFix";
import { CI_FIX_AGAIN_LABEL, ciFixLabelsToClear, emptyCiFixView } from "@/lib/ciAdmissionFixCore";
import { ciAdmissionGithubConfig, createCiAdmissionGithub, type CiAdmissionGithub } from "@/lib/ciAdmissionGithub";
import { createCoalescedRunner } from "@/lib/ciAdmissionWebhookCore";
import { prisma } from "@/lib/prisma";

/**
 * CI admission's round (lib/ciAdmissionCore.ts); the Admin changes are in
 * lib/ciAdmissionService.ts. No `server-only` and no audit writer here, so
 * instrumentation.ts can start the periodic sweep at boot.
 *
 * A round, in order, and one at a time in this process (the app runs one
 * replica; webhook deliveries ask for rounds, and a burst collapses into one):
 *
 *   1. read GitHub: the open pull requests, the running runs, and for the
 *      drafts at the top of the line whether they conflict with or lag their
 *      base;
 *   2. one short transaction under the admission lock: read the state (the
 *      order the operator set), judge the whole line, write it;
 *   3. outside any transaction, carry out the actions on GitHub, and then,
 *      behind TOMVERSE_AMUX_DM_T2_MERGE (default off), mark at most one
 *      review pull request the Decision Maker approved ready, only when the
 *      line leaves room (lib/amux/dmT2MergeService.ts);
 *   4. one more short transaction records what failed and which pending
 *      statuses were cleared.
 *
 * GitHub writes never run inside a database transaction. Nothing is undone or
 * retried blind: every round judges the whole line from GitHub as it is then,
 * so a write that failed is simply judged again.
 *
 * Sending a pull request back to draft sets its commit's `CI admission` status
 * to pending ("waiting in line; do not mark ready or re-run"), so a coding
 * session or CI monitor that reads the checks knows not to fight the line;
 * being marked ready again, a new head or closing sets it back to success.
 *
 * In `shadow` mode the round records the line and what it would have done,
 * and changes nothing on GitHub.
 */

const LOCK = "tomverse-ci-admission";
const TX_TIMEOUT_MS = 15_000;
/** Retry after a failed GitHub read or write. */
const RETRY_AFTER_FAILURE_MS = 60_000;

const STATUS = {
  waiting: "Waiting in the CI admission line; released automatically when a slot frees. Do not mark ready or re-run.",
  granted: "CI admission: slot granted, CI may run.",
} as const;

export const ciAdmissionMode = (env: NodeJS.ProcessEnv = process.env): CiAdmissionMode =>
  parseCiAdmissionMode(env.CI_ADMISSION_MODE) ?? "off";

export const readState = async (db: Pick<Prisma.TransactionClient, "appSetting">) =>
  parseCiAdmissionState(
    (await db.appSetting.findUnique({ where: { key: CI_ADMISSION_STATE_SETTING_KEY }, select: { value: true } }))?.value,
  );

export const writeState = (tx: Prisma.TransactionClient, state: CiAdmissionState) =>
  tx.appSetting.upsert({
    where: { key: CI_ADMISSION_STATE_SETTING_KEY },
    create: { key: CI_ADMISSION_STATE_SETTING_KEY, value: JSON.stringify(state) },
    update: { value: JSON.stringify(state) },
  });

export const takeLock = (tx: Prisma.TransactionClient) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK}))`;

const code = (error: unknown) => (error instanceof Error ? error.message : "unknown").slice(0, 80);

// One round at a time in this process.
let roundChain: Promise<unknown> = Promise.resolve();
export const serially = <T>(work: () => Promise<T>): Promise<T> => {
  const next = roundChain.then(work, work);
  roundChain = next.catch(() => undefined);
  return next;
};

// When someone waits behind a reservation that GitHub has not yet shown runs
// for, judge again when it expires rather than wait for the next webhook. One
// timer per process; a restart loses it, and the next event does the same job.
let recheck: ReturnType<typeof setTimeout> | null = null;
const scheduleRecheck = (inMs: number | null) => {
  // The latest round decides: none needed clears an earlier one.
  if (recheck) clearTimeout(recheck);
  recheck = null;
  if (inMs === null) return;
  recheck = setTimeout(() => {
    recheck = null;
    void runCiAdmissionRound().catch((error: unknown) => {
      console.error("CI admission recheck failed:", code(error));
    });
  }, inMs + 1_000);
  recheck.unref?.();
};

/**
 * A round wanted by a webhook delivery: started now when none runs, else one
 * more after the running one, however many deliveries ask meanwhile. GitHub
 * waits ten seconds for an answer, and a busy hour sends hundreds of
 * workflow_run deliveries; awaiting a round per delivery queued them past
 * that limit and dropped the pull_request deliveries among them.
 */
const requestRound = createCoalescedRunner(async () => {
  await runCiAdmissionRound().catch((error: unknown) => {
    console.error("CI admission round failed:", code(error));
  });
});
export const requestCiAdmissionRound = (): void => requestRound();

export type CiAdmissionRoundOutcome =
  | { outcome: "off" | "not_configured" }
  | { outcome: "read_failed"; failure: string }
  | {
      outcome: "done";
      mode: "shadow" | "on";
      held: number[];
      released: number[];
      cancelled: number[];
      failures: string[];
      nextCheckInMs: number | null;
    };

type RoundDeps = {
  mode?: CiAdmissionMode; github?: CiAdmissionGithub | null; now?: () => number;
  /** The Decision Maker ready step's GitHub ports; by default CI admission's App and the engineering read token. */
  dmT2MergePorts?: AmuxDmT2MergeReadyPorts;
};

const numbersOf = (actions: CiAdmissionAction[], kind: "hold" | "release" | "cancel") =>
  actions.flatMap((action) => (action.kind === kind ? [action.pull.number] : []));

/** One round over the whole line; rounds run one at a time in this process. */
export function runCiAdmissionRound(deps: RoundDeps = {}): Promise<CiAdmissionRoundOutcome> {
  return serially(() => round(deps));
}

async function round(deps: RoundDeps): Promise<CiAdmissionRoundOutcome> {
  const mode = deps.mode ?? ciAdmissionMode();
  if (mode === "off") return { outcome: "off" };
  const config = ciAdmissionGithubConfig();
  const github = deps.github ?? (config ? createCiAdmissionGithub(config) : null);
  if (!github) return { outcome: "not_configured" };
  const now = deps.now ?? Date.now;

  // 1. GitHub, outside any transaction: the open pull requests, the runs, and
  // for the drafts at the top of the line whether they conflict or lag.
  let openPulls: CiAdmissionPull[];
  let running: Set<string>;
  let runningBases: Map<number, string>;
  let deploys: CiAdmissionDeploy[];
  const checks = new Map<number, CiAdmissionCheck>();
  let runners: CiRunnerOwner[] | null = null;
  let personReady: ReadonlySet<number> | null = null;
  const failed = new Set<number>();
  try {
    openPulls = await github.openPulls();
    ({ keys: running, bases: runningBases, deploys } = await github.runningPulls());
    const runningNumbers = new Set([...running].map((key) => Number(key.split("@")[0])));
    // Ready pull requests into develop whose CI finished red leave the merge
    // window; unread, a pull request keeps its place (the next round reads again).
    if (github.headFailed) {
      for (const pull of openPulls.filter((p) => !p.draft && p.base === "develop" && !runningNumbers.has(p.number))) {
        if (await github.headFailed(pull).catch(() => false)) failed.add(pull.number);
      }
    }
    const toCheck = ciAdmissionDraftsToCheck({ state: await readState(prisma), openPulls, running, runningBases, deploys, failed, nowMs: now() });
    for (const pull of toCheck) {
      checks.set(pull.number, await github.check(pull));
    }
    // Who holds runners now, per pull request; unread, every CI counts at its need.
    runners = await github.runnerUsage().catch(() => null);
    // Who marked the running ones ready; unread, nothing is sent back this round.
    personReady = await github
      .personReady(openPulls.filter((pull) => !pull.draft && runningNumbers.has(pull.number)).map((pull) => pull.number))
      .catch(() => null);
  } catch (error) {
    scheduleRecheck(RETRY_AFTER_FAILURE_MS);
    return { outcome: "read_failed", failure: code(error) };
  }

  // 2. Judge and record, under the lock: the order an Admin change wrote
  // meanwhile is the one judged.
  const evaluation = await prisma.$transaction(
    async (tx) => {
      await takeLock(tx);
      const state = await readState(tx);
      const judged = evaluateCiAdmission({ state, openPulls, running, runningBases, deploys, checks, runners, personReady, failed, nowMs: now(), shadow: mode === "shadow" });
      // Shadow keeps what it would have done out of the reservations and statuses.
      await writeState(
        tx,
        mode === "shadow"
          ? { ...judged.state, released: state.released, pendingStatus: state.pendingStatus, updating: state.updating }
          : judged.state,
      );
      return judged;
    },
    { timeout: TX_TIMEOUT_MS, maxWait: TX_TIMEOUT_MS },
  );
  const summary = {
    held: numbersOf(evaluation.actions, "hold"),
    released: numbersOf(evaluation.actions, "release"),
    cancelled: numbersOf(evaluation.actions, "cancel"),
  };
  if (mode === "shadow") return { outcome: "done", mode, ...summary, failures: [], nextCheckInMs: evaluation.nextCheckInMs };

  // 3. Carry the actions out on GitHub, holds and cancellations first. Each
  // round judges from GitHub as it is then, so a failed write needs no undo:
  // the next round sees it and decides again.
  const failures: string[] = [];
  const at = new Date(now()).toISOString();
  const extra: CiAdmissionEvent[] = [];
  const cleared = new Set<string>();
  const failedReleases = new Set<number>();
  const first = (action: CiAdmissionAction) => action.kind === "hold" || action.kind === "cancel";
  for (const action of [...evaluation.actions.filter(first), ...evaluation.actions.filter((action) => !first(action))]) {
    const number = action.kind === "clear_status" ? action.number : action.pull.number;
    try {
      if (action.kind === "hold") {
        await github.convertToDraft(action.pull);
        const cancelled = await github.cancelRuns(action.pull);
        if (cancelled > 0) extra.push({ at, kind: "held", number, shadow: false, detail: `cancelled_runs:${cancelled}` });
        await github.setStatus(action.pull.headSha, "pending", STATUS.waiting);
        // Sent back, it keeps its turn: queued again, not work in progress.
        // A failure leaves it "wip" for a person to queue again; it is said.
        await github.setLabel?.(number, CI_ADMISSION_QUEUE_LABEL, true).catch((error: unknown) => {
          extra.push({ at, kind: "failed", number, shadow: false, detail: `requeue:${code(error)}`.slice(0, 120) });
        });
      } else if (action.kind === "cancel") {
        await github.cancelRuns(action.pull);
      } else if (action.kind === "update_branch") {
        await github.updateBranch(action.pull);
      } else if (action.kind === "release") {
        // Read again just before the write: the list this round judged is seconds old.
        const refusal = ciAdmissionReleaseRefusal(await github.pull(number), action.pull);
        if (refusal !== null) {
          extra.push({ at, kind: "failed", number, shadow: false, detail: `release_skipped:${refusal}` });
          failedReleases.add(number);
          continue;
        }
        await github.markReady(action.pull);
        // Its turn came: the queue label has done its work. A failure only leaves the label.
        await github.setLabel?.(number, CI_ADMISSION_QUEUE_LABEL, false).catch((error: unknown) => {
          extra.push({ at, kind: "failed", number, shadow: false, detail: `unlabel:${code(error)}`.slice(0, 120) });
        });
        await github.setStatus(action.pull.headSha, "success", STATUS.granted);
      } else {
        await github.setStatus(action.headSha, "success", STATUS.granted);
        cleared.add(`${action.number}@${action.headSha}`);
      }
    } catch (error) {
      failures.push(`${action.kind}:${number}:${code(error)}`);
      extra.push({ at, kind: "failed", number, shadow: false, detail: `${action.kind}:${code(error)}`.slice(0, 120) });
      if (action.kind === "release") failedReleases.add(number);
    }
  }

  // One review pull request the Decision Maker approved (owner decision
  // 2026-11-13: develop only). A Decision Maker ready is a person's ready
  // (lib/ciAdmissionCore.ts): the pull request stays out of the line, nothing
  // is reserved, and its CI counts as another workflow's once it shows. It is
  // marked ready only after the line, when the line leaves room now, and not
  // while an earlier one's CI has not shown yet -- so what can overflow is one
  // pull request's CI, as by hand. The service is loaded only while the switch
  // is on.
  if (amuxDmT2MergeEnabled()) {
    try {
      const { amuxDmT2MergeReadyPorts, runAmuxDmT2MergeReadyStep } = await import("@/lib/amux/dmT2MergeService");
      const step = await runAmuxDmT2MergeReadyStep({
        drafts: openPulls,
        room: amuxDmT2MergeRoomBesideLine({ queue: evaluation.state.queue, used: evaluation.used,
          capacity: evaluation.state.capacity, need: evaluation.state.needs.develop }),
        running,
        nowMs: now(),
        ports: deps.dmT2MergePorts ?? amuxDmT2MergeReadyPorts(github),
      });
      if (step.outcome === "marked_ready") {
        extra.push({ at, kind: "released", number: step.prNumber, shadow: false, detail: "dm_approved" });
      } else if (step.outcome === "write_unknown") {
        // Not retried now: the next round reads the pull request before anything else.
        failures.push(`dm_ready:${step.prNumber}:${step.code}`);
        extra.push({ at, kind: "failed", number: step.prNumber, shadow: false, detail: `dm_ready:${step.code}`.slice(0, 120) });
      }
    } catch (error) {
      failures.push(`dm_ready:${code(error)}`);
    }
  }

  // The auto-fix's "try again" labels whose retry the review server has
  // reported. Telemetry-driven housekeeping: a failure only leaves a label.
  if (github.setLabel) {
    const view = await readCiFixView(prisma, now()).catch(() => emptyCiFixView());
    const done = ciFixLabelsToClear(openPulls, view);
    for (const number of done) await github.setLabel(number, CI_FIX_AGAIN_LABEL, false).catch(() => undefined);
  }

  // 4. What happened, on top of the state as it is now.
  if (extra.length > 0 || cleared.size > 0 || failedReleases.size > 0) {
    await prisma.$transaction(
      async (tx) => {
        await takeLock(tx);
        const current = await readState(tx);
        await writeState(tx, {
          ...current,
          pendingStatus: current.pendingStatus.filter((entry) => !cleared.has(`${entry.number}@${entry.headSha}`)),
          // A release that did not happen reserves nothing.
          released: current.released.filter((entry) => !failedReleases.has(entry.number)),
          events: [...current.events, ...extra].slice(-CI_ADMISSION_MAX_EVENTS),
        });
      },
      { timeout: TX_TIMEOUT_MS, maxWait: TX_TIMEOUT_MS },
    );
  }
  scheduleRecheck(failures.length > 0 ? RETRY_AFTER_FAILURE_MS : evaluation.nextCheckInMs);
  return { outcome: "done", mode, ...summary, failures, nextCheckInMs: evaluation.nextCheckInMs };
}

/**
 * The periodic sweep: a round 30 s after the server starts and every 5
 * minutes after, whatever webhooks do or do not arrive. It is what resumes
 * work a stopped process left recorded but undone -- an unconfirmed release,
 * an owed status, a pending arrival -- since a restart loses the in-process
 * retry timer and GitHub sends no event for something that never happened.
 * Off mode makes each tick a no-op. Started once per process.
 */
const SWEEP_FIRST_MS = 30_000;
const SWEEP_EVERY_MS = 5 * 60_000;
const SWEEP_STARTED = Symbol.for("tomverse.ciAdmission.sweepStarted");

export function startCiAdmissionSweep(): void {
  const registry = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (registry[SWEEP_STARTED]) return;
  registry[SWEEP_STARTED] = true;
  const tick = () => {
    if (ciAdmissionMode() === "off") return;
    void runCiAdmissionRound().catch((error: unknown) => {
      console.error("CI admission sweep failed:", code(error));
    });
  };
  setTimeout(tick, SWEEP_FIRST_MS).unref?.();
  setInterval(tick, SWEEP_EVERY_MS).unref?.();
}
