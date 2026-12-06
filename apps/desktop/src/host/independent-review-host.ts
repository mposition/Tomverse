import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { estimateTokens, Workspace, type Gateway } from "../../../tomverse-cli/src/runtime.js";
import type { AgentGitGate, AgentGitResult, AgentReviewNote, AgentReviewRequest } from "../git-actions-contract";
import type { IndependentReviewCandidate, IndependentReviewDecision, IndependentReviewReason, IndependentReviewView } from "../independent-review-contract";
import { isLiveAcpProvider, liveCliCatalogProvider, liveCliNames, type LiveCliProvider } from "../provider-cli-exec-contract";
import type { ReviewModelResult } from "../review-contract";
import { differentReviewProvider, independentReviewPrompt, independentReviewReply, publishReviewNote } from "./independent-review-core";
import { cleanText } from "./journal-view";
import { runProviderCli, type ZaiRun } from "./provider-cli-exec";
import { runReadOnlyAsk } from "./review-run";

type ReviewInput = Extract<IndependentReviewCandidate, { diff: string }>;
type ReviewResult = { result: ReviewModelResult } | { reason: IndependentReviewReason };
/**
 * stage: "publish" for the review before a pull request, "finish" for the one when the run ends. apiSent: a Tomverse API request (a
 * charge) went out for this entry, or for the review before the pull request of the same run. place: where the task's final view is
 * saved, set once the run has ended with this entry as its review.
 */
type Entry = { owner: string; taskId: string; root: string; input?: ReviewInput; view: IndependentReviewView;
  signal: AbortSignal; apiUnconfirmed?: true; apiSent?: true; diffHash?: string; stage: "publish" | "finish"; pending?: Promise<void>; place?: string };
const reviewTimeout = 5 * 60_000;
const maxEntries = 40;

