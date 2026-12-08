import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { commandEnv } from "../../../tomverse-cli/src/env.js";
import { githubPullUrl, type PullLink, type TaskPull } from "../github-pr-contract";
import type { GhStatusResult, PrCheck, PrComment, PrDetails, PullRequestDraft, PullRequestOutcome } from "../git-actions-contract";
import { resolveProgram, runProgram } from "./tool-process";

/**
 * The GitHub CLI the person already installed and signed in to. Desktop never stores a GitHub token: every call here runs `gh`, which
 * reads its own saved sign-in. A runner returns `code: null` when `gh` could not start.
 */
export type GhRunner = (args: readonly string[], options?: { cwd?: string; timeoutMs?: number; signal?: AbortSignal }) => Promise<{ code: number | null; stdout: string; stderr: string }>;

const passthrough = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GH_HOST", "GH_CONFIG_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"];

/** The person's own sign-in sources (and proxy settings), by name, for a program that reads them. Desktop never reads or keeps their values. */
export function ghPassthroughEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of passthrough) if (typeof source[name] === "string") env[name] = source[name];
  return env;
}

function ghEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...commandEnv([], source), GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_SPINNER_DISABLED: "1", GH_PAGER: "cat", ...ghPassthroughEnv(source) };
}

/** Use the installed gh on PATH, or its standard Windows install when Desktop inherited an older PATH. */
export function createGhRunner(source: NodeJS.ProcessEnv = process.env, avoidFolder?: string): GhRunner | null {
  const standardInstall = process.platform === "win32" && source.ProgramFiles ? join(source.ProgramFiles, "GitHub CLI") : undefined;
  const file = resolveProgram("gh", source, avoidFolder) ??
    (standardInstall ? resolveProgram("gh", { PATH: standardInstall }, avoidFolder) : null);
  if (!file) return null;
  const env = ghEnvironment(source);
  return (args, options) => runProgram(file, args, { cwd: options?.cwd ?? tmpdir(), env, timeoutMs: options?.timeoutMs ?? 30_000, maxBytes: 8 * 1024 * 1024, signal: options?.signal });
}

/**
 * A runner for test and QA builds, answering from `gh-fixture.json`: `{ "responses": [{ "args": "pr view", "code": 0, "stdout": "..." }] }`.
 * The first response whose `args` starts the joined arguments wins. It never starts a program.
 */
export function createFixtureGhRunner(file: string): GhRunner | null {
  let responses: Array<{ args: string; code: number; stdout: string; stderr?: string; delayMs?: number }>;
  try {
    responses = z.object({ responses: z.array(z.object({ args: z.string(), code: z.number().int(), stdout: z.string(), stderr: z.string().optional(),
      /** Holds the answer back, as a slow network does. */ delayMs: z.number().int().min(0).max(10_000).optional() })) })
      .parse(JSON.parse(readFileSync(file, "utf8"))).responses;
  } catch { return null; }
  return async (args) => {
    const line = args.join(" ");
    const hit = responses.find((response) => line.startsWith(response.args));
    if (hit?.delayMs) await new Promise((resolve) => setTimeout(resolve, hit.delayMs));
    return hit ? { code: hit.code, stdout: hit.stdout, stderr: hit.stderr ?? "" } : { code: 1, stdout: "", stderr: "No fixture response." };
  };
}

export async function readGhStatus(run: GhRunner | null, timeoutMs = 15_000): Promise<GhStatusResult> {
  if (!run) return { state: "missing" };
  const args = ["auth", "status", "--hostname", "github.com"];
  const deadline = Date.now() + timeoutMs;
  let result = await run([...args, "--active"], { timeoutMs });
  const remaining = deadline - Date.now();
  if (remaining > 0 && result.code !== 0 && /unknown flag: --active/i.test(result.stderr)) result = await run(args, { timeoutMs: remaining });
  if (result.code === null) return { state: "missing" };
  return result.code === 0 ? { state: "ready" } : { state: "signed-out" };
}

