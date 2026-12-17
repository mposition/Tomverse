import { z } from "zod";
import { pullLink, type PullEvidence } from "./github-pr-contract";
import type { IndependentReviewCandidate, IndependentReviewReason } from "./independent-review-contract";

/** A branch name the Git panel may create or publish to. Git itself checks the name again in the main process. */
export const gitBranchName = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/).refine((name) =>
  !name.includes("..") && !name.includes("//") && !name.includes("/.") && !name.endsWith("/") && !name.endsWith(".") && !name.endsWith(".lock") &&
  !name.includes(".lock/"), "Invalid branch name");
export const gitRemoteName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
export const gitCommitMessage = z.string().trim().min(1).max(4_000).refine((text) => !text.includes("\0"), "Invalid message");
export const gitFilePath = z.string().min(1).max(1_024).refine((path) => !path.includes("\0"), "Invalid path");
/** A pull request the person asked to open after the push. It is shown on the approval card exactly as it will be sent. */
export const pullRequestDraft = z.object({
  title: z.string().trim().min(1).max(256).refine((text) => !/[\u0000-\u001f\u007f]/.test(text), "Invalid title"),
  body: z.string().max(8_000).refine((text) => !text.includes("\0"), "Invalid body"),
  base: gitBranchName,
  draft: z.boolean(),
  labels: z.array(z.enum(["ci:queue", "ci:hold"])).length(1).optional(),
}).strict();
export type PullRequestDraft = z.infer<typeof pullRequestDraft>;

export const gitPublishInput = z.object({
  remote: gitRemoteName.optional(),
  remoteBranch: gitBranchName.optional(),
  pullRequest: pullRequestDraft.optional(),
}).strict();
export type GitPublishInput = z.infer<typeof gitPublishInput>;

/**
 * A draft of a commit message or of a pull request's title and body, written by a model chosen from the Code catalogue. The renderer
 * names the model and what to describe (the files it selected, or the base branch); the main process reads the diff itself, asks the
 * person in a native dialog (it is a paid model request) and only then runs it.
 */
export const gitDraftKind = z.enum(["commit", "pull-request"]);

/**
 * Everything the renderer may ask of the Git panel and the pull request screen. There is no force push, no branch deletion and no
 * "approved" flag: a publish is approved on a card the main process opens, never by a value the renderer sends.
 */
export const gitCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status") }).strict(),
  z.object({ type: z.literal("gh") }).strict(),
  z.object({ type: z.literal("agent-actions"), enabled: z.boolean().optional() }).strict(),
  z.object({ type: z.literal("create-branch"), name: gitBranchName }).strict(),
  z.object({ type: z.literal("commit"), message: gitCommitMessage, paths: z.array(gitFilePath).min(1).max(500) }).strict(),
  z.object({ type: z.literal("publish"), ...gitPublishInput.shape }).strict(),
  z.object({ type: z.literal("draft"), kind: gitDraftKind, modelId: z.string().min(1).max(240),
    paths: z.array(gitFilePath).min(1).max(500).optional(), base: gitBranchName.optional() }).strict(),
  z.object({ type: z.literal("pr-view"), link: pullLink }).strict(),
  z.object({ type: z.literal("pr-check-log"), link: pullLink, check: z.string().min(1).max(256) }).strict(),
]);
export type GitCommand = z.infer<typeof gitCommand>;

/** A commit the repository already holds, named by its full or abbreviated object ID. */
export const gitCommitId = z.string().regex(/^[0-9a-f]{7,64}$/i);

/**
 * What the agent's own tools may ask. Commit and publish have the person's shapes. Branch is the agent's only: a new local branch
 * from the base as just fetched, with only the named commits replayed on it in order, then checked out. A CLI whose sandbox keeps
 * the repository's Git data read-only (Codex) cannot build that branch itself. Each one opens the same approval card.
 */
