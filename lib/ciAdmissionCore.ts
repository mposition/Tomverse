/**
 * CI admission's judgements (owner decisions 2026-10-20, revised 2026-10-21).
 * GitHub's concurrent jobs are shared per job, so when more pull requests run
 * CI at once than the runners hold, every one of them finishes late.
 *
 * The line is every open pull request into develop or main, drafts included,
 * in one priority order the operator sets in Admin. It is read from GitHub
 * every round, so it never depends on which webhook arrived: a new pull request
 * joins at the bottom, a closed one leaves, and nothing else moves it.
 *
 * - The budget is GitHub's concurrent-job limit for hosted runners, 40 by
 *   default, set in Admin (owner, 2026-10-23: runners, not slots). Each kind
 *   of CI needs the runners its peak used (measured 2026-10-23): a pull
 *   request into develop 15, into main (release or hotfix) 34, push CI on
 *   develop 18 and on main 19 (what Railway waits for; never held).
 * - A CI that runs is counted at the jobs it holds or waits on right now, as
 *   GitHub lists them per pull request (owner, 2026-10-24: live runners, not
 *   the peak for the whole run). A run lists its jobs as soon as it starts and
 *   each job that finishes gives its runner back, so the line moves as soon as
 *   there is room. For CI_ADMISSION_RAMP_MS after a run starts it counts at its
 *   need at least, while GitHub is still listing its jobs. Without that reading
 *   every CI counts at its need. Other workflows' jobs count too.
 * - Runners go from the top of the line down. A ready pull request whose CI is
 *   running keeps its slots while they fit; one further down whose CI runs
 *   past the budget goes back to draft and its runs are cancelled -- but
 *   never on a round that could not read GitHub's jobs, nor within
 *   CI_ADMISSION_HOLD_GRACE_MS of admission marking it ready, nor when a
 *   person marked it ready (owner, 2026-11-04: their decision stands; its
 *   runners still count, so the drafts below wait for them). A draft
 *   that the slots reach is marked ready -- CI starts -- when it has no
 *   conflict with its base and is not behind it; otherwise it is passed over
 *   and says why. The first draft that does not
 *   fit stops the walk for drafts: nothing jumps a higher one.
 * - A ready pull request whose CI is not running (finished, waiting to be
 *   merged) takes no slot and is left alone.
 * - A release reserves its slots until GitHub shows its runs or the grace
 *   period ends, so two rounds never fill the same free slot.
 * - A draft the slots reach that is behind its base has its branch brought up
 *   to date (GitHub's update-branch: develop merged into it), once per head,
 *   so an operator never has to (owner, 2026-10-25). The new head is checked
 *   and released like any other on a later round. It needs the App's Contents
 *   write permission. (The CI_ADMISSION_UPDATE_BRANCH switch was removed, owner
 *   decision 2026-11-16.)
 * - A draft with a run queued or in progress is a replayed event: cancelled.
 * - Stacked pull requests (base other than develop or main), forks, and pull
 *   requests labelled ci:hold are not handled: they are not in the line
 *   (owner, 2026-10-25), and runners their CI holds count as other workflows'.
 *   Nor are the engineering agent's pull requests (head under
 *   `agent/engineering/`, owner 2026-10-30): an owner review draft runs its
 *   code with the repository's secrets once ready, so only a person marks it
 *   ready, and a label would come too late -- the head is fixed on opening.
 *   One exception (owner decision 2026-11-13: "develop 병합 권한은 DM에게
 *   승인합니다. main은 안됩니다."): a draft into develop the Decision Maker
 *   approved from the owner queue, at the approved head and diff, with every
 *   change inside its merge scope and never from a fork, is marked
 *   ready by the round's own step after the line
 *   (lib/amux/dmT2MergeService.ts, TOMVERSE_AMUX_DM_T2_MERGE, default off).
 *   A Decision Maker ready is a person's ready: the pull request stays out of
 *   the line, nothing is reserved for it, and its CI counts as another
 *   workflow's, which the line never sends back. It is done only when the
 *   line leaves room now (no draft waits for runners, and its whole need
 *   fits), and never while an earlier Decision Maker ready's CI has not shown
 *   yet (up to ten minutes): what can overflow is one pull request's CI, as
 *   when a person marks one ready by hand.
 *
 *
 * Turns, not just runners (owner decision 2026-12-16): CI runs when a pull
 * request's turn to be merged comes, not as soon as a runner is free.
 * - A draft without the ci:queue label is work in progress: it keeps its
 *   place in the line ("wip") but is never marked ready and holds nobody up.
 *   Its author adds ci:queue when the work is finished; admission takes the
 *   label off when it marks the draft ready, and puts it back when it sends a
 *   pull request back to draft, so that one keeps its turn.
 * - The merge window: at most `mergeWindow` pull requests into develop are
 *   ready at once (CI running, or finished green and waiting for the merge
 *   lane). One whose latest CI on its head failed leaves the window, since the
 *   lane skips it anyway. A draft waits ("window") until a merge frees a
 *   place; a pull request a bot made ready past the window is sent back to
 *   draft like one past the budget. 0 turns the window off.
 * - ci:hold stays the operator's alone: admission, the Decision Maker, the
 *   merge lane and the merge train leave such a pull request untouched.
 *
 * Pure: no clock, network or database. lib/ciAdmissionRound.ts passes what it
 * read and carries out the actions.
 */