/** Text from outside the app: control characters and terminal colour codes removed, so it shows and attaches as plain data. */
export function cleanExternalText(text: string, limit: number) {
  const plain = text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯﻿]/g, "");
  return plain.length > limit ? plain.slice(0, limit) : plain;
}

const login = z.object({ login: z.string() }).nullish();
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const viewSchema = z.object({
  number: z.number().int().positive(), title: z.string(), state: z.string(), isDraft: z.boolean().optional(), url: z.string(),
  headRefName: z.string(), baseRefName: z.string(), headRefOid: sha, reviewDecision: z.string().nullish(), mergeable: z.string().nullish(),
  reviews: z.array(z.unknown()).default([]), comments: z.array(z.unknown()).default([]),
});
const reviewItem = z.object({ id: z.string().optional(), author: login, body: z.string().nullish(), state: z.string().optional(), submittedAt: z.string().nullish() });
const commentItem = z.object({ id: z.string().optional(), author: login, body: z.string(), createdAt: z.string().nullish(), url: z.string().optional() });
const inlineItem = z.object({ id: z.number().int(), user: login, path: z.string(), line: z.number().int().nullish(), original_line: z.number().int().nullish(),
  body: z.string(), created_at: z.string().optional(), html_url: z.string().optional() });
const checkItem = z.object({ name: z.string(), state: z.string(), bucket: z.enum(["pass", "fail", "pending", "skipping", "cancel"]),
  workflow: z.string().nullish(), link: z.string().nullish(), description: z.string().nullish(), startedAt: z.string().nullish(), completedAt: z.string().nullish() });

const MAX_COMMENTS = 60;
const MAX_CHECKS = 100;
const BODY_LIMIT = 4_000;

export const viewFields = "number,title,state,isDraft,url,headRefName,baseRefName,headRefOid,reviewDecision,mergeable,reviews,comments";
export const checkFields = "name,state,bucket,workflow,link,description,startedAt,completedAt";

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

function items<T>(schema: z.ZodType<T>, value: unknown, limit: number): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => { const parsed = schema.safeParse(item); return parsed.success ? [parsed.data] : []; }).slice(0, limit);
}

/** `gh pr checks` ends with exit code 1 when a check failed and 8 while checks are pending; its JSON is complete either way. */
export function parseChecks(stdout: string): PrCheck[] {
  return items(checkItem, parseJson(stdout), MAX_CHECKS).map((row) => ({
    name: cleanExternalText(row.name, 200), bucket: row.bucket, state: cleanExternalText(row.state, 40),
    ...(row.workflow ? { workflow: cleanExternalText(row.workflow, 200) } : {}),
    ...(row.link ? { link: cleanExternalText(row.link, 500) } : {}),
    ...(row.description ? { description: cleanExternalText(row.description, 400) } : {}),
    ...(row.startedAt ? { startedAt: row.startedAt } : {}),
    ...(row.completedAt ? { completedAt: row.completedAt } : {}),
  }));
}