export function createIndependentReviews(deps: {
  owner(): string;
  changed(): void;
  run(input: ReviewInput, signal: AbortSignal, reviewer: (name: string) => void): Promise<ReviewResult>;
  /** Keeps the task's final view where the run's end said to, so it is still there after the app restarts. */
  save?(place: string, owner: string, taskId: string, root: string, view: IndependentReviewView): void;
}) {
  const entries = new Map<string, Entry>();
  /** Tasks with a Tomverse API review whose charge is unresolved: kept apart from the entries, which a stopped run deletes. */
  const unresolved = new Set<string>();
  /**
   * Tasks whose current run already sent a Tomverse API review before its pull request, until the run's end (finish) closes it. Kept
   * apart from the entries, which a newer task can push out of the bounded map while this run is still going.
   */
  const sentThisRun = new Map<string, string>();
  const remember = (set: Set<string>, id: string) => {
    set.delete(id);
    set.add(id);
    while (set.size > 10_000) set.delete(set.values().next().value!);
  };
  const key = (owner: string, taskId: string, root: string) => JSON.stringify([owner, taskId, root]);

  const current = (entry: Entry) => !entry.signal.aborted && deps.owner() === entry.owner &&
    entries.get(key(entry.owner, entry.taskId, entry.root)) === entry;

  /** The view the task shows once its run has ended, saved when it is final and still the task's for the same account. */
  function settle(entry: Entry) {
    if (!entry.place || entry.view.status === "running" || !current(entry)) return;
    try { deps.save?.(entry.place, entry.owner, entry.taskId, entry.root, entry.view); }
    catch { /* The view stays in memory for this session when the local store is unavailable. */ }
  }

  /** Starts the entry's review and keeps its promise, so a caller that reuses the entry while it runs can wait for its end. */
  function launch(entry: Entry) {
    const pending = start(entry);
    entry.pending = pending;
    return pending;
  }

  async function start(entry: Entry) {
    const input = entry.input;
    if (!input || !current(entry)) return;
    entry.view = { status: "running", route: input.route };
    deps.changed();
    const timeout = AbortSignal.timeout(reviewTimeout);
    const signal = AbortSignal.any([entry.signal, timeout]);
    let reviewer: string | undefined;
    // The reviewer is named right before the request goes out: from then on an API review counts as sent (and charged).
    let requested = false;
    const report = await deps.run(input, signal, (name) => {
      requested = true;
      if (input.route === "api") {
        entry.apiSent = true;
        if (entry.stage === "publish" && input.run) {
          const id = key(entry.owner, entry.taskId, entry.root);
          sentThisRun.delete(id);
          sentThisRun.set(id, input.run);
          while (sentThisRun.size > 10_000) sentThisRun.delete(sentThisRun.keys().next().value!);
        }
      }
      if (!current(entry)) return;
      reviewer = name;
      entry.view = { status: "running", route: input.route, reviewer };
      deps.changed();
    }).catch((): ReviewResult => ({ reason: "provider" }));
    // A request that went out and then could not be confirmed, or was cut off by a stop, leaves the charge unresolved for the task,
    // whether or not this entry is still the task's.
    if (input.route === "api" && (("reason" in report && report.reason === "api-unconfirmed") || (requested && !("result" in report) && entry.signal.aborted))) {
      entry.apiUnconfirmed = true;
      remember(unresolved, key(entry.owner, entry.taskId, entry.root));
    }
    if (!current(entry)) return;
    if ("reason" in report && report.reason === "api-unconfirmed") {
      entry.view = { status: "failed", route: input.route, reason: report.reason, reviewer, canRetry: false, canSwitch: true };
    } else if (timeout.aborted) {
      entry.view = { status: "failed", route: input.route, reason: "timeout", reviewer, canRetry: true, canSwitch: !entry.apiUnconfirmed };
    } else if ("result" in report) {
      entry.input = undefined;
      entry.view = { status: "done", route: input.route, reviewer: reviewer ?? report.result.modelName, result: report.result };
    } else {
      const canRetry = report.reason !== "secret";
      if (!canRetry) entry.input = undefined;
      entry.view = { status: "failed", route: input.route, reason: report.reason, reviewer, canRetry, canSwitch: canRetry && !entry.apiUnconfirmed };
    }
    settle(entry);
    deps.changed();
  }

  /** A new entry for the task, replacing the earlier one; the earlier one itself (not fresh) when the same changes were already reviewed, or are being reviewed, for it. */
  function open(taskId: string, root: string, candidate: IndependentReviewCandidate, signal: AbortSignal, stage: Entry["stage"]): { entry: Entry; fresh: boolean } | null {
    if (signal.aborted) return null;
    const owner = deps.owner();
    const id = key(owner, taskId, root);
    // The same changes from the same authors: a review by one of a later author's own providers is never reused as independent.
    const diffHash = "diff" in candidate ? createHash("sha256").update(JSON.stringify([candidate.diff, candidate.providers.toSorted()])).digest("hex") : undefined;
    const earlier = entries.get(id);
    // The review before the pull request already covered exactly these changes: do not send them to a reviewer a second time.
    if (diffHash && earlier && current(earlier) && earlier.diffHash === diffHash && earlier.view.route === candidate.route) return { entry: earlier, fresh: false };
    // Within one run (the review before its pull request, then the one when it ends) the API is sent at most once on its own, and an
    // unresolved charge stays unresolved: changed code after a paid review waits for the person's retry, or a switch to a connected CLI.
    const apiUnconfirmed = unresolved.has(id) ? true as const : undefined;
    // Only this run's own API review counts: one stopped before its end (no finish) leaves nothing for the next run.
    const apiSent = "diff" in candidate && candidate.run && sentThisRun.get(id) === candidate.run ? true as const : undefined;
    const held = "diff" in candidate && candidate.route === "api" && (apiUnconfirmed || apiSent);
    const entry: Entry = { taskId, root, owner, signal, diffHash, stage, apiUnconfirmed, apiSent,
      input: "diff" in candidate ? candidate : undefined,
      view: "reason" in candidate ? { status: "failed", route: candidate.route, reason: candidate.reason, canRetry: false }
        : held ? { status: "failed", route: candidate.route, reason: apiUnconfirmed ? "api-unconfirmed" : "api-again", canRetry: !apiUnconfirmed, canSwitch: true }
        : { status: "running", route: candidate.route } };
    entries.delete(id);
    entries.set(id, entry);
    signal.addEventListener("abort", () => {
      if (entries.get(id) === entry) entries.delete(id);
    }, { once: true });
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    return { entry, fresh: true };
  }

  return {
    /** place: where the final view is saved for the task (its display data), so it outlives the app. */
    finish(taskId: string, root: string, candidate: IndependentReviewCandidate, signal: AbortSignal, place?: string) {
      const opened = open(taskId, root, candidate, signal, "finish");
      // The run has ended: whatever it sent before its pull request no longer counts for the next run.
      sentThisRun.delete(key(deps.owner(), taskId, root));
      if (!opened) return;
      const { entry } = opened;
      if (place) entry.place = place;
      // The review before the pull request covered these changes: its final view is the task's (one still running saves at its end).
      if (!opened.fresh) return settle(entry);
      if (entry.input && entry.view.status === "running") void launch(entry);
      else {
        settle(entry);
        deps.changed();
      }
    },

    /**
     * The review of changes the agent is about to propose as a pull request, run to its end before the approval card opens. The view is
     * the one the task shows afterwards, and finish() leaves it alone when the task ends with the same changes. Undefined when it was
     * dropped (the run stopped, the account changed) or the changes carry no diff to send.
     */
    async review(taskId: string, root: string, candidate: IndependentReviewCandidate, signal: AbortSignal) {
      const opened = open(taskId, root, candidate, signal, "publish");
      if (!opened) return undefined;
      const { entry } = opened;
      // The same changes are already being reviewed for the task (a retry the person started, say): wait for that review's end, so a
      // view still running never reads as a review that could not be made.
      if (!opened.fresh && entry.view.status === "running" && entry.pending) {
        await entry.pending;
        return current(entry) ? entry.view : undefined;
      }
      if (!opened.fresh || !entry.input || entry.view.status !== "running") return entry.view;
      await launch(entry);
      return current(entry) ? entry.view : undefined;
    },

    /** A deleted task: its reviews end here, so one still running never saves its view back for the task. */
    forget(taskId: string) {
      for (const [id, entry] of entries) if (entry.taskId === taskId) entries.delete(id);
    },

    view(taskId: string, root: string) {
      const entry = entries.get(key(deps.owner(), taskId, root));
      return entry && current(entry) ? entry.view : undefined;
    },

    decide(taskId: string, root: string, decision: IndependentReviewDecision) {
      const entry = entries.get(key(deps.owner(), taskId, root));
      if (!entry || !current(entry) || entry.view.status !== "failed") return false;
      if (decision !== "skip") {
        const route = decision === "retry-api" ? "api" : decision === "retry-cli" ? "cli" : entry.view.route;
        if (!entry.input || (route === "api" && entry.apiUnconfirmed) ||
            (route === entry.view.route ? !entry.view.canRetry : !entry.view.canSwitch)) return false;
        entry.input = { ...entry.input, route };
        void launch(entry);
      } else {
        entry.input = undefined;
        entry.view = { status: "skipped", route: entry.view.route };
        settle(entry);
        deps.changed();
      }
      return true;
    },
  };
}