import { z } from "zod";

export const CI_ADMISSION_STATE_SETTING_KEY = "ci_admission_state";
/** GitHub Pro's concurrent-job limit for standard hosted runners: the default budget, in runners. */
export const CI_ADMISSION_DEFAULT_CAPACITY = 40;
export const CI_ADMISSION_MAX_CAPACITY = 200;
/** Runners each kind of CI needs: the peak measured on recent runs, 2026-10-23. */
export const CI_ADMISSION_DEFAULT_NEEDS = Object.freeze({ develop: 15, main: 34, developPush: 18, mainPush: 19 });
export type CiAdmissionNeeds = { develop: number; main: number; developPush: number; mainPush: number };
/** How long after a run starts its CI counts at its need at least: GitHub is still listing its jobs. */
export const CI_ADMISSION_RAMP_MS = 2 * 60 * 1000;
/** How often a round runs while a draft waits for runners: a job finishing sends no webhook. */
export const CI_ADMISSION_WAIT_RECHECK_MS = 60_000;
/** How long a released pull request is reserved before GitHub shows its runs. */
export const CI_ADMISSION_RELEASE_GRACE_MS = 5 * 60 * 1000;
/** How long after admission marks a pull request ready it is never sent back to draft. */
export const CI_ADMISSION_HOLD_GRACE_MS = 10 * 60 * 1000;
/** How long one head is left alone after its branch update was asked for, done or failed. */
export const CI_ADMISSION_UPDATE_RETRY_MS = 10 * 60 * 1000;
/** A pull request with this label is left out of the line: admission never marks it ready. */
export const CI_ADMISSION_HOLD_LABEL = "ci:hold";
/** A draft with this label is finished and waits for its turn; admission takes it off when it marks the draft ready. */
export const CI_ADMISSION_QUEUE_LABEL = "ci:queue";
/** How many pull requests into develop may be ready at once, waiting for CI or for the merge lane. */
export const CI_ADMISSION_DEFAULT_MERGE_WINDOW = 2;
export const CI_ADMISSION_MAX_MERGE_WINDOW = 20;
/** The engineering agent's branch namespace (lib/engineeringAgentCore.ts BRANCH_NAMESPACE): never in the line. */
export const CI_ADMISSION_AGENT_HEAD_PREFIX = "agent/engineering/";
/**
 * How many of admission's own events the state keeps, newest last: a history
 * for the Admin screen, read and rewritten whole every round, so it has one
 * generous bound (owner decision 2026-11-16; 50 until then). Nothing decides
 * on an event. The line, the reservations and the pending statuses have no
 * bound of their own: they hold open pull requests only (300 until 2026-11-16,
 * past which a pull request was cut from the line), and a round checks every
 * draft the free slots reach (the six at the top until then).
 */
export const CI_ADMISSION_MAX_EVENTS = 1_000;
const SHA = /^[0-9a-f]{40}$/;

export type CiAdmissionMode = "off" | "shadow" | "on";

/** The mode, or null when the value is not one of the three. Undeclared or empty is off. */
export function parseCiAdmissionMode(text: string | undefined): CiAdmissionMode | null {
  const value = (text ?? "").trim();
  if (value === "") return "off";
  return value === "off" || value === "shadow" || value === "on" ? value : null;
}

export type CiAdmissionPull = {
  number: number;
  nodeId: string;
  title: string;
  base: string;
  head: string;
  headSha: string;
  draft: boolean;
  fork: boolean;
  labels?: readonly string[];
};

/** Runners a pull request's CI needs, or null when admission does not handle it. */
export function ciAdmissionUnits(pull: Pick<CiAdmissionPull, "base" | "fork">, needs: CiAdmissionNeeds = CI_ADMISSION_DEFAULT_NEEDS): number | null {
  if (pull.fork) return null;
  if (pull.base === "develop") return needs.develop;
  if (pull.base === "main") return needs.main;
  return null;
}

/**
 * One holder of GitHub-hosted runners right now: a pull request's runs, a
 * deploy's (push CI on develop or main), or another workflow's. Ubicloud jobs
 * are left out: they are outside GitHub's limit.
 */
export type CiRunnerOwner = {
  /** ciRunnerOwnerKey, or `other:<workflow>`. */
  key: string;
  title: string;
  /** The pull request's number; null for a deploy or another workflow. */
  number: number | null;
  /** The pull request's base or the deploy's branch; null for another workflow. */
  base: string | null;
  sha: string | null;
  running: number;
  queued: number;
  /** When its newest active run started. */
  startedAt: string;
};

export const ciRunnerOwnerKey = {
  pull: (number: number) => `pull:${number}`,
  deploy: (branch: string, sha: string) => `deploy:${branch}@${sha}`,
};