export function parseView(stdout: string, inline: string | null): Omit<PrDetails, "checks"> | null {
  const parsed = viewSchema.safeParse(parseJson(stdout));
  if (!parsed.success) return null;
  const view = parsed.data;
  const author = (value: { login: string } | null | undefined) => cleanExternalText(value?.login ?? "ghost", 80);
  const comments: PrComment[] = [
    ...items(reviewItem, view.reviews, 200).filter((row) => row.body?.trim()).map((row, index): PrComment => ({
      id: row.id ?? "review-" + index, kind: "review", author: author(row.author), body: cleanExternalText(row.body ?? "", BODY_LIMIT),
      ...(row.state ? { state: row.state } : {}), ...(row.submittedAt ? { createdAt: row.submittedAt } : {}),
    })),
    ...items(commentItem, view.comments, 200).map((row, index): PrComment => ({
      id: row.id ?? "comment-" + index, kind: "comment", author: author(row.author), body: cleanExternalText(row.body, BODY_LIMIT),
      ...(row.createdAt ? { createdAt: row.createdAt } : {}), ...(row.url ? { url: row.url } : {}),
    })),
    ...(inline ? items(inlineItem, parseJson(inline), 200).map((row): PrComment => ({
      id: "inline-" + row.id, kind: "inline", author: author(row.user), body: cleanExternalText(row.body, BODY_LIMIT), path: cleanExternalText(row.path, 400),
      ...((row.line ?? row.original_line) ? { line: (row.line ?? row.original_line)! } : {}),
      ...(row.created_at ? { createdAt: row.created_at } : {}), ...(row.html_url ? { url: row.html_url } : {}),
    })) : []),
  ].sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
  return {
    number: view.number, title: cleanExternalText(view.title, 300), state: view.state, isDraft: view.isDraft === true, url: view.url,
    headRef: cleanExternalText(view.headRefName, 200), baseRef: cleanExternalText(view.baseRefName, 200), headSha: view.headRefOid,
    ...(view.reviewDecision ? { reviewDecision: view.reviewDecision } : {}), ...(view.mergeable ? { mergeable: view.mergeable } : {}),
    comments: comments.slice(-MAX_COMMENTS), omittedComments: Math.max(0, comments.length - MAX_COMMENTS),
  };
}

export type PrReadResult = { status: "ok"; details: PrDetails } | { status: "error"; reason: "gh-missing" | "gh-signed-out" | "gh-error" };

/** The pull request, its checks and its comments, read with `gh`. Nothing is written. */
export async function readPullRequestWithGh(run: GhRunner, link: PullLink): Promise<PrReadResult> {
  const ref = githubPullUrl(link.url);
  if (!ref) return { status: "error", reason: "gh-error" };
  const [view, checks, inline] = await Promise.all([
    run(["pr", "view", ref.url, "--json", viewFields]),
    run(["pr", "checks", ref.url, "--json", checkFields]),
    run(["api", "repos/" + ref.repo + "/pulls/" + ref.number + "/comments?per_page=100"]),
  ]);
  if (view.code === null) return { status: "error", reason: "gh-missing" };
  if (view.code !== 0) return { status: "error", reason: /auth|login|credential|HTTP 401/i.test(view.stderr) ? "gh-signed-out" : "gh-error" };
  const details = parseView(view.stdout, inline.code === 0 ? inline.stdout : null);
  if (!details) return { status: "error", reason: "gh-error" };
  // A pull request without checks makes `gh pr checks` exit 1 with no JSON: that is an empty list, not a failure.
  return { status: "ok", details: { ...details, checks: checks.code === null ? [] : parseChecks(checks.stdout) } };
}

/** The run and job a check's link points at, only when the link is a GitHub Actions page of the same repository. */
export function checkRunReference(link: string, repo: string): { run: string; job?: string } | null {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})\/actions\/runs\/([1-9][0-9]{0,18})(?:\/job\/([1-9][0-9]{0,18}))?\/?$/.exec(link);
  if (!match || (match[1] + "/" + match[2]).toLowerCase() !== repo.toLowerCase()) return null;
  return { run: match[3]!, ...(match[4] ? { job: match[4] } : {}) };
}

const LOG_LIMIT = 8_000;

/** The end of the failed steps' log, where the error is. External text: shown and attached as data, never as an instruction. */
export async function readFailedCheckLog(run: GhRunner, link: PullLink, check: string): Promise<{ status: "ok"; text: string; truncated: boolean } | { status: "error"; code: "no-failed-check" | "log-unavailable" | "gh-missing" }> {
  const ref = githubPullUrl(link.url);
  if (!ref) return { status: "error", code: "log-unavailable" };
  const checks = await run(["pr", "checks", ref.url, "--json", checkFields]);
  if (checks.code === null) return { status: "error", code: "gh-missing" };
  const failed = parseChecks(checks.stdout).find((row) => row.name === check && row.bucket === "fail");
  if (!failed) return { status: "error", code: "no-failed-check" };
  const target = failed.link ? checkRunReference(failed.link, ref.repo) : null;
  if (!target) return { status: "error", code: "log-unavailable" };
  const args = target.job ? ["run", "view", "--job", target.job, "--log-failed", "--repo", ref.repo]
    : ["run", "view", target.run, "--log-failed", "--repo", ref.repo];
  const log = await run(args, { timeoutMs: 60_000 });
  if (log.code !== 0 || !log.stdout.trim()) return { status: "error", code: "log-unavailable" };
  const text = cleanExternalText(log.stdout, Number.MAX_SAFE_INTEGER).trimEnd();
  return text.length > LOG_LIMIT ? { status: "ok", text: text.slice(text.length - LOG_LIMIT), truncated: true } : { status: "ok", text, truncated: false };
}

