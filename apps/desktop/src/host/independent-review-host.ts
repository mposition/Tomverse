import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { estimateTokens, Workspace, type Gateway } from "../../../tomverse-cli/src/runtime.js";
import type { IndependentReviewCandidate, IndependentReviewDecision, IndependentReviewReason, IndependentReviewView } from "../independent-review-contract";
import { isLiveAcpProvider, liveCliCatalogProvider, liveCliNames, type LiveCliProvider } from "../provider-cli-exec-contract";
import type { ReviewModelResult } from "../review-contract";
import { differentReviewProvider, independentReviewPrompt, independentReviewReply } from "./independent-review-core";
import { cleanText } from "./journal-view";
import { runProviderCli, type ZaiRun } from "./provider-cli-exec";
import { runReadOnlyAsk } from "./review-run";

type ReviewInput = Extract<IndependentReviewCandidate, { diff: string }>;
type ReviewResult = { result: ReviewModelResult } | { reason: IndependentReviewReason };
type Entry = { owner: string; taskId: string; root: string; input?: ReviewInput; view: IndependentReviewView;
  signal: AbortSignal; apiUnconfirmed?: true };
const reviewTimeout = 5 * 60_000;
const maxEntries = 40;

export function createIndependentReviews(deps: {
  owner(): string;
  changed(): void;
  run(input: ReviewInput, signal: AbortSignal, reviewer: (name: string) => void): Promise<ReviewResult>;
}) {
  const entries = new Map<string, Entry>();
  const key = (owner: string, taskId: string, root: string) => JSON.stringify([owner, taskId, root]);

  const current = (entry: Entry) => !entry.signal.aborted && deps.owner() === entry.owner &&
    entries.get(key(entry.owner, entry.taskId, entry.root)) === entry;

  async function start(entry: Entry) {
    const input = entry.input;
    if (!input || !current(entry)) return;
    entry.view = { status: "running", route: input.route };
    deps.changed();
    const timeout = AbortSignal.timeout(reviewTimeout);
    const signal = AbortSignal.any([entry.signal, timeout]);
    let reviewer: string | undefined;
    const report = await deps.run(input, signal, (name) => {
      if (!current(entry)) return;
      reviewer = name;
      entry.view = { status: "running", route: input.route, reviewer };
      deps.changed();
    }).catch((): ReviewResult => ({ reason: "provider" }));
    if (!current(entry)) return;
    if ("reason" in report && report.reason === "api-unconfirmed") {
      entry.apiUnconfirmed = true;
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
    deps.changed();
  }

  return {
    finish(taskId: string, root: string, candidate: IndependentReviewCandidate, signal: AbortSignal) {
      if (signal.aborted) return;
      const owner = deps.owner();
      const entry: Entry = { taskId, root, owner, signal,
        input: "diff" in candidate ? candidate : undefined,
        view: "reason" in candidate ? { status: "failed", route: candidate.route, reason: candidate.reason, canRetry: false }
          : { status: "running", route: candidate.route } };
      const id = key(owner, taskId, root);
      entries.delete(id);
      entries.set(id, entry);
      signal.addEventListener("abort", () => {
        if (entries.get(id) === entry) entries.delete(id);
      }, { once: true });
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
      if (entry.input) void start(entry);
      else deps.changed();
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
        void start(entry);
      } else {
        entry.input = undefined;
        entry.view = { status: "skipped", route: entry.view.route };
        deps.changed();
      }
      return true;
    },
  };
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