/** Runners a CI is counted at: the jobs it holds or waits on now, and its need at least while its run is starting. */
export function ciRunnerCount(need: number, owner: Pick<CiRunnerOwner, "running" | "queued" | "startedAt"> | undefined, nowMs: number): number {
  if (!owner) return need;
  const live = owner.running + owner.queued;
  return nowMs - Date.parse(owner.startedAt) < CI_ADMISSION_RAMP_MS ? Math.max(live, need) : live;
}

/**
 * Whether admission may bring a pull request's branch up to date. Updating a
 * branch merges its base into it, so:
 * - into develop, from a working branch: yes;
 * - into main, from a release train (`release/train-*`): yes (owner,
 *   2026-10-27) -- the train service cut that branch from main, nobody
 *   verified a commit of it by hand, and main merges only what is up to date,
 *   so #3047 sat behind until someone pressed "Update branch";
 * - anything else: no. From develop or main it would merge one deploy branch
 *   into another; a hand-made `release/**` or `hotfix/**` may be the commit
 *   staging verified -- the operator's merge and deploy, never admission's.
 *   A Dependabot branch is not updated either (owner 2026-11-01): one commit
 *   by anyone else stops Dependabot rebasing it for good, which left #2969,
 *   #2971 and #2976 in conflict. It is released behind instead
 *   (ciAdmissionReleasesBehind).
 */
export function ciAdmissionUpdatesBranchOf(pull: Pick<CiAdmissionPull, "base" | "head" | "fork">): boolean {
  if (pull.fork) return false;
  if (pull.base === "main") return /^release\/train-\d{8}-\d{4}$/.test(pull.head);
  return (
    pull.base === "develop" &&
    pull.head !== "develop" &&
    pull.head !== "main" &&
    !pull.head.startsWith("release/") &&
    !pull.head.startsWith("hotfix/") &&
    !ciAdmissionReleasesBehind(pull)
  );
}

/**
 * A Dependabot update runs its CI behind its base, develop or main: a
 * pull_request run tests the merge with the base, and Dependabot rebases its
 * own branch when it conflicts. Whoever merges it brings it up to date first.
 * Into main too (owner 2026-11-03): #3085 waited six days behind main, since
 * admission neither updates a Dependabot branch nor releases one behind.
 */
export function ciAdmissionReleasesBehind(pull: Pick<CiAdmissionPull, "base" | "head" | "fork">): boolean {
  return !pull.fork && pull.head.startsWith("dependabot/");
}

/** What GitHub says about a draft before it is marked ready; null where it could not tell. */
export type CiAdmissionCheck = { conflict: boolean | null; behind: boolean | null };

/**
 * Where a pull request stands after a round:
 * running -- its CI runs inside the budget; done -- ready, CI not running;
 * next -- a draft the slots reached, released this round (or as soon as runs
 * being cancelled stop); waiting -- a draft the slots did not reach; conflict,
 * behind -- a draft the slots reached but passed over; updating -- one behind
 * whose branch update was asked for, waiting for its new head; checking -- GitHub
 * has not said yet whether it conflicts; held -- sent back to draft this round;
 * wip -- a draft without ci:queue, still being worked on; window -- a queued
 * draft waiting for a place in the merge window.
 * hold is no longer given (ci:hold pull requests leave the line) but stays
 * readable in a stored state.
 */
export const CI_ADMISSION_ENTRY_STATUSES = ["running", "done", "next", "waiting", "conflict", "behind", "updating", "hold", "checking", "held", "wip", "window"] as const;
export type CiAdmissionEntryStatus = (typeof CI_ADMISSION_ENTRY_STATUSES)[number];

const queueEntrySchema = z
  .object({
    number: z.number().int().positive(),
    title: z.string().max(200),
    base: z.string().max(100),
    head: z.string().max(200),
    headSha: z.string().max(40).default(""),
    /** When it joined the line. */
    queuedAt: z.string().max(30),
    draft: z.boolean().default(true),
    status: z.enum(CI_ADMISSION_ENTRY_STATUSES).default("waiting"),
  })
  .strict();

const deploySchema = z
  .object({
    branch: z.enum(["develop", "main"]),
    sha: z.string().max(40),
    /** The run's title: the merge commit's first line. */
    title: z.string().max(200),
    /** Runners it was counted at (ciRunnerCount). */
    runners: z.number().int().nonnegative().optional(),
  })
  .strict();

const eventSchema = z
  .object({
    at: z.string().max(30),
    kind: z.enum(["held", "released", "admitted", "dropped", "cancelled", "failed", "stopped", "updated"]),
    number: z.number().int().positive(),
    shadow: z.boolean(),
    detail: z.string().max(120).nullable(),
  })
  .strict();

const needSchema = z.number().int().min(1).max(CI_ADMISSION_MAX_CAPACITY);
const needsSchema = z.object({ develop: needSchema, main: needSchema, developPush: needSchema, mainPush: needSchema }).strict();

/** How long the hour-by-hour runner record reaches back. */
export const CI_ADMISSION_SATURATION_HOURS = 48;
const saturationHourSchema = z
  .object({
    /** The hour, as an ISO timestamp cut to the hour (UTC). */
    hour: z.string().max(13),
    /** Rounds that read the runners in this hour. */
    samples: z.number().int().nonnegative(),
    /** Of those, rounds that found jobs waiting for a runner. */
    queued: z.number().int().nonnegative(),
    /** Of those, rounds that found the budget full. */
    full: z.number().int().nonnegative(),
    /** The most hosted jobs running or waiting at once. */
    peak: z.number().int().nonnegative(),
  })
  .strict();