export const taskPullFields = "number,url,state,isDraft,labels,statusCheckRollup";
const taskPullView = z.object({
  number: z.number().int().positive(), state: z.string(), isDraft: z.boolean().optional(),
  labels: z.array(z.object({ name: z.string() })).nullish(), statusCheckRollup: z.array(z.unknown()).nullish(),
});
const rollupItem = z.object({ status: z.string().nullish(), conclusion: z.string().nullish(), state: z.string().nullish() });
const failedChecks = new Set(["FAILURE", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"]);

/**
 * One summary of a pull request's checks (gh's statusCheckRollup: check runs and commit statuses alike): any failure fails it, then any
 * check still running makes it pending, then a success passes it. Only skipped or cancelled checks, or none, give no summary.
 */
export function summarizeChecks(items: readonly unknown[]): TaskPull["ci"] {
  let pending = false;
  let passed = false;
  for (const raw of items) {
    const item = rollupItem.safeParse(raw);
    if (!item.success) continue;
    const result = (item.data.conclusion || item.data.state || "").toUpperCase();
    if (failedChecks.has(result)) return "failed";
    if ((item.data.status && item.data.status.toUpperCase() !== "COMPLETED") || !result || result === "PENDING" || result === "EXPECTED") pending = true;
    else if (result === "SUCCESS") passed = true;
  }
  return pending ? "pending" : passed ? "passed" : undefined;
}

/** A task's pull request as its sidebar badge shows it: state, checks and labels, read with this computer's gh sign-in. Nothing is written. */
export async function readTaskPullWithGh(run: GhRunner, url: string, now = Date.now()): Promise<TaskPull | "gh-missing" | "gh-error"> {
  const ref = githubPullUrl(url);
  if (!ref) return "gh-error";
  const view = await run(["pr", "view", ref.url, "--json", taskPullFields], { timeoutMs: 20_000 });
  if (view.code === null) return "gh-missing";
  const parsed = view.code === 0 ? taskPullView.safeParse(parseJson(view.stdout)) : null;
  if (!parsed?.success || parsed.data.number !== ref.number) return "gh-error";
  const github = parsed.data.state.toUpperCase();
  const state = github === "MERGED" ? "merged" : github === "CLOSED" ? "closed" : parsed.data.isDraft ? "draft" : "open";
  // Checks of a merged or closed pull request no longer decide anything, so the badge shows none.
  const ci = state === "draft" || state === "open" ? summarizeChecks(parsed.data.statusCheckRollup ?? []) : undefined;
  const labels = [...new Set((parsed.data.labels ?? []).map(({ name }) => cleanExternalText(name, 100).trim()).filter(Boolean))].slice(0, 20);
  return { url: ref.url, number: ref.number, state, ...(ci ? { ci } : {}), ...(labels.length ? { labels } : {}), checkedAt: now };
}

/** The repository a GitHub remote address names (https or ssh), or null for any other host. */
export function githubRepoOfRemote(url: string): string | null {
  const match = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})$/.exec(url.trim().replace(/\/$/, ""));
  if (!match) return null;
  const name = match[2]!.replace(/\.git$/, "");
  return name && name !== "." && name !== ".." ? match[1] + "/" + name : null;
}

export type CreatePullRequestResult = PullRequestOutcome;