export const agentGitAction = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("commit"), message: gitCommitMessage, paths: z.array(gitFilePath).min(1).max(500) }).strict(),
  z.object({ kind: z.literal("branch"), name: gitBranchName, base: gitBranchName, remote: gitRemoteName.optional(),
    commits: z.array(gitCommitId).min(1).max(50) }).strict(),
  // update: a push without a pull request, of a branch the remote already has (an existing pull request's): a fast-forward, never a force.
  z.object({ kind: z.literal("publish"), ...gitPublishInput.shape, update: z.literal(true).optional() }).strict(),
  // The folder holds other work: Desktop makes a new worktree from the fetched base with only these commits replayed (none: the base
  // alone) and starts a new Code task there with this brief once the turn ends. Nothing in the folder changes. With `merge` (the base
  // of an existing pull request whose own branch is `base`), that branch is merged into the start, so the new task can update the
  // same pull request with a plain push. A merge that conflicts is left in progress in the new worktree for the new task to resolve.
  z.object({ kind: z.literal("worktree"), base: gitBranchName, merge: gitBranchName.optional(), remote: gitRemoteName.optional(),
    commits: z.array(gitCommitId).max(50), prompt: z.string().trim().min(1) }).strict(),
]);
export type AgentGitAction = z.infer<typeof agentGitAction>;

export type GitErrorCode =
  | "busy" | "no-project" | "no-git" | "unavailable" | "managed-worktree" | "invalid-name" | "branch-exists" | "nothing-to-commit"
  | "staged-elsewhere" | "unknown-path" | "identity" | "commit-failed" | "detached" | "no-commits" | "no-remote" | "remote-unsupported"
  | "default-branch" | "config-blocked" | "nothing-to-publish" | "gh-missing" | "gh-signed-out" | "pr-needs-github" | "pr-same-branch" | "pr-conflicts"
  | "denied" | "changed" | "push-rejected" | "push-failed" | "disabled" | "not-linked" | "no-failed-check" | "log-unavailable"
  | "draft-failed" | "draft-empty" | "model-unavailable" | "uncommitted" | "pick-conflicts" | "merge-conflicts" | "new-branch-needs-pr" | "already-in-base" | "unknown-commit" | "git-too-old"
  | "review-findings";

export type GitFileStatus = { path: string; index: string; worktree: string };
export type GitStatusResult =
  | { kind: "unavailable"; reason: "no-project" | "no-git" | "error" }
  | {
    kind: "ready"; root: string; branch: string | null; head: string | null; managed: boolean; canCreateBranch: boolean;
    remotes: Array<{ name: string; url: string }>; remote: string | null; defaultBranch: string | null;
    files: GitFileStatus[]; moreFiles: number; ahead: number | null; busy: boolean;
  };
export type GhStatusResult = { state: "ready" } | { state: "missing" } | { state: "signed-out" };
export type GitFailure = { status: "error"; code: GitErrorCode };
/** draft and labels: the pull request as GitHub has it right after the action, read back; absent when that read failed. */
export type PullRequestOutcome = { state: "created" | "exists"; url: string; missingLabels?: string[]; draft?: boolean; labels?: string[] }
  | { state: "failed" } | { state: "unknown" };
export type GitPublishResult = {
  status: "ok"; remote: string; branch: string; sha: string; pullRequest?: PullRequestOutcome;
};

export type PrCheck = {
  name: string; bucket: "pass" | "fail" | "pending" | "skipping" | "cancel"; state: string;
  workflow?: string; link?: string; description?: string; startedAt?: string; completedAt?: string;
};
export type PrComment = {
  id: string; kind: "review" | "inline" | "comment"; author: string; body: string;
  path?: string; line?: number; state?: string; createdAt?: string; url?: string;
};
export type PrDetails = {
  number: number; title: string; state: string; isDraft: boolean; url: string; headRef: string; baseRef: string; headSha: string;
  reviewDecision?: string; mergeable?: string; checks: PrCheck[]; comments: PrComment[]; omittedComments: number;
};
/** The text a model wrote for the commit message or the pull request boxes. It is only a draft: the person edits it before it is used. */
export type GitDraftResult =
  | { status: "ok"; kind: "commit"; message: string; model: string; requests?: number }
  | { status: "ok"; kind: "pull-request"; title: string; body: string; model: string; requests?: number }
  | { status: "cancelled" }
  | GitFailure;
