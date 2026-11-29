import { detectSecrets } from "../../../../lib/engineeringAgentSecretPatterns";
import type { IndependentReviewCandidate, IndependentReviewRoute } from "../independent-review-contract";
import { liveCliCatalogProvider, type LiveCliProvider } from "../provider-cli-exec-contract";
import { MAX_REVIEW_DIFF_CHARACTERS, type ReviewModelResult } from "../review-contract";
import { parseReviewReply } from "../review-findings";
import { buildReviewPrompt } from "./review-run";

function vendor(provider: string): string | undefined {
  const name = provider.toLowerCase();
  const aliases: Record<string, string> = { claude: "anthropic", codex: "openai", zai: "zhipu", "z-ai": "zhipu",
    kimi: "moonshot", alibaba: "qwen", dashscope: "qwen", gemini: "google" };
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(name) || ["auto", "smart-adaptive", "unknown", "openrouter", "deepinfra", "together", "sail", "custom", "tomverse"].includes(name)) return;
  return aliases[name] ?? name;
}

export function independentReviewProviders(generations: ReadonlyArray<{
  purpose: string; state: string; model?: string | null; catalogProvider?: string; httpStatus?: number;
}>, cli: LiveCliProvider | undefined, modelProvider: (id: string) => string | undefined) {
  if (cli) {
    const provider = vendor(liveCliCatalogProvider[cli]);
    return provider ? [provider] : [];
  }
  const requests = generations.filter((request) => (request.purpose === "agent" || request.purpose === "subagent") &&
    request.state === "complete" && (request.httpStatus ?? 200) < 400);
  const providers = requests.map((request) => vendor((request.model && modelProvider(request.model)) || request.catalogProvider || ""));
  return providers.length && providers.every(Boolean) ? [...new Set(providers as string[])] : [];
}

export function differentReviewProvider(provider: string, authors: readonly string[]) {
  const known = vendor(provider);
  return !!known && authors.length > 0 && !authors.includes(known);
}

export type ReviewCheck = { command: string; state: string; exitCode?: number | null };

export const verificationCommand = /(?:^|[\s/\\.-])(?:test(?:s|ing)?|pytest|vitest|jest|playwright|cargo\s+check|typecheck|lint|check|build|tsc|ctest)(?=[\s:./"'_-]|$)/i;

export function reviewHasPassedChecks(checks: readonly ReviewCheck[]) {
  const results = [...new Map(checks.filter(({ command }) => verificationCommand.test(command)).map((check) => [check.command, check])).values()];
  return results.some((check) => check.exitCode === 0) && results.every((check) =>
    check.exitCode === 0 && !["failed", "timeout", "unconfirmed", "started", "running", "declined"].includes(check.state));
}

export function checkedReviewCandidate(route: IndependentReviewRoute, diff: string, providers: string[]): IndependentReviewCandidate {
  if (!providers.length) return { route, reason: "author" };
  if (!diff || diff.length > MAX_REVIEW_DIFF_CHARACTERS || Buffer.byteLength(diff, "utf8") > MAX_REVIEW_DIFF_CHARACTERS)
    return { route, reason: "diff" };
  if (/tvk_[A-Za-z0-9_-]{12,}/.test(diff) || detectSecrets(diff).length) return { route, reason: "secret" };
  return { route, providers, diff };
}

export const independentReviewPrompt = (diff: string) =>
  buildReviewPrompt({ scope: "last-turn", diffText: diff, truncated: false, diffOnly: true });

export function independentReviewReply(text: string, modelId: string, modelName: string): ReviewModelResult | null {
  const parsed = parseReviewReply(text);
  if (!parsed || parsed.dropped) return null;
  return { modelId, modelName, status: "ok", summary: parsed.summary, findings: parsed.findings };
}