/**
 * A pull request the agent proposes comes with the task's changes so far, and they get the independent review before the card opens
 * (the CLI's own order: commit, review, fix, pull request). Findings hold the push back and go to the agent; a clean review, or one that
 * could not be made, lets the card open and is reported in the result. The review is the one the task shows when it ends, so the end of
 * the run does not send the same changes again. It is the review the person already allowed for this project: nothing new is charged.
 * A run that is no longer active (it was stopped) ends a review in progress.
 */
export async function gateAgentGit(deps: { reviews: Pick<ReturnType<typeof createIndependentReviews>, "review">; stopped(): boolean },
  review: AgentReviewRequest | undefined, owner: AbortSignal | undefined, active: (() => boolean) | undefined,
  run: (gate: AgentGitGate) => Promise<AgentGitResult>): Promise<AgentGitResult> {
  if (!review || !owner) return run({ cardOnly: false });
  let note: AgentReviewNote;
  if ("diff" in review.candidate) {
    const stop = new AbortController();
    const watch = setInterval(() => { if ((active && !active()) || deps.stopped()) stop.abort(); }, 1_000);
    try { note = publishReviewNote(await deps.reviews.review(review.taskId, review.root, review.candidate, AbortSignal.any([owner, stop.signal]))); }
    catch { note = { status: "skipped", reason: "provider" }; }
    finally { clearInterval(watch); }
  } else {
    note = { status: "skipped", reason: review.candidate.reason };
  }
  // A run that stopped, or a sign-out or close that cancelled the review, publishes nothing: the lane can still look active while the
  // sign-out is under way, and Allow all would otherwise push without a card.
  if ((active && !active()) || deps.stopped() || owner.aborted) return { status: "error" };
  if (note.status === "findings" && !review.again) return { status: "error", code: "review-findings", review: note };
  // The proposal after held findings: a person decides, unless this review found nothing. So do changes a paid API review in this run
  // did not cover (or whose charge is unresolved): they wait for the person, never for Allow all. Only a commit a review actually read
  // is bound as the head Allow all may push.
  const waiting = note.status === "skipped" && (note.reason === "api-again" || note.reason === "api-unconfirmed");
  const head = "diff" in review.candidate && note.status !== "skipped" ? review.candidate.head : undefined;
  const result = await run({ cardOnly: waiting || (review.again === true && note.status !== "clean"), ...(head ? { head } : {}) });
  return result.status === "published" ? { ...result, review: note } : result;
}

