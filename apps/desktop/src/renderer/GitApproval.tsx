import type { Language } from "../../../../lib/language";
import { desktopGitCopy } from "../../../../locales/desktopGit";
import type { GitApprovalView } from "../git-actions-contract";
import "./git-panel.css";

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));

/** What the approval window shows for a commit or a push: built by the main process from the repository, shown as plain text. */
export function GitApprovalSection({ git, language }: { git: GitApprovalView; language: Language }) {
  const copy = desktopGitCopy[language];
  const { commit, publish, branch } = git;
  const heading = git.kind === "publish" ? copy.approvalPublishHeading : git.kind === "branch" ? copy.approvalBranchHeading : copy.approvalCommitHeading;
  return <section className="git-approval" aria-label={heading} data-testid="git-approval">
    <h2>{heading}</h2>
    <p role="note"><strong>{git.origin === "agent" ? copy.approvalByAgent : copy.approvalByYou}</strong></p>
    <dl><dt>{copy.approvalRepository}</dt><dd><code>{git.repository}</code></dd></dl>
    {commit && <>
      <h3>{copy.approvalMessage}</h3><pre>{commit.message}</pre>
      <h3>{copy.approvalFiles} ({commit.files.length})</h3>
      <ul>{commit.files.map((file) => <li key={file.path}><code>{file.status}</code> <code>{file.path}</code></li>)}</ul>
    </>}
    {publish && <>
      <dl>
        <dt>{copy.approvalRemote}</dt><dd><code>{publish.remote.name}</code> · <code>{publish.remote.url}</code></dd>
        <dt>{copy.approvalLocalBranch}</dt><dd><code>{publish.localBranch}</code></dd>
        <dt>{copy.approvalRemoteBranch}</dt><dd><code>{publish.remoteBranch}</code></dd>
        <dt>{copy.approvalHead}</dt><dd><code>{publish.head}</code></dd>
      </dl>
      <h3>{fill(copy.approvalCommits, { count: publish.commits.length + publish.moreCommits })}</h3>
      <ul>{publish.commits.map((commitRow) => <li key={commitRow.sha}><code>{commitRow.sha.slice(0, 10)}</code> {commitRow.subject} <small>({commitRow.author})</small></li>)}</ul>
      {publish.moreCommits > 0 && <small>{fill(copy.approvalMoreCommits, { count: publish.moreCommits })}</small>}
      {publish.uncommitted > 0 && <p role="note">{fill(copy.approvalUncommitted, { count: publish.uncommitted })}</p>}
      {publish.pullRequest && <>
        <h3>{copy.approvalPrHeading}</h3>
        {/* A trial merge with the base: a stale or conflicting branch is named before the person approves. Which base it used (just
            fetched or the last fetched one) and whether the trial ran at all come first, so no line overstates what was checked. */}
        {publish.pullRequest.baseStale && <p role="note">{fill(copy.approvalPrBaseStale, { base: publish.pullRequest.base })}</p>}
        {publish.pullRequest.conflictsUnchecked && <p role="note">{fill(copy.approvalPrConflictsUnchecked, { base: publish.pullRequest.base })}</p>}
        {!!publish.pullRequest.conflictCount && <div role="alert" className="git-approval-conflicts" data-testid="git-approval-conflicts">
          <p>{fill(copy.approvalPrConflicts, { count: publish.pullRequest.conflictCount, base: publish.pullRequest.base })}</p>
          <ul>{publish.pullRequest.conflicts?.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
        </div>}
        {!!publish.pullRequest.behindBase && <p role="note">{fill(copy.approvalPrBehind, { count: publish.pullRequest.behindBase, base: publish.pullRequest.base })}</p>}
        <dl>
          <dt>{copy.approvalPrRepository}</dt><dd><code>{publish.pullRequest.repo}</code></dd>
          <dt>{copy.approvalPrBase}</dt><dd><code>{publish.pullRequest.base}</code> ← <code>{publish.pullRequest.head}</code></dd>
          {publish.pullRequest.commitsAgainstBase !== undefined && <><dt>{copy.approvalPrCommits}</dt><dd>{publish.pullRequest.commitsAgainstBase}</dd></>}
          <dt>{copy.approvalPrTitle}</dt><dd>{publish.pullRequest.title}</dd>
          <dt>{copy.approvalPrDraft}</dt><dd>{publish.pullRequest.draft ? copy.yes : copy.no}</dd>
          {publish.pullRequest.labels?.length && <><dt>{copy.prLabels}</dt><dd>{publish.pullRequest.labels.join(", ")}</dd></>}
          <dt>{copy.approvalPrBody}</dt><dd><pre>{publish.pullRequest.body || "—"}</pre></dd>
        </dl>
      </>}
    </>}
    {branch && <>
      <dl>
        <dt>{copy.approvalLocalBranch}</dt><dd><code>{branch.name}</code></dd>
        <dt>{copy.approvalBranchBase}</dt><dd><code>{branch.base}</code></dd>
        <dt>{copy.approvalBranchBaseHead}</dt><dd><code>{branch.baseHead}</code></dd>
        {branch.from && <><dt>{copy.approvalBranchFrom}</dt><dd><code>{branch.from}</code></dd></>}
      </dl>
      <h3>{fill(copy.approvalBranchCommits, { count: branch.commits.length })}</h3>
      <ul>{branch.commits.map((row) => <li key={row.sha}><code>{row.sha.slice(0, 10)}</code> {row.subject} <small>({row.author})</small></li>)}</ul>
    </>}
    <p role="note">{branch ? copy.approvalBranchNote : copy.approvalNote}</p>
  </section>;
}
