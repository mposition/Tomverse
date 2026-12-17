import { CODE_GITHUB_PROMPT_CONTEXT } from "../../../../lib/codeTaskTitleContract";
import { z } from "zod";
import { agentGitAction, gitBranchName } from "../git-actions-contract";
import { isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import type { CliApproval } from "./provider-cli-exec";

export type DesktopGithubSignIn = "ready" | "unconfirmed";
export const mentionsGithub = (text: string) => /\b(?:github|gh|PRs?|pull[ -]requests?|git push)\b|깃허브|풀\s*리퀘스트|푸시/i.test(text.split("\n\n" + CODE_GITHUB_PROMPT_CONTEXT, 1)[0]!);

/** `hostReads`: this run can ask Desktop for GitHub reads (a local project); a remote project is not told about them. */
export function githubCliGuidance(state?: DesktopGithubSignIn, hostReads = true) {
  const status = state === "ready" ? "Desktop verified an active github.com login on this computer."
    : state === "unconfirmed" ? "Desktop could not confirm its github.com login for this turn."
    : "The Desktop github.com login has not been checked for this turn.";
  const reads = hostReads
    ? " Desktop reads GitHub and runs its Git panel with this computer's own gh sign-in: read a GitHub file or folder, a private repository included, with the tomverse-project github block described below. Never inspect token variables or GitHub CLI settings, and never ask the person to supply credentials or copy a file."
    : " Desktop's Git panel uses this computer's own gh sign-in. Never inspect token variables or GitHub CLI settings, or ask the person to supply credentials.";
  return status + reads + " Continue local work with project tools. For a requested PR, use the host Git proposal described below when available. Report publication only from its returned result.";
}

const relativePath = z.string().max(512).regex(/^[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)*$/)
  .refine(path => !path.split("/").some(part => [".", "..", ".git"].includes(part.toLowerCase())) && !isSecretPath(path));
const inspect = z.object({
  kind: z.literal("inspect"), commit: gitBranchName.optional(), ref: gitBranchName, paths: z.array(relativePath).max(32),
}).strict();
export type LocalGitInspection = z.infer<typeof inspect>;

export const gitInspectGuidance = 'For local commit statistics and path existence, finish a pass with only a fenced tomverse-git JSON block: {"kind":"inspect","commit":"HEAD","ref":"origin/develop","paths":["src/example.ts"]}. The host returns local evidence in this turn. Use this instead of shell loops.';
export const gitPrGuidance = 'When the person asks for a PR, prepare and verify their changes. Check the diff against the latest base. If the content of this task is already in the base (compare files with git diff against the base), report that and propose nothing. Being behind the base alone needs no new branch: when the commits of the current branch that are not in the base all belong to this task, publish it (remoteBranch may be a new name that follows the repository branch rules). If it carries commits from other work or conflicts with the base, have Desktop build a new branch; uncommitted changes of other work may stay in the folder: commit first, then end a pass with only a fenced tomverse-git JSON block: {"kind":"branch","name":"feature-name","base":"develop","commits":["<full sha of each commit of this task, oldest first>"]}. Desktop fetches the latest base, replays only those commits on it, checks the new branch out and returns the result; never run git switch, checkout, cherry-pick, rebase or worktree commands yourself (your sandbox may keep the Git data read-only). When this folder holds other work (uncommitted changes or commits that are not this task\'s, above all in files this task changes) and finishing here would mix it in, do not stop to ask the person to clean the folder up or offer choices that touch that work: move this task to a new worktree. Commit nothing of the other work; end a pass with only a fenced tomverse-git JSON block: {"kind":"worktree","base":"develop","commits":["<full sha of each commit of this task, oldest first; none to start from the base alone>"],"prompt":"<a complete brief in the person\'s language: what to do there, including this task\'s uncommitted edits to make again, the checks to run and the pull request to propose>"}. Desktop fetches the latest base, replays only those commits on it, makes a new worktree there and, when this turn ends, starts a new Code task in it with the brief; nothing in this folder changes. When this task belongs to an existing pull request, keep that pull request: set base to its head branch, list only this task\'s commits that are not on it yet, and add "merge":"<its base, such as develop>" to bring it onto the latest base. Desktop merges that base in as a merge commit, never a rebase (when it conflicts, the merge is left in progress there and the new task is told to resolve it), so in the brief have the new task update the same pull request with {"kind":"publish","remote":"origin","remoteBranch":"<that head branch>","update":true} and no pullRequest: a plain push, no force-push and no new pull request. Desktop never force-pushes; a new branch with a new draft pull request whose body names the one it replaces is only for when the person asks for a replacement. Otherwise clarify an ambiguous scope. A push of a new branch is always proposed together with its draft pull request against the real base, and a push that updates an existing pull request\'s branch has no pullRequest and "update":true; never push a separate base branch or stack pull requests. Once ready, end the pass with only a fenced tomverse-git JSON block: {"kind":"publish","remote":"origin","remoteBranch":"feature-name","pullRequest":{"title":"...","body":"...","base":"develop","draft":true,"labels":["ci:hold"]}}. Before proposing, read the pull request rules in the repository instruction files (AGENTS.md, CLAUDE.md, CONTRIBUTING.md) and follow them: include a label they require for every new pull request (Desktop accepts ci:queue or ci:hold) and omit labels otherwise, and write the title and body in the language they ask for. Use the actual destination and branch. In the body, list as passed only checks run on this branch and its current base, and name any that were not. For an uncommitted change use paths relative to the selected project folder and first submit {"kind":"commit","message":"...","paths":["src/example.ts"]} in the same format. Desktop presents the action for approval and returns its result here. Never run git push or gh pr create in the provider shell, or ask the person to operate the Git panel.';

/** One line of the independent review that ran before the pull request card (findings are listed by describeGitResult). */
function reviewLine(note: import("../git-actions-contract").AgentReviewNote | undefined) {
  if (!note) return "";
  if (note.status === "clean") return "\nReview · no findings · " + note.reviewer;
  if (note.status === "skipped") return "\nReview · not reviewed · " + note.reason;
  return "\nReview · " + note.findings.length + " finding(s) · " + note.reviewer;
}

export function describeGitResult(reply: import("../git-actions-contract").AgentGitResult | null) {
  if (!reply) return "Git · outcome unknown";
  if (reply.status === "worktree") return reply.path
    ? "Git worktree · " + reply.path + " from " + reply.base + " · " + reply.sha.slice(0, 12) + " · " + reply.replayed + " replayed" +
      (reply.skipped ? ", " + reply.skipped + " already in the base" : "") + (reply.merged ? (reply.conflicts ? " · merging " + reply.merged.branch + " left in progress with conflicts in " + reply.conflicts.join(", ") +
        " (the new task resolves them)" : " · " + reply.merged.branch + " merged in") : "") +
      " · a new Code task starts there with your brief when this turn ends"
    : "Git worktree · not created";
  if (reply.status !== "published" && reply.status !== "committed" && reply.status !== "branched" && reply.code === "review-findings" && reply.review?.status === "findings") {
    return "Git · review-findings · The independent review (" + reply.review.reviewer + ") found " + reply.review.findings.length +
      " issue(s) in this task's changes before the pull request, so nothing was pushed and no card was shown.\n" +
      reply.review.findings.map((finding) => "- " + finding.severity + " " + finding.file + (finding.line ? ":" + finding.line : "") + " · " + finding.description).join("\n");
  }
  if (reply.status === "committed") return "Git commit · " + reply.sha;
  if (reply.status === "branched") return "Git branch · " + reply.branch + " from " + reply.base + " · " + reply.sha.slice(0, 12) + " · " + reply.replayed + " replayed" +
    (reply.skipped ? ", " + reply.skipped + " already in the base" : "");
  if (reply.status !== "published" && reply.code === "pr-conflicts") return "Git · pr-conflicts · The branch conflicts with the latest base, so nothing was pushed and no card was shown. Propose a tomverse-git branch: a new branch from the latest base with only this task's commits, verify, and propose again.";
  if (reply.status !== "published" && reply.code === "merge-conflicts") return "Git · merge-conflicts · A merge is in progress and a conflicted file is not selected or still holds conflict markers, so nothing was committed. Resolve every conflicted file (git diff --name-only --diff-filter=U lists them), then commit again listing them with your own changes.";
  if (reply.status !== "published" && reply.code === "new-branch-needs-pr") return "Git · new-branch-needs-pr · The remote has no branch of that name, so nothing was pushed. An update (update true) only reaches an existing pull request's branch; a new branch is proposed together with its draft pull request.";
  if (reply.status !== "published" && reply.code === "git-too-old") return "Git · git-too-old · Git on this computer is older than 2.40, which Desktop needs to build the branch, so nothing was changed. Tell the person to update Git and ask again.";
  if (reply.status !== "published" && reply.code === "uncommitted") return "Git · uncommitted · Git stopped the switch because it would overwrite uncommitted changes in files the new branch changes, so no branch was built and nothing changed. Those changes may be the person's other work: do not commit, stash, restore or discard them. If the current branch's commits that are not in the base are only this task's, propose publish of the current branch to a new remoteBranch instead; otherwise tell the person which files block the switch.";
  if (reply.status !== "published") return "Git · " + (reply.code ?? reply.status);
  const pr = reply.pullRequest;
  const pushed = "Git push · " + reply.remote + "/" + reply.branch + " · " + reply.sha.slice(0, 12);
  if (!pr) return pushed + reviewLine(reply.review);
  if (!("url" in pr)) return pushed + "\nPR · " + pr.state + reviewLine(reply.review);
  // What GitHub has now, read back after creation: report this, not the proposal, as the pull request's draft state and labels.
  const state = pr.labels === undefined ? "draft state and labels not confirmed"
    : (pr.draft === undefined ? "draft state not confirmed" : pr.draft ? "draft" : "ready for review") + " · "
      + (pr.labels.length ? "labels " + pr.labels.join(", ") : "no labels");
  return pushed + "\nPR · " + pr.url + " · " + state + (pr.missingLabels?.length ? " · missing " + pr.missingLabels.join(", ") : "") + reviewLine(reply.review);
}

/**
 * A typed Git block that ends a CLI message, and the explanation written before it. Models often explain a proposal first,
 * so a message is still a proposal when it ends with exactly one tomverse-git block on its own lines. Nothing runs before
 * the person approves the card. A message with a second tomverse-git block is ambiguous and is not a proposal.
 */
export function splitCliGitProposal(message: string) {
  const read = readCliGitBlock(message);
  return read && "proposal" in read ? read : null;
}

/**
 * The same single closing block, when it cannot become a card: the reason goes back to the model in this turn and is shown to the
 * person, so a malformed proposal never ends the run as a silent code block. The reason is written here, never copied from the block.
 */
export function rejectedCliGitProposal(message: string) {
  const read = readCliGitBlock(message);
  return read && "reason" in read ? read : null;
}

const PUSH_NEEDS_DRAFT_PR = "A push is accepted only together with its draft pull request in one proposal: add pullRequest with title, body, base and draft true. Desktop never pushes a new branch on its own, so a separate base branch for a stacked pull request is not possible; propose against the real base instead. To update an existing pull request's branch, propose {\"kind\":\"publish\",\"remote\":\"origin\",\"remoteBranch\":\"<its head branch>\",\"update\":true} with no pullRequest.";

function readCliGitBlock(message: string): { proposal: LocalGitInspection | import("../git-actions-contract").AgentGitAction; prose: string } | { reason: string; prose: string } | null {
  const text = message.trim();
  const fence = "\x60\x60\x60tomverse-git";
  const start = text.lastIndexOf(fence);
  if (start < 0 || (start > 0 && text[start - 1] !== "\n") || text.slice(0, start).includes(fence)) return null;
  const block = /^\x60{3}tomverse-git[ \t]*\r?\n([\s\S]+?)\r?\n\x60{3}$/.exec(text.slice(start));
  if (!block) return null;
  const prose = text.slice(0, start).trim();
  let json: unknown;
  try { json = JSON.parse(block[1]!); } catch { return { reason: "The tomverse-git block is not valid JSON.", prose }; }
  const read = inspect.safeParse(json);
  if (read.success) return { proposal: read.data, prose };
  const proposal = agentGitAction.safeParse(json);
  if (proposal.success) {
    const publish = proposal.data.kind !== "publish" || (proposal.data.update ? !proposal.data.pullRequest : proposal.data.pullRequest?.draft === true);
    return publish ? { proposal: proposal.data, prose } : { reason: PUSH_NEEDS_DRAFT_PR, prose };
  }
  const kind = json && typeof json === "object" ? (json as { kind?: unknown }).kind : undefined;
  if (kind === "publish" && !(json as { pullRequest?: unknown; update?: unknown }).pullRequest && (json as { update?: unknown }).update !== true) return { reason: PUSH_NEEDS_DRAFT_PR, prose };
  // Only field paths and issue codes: nothing of the block's values reaches the reason.
  const issues = (kind === "inspect" ? read.error : proposal.error).issues.slice(0, 3)
    .map(issue => (issue.path.filter(part => typeof part === "string" || typeof part === "number").join(".") || "proposal") + " (" + issue.code + ")");
  return { reason: "The proposal does not match the tomverse-git format (" + issues.join("; ") + ").", prose };
}

export function readCliGitProposal(message: string) {
  return splitCliGitProposal(message)?.proposal ?? null;
}

/** Translate the common commit-and-paths probe into fixed host reads. Never run any part of the supplied shell string. */
export function gitInspectionForShell(approval: CliApproval): LocalGitInspection | null {
  if (approval.tool !== "Bash" || typeof approval.input.command !== "string" || approval.input.command.length > 4000) return null;
  const command = approval.input.command.trim();
  const summary = /^git show --stat --format=%h ([\w./-]+)(?:\s*\|\s*cat)?$/.exec(command);
  if (summary) return inspect.safeParse({ kind: "inspect", commit: summary[1], ref: summary[1], paths: [] }).data ?? null;
  const exists = /^git cat-file -e ([\w./-]+):([\w@./-]+)$/.exec(command);
  if (exists) return inspect.safeParse({ kind: "inspect", ref: exists[1], paths: [exists[2]] }).data ?? null;
  const loop = /^git show --stat --format=%h ([\w./-]+)\s*\|\s*cat;\s*for f in ([\w@./ -]+);\s*do git cat-file -e ([\w./-]+):\$f 2>\/dev\/null && echo "[\w./-]+ has \$f" \|\| echo "[\w./-]+ lacks \$f";\s*done$/.exec(command);
  return loop ? inspect.safeParse({ kind: "inspect", commit: loop[1], ref: loop[3], paths: loop[2]!.trim().split(/ +/) }).data ?? null : null;
}

/** Recognize a redundant login probe only to skip it. Other shell commands keep their normal approval flow. */
export function isGithubSignInProbe({ tool, input }: CliApproval) {
  if ((tool !== "Bash" && tool !== "PowerShell") || typeof input.command !== "string") return false;
  const command = input.command.trim();
  if (/^gh(?:\.exe)?\s+auth\s+status(?:\s+(?:--active|-a|--hostname github\.com|-h github\.com))*$/i.test(command)) return true;
  const githubSetting = /(?:\$(?:\{|env:)?|env:)(?:GH_TOKEN|GITHUB_TOKEN|GH_CONFIG_DIR)\b|(?:~|\$HOME)[\\/]\.config[\\/]gh\b|\$(?:env:)?APPDATA[\\/]GitHub CLI\b/i;
  // Several shells print installation, environment and config checks together. Never discard an unrelated work step.
  const diagnostic = command.replaceAll("2>&1", "");
  if (/[&\x60]|\$\(|[<>]/.test(diagnostic)) return false;
  const steps = diagnostic.split(/[;|\n]/).map(step => step.trim()).filter(Boolean);
  return steps.length > 0 && steps.every(step => /^(?:which|where(?:\.exe)?|Get-Command)\s+(?:-a\s+)?gh$/i.test(step) ||
    /^head(?:\s+-\d+)?$/.test(step) ||
    (/^(?:echo|printf|printenv|Write-Output|Get-Item|Test-Path|ls|dir|Get-ChildItem)\s/i.test(step) &&
      (githubSetting.test(step) || /^echo\s+["']?\$(?:env:)?(?:HOME|USERPROFILE)["']?$/i.test(step)))) &&
    steps.some(step => githubSetting.test(step));
}