const stateSchema = z
  .object({
    version: z.literal(3),
    /** The budget, in runners. */
    capacity: z.number().int().min(1).max(CI_ADMISSION_MAX_CAPACITY),
    needs: needsSchema,
    /** Pull requests into develop ready at once at most (CI_ADMISSION_DEFAULT_MERGE_WINDOW); 0 is no window. */
    mergeWindow: z.number().int().min(0).max(CI_ADMISSION_MAX_MERGE_WINDOW).default(CI_ADMISSION_DEFAULT_MERGE_WINDOW),
    /** Every handled open pull request, in priority order. */
    queue: z.array(queueEntrySchema),
    /** Released pull requests whose runs GitHub has not shown yet, within the grace period. */
    released: z
      .array(z.object({ number: z.number().int().positive(), headSha: z.string().max(40), atMs: z.number().int().nonnegative() }).strict())
      ,
    /**
     * Commits whose `CI admission` status admission set to pending when it sent
     * their pull request back to draft. Each is set back to success once that
     * pull request is ready again, moved on to a new head, or closed, so none
     * is left holding a merge back.
     */
    pendingStatus: z.array(z.object({ number: z.number().int().positive(), headSha: z.string().regex(SHA) }).strict()),
    /** Heads whose branch update was asked for, so one head is asked once per CI_ADMISSION_UPDATE_RETRY_MS. */
    updating: z
      .array(z.object({ number: z.number().int().positive(), headSha: z.string().max(40), atMs: z.number().int().nonnegative() }).strict())
      
      .default([]),
    events: z.array(eventSchema).max(CI_ADMISSION_MAX_EVENTS),
    /** How full the runners were, hour by hour, oldest first (ciAdmissionSaturationAfter). */
    saturation: z.array(saturationHourSchema).max(CI_ADMISSION_SATURATION_HOURS).default([]),
    /** The latest round: when, how many runners were in use after it, and by whom. */
    lastRound: z
      .object({
        at: z.string().max(30),
        used: z.number().int().nonnegative(),
        running: z
          .array(
            z
              .object({
                number: z.number().int().positive(),
                title: z.string().max(200),
                base: z.string().max(100),
                /** Runners it was counted at (ciRunnerCount). */
                runners: z.number().int().nonnegative().optional(),
              })
              .strict(),
          )
          ,
        /** Push runs on develop and main (the deploy CI Railway waits for), one per commit. */
        deploys: z.array(deploySchema).default([]),
        /** Runners other workflows held. */
        others: z.number().int().nonnegative().default(0),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type CiAdmissionQueueEntry = z.infer<typeof queueEntrySchema>;
export type CiAdmissionEvent = z.infer<typeof eventSchema>;
export type CiAdmissionDeploy = z.infer<typeof deploySchema>;
export type CiAdmissionState = z.infer<typeof stateSchema>;

/** Runners a deploy's CI needs. */
export const ciAdmissionDeployUnits = (branch: CiAdmissionDeploy["branch"], needs: CiAdmissionNeeds = CI_ADMISSION_DEFAULT_NEEDS) =>
  branch === "main" ? needs.mainPush : needs.developPush;

export const emptyCiAdmissionState = (): CiAdmissionState => ({
  version: 3,
  capacity: CI_ADMISSION_DEFAULT_CAPACITY,
  needs: { ...CI_ADMISSION_DEFAULT_NEEDS },
  mergeWindow: CI_ADMISSION_DEFAULT_MERGE_WINDOW,
  queue: [],
  released: [],
  pendingStatus: [],
  updating: [],
  events: [],
  saturation: [],
  lastRound: null,
});

/**
 * The hour-by-hour runner record with one more reading (owner request
 * 2026-10-20, "runner saturation"): whether CI is slow because the runners are
 * full is a question of how often that happens, not of one moment. Unread
 * runners add nothing, so a gap is a gap and not a quiet hour.
 */
export function ciAdmissionSaturationAfter(
  saturation: CiAdmissionState["saturation"],
  runners: readonly Pick<CiRunnerOwner, "running" | "queued">[] | null | undefined,
  capacity: number,
  nowMs: number,
): CiAdmissionState["saturation"] {
  if (!runners) return saturation;
  const hour = new Date(nowMs).toISOString().slice(0, 13);
  const live = runners.reduce((sum, owner) => sum + owner.running + owner.queued, 0);
  const waiting = runners.some((owner) => owner.queued > 0);
  const last = saturation[saturation.length - 1];
  const bucket = last?.hour === hour ? last : { hour, samples: 0, queued: 0, full: 0, peak: 0 };
  const next = {
    hour,
    samples: bucket.samples + 1,
    queued: bucket.queued + (waiting ? 1 : 0),
    full: bucket.full + (live >= capacity ? 1 : 0),
    peak: Math.max(bucket.peak, live),
  };
  return [...(last?.hour === hour ? saturation.slice(0, -1) : saturation), next].slice(-CI_ADMISSION_SATURATION_HOURS);
}

/** The first stored shape (a line of held drafts built from events): its budget and order carry over. */
const legacySchema = z
  .object({
    version: z.literal(1),
    capacity: z.number().int().min(1).max(CI_ADMISSION_MAX_CAPACITY),
    queue: z.array(z.object({ number: z.number().int().positive() }).passthrough()),
  })
  .passthrough();

/** The stored state, or an empty one when nothing (or something unreadable) is stored. */
export function parseCiAdmissionState(value: string | null | undefined): CiAdmissionState {
  if (!value) return emptyCiAdmissionState();
  try {
    const json = JSON.parse(value) as unknown;
    const parsed = stateSchema.safeParse(json);
    if (parsed.success) return parsed.data;
    // Version 2 counted slots: everything carries over but the budget, which
    // becomes the runner default (a slot count means nothing in runners).
    const slots = stateSchema.safeParse({ ...(json as object), version: 3, capacity: CI_ADMISSION_DEFAULT_CAPACITY, needs: { ...CI_ADMISSION_DEFAULT_NEEDS } });
    if ((json as { version?: unknown } | null)?.version === 2 && slots.success) return slots.data;
    const legacy = legacySchema.safeParse(json);
    if (!legacy.success) return emptyCiAdmissionState();
    // Only the order survives (its budget counted slots); the next round reads the rest from GitHub.
    return {
      ...emptyCiAdmissionState(),
      queue: legacy.data.queue.map((entry) => {
        const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
        return {
          number: entry.number,
          title: text(entry.title, 200),
          base: text(entry.base, 100),
          head: text(entry.head, 200),
          headSha: SHA.test(text(entry.headSha, 40)) ? text(entry.headSha, 40) : "",
          queuedAt: text(entry.queuedAt, 30) || new Date(0).toISOString(),
          draft: true,
          status: "waiting" as const,
        };
      }),
    };
  } catch {
    return emptyCiAdmissionState();
  }
}

/**
 * A pull_request run is identified by the pull request it runs for and the
 * head it runs on: two pull requests can point at the same commit, and a run
 * for one must never count, or be cancelled, for the other.
 */
export const ciRunKey = (number: number, headSha: string) => `${number}@${headSha}`;

export type CiAdmissionAction =
  /** Back to draft, its runs cancelled, its commit's status pending. */
  | { kind: "hold"; pull: CiAdmissionPull }
  /** Marked ready: CI starts. */
  | { kind: "release"; pull: CiAdmissionPull }
  /** A draft's replayed runs cancelled. */
  | { kind: "cancel"; pull: CiAdmissionPull }
  /** A pending status this admission left, set back to success. */
  | { kind: "clear_status"; number: number; headSha: string }
  /** A draft behind its base: its branch brought up to date. */
  | { kind: "update_branch"; pull: CiAdmissionPull };

export type CiAdmissionEvaluation = {
  state: CiAdmissionState;
  actions: CiAdmissionAction[];
  /** Slots in use after this evaluation's releases. */
  used: number;
  /** When something waits on a reservation or a cancellation: when to judge again without an event. */
  nextCheckInMs: number | null;
};

/**
 * The line: the stored order kept for pull requests still open and handled,
 * new ones appended by number (oldest first). The only place order is decided.
 */
export function ciAdmissionOrder(stored: readonly Pick<CiAdmissionQueueEntry, "number">[], openPulls: readonly CiAdmissionPull[]): CiAdmissionPull[] {
  const handled = new Map(
    openPulls
      .filter((pull) => ciAdmissionUnits(pull) !== null && !(pull.labels ?? []).includes(CI_ADMISSION_HOLD_LABEL) &&
        !pull.head.startsWith(CI_ADMISSION_AGENT_HEAD_PREFIX))
      .map((pull) => [pull.number, pull]),
  );
  const kept = stored.map((entry) => handled.get(entry.number)).filter((pull): pull is CiAdmissionPull => pull !== undefined);
  const seen = new Set(kept.map((pull) => pull.number));
  const added = [...handled.values()].filter((pull) => !seen.has(pull.number)).sort((a, b) => a.number - b.number);
  return [...kept, ...added];
}

/**
 * The drafts a round asks GitHub about before judging: those the free slots
 * reach, judged without any check (so each says "checking"). With no free slot
 * it asks about none.
 */
export function ciAdmissionDraftsToCheck(input: Omit<Parameters<typeof evaluateCiAdmission>[0], "checks" | "shadow">): CiAdmissionPull[] {
  const open = new Map(input.openPulls.map((pull) => [pull.number, pull]));
  return evaluateCiAdmission({ ...input, checks: new Map(), shadow: true })
    .state.queue.filter((entry) => entry.status === "checking")
    .flatMap((entry) => {
      const pull = open.get(entry.number);
      return pull ? [pull] : [];
    });
}

/** One evaluation of the whole line. `running` holds `ciRunKey(number, head)` for every queued or in-progress pull_request run. */
export function evaluateCiAdmission(input: {
  state: CiAdmissionState;
  openPulls: readonly CiAdmissionPull[];
  running: ReadonlySet<string>;
  /** The base of each pull request with a running run, open or not. */
  runningBases?: ReadonlyMap<number, string>;
  deploys?: readonly CiAdmissionDeploy[];
  /** What GitHub said about drafts (ciAdmissionDraftsToCheck); a draft missing here is "checking". */
  checks?: ReadonlyMap<number, CiAdmissionCheck>;
  /** Who holds GitHub-hosted runners right now; null when unread (every CI then counts at its need). */
  runners?: readonly CiRunnerOwner[] | null;
  /** Running pull requests a person last marked ready, never sent back; null when unread, and then none is. */
  personReady?: ReadonlySet<number> | null;
  /** Ready pull requests whose latest CI on their head failed: out of the merge window. Unread, none is. */
  failed?: ReadonlySet<number> | null;
  nowMs: number;
  shadow: boolean;
}): CiAdmissionEvaluation {
  const { nowMs, shadow, state } = input;
  const at = new Date(nowMs).toISOString();
  const checks = input.checks ?? new Map<number, CiAdmissionCheck>();
  const events: CiAdmissionEvent[] = [];
  const event = (kind: CiAdmissionEvent["kind"], number: number, detail: string | null = null) =>
    events.push({ at, kind, number, shadow, detail });

  const line = ciAdmissionOrder(state.queue, input.openPulls);
  const open = new Map(input.openPulls.map((pull) => [pull.number, pull]));
  const runningNumbers = new Set([...input.running].map((key) => Number(key.split("@")[0])));
  // A reservation lasts until runs for its head show or the grace period ends.
  const released = state.released.filter((entry) => {
    const pull = open.get(entry.number);
    return (
      nowMs - entry.atMs < CI_ADMISSION_RELEASE_GRACE_MS &&
      pull?.draft === false &&
      pull.headSha === entry.headSha &&
      !input.running.has(ciRunKey(entry.number, entry.headSha))
    );
  });
  const reserved = new Set(released.map((entry) => entry.number));
  // A head whose branch update was asked for is left alone a while: GitHub
  // merges asynchronously, and a new head is a new pull request to judge.
  const updating = state.updating.filter(
    (entry) => nowMs - entry.atMs < CI_ADMISSION_UPDATE_RETRY_MS && open.get(entry.number)?.headSha === entry.headSha,
  );
  const occupying = (pull: CiAdmissionPull) => runningNumbers.has(pull.number) || (!pull.draft && reserved.has(pull.number));

  const needs = state.needs;
  const unitsOf = (pull: Pick<CiAdmissionPull, "base" | "fork">) => ciAdmissionUnits(pull, needs);
  // What each CI is counted at: its live jobs when GitHub listed them, else its need.
  const owners = new Map((input.runners ?? []).map((owner) => [owner.key, owner]));
  const counted = new Set<string>();
  const countOf = (key: string, need: number) => {
    counted.add(key);
    return ciRunnerCount(need, owners.get(key), nowMs);
  };
  // Runners nobody here can give back: deploy CI, and runs of pull requests
  // not in the line -- closed, or open with a ci:hold label -- counted at
  // their need when GitHub's jobs are unread, like any other.
  const inLineNumbers = new Set(line.map((pull) => pull.number));
  const closedRunning = [...runningNumbers]
    .filter((number) => !inLineNumbers.has(number))
    .flatMap((number) => {
      const base = open.get(number)?.base ?? input.runningBases?.get(number) ?? "";
      const need = unitsOf({ base, fork: false });
      const title = open.get(number)?.title.slice(0, 200) ?? "";
      return need === null ? [] : [{ number, base, title, runners: countOf(ciRunnerOwnerKey.pull(number), need) }];
    });
  const deploys = (input.deploys ?? []).map((deploy) => ({
    ...deploy,
    runners: countOf(ciRunnerOwnerKey.deploy(deploy.branch, deploy.sha), ciAdmissionDeployUnits(deploy.branch, needs)),
  }));
  const pullRunners = new Map(line.filter(occupying).map((pull) => [pull.number, countOf(ciRunnerOwnerKey.pull(pull.number), unitsOf(pull)!)]));
  // Runners other workflows hold (nightly, scheduled jobs, a stacked pull
  // request's CI): they cannot be given back either.
  const others = (input.runners ?? []).reduce((sum, owner) => (counted.has(owner.key) ? sum : sum + owner.running + owner.queued), 0);
  const fixedUnits =
    closedRunning.reduce((sum, closed) => sum + closed.runners, 0) + deploys.reduce((sum, deploy) => sum + deploy.runners, 0) + others;
  // Runners in use now, by every run GitHub shows: a cancellation asked for
  // frees nothing until the runs stop.
  let used = fixedUnits + [...pullRunners.values()].reduce((sum, runners) => sum + runners, 0);

  const status = new Map<number, CiAdmissionEntryStatus>();
  const actions: CiAdmissionAction[] = [];
  const budget = state.capacity - fixedUnits;
  // A running pull request is not sent back to draft -- its CI cancelled --
  // when this round could not read GitHub's jobs (it counts every CI at its
  // need, a different sum from the round that released it), nor within
  // CI_ADMISSION_HOLD_GRACE_MS of admission marking it ready: a deploy's CI
  // growing by a few jobs is not worth a cancelled run (2026-10-26: #2969
  // marked ready at 11:02:15Z and back to draft at 11:02:29Z).
  const releasedAt = new Map<number, number>();
  for (const entry of state.events) if (entry.kind === "released" && !entry.shadow) releasedAt.set(entry.number, Date.parse(entry.at));
  for (const entry of state.released) releasedAt.set(entry.number, Math.max(releasedAt.get(entry.number) ?? 0, entry.atMs));
  const keepsRunning = (number: number) => input.runners == null || nowMs - (releasedAt.get(number) ?? -Infinity) < CI_ADMISSION_HOLD_GRACE_MS;
  // The merge window: places taken, in line order, by ready pull requests into
  // develop that are not known to have failed.
  const mergeWindow = state.mergeWindow;
  const windowed = (pull: CiAdmissionPull) => mergeWindow > 0 && pull.base === "develop";
  let inWindow = 0;
  let allotted = 0;
  let draftsBlocked = false;
  let waitingOnRuns = false;
  let waitingOnRunners = false;
  for (const pull of line) {
    // A CI that needs more than the whole budget still runs alone, never waits forever.
    const units = Math.min(unitsOf(pull)!, state.capacity);
    if (!pull.draft) {
      const runners = Math.min(pullRunners.get(pull.number) ?? 0, state.capacity);
      const takesPlace = windowed(pull) && !(input.failed?.has(pull.number) ?? false);
      if (!occupying(pull)) {
        status.set(pull.number, "done");
        if (takesPlace) inWindow += 1;
        continue;
      }
      // A person's ready stands, and nothing is sent back on a round that
      // could not read the jobs or within the grace after admission's ready.
      const protectedRun = keepsRunning(pull.number) || input.personReady === null || (input.personReady?.has(pull.number) ?? false);
      const overBudget = allotted + runners > budget;
      const overWindow = takesPlace && inWindow >= mergeWindow;
      if (protectedRun || (!overBudget && !overWindow)) {
        allotted += runners;
        if (takesPlace) inWindow += 1;
        status.set(pull.number, "running");
      } else {
        actions.push({ kind: "hold", pull });
        status.set(pull.number, "held");
        event("held", pull.number, overBudget ? "over_budget" : "merge_window");
      }
      continue;
    }
    if (runningNumbers.has(pull.number)) {
      actions.push({ kind: "cancel", pull });
      event("cancelled", pull.number, "draft_rerun");
    }
    // Work in progress keeps its place and holds nobody up.
    if (!(pull.labels ?? []).includes(CI_ADMISSION_QUEUE_LABEL)) {
      status.set(pull.number, "wip");
      continue;
    }
    if (windowed(pull) && inWindow >= mergeWindow) {
      status.set(pull.number, "window");
      continue;
    }
    if (draftsBlocked || allotted + units > budget) {
      waitingOnRunners ||= !draftsBlocked;
      draftsBlocked = true;
      status.set(pull.number, "waiting");
      continue;
    }
    const check = checks.get(pull.number);
    if (!check || check.conflict === null) {
      status.set(pull.number, "checking");
      continue;
    }
    if (check.conflict) {
      status.set(pull.number, "conflict");
      continue;
    }
    if (check.behind === true && !ciAdmissionReleasesBehind(pull)) {
      const asked = updating.some((entry) => entry.number === pull.number && entry.headSha === pull.headSha);
      const updates = ciAdmissionUpdatesBranchOf(pull);
      if (updates && !asked) {
        actions.push({ kind: "update_branch", pull });
        updating.push({ number: pull.number, headSha: pull.headSha, atMs: nowMs });
        event("updated", pull.number, null);
      }
      status.set(pull.number, updates ? "updating" : "behind");
      continue;
    }
    allotted += units;
    status.set(pull.number, "next");
    // Released only once it fits beside every run GitHub still shows: runs
    // being cancelled hold their runners until they stop.
    if (used + units > state.capacity) {
      draftsBlocked = true;
      waitingOnRuns = true;
      continue;
    }
    used += units;
    if (windowed(pull)) inWindow += 1;
    actions.push({ kind: "release", pull });
    released.push({ number: pull.number, headSha: pull.headSha, atMs: nowMs });
    event("released", pull.number, null);
  }

  // Pending statuses this admission left are set back to success once their
  // pull request is ready again, on a new head, or closed. One sent back to
  // draft this round is recorded; its status is written by the hold.
  const held = actions.flatMap((action) => (action.kind === "hold" ? [action.pull] : []));
  const releasing = new Set(actions.flatMap((action) => (action.kind === "release" ? [action.pull.number] : [])));
  for (const entry of state.pendingStatus) {
    const pull = open.get(entry.number);
    if (held.some((h) => h.number === entry.number && h.headSha === entry.headSha)) continue;
    const stillWaiting = pull !== undefined && pull.draft && !releasing.has(entry.number) && pull.headSha === entry.headSha;
    if (!stillWaiting) actions.push({ kind: "clear_status", number: entry.number, headSha: entry.headSha });
  }
  const pendingStatus = [...state.pendingStatus];
  for (const pull of held) {
    if (SHA.test(pull.headSha) && !pendingStatus.some((p) => p.number === pull.number && p.headSha === pull.headSha)) {
      pendingStatus.push({ number: pull.number, headSha: pull.headSha });
    }
  }

  const heldNumbers = new Set(held.map((pull) => pull.number));
  const queuedAt = new Map(state.queue.map((entry) => [entry.number, entry.queuedAt]));
  const queue: CiAdmissionQueueEntry[] = line.map((pull) => ({
    number: pull.number,
    title: pull.title.slice(0, 200),
    base: pull.base,
    head: pull.head.slice(0, 200),
    headSha: pull.headSha.slice(0, 40),
    queuedAt: queuedAt.get(pull.number) ?? at,
    draft: (pull.draft || heldNumbers.has(pull.number)) && !releasing.has(pull.number),
    status: status.get(pull.number) ?? "waiting",
  }));
  const inLine = new Set(line.map((pull) => pull.number));
  for (const entry of state.queue) {
    // Only a closed one is "dropped": one still open left for a ci:hold label or another base.
    if (!inLine.has(entry.number) && entry.title !== "" && !open.has(entry.number)) event("dropped", entry.number, "closed");
  }

  return {
    state: {
      version: 3,
      capacity: state.capacity,
      needs,
      mergeWindow,
      queue,
      released,
      // Cleared entries are taken off by the round once their status is written.
      pendingStatus,
      updating,
      events: [...state.events, ...events].slice(-CI_ADMISSION_MAX_EVENTS),
      saturation: ciAdmissionSaturationAfter(state.saturation, input.runners, state.capacity, nowMs),
      lastRound: {
        at,
        used,
        running: line
          .filter((pull) => occupying(pull) || releasing.has(pull.number))
          .map((pull) => ({
            number: pull.number,
            title: pull.title.slice(0, 200),
            base: pull.base,
            runners: pullRunners.get(pull.number) ?? unitsOf(pull)!,
          }))
          .concat(closedRunning.map((closed) => ({ number: closed.number, title: closed.title, base: closed.base, runners: closed.runners }))),
        deploys: deploys.map((deploy) => ({ ...deploy, title: deploy.title.slice(0, 200) })),
        others,
      },
    },
    actions,
    used,
    nextCheckInMs:
      waitingOnRuns || waitingOnRunners || released.length > 0 || updating.length > 0
        ? released.reduce(
            (soonest, entry) => Math.min(soonest, Math.max(1_000, entry.atMs + CI_ADMISSION_RELEASE_GRACE_MS - nowMs)),
            CI_ADMISSION_WAIT_RECHECK_MS,
          )
        : null,
  };
}

/**
 * The line in the order the operator gave. Pull requests the operator did not
 * see (opened since the page loaded) keep their order after the given ones;
 * numbers no longer in line are ignored. Null when the order names nothing.
 */
export function reorderCiAdmissionQueue(state: CiAdmissionState, order: readonly number[]): CiAdmissionState | null {
  const byNumber = new Map(state.queue.map((entry) => [entry.number, entry]));
  const given = [...new Set(order)].filter((number) => byNumber.has(number));
  if (given.length === 0) return null;
  const rest = state.queue.filter((entry) => !given.includes(entry.number));
  return { ...state, queue: [...given.map((number) => byNumber.get(number)!), ...rest] };
}

/** One pull request moved to the top or the bottom of the line; null when it is not in line. */
export function moveCiAdmissionEntry(state: CiAdmissionState, number: number, to: "top" | "bottom"): CiAdmissionState | null {
  const entry = state.queue.find((queued) => queued.number === number);
  if (!entry) return null;
  const rest = state.queue.filter((queued) => queued.number !== number);
  return { ...state, queue: to === "top" ? [entry, ...rest] : [...rest, entry] };
}

/**
 * Why a draft judged for release must not be marked ready after all, read
 * fresh from GitHub just before the write; null when it may. A round judges
 * from a list read seconds earlier, and a ci:hold put on meanwhile (#4110,
 * #4298), a ci:queue taken off, a new head or a person's ready all win.
 */
export function ciAdmissionReleaseRefusal(
  fresh: { pull: Pick<CiAdmissionPull, "draft" | "headSha" | "labels">; open: boolean } | null,
  judged: Pick<CiAdmissionPull, "headSha">,
): string | null {
  if (!fresh || !fresh.open) return "closed";
  if (!fresh.pull.draft) return "already_ready";
  const labels = fresh.pull.labels ?? [];
  if (labels.includes(CI_ADMISSION_HOLD_LABEL)) return "ci_hold";
  if (!labels.includes(CI_ADMISSION_QUEUE_LABEL)) return "not_queued";
  if (fresh.pull.headSha !== judged.headSha) return "head_moved";
  return null;
}

/** The merge window an operator sets in Admin, or null when out of range. */
export function setCiAdmissionMergeWindow(state: CiAdmissionState, mergeWindow: number): CiAdmissionState | null {
  return Number.isInteger(mergeWindow) && mergeWindow >= 0 && mergeWindow <= CI_ADMISSION_MAX_MERGE_WINDOW ? { ...state, mergeWindow } : null;
}