/**
 * Opens the pull request that was approved. Called once. When the outcome is not known (timeout, unreadable output) the pull requests of
 * the branch are listed before anything is reported, and the call is never repeated.
 */
export async function createPullRequest(run: GhRunner, repo: string, head: string, draft: PullRequestDraft, cwd: string): Promise<CreatePullRequestResult> {
  const created = await run(["pr", "create", "--repo", repo, "--head", head, "--base", draft.base, "--title", draft.title, "--body", draft.body,
    ...(draft.draft ? ["--draft"] : []), ...(draft.labels ?? []).flatMap(label => ["--label", label])], { cwd, timeoutMs: 60_000 });
  const url = created.stdout.split("\n").map((line) => line.trim()).findLast((line) => githubPullUrl(line)?.repo.toLowerCase() === repo.toLowerCase());
  if (created.code === 0 && url) {
    const link = githubPullUrl(url)!.url;
    // Read the pull request back, so the agent and the person see the draft state and labels GitHub actually has (automation may
    // change either right after creation). A failed read leaves them out: the result then says they were not confirmed.
    const viewed = await run(["pr", "view", link, "--repo", repo, "--json", "isDraft,labels"], { cwd, timeoutMs: 30_000 });
    const read = z.object({ isDraft: z.boolean(), labels: z.array(z.object({ name: z.string() })) }).safeParse(parseJson(viewed.stdout));
    if (viewed.code !== 0 || !read.success) return { state: "created", url: link };
    const labels = read.data.labels.map((label) => cleanExternalText(label.name, 100));
    const missingLabels = draft.labels?.filter((label) => !labels.includes(label));
    return { state: "created", url: link, draft: read.data.isDraft, labels, ...(missingLabels?.length && { missingLabels }) };
  }
  const listed = await run(["pr", "list", "--repo", repo, "--head", head, "--base", draft.base, "--state", "open", "--json", "url,isCrossRepository,isDraft,labels", "--limit", "100"], { cwd, timeoutMs: 30_000 });
  const rows = z.array(z.object({ url: z.string(), isCrossRepository: z.boolean(), isDraft: z.boolean().optional(),
    labels: z.array(z.object({ name: z.string() })) })).safeParse(parseJson(listed.stdout));
  if (listed.code !== 0 || !rows.success) return { state: "unknown" };
  for (const row of rows.data) {
    const url = githubPullUrl(row.url);
    if (row.isCrossRepository || url?.repo.toLowerCase() !== repo.toLowerCase()) continue;
    const missingLabels = draft.labels?.filter(label => !row.labels.some(item => item.name === label));
    return { state: "exists", url: url.url, ...(missingLabels?.length && { missingLabels }), ...(row.isDraft !== undefined && { draft: row.isDraft }),
      labels: row.labels.map((label) => cleanExternalText(label.name, 100)) };
  }
  return created.code === null || created.code === 0 || rows.data.length >= 100 ? { state: "unknown" } : { state: "failed" };
}

/** The open pull request whose head is this repository's branch: its address, null when there is none, undefined when GitHub could not say. */
export async function openPullRequestFor(run: GhRunner, repo: string, head: string, cwd: string): Promise<string | null | undefined> {
  const listed = await run(["pr", "list", "--repo", repo, "--head", head, "--state", "open", "--json", "url,isCrossRepository,headRefName", "--limit", "100"],
    { cwd, timeoutMs: 30_000 });
  const rows = z.array(z.object({ url: z.string(), isCrossRepository: z.boolean(), headRefName: z.string() })).safeParse(parseJson(listed.stdout));
  if (listed.code !== 0 || !rows.success) return undefined;
  for (const row of rows.data) {
    const url = githubPullUrl(row.url);
    if (!row.isCrossRepository && row.headRefName === head && url?.repo.toLowerCase() === repo.toLowerCase()) return url.url;
  }
  return rows.data.length >= 100 ? undefined : null;
}

export const ghFixtureFile = (profile: string) => join(profile, "gh-fixture.json");