export async function reviewThroughCli(input: ReviewInput, options: {
  providers: readonly LiveCliProvider[];
  resolve(provider: LiveCliProvider): Promise<{ file: string; args?: readonly string[]; zai?: ZaiRun } | null>;
  signal: AbortSignal;
  reviewer(name: string): void;
}): Promise<ReviewResult> {
  for (const provider of options.providers) {
    if (isLiveAcpProvider(provider) || !differentReviewProvider(liveCliCatalogProvider[provider], input.providers)) continue;
    const cli = await options.resolve(provider);
    if (!cli) continue;
    options.signal.throwIfAborted();
    const name = liveCliNames[provider];
    options.reviewer(name);
    const cwd = await mkdtemp(join(tmpdir(), "tomverse-code-review-"));
    try {
      let answer = "";
      const outcome = await runProviderCli({ ...cli, argsPrefix: cli.args, provider, cwd, mode: "read_only", diffOnly: true,
        prompt: independentReviewPrompt(input.diff), env: process.env, signal: options.signal, approve: async () => false,
        onEvent: (event) => { if (event.type === "message") answer = event.text; },
      });
      if (outcome.status !== "completed") return { reason: "provider" };
      const result = independentReviewReply(cleanText(answer, cli.zai?.key), liveCliCatalogProvider[provider], name);
      return result ? { result } : { reason: "output" };
    } finally {
      await rm(cwd, { recursive: true, force: true, maxRetries: 2 }).catch(() => undefined);
    }
  }
  return { reason: "no-cli" };
}

export async function reviewThroughApi(input: ReviewInput, options: {
  gateway(signal: AbortSignal): Gateway;
  signal: AbortSignal;
  reviewer(name: string): void;
  key: string;
}): Promise<ReviewResult> {
  const gateway = options.gateway(options.signal);
  const catalog = await gateway.models();
  const prompt = independentReviewPrompt(input.diff);
  const tokens = estimateTokens([{ role: "user", content: prompt }]) + 2_000;
  const model = catalog.filter((item) => item.tools && item.protocols.includes("chat_completions") &&
    Number.isFinite(item.creditsPerRequest) && item.contextWindowTokens > tokens && differentReviewProvider(item.provider, input.providers))
    .sort((a, b) => (a.creditsPerRequest ?? Infinity) - (b.creditsPerRequest ?? Infinity))[0];
  if (!model) return { reason: "no-api" };
  options.signal.throwIfAborted();
  options.reviewer(model.name);
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-code-review-"));
  try {
    const result = await runReadOnlyAsk({ gateway, receipts: () => options.gateway(AbortSignal.any([options.signal, AbortSignal.timeout(3_000)])),
      catalog, workspace: new Workspace(cwd, []), model, prompt, signal: options.signal,
      assertAllowed: () => options.signal.throwIfAborted(), redactText: (text) => cleanText(text, options.key), maxRequests: 1,
      productName: "Tomverse Code Independent Review" });
    if (result.status !== "ok") {
      const usage = result.usage?.credits;
      return { reason: usage && (usage.unknown || usage.held) ? "api-unconfirmed" : "provider" };
    }
    const actual = catalog.find((item) => item.id === result.modelId);
    if (!actual || !differentReviewProvider(actual.provider, input.providers)) return { reason: "reviewer-independence" };
    options.reviewer(actual.name);
    const parsed = independentReviewReply(result.text, actual.id, actual.name);
    return parsed ? { result: { ...parsed, ...result.usage } } : { reason: "output" };
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 2 }).catch(() => undefined);
  }
}