export type PrViewResult =
  | { status: "ok"; source: "gh"; details: PrDetails }
  | { status: "limited"; reason: "gh-missing" | "gh-signed-out" | "gh-error"; evidence: PullEvidence | null }
  | GitFailure;
export type PrCheckLogResult = { status: "ok"; text: string; truncated: boolean } | GitFailure;

export type GitResultMap = {
  status: GitStatusResult;
  gh: GhStatusResult;
  "agent-actions": { enabled: boolean };
  "create-branch": { status: "ok"; branch: string } | GitFailure;
  commit: { status: "ok"; sha: string } | GitFailure;
  publish: GitPublishResult | GitFailure;
  draft: GitDraftResult;
  "pr-view": PrViewResult;
  "pr-check-log": PrCheckLogResult;
};
/**
 * What the independent review said about the task's changes before a pull request was proposed. The review runs before the card, so
 * its findings can still be fixed. `findings`: the push was held back so the agent can fix them; `clean` and `skipped` let the card open.
 */
export type AgentReviewNote =
  | { status: "findings"; reviewer: string; summary?: string; next: string;
    findings: Array<{ severity: string; file: string; line: number | null; description: string; suggestion: string | null }> }
  | { status: "clean"; reviewer: string }
  | { status: "skipped"; reason: IndependentReviewReason };
/** The task's changes as the runtime read them when the agent proposed a pull request: the main process reviews them before it opens the card. */
/** again: the proposal after findings already held this run's push once; it is reviewed but not held, and needs a card unless clean. */
export type AgentReviewRequest = { taskId: string; root: string; candidate: IndependentReviewCandidate; again?: true };
/**
 * How an agent's publish may be approved after the review before it: cardOnly needs the person's card even under Allow all; head, when
 * set, is the reviewed commit, and Allow all approves only a push of exactly that commit.
 */
export type AgentGitGate = { cardOnly: boolean; head?: string };

export type AgentGitResult =
  | { status: "committed"; sha: string }
  | { status: "published"; remote: string; branch: string; sha: string; pullRequest?: PullRequestOutcome; review?: AgentReviewNote }
  | { status: "branched"; branch: string; base: string; sha: string; replayed: number; skipped: number }
  /** A new worktree starts at `sha` (the base at `baseHead` with the commits replayed); `path` once it exists, its task starts after this turn. */
  | { status: "worktree"; base: string; baseHead: string; sha: string; replayed: number; skipped: number; path?: string;
      /** The branch merged into the start and the commit it was at: the worktree's changes are read against it. */
      merged?: { branch: string; head: string };
      /** The merge of `merged` conflicts in these files: the worktree starts on the pull request's branch with that merge in progress. */
      conflicts?: string[] }
  | { status: "denied" | "disabled" | "error"; code?: GitErrorCode; review?: AgentReviewNote };

/** What the approval window shows. It is built by the main process from the repository, never from renderer text. */
export type GitApprovalView = {
  kind: "commit" | "publish" | "branch";
  origin: "user" | "agent";
  repository: string;
  commit?: { message: string; files: Array<{ path: string; status: string }> };
  /** A branch the agent asked Desktop to build: from `base` at `baseHead` (just fetched), with these commits replayed in order. */
  branch?: { name: string; base: string; baseHead: string; from: string | null; commits: Array<{ sha: string; subject: string; author: string }> };
  publish?: {
    remote: { name: string; url: string };
    localBranch: string; remoteBranch: string; head: string;
    commits: Array<{ sha: string; subject: string; author: string }>; moreCommits: number; uncommitted: number;
    pullRequest?: { repo: string; head: string; base: string; title: string; body: string; draft: boolean; labels?: string[]; commitsAgainstBase?: number;
      /** Against the base as just fetched: how far the branch is behind it, and the files a merge would conflict on (first 20). */
      behindBase?: number; conflicts?: string[]; conflictCount?: number;
      /** The base could not be fetched for this check: the figures are against the last fetched base. */
      baseStale?: true;
      /** The trial merge did not run (a merge driver is configured, or it failed): conflicts are unknown, not absent. */
      conflictsUnchecked?: true };
  };
};
