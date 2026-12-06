import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import type { Language } from "../../../../lib/language";
import { desktopTaskPullCopy } from "../../../../locales/desktopTaskPull";
import { githubPullUrl, type TaskPull } from "../github-pr-contract";
import { openLink } from "./WebViewer";

/** "Pull request #7 · Draft · Checks running · Labels: ci:hold · Open on GitHub": the badge's name and tooltip. */
export function taskPullLabel(language: Language, pull: TaskPull) {
  const copy = desktopTaskPullCopy[language];
  return [copy.pullRequest + " #" + pull.number, ...taskPullDetails(language, pull), copy.openOnGitHub].join(" · ");
}

/** State (draft, open, merged, closed), checks and labels, as gh last read them. */
export function taskPullDetails(language: Language, pull: TaskPull) {
  const copy = desktopTaskPullCopy[language];
  const ci = pull.ci === "passed" ? copy.ciPassed : pull.ci === "failed" ? copy.ciFailed : pull.ci === "pending" ? copy.ciPending : null;
  return [
    pull.state ? copy[pull.state] : copy.unchecked,
    ci,
    pull.labels?.length ? copy.labels.replace("{labels}", () => pull.labels!.join(", ")) : null,
  ].filter((part): part is string => !!part);
}

const icons = { draft: GitPullRequestDraft, open: GitPullRequest, merged: GitMerge, closed: GitPullRequestClosed };

/** The pull request a task opened, in the task status panel: number, state, checks and labels in view; a click opens it. */
export function TaskPullCard({ pull, language }: { pull: TaskPull; language: Language }) {
  const Icon = icons[pull.state ?? "open"];
  const ref = githubPullUrl(pull.url);
  return <button type="button" className="soft code-task-panel-pull" data-state={pull.state ?? "unchecked"} data-ci={pull.ci}
    aria-label={taskPullLabel(language, pull)} onClick={() => void openLink(pull.url).catch(() => undefined)}>
    <span><Icon size={14} aria-hidden="true" /><strong>{ref ? ref.repo + " · " : ""}#{pull.number}</strong></span>
    <small>{taskPullDetails(language, pull).join(" · ")}</small>
  </button>;
}

/**
 * The newest pull request a task opened, on its sidebar row: its icon tells the state, a dot the checks. A click opens it in Desktop's
 * link viewer (Desktop opens the system browser only from its fixed sign-in places: externalBrowserCalls.test.ts).
 */
export function TaskPullBadge({ pull, language }: { pull: TaskPull; language: Language }) {
  const Icon = icons[pull.state ?? "open"];
  const label = taskPullLabel(language, pull);
  return <button type="button" className="icon code-history-pr" data-state={pull.state ?? "unchecked"} data-ci={pull.ci}
    aria-label={label} title={label} onClick={() => void openLink(pull.url).catch(() => undefined)}>
    <Icon size={14} aria-hidden="true" />
  </button>;
}
