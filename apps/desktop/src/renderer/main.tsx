import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp, Bookmark, ChartNoAxesColumnIncreasing, CircleHelp, CircleUserRound, Ellipsis, ExternalLink, File, Folder, Globe, LoaderCircle, MessageCircle, Moon, PanelLeft, PanelRight, Plus, Puzzle,
  Search, ShieldCheck, SlidersHorizontal, Sparkles, Square, SquareTerminal, Sun, X,
} from "lucide-react";
import "@tomverse/ui-tokens/tokens.css";
import "./select.css";
import "@tomverse/ui-tokens/wordmark.css";
import logo from "../../../../public/tomverse-logo.png";
import { usagePercent } from "../../../../components/chat/UsagePercentGauge";
import { CHAT_MAX_MESSAGE_CHARACTERS } from "../../../../lib/chatRequestLimits";
import { ACCOUNT_SETTINGS_TABS, isAccountSettingsTab, type AccountSettingsTab } from "../../../../lib/accountSettingsEvents";
import { isLanguage, type Language } from "../../../../lib/language";
import { desktopChatCopy } from "../../../../locales/desktopChat";
import { desktopZaiKeyCopy } from "../../../../locales/desktopZaiKey";
import { desktopCliAccountCopy } from "../../../../locales/desktopCliAccount";
import { desktopCodeEngineCopy } from "../../../../locales/desktopCodeEngine";
import { desktopCodeExecutionCopy } from "../../../../locales/desktopCodeExecution";
import { desktopCodeContinuationCopy } from "../../../../locales/desktopCodeQuota";
import { desktopControlsCopy } from "../../../../locales/desktopControls";
import { desktopFilesCopy } from "../../../../locales/desktopFiles";
import { desktopNativeCopy } from "../../../../locales/desktopNative";
import { desktopProviderCliCopy } from "../../../../locales/desktopProviderCli";
import { desktopReviewCopy } from "../../../../locales/desktopReview";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import { desktopNextStepCopy } from "../../../../locales/desktopNextStep";
import { nextStep } from "./nextStep";
import { CLI_QUEUE_LIMIT, changeCliQueue, cliQueueStep, readCliQueue, writeCliQueue, type CliQueueItem } from "./cli-queue";
import { desktopSettingsCopy } from "../../../../locales/desktopSettings";
import { mobileCopy } from "../../../../locales/mobile";
import { desktopCodeBrowserCopy } from "../../../../locales/desktopCodeBrowser";
import { reviewHandoffCopy } from "../../../../locales/reviewHandoff";
import type { AccountPreferences, AccountTheme } from "../account-settings-contract";
import { isCodePreviewImagePath, MAX_CODE_PROMPT_CHARACTERS, MAX_CODE_REFERENCES, MAX_HANDOFF_EXCERPT_CHARACTERS, type ApprovalRequest, type CodeReference, type CodeStartIssue, type Decision, type DesktopApi, type Snapshot,
  type CodeWorktreeChoice, type Model, type StartInput, type Task } from "../contract";
import { canContinueLiveCliStatus, liveCliFile, liveCliNames, liveCliProviderForModel } from "../provider-cli-exec-contract";
import { antigravityFixtureExecution, claudeFixtureExecution, codexFixtureExecution, cliProviders, codeRouteFor, kimiFixtureExecution, providerClis, qwenFixtureExecution, vibeFixtureExecution, miniMaxFixtureExecution, grokFixtureExecution, type CliProvider } from "../code-execution";
import { DraftDictation, useSpokenCommand } from "./DraftDictation";
import { ChatDraftPlace } from "./ChatDraftLocation";
import { TaskGithubPulls } from "./TaskGithubPulls";
import { CodeHistoryRow } from "./CodeHistoryRow";
import { CodeSharedLinks } from "./CodeSharedLinks";
import { desktopCodeShareCopy } from "../../../../locales/desktopCodeShare";
import { GitPanel } from "./GitPanel";
import { desktopGitCopy } from "../../../../locales/desktopGit";
import { GitApprovalSection } from "./GitApproval";
import { PromptAttachmentChips } from "./PromptAttachments";
import { clearPromptAttachments, promptAttachmentsFor, withPromptAttachments } from "./prompt-attachments";
import { CodeBrowser, codeBrowserLabel } from "./CodeBrowser";
import { ApprovalBrowser } from "./ApprovalBrowser";
import { ApprovalComputer } from "./ApprovalComputer";
import { CodeComputer } from "./CodeComputer";
import { appendElementComments } from "../element-comment";
import { useAgentBrowserReveal } from "./useAgentBrowserReveal";
import { CodeTerminal } from "./CodeTerminal";
import { RemoteApprovalNote, RemoteProjectPicker, RemoteProjectStatus } from "./RemoteProject";
import { CodeDelegationPanel } from "./CodeDelegationPanel";
import { desktopTerminalCopy } from "../../../../locales/desktopTerminal";
import { AccountSettings, LocalMemoryPrivacy, LocalPreferences } from "./AccountSettings";
import { Login } from "./Login";
import { CodeExecutionSettings } from "./CodeExecutionSettings";
import { SlashMenu, useSlashMenu, type SlashItem } from "./CodeExtensions";
import { ApprovalOrigin, OrchestrationPanel } from "./OrchestrationPanel";
import { desktopCodeExtensionsCopy } from "../../../../locales/desktopCodeExtensions";
import { BackgroundPanel, CodeEngineBar, QueuePanel, SubagentPanel, TurnMenu, effortLabel, effortOptions, readCodeEnginePreference, writeCodeEnginePreference, type CodeEnginePreference } from "./CodeEngine";
import { AnswerBasis, AnswerMessage } from "./AnswerPanel";
import { CopyAnswer } from "./ChatTranscript";
import { codeTurnAnswers } from "./codeTurnAnswers";
import { ReviewPanel, canReview } from "./ReviewPanel";
import { REVIEW_OPEN_EVENT, parseReviewCommand } from "../review-contract";
import { EventEntry, EventLogExport, groupCodeEntries, ToolActivityGroup } from "./EventLog";
import { showCodeAnswerSource } from "../code-answer-groups";
import { CodeRecoveryCard } from "./CodeRecoveryCard";
import { isApiRecovery } from "../code-recovery";
import { BlockedPanel, CodeQuotaPanel } from "./BlockedPanel";
import { codeApiLabel } from "./code-api-label";
import { NativeUsagePanel, TransmissionPanel } from "./TransmissionPanel";
import { VerificationPanel } from "./VerificationPanel";
import { TaskPanelLink, TaskSidePanel, TASK_PANEL_ID } from "./TaskSidePanel";
import { readTaskPanelOpen, reviewLine, TASK_PANEL_DRAWER_QUERY, taskListLine, taskPanelMode, writeTaskPanelOpen, type TaskPanelSection } from "./task-panel";
import { desktopTaskPanelCopy } from "../../../../locales/desktopTaskPanel";
import { progressFor, RecordedReads, ReportedTaskList } from "./ReportedTaskList";
import { WorkspaceContextMenu, type CodeMessageTarget } from "./ContextMenu";
import { liveChapters, quoteAsContext, readCodeChapters, toggleCodeChapter, useCodeChapters } from "./code-messages";
import { requestBrowserOpen } from "./browser-open";
import { desktopContextMenuCopy } from "../../../../locales/desktopContextMenu";
import { desktopProgressCopy, desktopPlanAnalysisCopy } from "../../../../locales/desktopTaskList";
import { desktopPrivacyCopy } from "../../../../locales/desktopPrivacy";
import { ChatConversationActions, ChatHistory, ChatWorkspace, chatTitle, sidebarCopy, useChatHistory } from "./ChatWorkspace";
import { PermissionProfileSelect } from "./PermissionProfileSelect";
import { PermissionSettings } from "./PermissionSettings";
import { CodeProjectPicker, CodeProjectRunItem, CodeSidebarProject, CreateProjectMenu, savedCodeRows, WorktreeToggle } from "./CodeProjects";
import type { CodeProjectItem } from "../code-project-contract";
import { ComposerPermission, runningPermissionLabel } from "./ComposerPermission";
import { CodeModelPicker } from "./CodeModelPicker";
import { modelsForProviderCli, SMART_ADAPTIVE_MODEL_ID } from "../code-model-catalog";
import { CodePluginPicker } from "./CodePluginPicker";
import { CodeWorkspaceDetails } from "./CodeWorkspacePicker";
import { ConnectorWorkspace } from "./ConnectorWorkspace";
import { desktopLocalExtensionsCopy } from "../../../../locales/desktopLocalExtensions";
import { mcpConnectorCopy } from "../../../../lib/mcpConnectorCopy";
import { ReviewWorkspace, useReviewRun } from "./ReviewWorkspace";
import { ImageHistoryList, ImageWorkspace, useImageWorkspace } from "./ImageWorkspace";
import { useAttachmentDraft } from "./AttachmentDraft";
import { HandoffDraft, useHandoffSelection } from "./WorkspaceHandoff";
import { ProviderCliSettings } from "./ProviderCliSettings";
import { openDocs, useWebViewState, WebViewer } from "./WebViewer";
import { clearDesktopDrafts, readCodeDraft, writeDesktopDraft } from "./draft-store";
import { ActivityControl } from "./ActivityPanel";
import { LaneTaskView } from "./LaneTaskView";
import { kindLabel } from "./parallel-labels";
import { desktopParallelCopy } from "../../../../locales/desktopParallel";
import type { TaskWindowView } from "../parallel-contract";
import "./styles.css";

declare global {
  interface Window {
    desktop: Omit<DesktopApi, "approval" | "decide">;
    approvalHost: Pick<DesktopApi, "approval" | "decide">;
    taskHost: { read(): Promise<TaskWindowView>; stop(): Promise<boolean>; subscribe(listener: (view: TaskWindowView) => void): () => void };
  }
}

type Workspace = "chat" | "review" | "code" | "plugins";
type Surface = Workspace | "settings";
type SettingsView = AccountSettingsTab | "imports" | "execution" | "list" | "permissions" | "local-history" | CliProvider;
type Theme = AccountTheme;
type ShellCopy = (typeof desktopShellCopy)[Language];
type ShellNotice = "hostUnavailable" | "actionFailed" | "taskLocked" | "deleteUnconfirmed" | "deleteUnavailable" | "rejectedReferences" | CodeStartIssue;
type HandoffNotice = "excerptLimit" | "excerptFailed";
const languagePreference = "tomverse.language";
// The Z.ai route's name is translated; every other CLI keeps its product name.
const cliName = (cli: string, language: Language) => cli === liveCliNames.zai ? desktopZaiKeyCopy[language].heading : cli;
const nav = [
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "review", label: "Review", icon: Sparkles },
  { id: "code", label: "Code", icon: SquareTerminal },
  { id: "plugins", label: null, icon: Puzzle },
] as const;
const statusLabels = {
  starting: "starting", running: "running", approval: "approval", stopping: "stopping", completed: "completed",
  clarification: "waiting", blocked: "waiting", stopped: "stopped", unknown: "unconfirmed", failed: "failed",
} as const satisfies Record<Task["status"], keyof ShellCopy>;
function readLanguage(): Language {
  const saved = localStorage.getItem(languagePreference);
  return isLanguage(saved) ? saved : "en";
}

function applyLanguage(language: Language) {
  document.documentElement.lang = language;
  localStorage.setItem(languagePreference, language);
}
const compactHistoryQuery = "(max-width: 700px)";

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
  localStorage.setItem("tomverse.theme", theme);
}

function CodeReferenceItem({ reference, copy, source, id, children }: {
  reference: NonNullable<Task["references"]>[number]; copy: ShellCopy; source: "draft" | "task"; id: string | null; children?: ReactNode;
}) {
  const { path: filePath, kind } = reference;
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (kind !== "file" || !isCodePreviewImagePath(filePath)) return;
    let active = true;
    let url: string | undefined;
    const input = source === "task" ? { source, id, path: filePath } as const : id ? { source, id } as const : null;
    if (!input) return;
    void window.desktop.previewCodeReference(input).then((image) => {
      if (!image || !active) return;
      url = URL.createObjectURL(new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }));
      setPreview(url);
    }).catch(() => undefined);
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, id, filePath, kind]);

  const Icon = reference.kind === "folder" ? Folder : File;
  const path = filePath === "." ? copy.rootFolder : filePath;
  const viewer = useRef<HTMLDialogElement>(null);
  const [viewing, setViewing] = useState(false);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  useEffect(() => { if (viewing && !viewer.current?.open) viewer.current?.showModal(); }, [viewing]);
  // A pasted image is saved under a generated name; the picture says what it is, so that name is not shown under it.
  const temporary = !!preview && filePath.startsWith(".tomverse-attachments/");
  const label = copy.openImage.replace("{path}", () => filePath);
  const imageAction = (action: "copy" | "save") => {
    const input = source === "task" ? { source, id, path: filePath } as const : id ? { source, id } as const : null;
    if (!input) return;
    setImageNotice(null);
    void window.desktop.codeReferenceImage({ reference: input, action }).then((done) => {
      if (done) setImageNotice(action === "copy" ? copy.imageCopied : copy.imageSaved);
      else if (action === "copy") setImageNotice(copy.imageActionFailed);
    }, () => setImageNotice(copy.imageActionFailed));
  };
  return <li className={preview ? "has-preview" : undefined}>
    {preview ? <>
      <button type="button" className="code-reference-open" aria-label={label} title={filePath} data-testid="code-reference-open"
        onClick={() => { setImageNotice(null); setViewing(true); }}>
        <img className="code-reference-thumb" src={preview} alt="" draggable={false} onError={() => {
          URL.revokeObjectURL(preview);
          setPreview(undefined);
        }} />
      </button>
      {viewing && <dialog ref={viewer} className="code-image-viewer" aria-label={label} data-testid="code-image-viewer" onClose={() => setViewing(false)}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <img src={preview} alt={temporary ? "" : filePath} draggable={false} />
        <footer>
          {imageNotice && <p role="status">{imageNotice}</p>}
          <button className="soft" type="button" data-testid="code-image-copy" onClick={() => imageAction("copy")}>{copy.copyImage}</button>
          <button className="soft" type="button" data-testid="code-image-save" onClick={() => imageAction("save")}>{copy.saveImage}</button>
          <button className="primary" type="button" data-testid="code-image-close" onClick={() => viewer.current?.close()}>{copy.closeImage}</button>
        </footer>
      </dialog>}
    </>
      : <Icon size={14} aria-hidden="true" />}
    {!temporary && <span title={filePath}>{path}</span>}
    {children}
  </li>;
}

function CodePlanAnalysis({ analysis, language }: {
  analysis: NonNullable<NonNullable<Task["plan"]>["analysis"]>; language: Language;
}) {
  const [title, facts, assumptions, scope, verification, completion] = desktopPlanAnalysisCopy[language];
  const fields = [
    [facts, analysis.verifiedFacts.join(" · ")], [assumptions, analysis.assumptions.join(" · ")],
    [scope, analysis.scope], [verification, analysis.verification], [completion, analysis.completion],
  ];
  return <li className="entry entry--assistant">
    <section aria-label={title}>
      <div>{analysis.objective}</div>
      {fields.map(([label, value]) => value && <div key={label}><strong>{label}</strong>{" · "}{value}</div>)}
    </section>
  </li>;
}

function ProposedTasks({ tasks, copy, onOpen }: { tasks: readonly { title: string; prompt: string }[]; copy: ShellCopy; onOpen?: (prompt: string) => void }) {
  return <ul className="proposed-tasks" aria-label={copy.proposedTask}>
    {tasks.map((proposal, index) => <li key={index} data-testid="proposed-task">
      <div><small>{copy.proposedTask}</small><strong>{proposal.title}</strong><p>{proposal.prompt}</p></div>
      {onOpen && <button type="button" className="soft" data-testid="proposed-task-open" onClick={() => onOpen(proposal.prompt)}>{copy.openProposedTask}</button>}
    </li>)}
  </ul>;
}

function TaskConversation({ task, models, language, openSettings, engine, onRewound, insertReview, openProposedTask, showPanel }: { task: Task; models: Model[]; language: Language; openSettings: () => void; engine?: ReactNode; onRewound?: (text: string) => void; insertReview?: (text: string) => boolean; openProposedTask?: (prompt: string) => void; showPanel: (section: TaskPanelSection) => void }) {
  const copy = desktopShellCopy[language];
  const native = desktopNativeCopy[language];
  const taskCli = task.execution?.executionMode === "provider_cli" ? cliName(task.execution.cli, language) : undefined;
  // What happened to the last rewind or fork: kept here, because the message it was started from may be gone after a rewind.
  const [turnNotice, setTurnNotice] = useState<{ key: string; text: string } | null>(null);
  const turnKey = `${task.id}:${task.status}`;
  const continuation = task.continuation;
  const reverseContinuation = task.cliContinuation;
  const continuationCopy = desktopCodeContinuationCopy[language];
  const stage = continuation?.stage ?? reverseContinuation?.stage;
  const continued = stage === "started";
  const sourceCli = continuation && providerClis[continuation.source.provider ?? "openai"];
  const destinationCli = reverseContinuation && providerClis[reverseContinuation.provider];
  const nativeSegment = task.nativeRuns?.[0] && (reverseContinuation?.segmentId ?? task.nativeRuns[0].session.threadId);
  const providerUsage = nativeSegment && task.nativeRuns && <NativeUsagePanel runs={task.nativeRuns} taskId={task.id} segmentId={nativeSegment} language={language} />;
  const apiUsage = task.apiUsage && task.transmission.length > 0 &&
    <TransmissionPanel records={task.transmission} usage={task.apiUsage} taskId={task.id} language={language} />;
  const hasDiagnostics = task.changes.length > 0 || task.checks.length > 0 || task.transmission.length > 0;
  // The changed files are listed in the task status panel; the log export stays here for a run that went wrong.
  const exportLog = hasDiagnostics && !!task.id && ["blocked", "failed", "unknown"].includes(task.status);
  const progress = progressFor(task);
  const chapters = useCodeChapters(task);
  const chapterLabel = desktopContextMenuCopy(language).chapter;
  const nativeList = !!task.plan?.items.length;
  // The task list itself lives in the task status panel; the conversation keeps one line that points to it.
  const listLine = taskListLine(task, language);
  const listLink = listLine && <TaskPanelLink section="tasks" onShow={showPanel}>{listLine}</TaskPanelLink>;
  // Every plan marker points at the same, current plan: only the newest keeps the line.
  const lastPlanMarker = task.entries.findLastIndex(entry => entry.role === "plan");
  const hasPlanMarker = lastPlanMarker >= 0;
  const analysis = task.plan?.analysis;
  const analysisPosition = analysis ? Math.max(task.entries.findIndex(({ role }) => role === "plan"),
    task.entries.findLastIndex(({ role }) => role === "user") + 1) : -1;
  // One copy button per finished turn copies the whole answer, as Claude Code and Codex do; a prompt has its own.
  const turnAnswers = codeTurnAnswers(task.entries, progress.answers, task.status === "running");
  const copyMessage = desktopContextMenuCopy(language).copyMessage;
  return <>
    <ol className={task.entries.length > 40 ? "thread code-thread long-thread" : "thread code-thread"} aria-label={copy.taskConversation}>
      {groupCodeEntries(task.entries).map(({ entry, index, tools }, row, rows) => {
      const references = entry.role === "user" ? entry.references ?? (index === 0 ? task.references : undefined) : undefined;
      const current = index === progress.latestUser;
      const body = progress.answers.get(index);
      return <Fragment key={index}>
      {analysis && index === analysisPosition && <CodePlanAnalysis analysis={analysis} language={language} />}
      {(entry.role !== "plan" || (nativeList && index === lastPlanMarker)) && (body !== "" || (entry.role === "assistant" && !!entry.newTasks?.length)) && <li className={`entry entry--${entry.role}`}
        // A message the right-click menu acts on, and a chapter the task status panel can bring back into view.
        {...entry.role === "user" || entry.role === "assistant" ? { "data-code-message": index, tabIndex: -1 } : {}}>
        {chapters.some((chapter) => chapter.index === index) && <small className="code-chapter-mark" data-testid="code-chapter-mark"><Bookmark size={12} aria-hidden="true" />{chapterLabel}</small>}
        {entry.role === "plan" ? listLink
          : entry.role === "event"
          ? tools && tools.length > 1 ? <ToolActivityGroup tools={tools} language={language} live={task.status === "running" && row === rows.length - 1} /> : <EventEntry text={entry.notice ? native[entry.notice] : entry.text} />
          : entry.role === "assistant" ? <div className="code-answer">
            {entry.source && showCodeAnswerSource(task.entries, index, entry.source) && <small className="answer-source">{cliName(entry.source.cli, language)} · {entry.source.model ?? native.cliDefaultModel}</small>}
            {(body ?? entry.text) !== "" && <div data-handoff-content="code"><AnswerMessage text={body ?? entry.text} language={language} /></div>}
            {!!entry.newTasks?.length && <ProposedTasks tasks={entry.newTasks} copy={copy} onOpen={openProposedTask} />}</div> : <div>
            <div data-handoff-content="code">{entry.text}</div>
            {entry.turn !== undefined && onRewound && <TurnMenu task={task} turn={entry.turn} language={language} onRewound={onRewound} notify={(text) => setTurnNotice(text ? { key: turnKey, text } : null)} />}
            {!!references?.length && <ul className="saved-attachments" aria-label={copy.savedReferences}>
              {references.map((reference) => <CodeReferenceItem key={JSON.stringify([task.id, task.root, reference.path])}
                reference={reference} copy={copy} source="task" id={task.id} />)}
            </ul>}
          </div>}
      </li>}
      {entry.role === "user" && entry.text.trim() !== "" && <li className="code-message-actions code-message-actions--user">
        <CopyAnswer content={entry.text} language={language} label={copyMessage} /></li>}
      {turnAnswers.has(index) && <li className="code-message-actions">
        <CopyAnswer content={turnAnswers.get(index)!} language={language} /></li>}
      {entry.role === "user" && !current && (progress.reports.has(index) || progress.requests.has(index) && !nativeList) &&
        <li className="entry entry--plan"><ReportedTaskList rows={progress.reports.get(index)} requested={progress.requests.get(index)}
          active={false} language={language} /></li>}
      {current && nativeList && !hasPlanMarker && <li className="entry entry--plan">{listLink}</li>}
      {index === 0 && stage && <li className="entry code-continuation" role="status">
        <strong>{continued ? continuationCopy.continued : destinationCli
          ? continuationCopy[stage === "checking" ? "checkingCli" : "unavailableCli"].replace("{cli}", destinationCli)
          : continuationCopy[stage === "checking" ? "checking" : "unavailable"]}</strong>
        {continued && sourceCli && <p>{continuationCopy.reason.replace("{cli}", sourceCli)}</p>}
        {continued && destinationCli && <p>{continuationCopy.cliReason.replace("{cli}", destinationCli)}</p>}
      </li>}</Fragment>;
      })}
      {analysis && analysisPosition === task.entries.length && <CodePlanAnalysis analysis={analysis} language={language} />}
      {task.status === "running" && progress.streaming && <li className="entry entry--assistant">
        {task.liveCli && taskCli && task.execution?.executionMode === "provider_cli" && showCodeAnswerSource(task.entries, task.entries.length, { cli: task.execution.cli, model: task.liveCliModel ?? undefined }) && <small className="answer-source">{taskCli} · {task.liveCliModel ?? native.cliDefaultModel}</small>}
        <AnswerMessage text={progress.streaming} language={language} />
      </li>}
      {!nativeList && listLink && <li className="entry entry--plan">{listLink}</li>}
      {task.pendingFollowUp && <li className="entry entry--user">
        <div>{task.pendingFollowUp}</div>
        <small className="pending-follow-up" role="status">{copy.queuedFollowUp}</small>
      </li>}
    </ol>
    {progress.latestUser >= 0 && <RecordedReads reads={progress.reads} language={language} />}
    {turnNotice?.key === turnKey && <p className="turn-notice" role="status">{turnNotice.text}</p>}
    {task.status === "blocked" && task.quota && <CodeQuotaPanel quota={task.quota} language={language} openSettings={openSettings} />}
    {continued && <details className="code-continuation-details">
      <summary>{continuationCopy.details}</summary>
      {continuation && <>
        <p>Tomverse API · {task.model ?? continuation.model}</p>
        <p>{continuationCopy.approvedCap.replace("{credits}", continuation.maximumKeyCreditCap.toLocaleString(language))}</p>
      </>}
      {continuation && providerUsage}
      {apiUsage}
      {reverseContinuation && providerUsage}
    </details>}
    {(task.checks.length > 0 || task.transmission.length > 0 || exportLog || (!continued && providerUsage)) && <div className="evidence">
      <VerificationPanel key={`commands-${task.id}`} checks={task.checks} language={language} />
      {!continued && providerUsage}
      {!continued && apiUsage}
      {exportLog && <EventLogExport language={language} />}
    </div>}
    {task.id && task.independentReview && <p className="code-task-panel-line">
      <TaskPanelLink section="review" onShow={showPanel}>{reviewLine(task.independentReview, language)}</TaskPanelLink>
    </p>}
    {insertReview && canReview(task) && <ReviewPanel key={`review-${task.id}`} task={task} models={models} language={language} insert={insertReview} />}
    {engine}
    <footer className="task-status" aria-live="polite">
      <span className="task-status-label">
        {(task.status === "starting" || task.status === "running") &&
          <LoaderCircle className="code-running-spinner" size={15} aria-hidden="true" />}
        {task.status === "completed" && (nativeList ? task.plan!.items.some(row => !row.complete && !row.cancelled) : task.liveCli || task.readOnly)
          ? desktopProgressCopy[language][3] : copy[statusLabels[task.status]]}
      </span>
      {task.execution?.executionMode === "tomverse_api" && <span>{codeApiLabel(task, models, language)}</span>}
      {taskCli && <span>{desktopCodeExecutionCopy[language][task.liveCli ? "cliLive" : "cliFixture"].replace("{cli}",
        () => task.liveCliModel === undefined ? taskCli : `${taskCli} · ${task.liveCliModel ?? native.cliDefaultModel}`)}</span>}
      {task.savedLocally === false && <span>{copy.sessionOnly}</span>}
      {task.effort && task.effort !== "default" && <span>{copy.requestedEffort.replace("{effort}", effortLabel(language, task.effort))}</span>}
      {task.actual && <span>{copy.appliedEffort.replace("{effort}", effortLabel(language, task.actual))}</span>}
    </footer>
    <AnswerBasis task={task} language={language} />
    {!isApiRecovery(task) && <BlockedPanel key={task.id ?? "new"} task={task} language={language} />}
  </>;
}

function Desktop() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>("code");
  const [openBrowserScope, setOpenBrowserScope] = useState<string | null>(null);
  const [terminalPanel, setTerminalPanel] = useState(false);
  const [githubDialogOpen, setGithubDialogOpen] = useState(false);
  const webView = useWebViewState();
  const [settingsView, setSettingsView] = useState<SettingsView | null>(null);
  const surface: Surface = settingsView ? "settings" : workspace;
  // The browser panel is the person's, in Chat, Review and Code alike (no project needed); it belongs to the account and closes with it.
  const canShowBrowser = (surface === "code" || surface === "chat" || surface === "review") && snapshot?.codeBrowserAvailable === true;
  const browserScope = snapshot?.account.stage === "connected" ? snapshot.account.draftNamespace : "device";
  const browserMounted = snapshot?.codeBrowserAvailable === true && openBrowserScope === browserScope;
  const browserOpen = canShowBrowser && browserMounted;
  const browserAgentWorking = useAgentBrowserReveal(snapshot?.codeBrowserAvailable === true, () => setOpenBrowserScope(browserScope));
  const terminalTask = snapshot?.task?.id ?? null;
  const canShowTerminal = surface === "code" && snapshot?.codeTerminal?.available === true;
  const terminalOpen = canShowTerminal && terminalPanel;
  const accountSettingsTab = isAccountSettingsTab(settingsView) ? settingsView : null;
  const importsOpen = settingsView === "imports";
  const accountPanel = importsOpen ? "imports" : accountSettingsTab;
  const cliSettingsProvider = cliProviders.find((provider) => provider === settingsView);
  const cliSettingsOpen = settingsView === "list" || Boolean(cliSettingsProvider);
  const cliSettingsEnabled = snapshot?.codeExecutionPreference === "provider_cli";
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("tomverse.theme");
    return saved === "light" || saved === "system" ? saved : "dark";
  });
  const settingsAccount = snapshot?.account.stage === "connected" ? snapshot.account.draftNamespace : undefined;
  const [appliedAccountSettings, setAppliedAccountSettings] = useState<{ scope: string; preferences: AccountPreferences }>();
  const applyAccountPreferences = useCallback((preferences: AccountPreferences) => {
    if (!settingsAccount) return;
    setAppliedAccountSettings({ scope: settingsAccount, preferences });
    setTheme(preferences.theme);
    void window.desktop.setLanguage(preferences.language).catch(() => {});
  }, [settingsAccount]);
  useEffect(() => {
    if (!settingsAccount) return;
    let current = true;
    void window.desktop.accountSettings<"preferences">({ action: "preferences" }).then(
      preferences => { if (current) applyAccountPreferences(preferences); }, () => {},
    );
    return () => { current = false; };
  }, [settingsAccount, applyAccountPreferences]);
  const accountModels = appliedAccountSettings?.scope === settingsAccount
    ? appliedAccountSettings?.preferences.newConversationModelIds : undefined;
  const [legacyLanguage] = useState(readLanguage);
  const language = snapshot?.language ?? legacyLanguage;
  const copy = desktopShellCopy[language];
  const controls = desktopControlsCopy[language];
  const executionCopy = desktopCodeExecutionCopy[language];
  const cliCopy = desktopProviderCliCopy[language];
  const settingsCopy = desktopSettingsCopy(language);
  const common = mobileCopy[language];
  const privacyCopy = desktopPrivacyCopy(language);
  const codeSettings = [
    { id: "execution", name: executionCopy.heading },
    { id: "list", name: cliCopy.heading },
    { id: "permissions", name: settingsCopy.permissions },
    { id: "local-history", name: privacyCopy.localHistory },
  ] as const;
  const chatCopy = desktopChatCopy[language];
  const settingsTitle = importsOpen ? chatCopy.continueImported : accountSettingsTab ? settingsCopy[accountSettingsTab] : cliSettingsProvider ? cliCopy.connection
    : codeSettings.find(({ id }) => id === settingsView)?.name;
  const native = desktopNativeCopy[language];
  const filesCopy = desktopFilesCopy[language];
  const reviewCopy = desktopReviewCopy[language];
  const reviewHandoff = reviewHandoffCopy[language === "zh-Hant" ? "zhHant" : language];
  const names: Record<Surface, string> = {
    chat: "Chat", review: "Review", code: "Tomverse Code", plugins: copy.plugins, settings: common.settings,
  };
  const [historyOpen, setHistoryOpen] = useState(() => !matchMedia(compactHistoryQuery).matches);
  // The Plugins menu is rendered by ConnectorWorkspace (it owns the tab and selection state) into this slot of the second lane.
  const [pluginsLane, setPluginsLane] = useState<HTMLElement | null>(null);
  const [imagesOpen, setImagesOpen] = useState(false);
  const [reviewReference, setReviewReference] = useState("");
  const [defaultHistoryWidth, setDefaultHistoryWidth] = useState(300);
  const [chatHistoryWidth, setChatHistoryWidth] = useState(318);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [prompt, setPrompt] = useState("");
  const [dismissedNextStep, setDismissedNextStep] = useState<string | null>(null);
  const [codePlugin, setCodePlugin] = useState<{ id: string; namespace: string }>();
  const [workspaceSelection, setWorkspaceSelection] = useState<{ key: string; choice: CodeWorktreeChoice }>();
  const [saveNativeHistory, setSaveNativeHistory] = useState(false);
  const [codeReferences, setCodeReferences] = useState<CodeReference[]>([]);
  const [effort, setEffort] = useState<StartInput["effort"]>("default");
  const [engine, setEngine] = useState<CodeEnginePreference>(readCodeEnginePreference);
  function changeEngine(value: CodeEnginePreference) {
    setEngine(value);
    writeCodeEnginePreference(value);
  }
  const [modelId, setModelId] = useState("");
  const [notice, setNotice] = useState<ShellNotice | null>(null);
  const [delegationForm, setDelegationForm] = useState<"ssh" | null>(null);
  const [handoffNotice, setHandoffNotice] = useState<HandoffNotice | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [apiHandoffTask, setApiHandoffTask] = useState<string | null>(null);
  const [codeSubmission, setCodeSubmission] = useState<{ namespace: string | null; owner?: string; taskId?: string | null;
    text: string; sentText: string; references: CodeReference[]; userCount: number; queued: boolean; fromQueue?: true } | null>(null);
  const sendingCode = useRef(false);
  // Messages written while the person's own CLI runs a turn, by "<draft namespace>:<task id>"; they are saved with the drafts.
  const cliQueues = useRef(new Map<string, CliQueueItem[]>());
  const [, setCliQueueVersion] = useState(0);
  // A queue this window sends by itself: it got a message during a run here, or the person asked to send one now (released).
  const cliQueueArmed = useRef(new Set<string>());
  const cliQueueReleased = useRef(new Set<string>());
  // The queued turn just started: the next one waits until the task shows this turn's message and the run has ended.
  const cliQueueSent = useRef<{ key: string; userCount: number } | null>(null);
  const [startingCodeTitle, setStartingCodeTitle] = useState("");
  const [proposedTick, setProposedTick] = useState(0);
  const [historyDraft, setHistoryDraft] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const scroll = useRef<HTMLDivElement>(null);
  const scrollViewport = useRef<{ width: number; height: number } | null>(null);
  const nearBottom = useRef(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const composerForm = useRef<HTMLFormElement>(null);
  // A suggested task the person opened: "fill" waits for the new task's empty view, "send" for the render that holds its brief.
  const proposedStart = useRef<{ text: string; stage: "fill" | "send" } | null>(null);
  const speakCode = useSpokenCommand(prompt, () => composer.current?.form?.requestSubmit());
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  const historySearchToggle = useRef<HTMLButtonElement>(null);
  const connectionHeading = useRef<"desktop-account" | "desktop-code-key" | null>(null);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const settingsReturnFocus = useRef<HTMLElement | null>(null);
  const previousNamespace = useRef<string | null>(null);
  const draftProject = useRef<{ owner?: string; root: string | null; remote: boolean; persistent: boolean } | null>(null);
  const promptValue = useRef("");
  const previousAccount = useRef<string | undefined>(undefined);
  const previousCodeKey = useRef<string | undefined>(undefined);
  const accountDraft = snapshot?.account.stage === "connected" ? snapshot.account.draftNamespace : undefined;
  const codeDraft = accountDraft ?? (snapshot?.localFixture ? "local-fixture" : undefined);

  useEffect(() => {
    let alive = true;
    let gotEvent = false;
    function accept(state: Snapshot) {
      const nextAccount = state.account.stage === "connected" ? state.account.draftNamespace : undefined;
      if (previousAccount.current && previousAccount.current !== nextAccount &&
          (state.account.stage === "idle" || state.account.stage === "expired" || nextAccount)) {
        clearDesktopDrafts(previousAccount.current);
        previousAccount.current = undefined;
      }
      previousAccount.current = nextAccount ?? previousAccount.current;
      if (state.codeKey.stage === "connected" && previousCodeKey.current !== state.codeKey.prefix) {
        previousCodeKey.current = state.codeKey.prefix;
        setCodeReferences([]);
      }
      setSnapshot(state);
      if (state.account.stage !== "connected") {
        setReviewReference("");
        setHandoffNotice(null);
      }
    }
    const unsubscribe = window.desktop.subscribe((state) => {
      gotEvent = true;
      accept(state);
    });
    void window.desktop.state().then((state) => { if (alive && !gotEvent) accept(state); })
      .catch(() => { if (alive) setNotice("hostUnavailable"); });
    return () => { alive = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyTheme(theme);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  useLayoutEffect(() => applyLanguage(language), [language]);
  useLayoutEffect(() => {
    if (historyOpen && matchMedia(compactHistoryQuery).matches) historyHeading.current?.focus();
  }, [historyOpen]);
  useLayoutEffect(() => {
    if (!settingsView) {
      const target = settingsReturnFocus.current;
      if (target) (target.isConnected ? target : settingsTrigger.current)?.focus();
      settingsReturnFocus.current = null;
      return;
    }
    if (connectionHeading.current) {
      document.getElementById(connectionHeading.current)?.focus();
      connectionHeading.current = null;
    }
  }, [settingsView]);
  const savedLanguage = snapshot?.language;
  useEffect(() => {
    if (savedLanguage === null && legacyLanguage !== "en") {
      void window.desktop.setLanguage(legacyLanguage).catch(() => {});
    }
  }, [savedLanguage, legacyLanguage]);
  useEffect(() => {
    const compact = matchMedia(compactHistoryQuery);
    function resize(event: MediaQueryListEvent) {
      if (event.matches) {
        if (document.getElementById("desktop-history")?.contains(document.activeElement)) historyToggle.current?.focus();
        setHistoryOpen(false);
      }
    }
    compact.addEventListener("change", resize);
    return () => compact.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    const update = (event: Event) => setOnline(event.type === "online");
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useLayoutEffect(() => {
    if (composer.current) {
      composer.current.style.height = "auto";
      composer.current.style.height = `${Math.min(148, Math.max(42, composer.current.scrollHeight))}px`;
    }
  }, [prompt, surface]);
  useLayoutEffect(() => {
    if (scroll.current && nearBottom.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [snapshot?.task, surface, codeSubmission]);
  useLayoutEffect(() => {
    const pane = scroll.current;
    if (!pane) return;
    const keepReadingPosition = () => {
      scrollViewport.current = { width: pane.clientWidth, height: pane.clientHeight };
      if (nearBottom.current) pane.scrollTop = pane.scrollHeight;
    };
    keepReadingPosition();
    const resize = new ResizeObserver(keepReadingPosition);
    resize.observe(pane);
    return () => { resize.disconnect(); scrollViewport.current = null; };
  }, [surface]);

  function select(next: Workspace) {
    if (next === workspace) {
      if (next === "chat") chat.reload();
      if (next === "review") review.reload();
    }
    settingsReturnFocus.current = null;
    setWorkspace(next);
    setSettingsView(null);
    setImagesOpen(false);
    setNotice(null);
    setHandoffNotice(null);
  }

  function openSettings(view: SettingsView = "account") {
    if ((view === "list" || cliProviders.some((provider) => provider === view)) && !cliSettingsEnabled) return;
    if (!settingsView) {
      if (document.activeElement instanceof HTMLElement) settingsReturnFocus.current = document.activeElement;
    }
    setSettingsView(view);
    setNotice(null);
  }

  function closeSettings() {
    setSettingsView(null);
    setNotice(null);
  }
  const task = snapshot?.task;
  const busy = snapshot?.busy || requesting;
  const canSwitchCodeTask = !requesting && (!snapshot?.busy || !!snapshot.activeCodeRun || !!snapshot.canBackgroundCodeTask);
  const dispatchingCode = !!codeSubmission && codeSubmission.namespace === (snapshot?.draftNamespace ?? null) && codeSubmission.owner === codeDraft;
  // A held message goes out on its own: whatever the person is typing stays in the box.
  const hidingDraft = dispatchingCode && !codeSubmission.fromQueue;
  // A new CLI task that is still being prepared does not hold the user on it: the project's other tasks stay open to them.
  const canOpenCodeTask = canSwitchCodeTask || (dispatchingCode && !!snapshot?.codeTaskPreparing);
  const pendingCode = dispatchingCode && codeSubmission.taskId === task?.id &&
    !(task && (task.entries.filter(entry => entry.role === "user").length > codeSubmission.userCount ||
      (!codeSubmission.queued && task.pendingFollowUp === codeSubmission.sentText))) ? codeSubmission : null;
  const attachmentScope = (snapshot?.draftNamespace ?? "") + ":" + (task?.id ?? "new");
  // The task status panel: a column beside the conversation whose open state the person's choice keeps, or on a narrow window
  // (or beside the browser) a drawer that starts closed every time.
  const [taskPanelSaved, setTaskPanelSaved] = useState(() => readTaskPanelOpen(localStorage));
  // The drawer remembers the layout it was opened in: when the window widens, narrows or the browser opens, it starts closed again.
  const [taskDrawerFor, setTaskDrawerFor] = useState<string | null>(null);
  const [narrowTaskPanel, setNarrowTaskPanel] = useState(() => matchMedia(TASK_PANEL_DRAWER_QUERY).matches);
  const taskPanelToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = matchMedia(TASK_PANEL_DRAWER_QUERY);
    const change = (event: MediaQueryListEvent) => setNarrowTaskPanel(event.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const panelMode = taskPanelMode(narrowTaskPanel, browserOpen);
  const drawerLayout = narrowTaskPanel + ":" + browserOpen;
  const taskDrawerOpen = taskDrawerFor === drawerLayout;
  const canShowTaskPanel = surface === "code" && !!task && !task.unreadable;
  const taskPanelOpen = canShowTaskPanel && (panelMode === "drawer" ? taskDrawerOpen : taskPanelSaved);
  const taskDrawerShowing = taskPanelOpen && panelMode === "drawer";
  const setTaskPanel = useCallback((open: boolean) => {
    if (panelMode === "drawer") setTaskDrawerFor(open ? drawerLayout : null);
    else {
      setTaskPanelSaved(open);
      writeTaskPanelOpen(localStorage, open);
    }
  }, [panelMode, drawerLayout]);
  const closeTaskPanel = useCallback(() => {
    if (document.getElementById(TASK_PANEL_ID)?.contains(document.activeElement)) taskPanelToggle.current?.focus();
    setTaskPanel(false);
  }, [setTaskPanel]);
  const showTaskPanel = useCallback((section: TaskPanelSection) => {
    setTaskPanel(true);
    // Once the panel is drawn, bring the section into view and give it the keyboard.
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`#${TASK_PANEL_ID} [data-section="${section}"]`);
      target?.scrollIntoView({ block: "nearest" });
      target?.focus({ preventScroll: true });
    });
  }, [setTaskPanel]);
  // A message of the open Code conversation, for the right-click menu: copied, quoted into the request, pinned or forked from.
  function codeMessageAt(index: number): CodeMessageTarget | null {
    const entry = surface === "code" ? task?.entries[index] : undefined;
    if (!task || !entry || (entry.role !== "user" && entry.role !== "assistant")) return null;
    const markdown = ((entry.role === "assistant" ? progressFor(task).answers.get(index) : undefined) ?? entry.text).trim();
    const taskId = task.id;
    // A fork keeps the conversation up to and including a turn: an answer belongs to the request before it.
    const request = task.entries.slice(0, index + 1).findLast((row) => row.role === "user");
    const turn = request?.role === "user" ? request.turn : undefined;
    return {
      markdown,
      pinned: !!taskId && liveChapters(readCodeChapters()[taskId] ?? [], task.entries).some((chapter) => chapter.index === index),
      pin: taskId ? () => { toggleCodeChapter(taskId, index, entry.text, markdown); } : undefined,
      attach: () => changeDraft(quoteAsContext(prompt, markdown).slice(0, MAX_CODE_PROMPT_CHARACTERS)),
      fork: taskId && task.canRewind && turn !== undefined ? () => window.desktop.forkTurn(taskId, turn) : undefined,
    };
  }
  const cliFixture = snapshot?.antigravityFixtureModel ? antigravityFixtureExecution : snapshot?.grokFixtureModel ? grokFixtureExecution : snapshot?.miniMaxFixtureModel ? miniMaxFixtureExecution : snapshot?.vibeFixtureModel ? vibeFixtureExecution : snapshot?.kimiFixtureModel ? kimiFixtureExecution : snapshot?.qwenFixtureModel ? qwenFixtureExecution :
    snapshot?.claudeFixtureModel ? claudeFixtureExecution : codexFixtureExecution;
  const cliFixtureModel = snapshot?.codeExecutionPreference === "provider_cli"
    ? snapshot.antigravityFixtureModel ?? snapshot.grokFixtureModel ?? snapshot.miniMaxFixtureModel ?? snapshot.vibeFixtureModel ?? snapshot.kimiFixtureModel ?? snapshot.qwenFixtureModel ?? snapshot.claudeFixtureModel ?? snapshot.codexFixtureModel : undefined;
  const draftRoot = snapshot?.root ?? null;
  const remoteDraft = Boolean(snapshot?.remote);
  const persistCodeDraft = !cliFixtureModel && !(snapshot?.busy && snapshot.task?.savedLocally === false);
  useLayoutEffect(() => {
    const namespace = snapshot?.draftNamespace ?? null;
    const previous = draftProject.current;
    const oldNamespace = previousNamespace.current;
    draftProject.current = { owner: codeDraft, root: draftRoot, remote: remoteDraft, persistent: persistCodeDraft };
    if (oldNamespace === namespace && previous?.owner === codeDraft && previous?.root === draftRoot) return;
    const carry = previous && codeDraft && previous.owner === codeDraft && !previous.remote && !remoteDraft &&
      draftRoot && previous.root !== draftRoot && promptValue.current;
    const value = carry || (namespace ? readCodeDraft(codeDraft, namespace) : "");
    if (carry && namespace && persistCodeDraft && previous.persistent) {
      writeDesktopDraft(codeDraft, `code:${namespace}`, value);
      if (oldNamespace && readCodeDraft(codeDraft, oldNamespace) === value) writeDesktopDraft(codeDraft, `code:${oldNamespace}`, "");
    }
    previousNamespace.current = namespace;
    promptValue.current = value;
    setPrompt(value);
    setCodeReferences([]);
    setHistoryDraft(false);
  }, [codeDraft, draftRoot, persistCodeDraft, remoteDraft, snapshot?.draftNamespace]);
  const liveCliOffered = !cliFixtureModel && snapshot?.capabilities?.providerCliExec === true && snapshot.codeExecutionPreference === "provider_cli";
  const liveCliModels: Model[] = !cliFixtureModel && snapshot?.codeExecutionPreference === "provider_cli"
    ? (snapshot.providerCliExec ?? []).flatMap((provider) => modelsForProviderCli(provider, snapshot.models,
      cliName(liveCliNames[provider], language), provider !== "zai" ? snapshot.providerCliModels?.[provider] : undefined)) : [];
  const liveCli = liveCliModels.length > 0;
  const cliRoute = Boolean(cliFixtureModel) || liveCli;
  const hybridModel = liveCli && snapshot?.capabilities?.codeRouteOnly && !snapshot.remote
    ? snapshot.models.find(({ id }) => id === SMART_ADAPTIVE_MODEL_ID) : undefined;
  const models: Model[] = cliFixtureModel ? [{ id: cliFixtureModel, name: cliFixtureModel, provider: cliFixture.provider, efforts: [] }]
    : liveCli ? [...liveCliModels, ...(hybridModel ? [hybridModel] : [])] : liveCliOffered ? [] : snapshot?.models ?? [];
  const selectedModel = models.find((item) => item.id === modelId) ??
    models.find((item) => item.id === SMART_ADAPTIVE_MODEL_ID) ?? models[0];
  const hybridAdaptive = !!hybridModel && selectedModel?.id === hybridModel.id;
  const selectedCli = selectedModel && liveCliProviderForModel(selectedModel.id);
  const codeRoute = selectedCli ? { executionMode: "provider_cli" as const, provider: liveCliFile[selectedCli], cli: liveCliNames[selectedCli] }
    : codeRouteFor(snapshot?.codeExecutionPreference ?? "tomverse_api", selectedModel);
  const waitingForAnswer = task?.status === "clarification";
  // The permission dropdown replaced the Agent / Ask / Plan select: Read only is the read-and-answer work mode, every other mode is the agent.
  const permissionMode = snapshot?.permissions?.mode ?? "ask";
  const workMode: StartInput["mode"] = permissionMode === "read_only" ? "ask" : "agent";
  const codeMode = waitingForAnswer ? task.plan?.proposalOnly ? "plan" : "agent"
    : cliFixtureModel && workMode === "agent" && !snapshot?.nativeFixtureEdits ? "ask" : workMode;
  const pluginNamespace = codeMode === "ask" && codeRoute.executionMode === "tomverse_api" && snapshot?.capabilities?.codeMcp &&
    snapshot?.account.stage === "connected" ? snapshot.draftNamespace : null;
  const pluginConnectionId = pluginNamespace && codePlugin?.namespace === pluginNamespace ? codePlugin.id : undefined;
  const update = snapshot?.update;
  const account = snapshot?.account;
  const accountShortcut = account?.stage === "connected" ? controls.account : controls.signIn;
  const openImportedConversations = snapshot?.capabilities?.chatImport
    ? () => openSettings("imports") : undefined;
  const chatActive = workspace === "chat" && account?.stage === "connected";
  const nativeChat = !settingsView && chatActive;
  const chat = useChatHistory(chatActive, "chat", accountDraft, language, snapshot?.capabilities?.deepResearch);
  const reviewActive = workspace === "review" && account?.stage === "connected";
  const nativeReview = !settingsView && reviewActive;
  const review = useChatHistory(reviewActive, "review", accountDraft, language, snapshot?.capabilities?.reviewDeepResearch);
  async function openImportedConversation(id: string, product: "chat" | "review" = "chat") {
    const history = product === "chat" ? chat : review;
    const row = (await window.desktop.chatHistory(product)).find(conversation => conversation.id === id);
    if (!row) throw new Error("Tomverse could not open the new continuation.");
    setSettingsView(null);
    setNotice(null);
    setWorkspace(product);
    setImagesOpen(false);
    await history.open(row);
    history.reload();
  }
  const reviewRun = useReviewRun(review);
  const comparisonKeys = useRef(new Map<string, string>());
  async function compareFromChat(prompt: string, continuationId?: string) {
    if (reviewRun.running || !snapshot?.capabilities?.review) throw new Error("Review is unavailable.");
    if (continuationId) {
      const scope = JSON.stringify([accountDraft, continuationId]);
      const key = comparisonKeys.current.get(scope) ?? crypto.randomUUID();
      comparisonKeys.current.set(scope, key);
      const result = await window.desktop.accountSettings<"reviewContinuation">({ action: "reviewContinuation", id: continuationId, key });
      await openImportedConversation(result.conversationId, "review");
      return;
    }
    const existing = review.newDraft().trimEnd();
    const draft = existing ? existing + "\n\n" + prompt : prompt;
    if (draft.length > CHAT_MAX_MESSAGE_CHARACTERS) throw new Error("The Review draft is too long.");
    await review.open(null);
    review.setDraft(draft);
    setWorkspace("review");
    setImagesOpen(false);
  }
  const chatAttachments = useAttachmentDraft(chat.selected?.id ?? "new",
    snapshot?.capabilities?.attachments === true && snapshot.capabilities.chatWrite, language, snapshot?.capabilities?.googleDrive);
  const reviewAttachments = useAttachmentDraft(review.selected?.id ?? "new",
    snapshot?.capabilities?.attachments === true && Boolean(snapshot.capabilities.review), language, snapshot?.capabilities?.googleDrive);
  const imageCapability = snapshot?.capabilities?.images ?? null;
  const imagesActive = imagesOpen && !!imageCapability && (chatActive || reviewActive);
  const nativeImages = !settingsView && imagesActive;
  const images = useImageWorkspace(imagesActive, language);
  const chatRail = nativeChat && !nativeImages;
  const textHistory = (nativeChat || nativeReview) && !nativeImages;
  const historyWidth = textHistory ? chatHistoryWidth : defaultHistoryWidth;
  const setHistoryWidth = textHistory ? setChatHistoryWidth : setDefaultHistoryWidth;
  useEffect(() => {
    function dismissMenus(event: globalThis.PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      for (const menu of document.querySelectorAll<HTMLDetailsElement>("details.chat-conversation-actions[open], details.model-menu[open]")) {
        if (!menu.contains(target)) menu.open = false;
      }
    }
    document.addEventListener("pointerdown", dismissMenus, true);
    return () => document.removeEventListener("pointerdown", dismissMenus, true);
  }, []);
  const [usage, setUsage] = useState<{ account: string; value: number | null; plan?: "Free" | "Pro" | "Max" }>();
  const usageLabel = sidebarCopy[language].currentUsage;
  const usageValue = usage?.account === accountDraft ? usage?.value : null;
  useEffect(() => {
    if (!accountDraft || settingsView || chat.sending || reviewRun.running || images.sending) return;
    let current = true;
    const refresh = () => void window.desktop.accountSettings<"usage">({ action: "usage" }).then(({ usage, limits, plan }) => {
      if (current) setUsage({ account: accountDraft, value: usage && limits ? usagePercent(usage.creditsMonth, limits.creditsMonth) : null,
        plan: plan === "Free" || plan === "Pro" || plan === "Max" ? plan : undefined });
    }, () => { if (current) setUsage((last) => ({ account: accountDraft, value: null, plan: last?.account === accountDraft ? last.plan : undefined })); });
    refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [accountDraft, settingsView, chat.sending, reviewRun.running, images.sending]);
  function openImageStarter(prompt: string) {
    setImagesOpen(true);
    if (!images.prompt && !images.sending) void images.open().then(() => images.setPrompt(prompt));
  }
  function openImageModel(modelId: string, prompt: string) {
    setImagesOpen(true);
    images.offerImages({ prompt, models: [modelId], quality: "medium", unavailable: [] });
  }
  function openAutoImage(prompt: string) {
    setImagesOpen(true);
    images.offerImages({ prompt, models: [], quality: "medium", unavailable: [], auto: true });
  }
  const handoff = snapshot?.handoff;
  const codeHandoff = handoff?.target === "code" ? handoff : undefined;
  const nativeTask = task?.nativeSession;
  const pausedByQuota = task?.status === "blocked" && !!task.quota;
  const pausedForInput = pausedByQuota || waitingForAnswer;
  const chooseCliForApiTask = !!task?.canContinueConversation && !task.unreadable && task.execution?.executionMode === "tomverse_api" && liveCli && !codeHandoff;
  const apiHandoffNeedsChoice = !!task?.liveCli && !!task.id && !codeHandoff && snapshot?.codeExecutionPreference === "tomverse_api" && apiHandoffTask !== task.id;
  const continueApi = Boolean(snapshot?.codeExecutionPreference === "tomverse_api" && task?.canContinueConversation && task.execution?.executionMode === "tomverse_api" && !codeHandoff);
  const taskSelectionLocked = !!task && (snapshot?.busy || pausedForInput || continueApi);
  const composerModelId = (taskSelectionLocked && !hybridAdaptive && task.model) || selectedModel?.id || "";
  const composerModelName = models.find(({ id }) => id === composerModelId)?.name || composerModelId ||
    (snapshot?.codeCatalog === "loading" ? copy.loadingCodeModels : copy.modelsUnavailable);
  const composerEffort = taskSelectionLocked ? task.effort ?? "default" : cliRoute ? "default" : effort;
  // A task run by the person's own CLI takes no instruction while it runs: the CLI reads one prompt.
  const followUpTarget = !pausedByQuota && nativeTask ? { threadId: nativeTask.threadId, turnId: nativeTask.turnId }
    : task?.liveCli ? undefined : task?.id;
  const canFollowUp = followUpTarget && (snapshot?.busy ? task?.status === "running" :
    pausedByQuota ? task.canResumeAfterQuota : continueApi || (waitingForAnswer && task.canAnswerClarification)) &&
    !task?.pendingFollowUp && !codeHandoff && (continueApi || !codeReferences.length);
  const continueLiveCliId = !busy && !codeHandoff && task?.id && !task.worktree?.unavailable &&
    (chooseCliForApiTask || (task.liveCli && canContinueLiveCliStatus(task.status))) &&
    (hybridAdaptive || selectedCli || (apiHandoffTask === task.id && snapshot?.codeExecutionPreference === "tomverse_api" && selectedModel)) ? task.id : undefined;
  const queueTarget = task?.id && snapshot?.busy && (task.status === "running" || task.status === "approval") &&
    task.execution?.executionMode === "tomverse_api" && !codeHandoff && !codeReferences.length ? task.id : undefined;
  const canQueue = !!queueTarget && online && !requesting && !!prompt.trim();
  const cliQueueKey = task?.liveCli && task.id && snapshot?.draftNamespace ? `${snapshot.draftNamespace}:${task.id}` : null;
  const cliQueueItems = cliQueueKey ? cliQueues.current.get(cliQueueKey) ?? readCliQueue(codeDraft, cliQueueKey) : [];
  // While the person's own CLI runs, the composer adds to the queue: the CLI reads no more input until its turn ends.
  const cliQueueTarget = !!cliQueueKey && !!snapshot?.busy && !codeHandoff;
  const canCliQueue = cliQueueTarget && online && !requesting && !!prompt.trim() && !codeReferences.length && cliQueueItems.length < CLI_QUEUE_LIMIT;
  const userCount = task?.entries.filter((entry) => entry.role === "user").length ?? 0;
  const cliQueueStarting = !!cliQueueKey && cliQueueSent.current?.key === cliQueueKey && userCount <= cliQueueSent.current.userCount;
  const sshGrantMissing = !!snapshot?.remote && !snapshot.delegations?.some((grant) => grant.kind === "ssh" && grant.destination === snapshot.remote?.destination &&
    grant.port === snapshot.remote?.port && grant.folder === snapshot.remote?.folder && grant.expiresAt > Date.now());
  // A queue seen behind a running turn continues after it, also after the window reloaded; one found after a restart waits.
  if (cliQueueKey && snapshot?.busy && cliQueueItems.length) cliQueueArmed.current.add(cliQueueKey);
  const cliStep = cliQueueKey ? cliQueueStep({ items: cliQueueItems.length, running: !!busy || sendingCode.current || cliQueueStarting,
    armed: cliQueueArmed.current.has(cliQueueKey) && !sshGrantMissing, released: cliQueueReleased.current.has(cliQueueKey),
    status: task?.status, canContinue: !!continueLiveCliId && online }) : "wait";
  if (cliQueueSent.current && !cliQueueStarting && !busy) cliQueueSent.current = null;
  useEffect(() => {
    if (!cliQueueKey) return;
    // A turn that stopped, failed or ended without an outcome keeps what waits behind it until the person decides.
    if (cliStep === "hold") {
      cliQueueArmed.current.delete(cliQueueKey);
      cliQueueReleased.current.delete(cliQueueKey);
      return;
    }
    const first = cliQueueItems[0];
    if (cliStep === "send" && first) void sendCliQueued(cliQueueKey, first.id);
  // sendCliQueued reads the latest queue itself; the step and the first message are what change the decision.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliStep, cliQueueKey, cliQueueItems[0]?.id]);
  // After a task ends, the empty composer suggests a fixed next step for its outcome: Tab fills it in, Esc hides it.
  const nextStepKey = task && !prompt && !busy && !pausedForInput && !codeHandoff && !codeReferences.length && online &&
    snapshot?.root && selectedModel ? nextStep(task) : null;
  const nextStepScope = task && nextStepKey ? `${task.id}:${nextStepKey}` : null;
  const nextStepText = nextStepKey && nextStepScope !== dismissedNextStep ? desktopNextStepCopy[language][nextStepKey] : "";
  const codeGit = codeMode === "agent" && codeRoute.executionMode === "tomverse_api" ? snapshot?.codeGitWorkspace : undefined;
  const workspaceKey = JSON.stringify([snapshot?.draftNamespace, codeGit?.kind === "git" ? codeGit.id : codeGit?.kind]);
  const openProjectEntry = snapshot?.codeProjects?.items.find(({ id }) => id === snapshot.codeProjects?.selectedId);
  // The name the person gave the project; a folder not in the list (or a remote project) shows the name the window knows it by.
  const projectLabel = openProjectEntry?.name ?? snapshot?.project ?? null;
  // A Git project starts with the Worktree box as the person left it in that project (on the first time); a folder that is not a repository runs in place.
  const workspaceChoice: CodeWorktreeChoice | undefined = !codeGit ? undefined
    : workspaceSelection?.key === workspaceKey ? workspaceSelection.choice
    : codeGit.kind === "git" ? (openProjectEntry?.worktree === false ? { kind: "local" } : { kind: "worktree", id: codeGit.id, base: codeGit.bases[0]! })
    : { kind: "local" };
  const canStartCode = cliFixtureModel ? (prompt.trim() || codeHandoff) &&
    (codeMode !== "agent" || (snapshot?.nativeFixtureEdits && saveNativeHistory))
    : liveCli ? (prompt.trim() || codeHandoff) && (hybridAdaptive || codeRoute.executionMode === "provider_cli")
    : (prompt.trim() || codeHandoff) && snapshot?.codeExecutionPreference === "tomverse_api" && codeRoute.executionMode === "tomverse_api" &&
      (continueLiveCliId || codeGit?.kind !== "unavailable" || workspaceChoice?.kind === "local");
  const unresolvedApiTask = !codeHandoff && !busy && task?.execution?.executionMode === "tomverse_api" && task.status === "unknown";
  const canSendCode = !apiHandoffNeedsChoice && !unresolvedApiTask && online && snapshot?.root && !requesting && (snapshot.busy || pausedForInput || continueApi ? canFollowUp && prompt.trim() : canStartCode);
  const handoffSource = account?.stage === "connected" && !nativeImages &&
    (snapshot?.localFixture || snapshot?.codeKey.stage === "connected" || snapshot?.codeKey.stage === "account")
    ? nativeChat && chat.conversation ? "chat" : surface === "code" && snapshot?.capabilities?.chatWrite && task?.id ? "code" : null : null;
  const selectedExcerpt = useHandoffSelection(handoffSource, handoffSource === "chat" ? chat.conversation?.id : task?.id);
  function openReviewReference(reference: string) {
    select("chat");
    if (chat.draft.trim() || chat.newDraft().trim() || chatAttachments.files.length) setReviewReference(reference);
    else void chat.open(null).then(() => chat.setDraft(reference));
  }
  const codeKey = snapshot?.codeKey;
  const codeCatalog = snapshot?.codeCatalog;
  const historyFilter = search.trim().toLowerCase();
  const activeCodeRows = surface === "code" ? [
    ...(snapshot?.activeCodeRuns ?? []),
    ...(snapshot?.parallel?.rows.filter((row) => row.kind === "foreground" && row.state !== "done") ?? []),
  ].toReversed() : [];
  const visibleActiveCodeRuns = activeCodeRows.filter(({ title }) => title.toLowerCase().includes(historyFilter));
  const showStartingCode = (!snapshot?.busy || !!snapshot.codeTaskPreparing) && !!startingCodeTitle && startingCodeTitle.toLowerCase().includes(historyFilter);
  const visibleCodeHistory = surface === "code" && snapshot ? savedCodeRows(snapshot.history, activeCodeRows, historyFilter, language) : [];
  const historyRow = task?.id ? snapshot?.history.find(({ id }) => id === task.id) : undefined;
  const selectedHistoryTitle = historyRow?.title;
  const catalogUnavailable = codeCatalog === "failed" || codeCatalog === "planRequired" || (codeCatalog === "ready" && !selectedModel);
  const canReloadCatalog = !busy && online && !cliRoute && !liveCliOffered && catalogUnavailable &&
    (snapshot?.localFixture || codeKey?.stage === "connected" || codeKey?.stage === "account");
  // A Code key is asked for only on the Tomverse engine route, and only by a server that does not run Code on the
  // signed-in session (an older one): it answered its capabilities without desktopCodeSession.
  const tomverseRoute = (snapshot?.codeExecutionPreference ?? "tomverse_api") === "tomverse_api";
  const capabilitiesPending = account?.stage === "connected" && !snapshot?.capabilities;
  const needsCodeConnection = snapshot && !snapshot.localFixture && codeKey?.stage === "missing" && !selectedModel &&
    tomverseRoute && !capabilitiesPending && !snapshot.capabilities?.codeSession;
  const needsCodeProject = !busy && online && selectedModel && !snapshot?.root;
  const canChooseApi = !busy && online && !pausedForInput && !cliFixtureModel && snapshot?.root &&
    (snapshot.codeExecutionPreference === "provider_cli" || apiHandoffNeedsChoice);
  let codeStatus = "";
  if (!busy && snapshot && online) {
    if (apiHandoffNeedsChoice) codeStatus = executionCopy.apiRequired;
    else if (pausedByQuota && task.execution) {
      codeStatus = task.execution.executionMode === "provider_cli"
        ? executionCopy.cliFixture.replace("{cli}", cliName(task.execution.cli, language)) : "Tomverse API";
    } else if (liveCliOffered && !liveCli) {
      codeStatus = executionCopy.cliUnavailable.replace("{cli}", `${providerClis.openai} / ${providerClis.anthropic}`);
    } else if (selectedModel) {
      if (hybridAdaptive) codeStatus = executionCopy.hybridAdaptive;
      else if (selectedCli) codeStatus = executionCopy.cliLive.replace("{cli}", cliName(liveCliNames[selectedCli], language));
      else if (cliFixtureModel) codeStatus = executionCopy.cliFixture.replace("{cli}", cliFixture.cli);
      else if (codeRoute.executionMode === "tomverse_api") codeStatus = "Tomverse API";
      else if (codeRoute.executionMode !== "provider_cli") codeStatus = executionCopy.apiRequired;
      else if (!snapshot.supportedCliPaths.includes(codeRoute.provider)) codeStatus = `${codeRoute.cli} · ${cliCopy.unsupportedPlatform}`;
      else if (codeRoute.provider === "openai") codeStatus = `${codeRoute.cli} · ${desktopCliAccountCopy[language].codexApproval}`;
      else codeStatus = `${codeRoute.cli} · ${cliCopy.localExecutionUnavailable}`;
    } else if (needsCodeConnection) {
      codeStatus = account?.stage === "unavailable" ? copy.codeLinkUnavailable
        : account?.stage === "connected" ? (codeKey.detail ? native[codeKey.detail] : copy.codeKeyRequired)
        : account?.stage === "restoring" ? controls.restoring
        : account?.stage === "waiting" ? controls.continueSignin : copy.signInForCode;
    } else if (codeKey?.stage === "checking") codeStatus = controls.checkingKey;
    else if (codeCatalog === "loading" || (capabilitiesPending && codeKey?.stage === "missing")) codeStatus = copy.loadingCodeModels;
    else if (codeCatalog === "planRequired") codeStatus = native.codePlanRequired;
    else if (codeCatalog === "failed") codeStatus = native.codeCatalogFailure;
    // The provider CLI route without models: this build runs no local CLI task, and Tomverse is not asked for a key.
    else if (!tomverseRoute && !snapshot.localFixture) codeStatus = cliCopy.localExecutionUnavailable;
    else if (codeCatalog === "ready") codeStatus = copy.noConnectedModels;
  }

  // A suggested task is filled in once the new task's empty view is up, then sent from the render that holds its brief.
  // Anything that keeps it from sending leaves the brief in the instruction box for the person.
  useEffect(() => {
    const pending = proposedStart.current;
    if (!pending || task || requesting) return;
    if (pending.stage === "fill") {
      // A draft the person had typed for a new task stays; the brief joins it and waits for them.
      if (promptValue.current.trim()) {
        proposedStart.current = null;
        if (!insertIntoDraft(pending.text)) changeDraft(pending.text);
        requestAnimationFrame(() => composer.current?.focus());
        return;
      }
      proposedStart.current = { ...pending, stage: "send" };
      changeDraft(pending.text);
      return;
    }
    proposedStart.current = null;
    if (prompt === pending.text && canSendCode) composerForm.current?.requestSubmit();
    else requestAnimationFrame(() => composer.current?.focus());
    // changeDraft and insertIntoDraft are re-created each render; the effect runs on the listed state changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposedTick, task, requesting, prompt, canSendCode]);

  // A question from the Tomverse Chrome side panel goes in as if typed here: Code is shown, the question fills the instruction box
  // and the box is sent, so it follows the same route a typed message would (a new task, a follow-up, a provider CLI turn).
  // A draft the person is typing is never replaced: the question is refused then and the side panel says so.
  const chromeAsk = useRef<{ id: string; text: string } | null>(null);
  const [chromeTick, setChromeTick] = useState(0);
  useEffect(() => window.desktop.subscribeChromeAsk((ask) => {
    if (chromeAsk.current) { void window.desktop.chromeAskResult(ask.id, false); return; }
    const held = { id: ask.id, text: ask.text.slice(0, MAX_CODE_PROMPT_CHARACTERS) };
    chromeAsk.current = held;
    // Desktop tells the side panel "not taken" after 15 s; a question still held by then is dropped, never sent late.
    setTimeout(() => { if (chromeAsk.current === held) chromeAsk.current = null; }, 13_000);
    // The question goes to the Code task, so Code comes to the front (only the stable setters of select matter for "code").
    select("code");
    setChromeTick((tick) => tick + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  useEffect(() => {
    const ask = chromeAsk.current;
    if (!ask) return;
    if (surface !== "code") return;
    if (prompt !== ask.text) {
      if (promptValue.current.trim()) { chromeAsk.current = null; void window.desktop.chromeAskResult(ask.id, false); return; }
      changeDraft(ask.text);
      return;
    }
    chromeAsk.current = null;
    // Only when send() will take it (sent, or queued behind the running turn); otherwise the side panel hears it was not sent.
    const form = composerForm.current;
    const taken = Boolean(form) && Boolean(canSendCode || (canQueue && task?.pendingFollowUp) || cliQueueTarget);
    if (taken) form!.requestSubmit();
    void window.desktop.chromeAskResult(ask.id, taken);
    // changeDraft is re-created each render; the effect runs on the listed state changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chromeTick, prompt, surface, canSendCode]);

  function closeCodeHistorySearch() {
    setSearchOpen(false);
    setSearch("");
    historySearchToggle.current?.focus();
  }

  async function act(action: () => Promise<unknown>) {
    setNotice(null);
    try { await action(); } catch { setNotice("actionFailed"); }
  }

  async function handoffSelection() {
    if (!selectedExcerpt || !handoffSource || busy || chat.sending || chat.writing) return;
    if (selectedExcerpt.length > MAX_HANDOFF_EXCERPT_CHARACTERS) {
      setHandoffNotice("excerptLimit");
      return;
    }
    setRequesting(true);
    setHandoffNotice(null);
    try {
      const result = handoffSource === "chat"
        ? await window.desktop.confirmHandoff({ target: "code", excerpt: selectedExcerpt })
        : task?.id ? await window.desktop.confirmHandoff({ target: "chat", excerpt: selectedExcerpt, sourceTaskId: task.id }) : null;
      if (!result) return;
      if (result.target === "chat") await chat.open(null);
      else {
        await window.desktop.newTask();
        setModelId("");
        setHistoryDraft(false);
      }
      select(result.target);
    } catch {
      setHandoffNotice("excerptFailed");
    } finally { setRequesting(false); }
  }

  /** A task the agent suggested starts as a new task with its brief; the click is the person's send. */
  async function openProposedTask(text: string) {
    if (requesting || proposedStart.current) return;
    // The new task runs on the model the suggesting task used, so the click never moves the work to another route.
    const model = selectedModel?.id ?? "";
    await act(async () => {
      await window.desktop.newTask();
      setModelId(model);
      setHistoryDraft(false);
      proposedStart.current = { text: text.slice(0, MAX_CODE_PROMPT_CHARACTERS), stage: "fill" };
      setProposedTick((tick) => tick + 1);
    });
  }

  function changeDraft(value: string) {
    promptValue.current = value;
    setPrompt(value);
    if (persistCodeDraft && snapshot?.draftNamespace) {
      writeDesktopDraft(codeDraft, `code:${snapshot.draftNamespace}`, value);
    }
  }

  async function keepDraftAfterSshGrant() {
    if (!prompt.trim() || !codeDraft) return;
    const next = await window.desktop.state();
    const owner = next.account.stage === "connected" ? next.account.draftNamespace : next.localFixture ? "local-fixture" : undefined;
    const namespace = next.draftNamespace;
    if (!namespace || owner !== codeDraft || readCodeDraft(owner, namespace)) return;
    writeDesktopDraft(owner, `code:${namespace}`, prompt);
    if (previousNamespace.current === namespace && !composer.current?.value) { promptValue.current = prompt; setPrompt(prompt); }
  }

  // /review is the one command the composer handles itself, and only where it works: a saved task whose changes can be reviewed.
  const slashBuiltins = useMemo<SlashItem[]>(() => task && !snapshot?.remote && canReview(task) ? [{
    name: "review", kind: "builtin", argumentHint: "[turn|branch]", description: desktopCodeExtensionsCopy[language].slashReviewDescription,
  }] : [], [task, language, snapshot?.remote]);
  const slashMenu = useSlashMenu({ draft: prompt, setDraft: changeDraft, focus: () => composer.current?.focus(), builtins: slashBuiltins });

  async function deleteLocalTask(id: string, menu: HTMLDetailsElement | null) {
    setRequesting(true);
    await act(async () => {
      const result = await window.desktop.deleteHistory(id);
      if (result === "deleted" && task?.id === id) setHistoryDraft(false);
      if (result === "locked") setNotice("taskLocked");
      if (result === "unconfirmed") setNotice("deleteUnconfirmed");
      if (result === "unavailable") setNotice("deleteUnavailable");
    });
    setRequesting(false);
    if (menu?.isConnected) menu.querySelector("summary")?.focus();
  }

  // Choosing the project that is already open keeps its attached references; another project starts without them.
  const codeProjectOpened = (changed: boolean) => {
    if (!changed) return;
    setCodeReferences([]);
    setModelId("");
  };

  async function openSidebarProject(id: string, item?: CodeProjectItem) {
    setRequesting(true);
    try {
      nearBottom.current = true;
      const reply = await window.desktop.codeProjects({ action: "select", id, ...(item ? { item } : {}) });
      if (reply.result.ok) {
        codeProjectOpened(Boolean(reply.result.changed));
        if (reply.result.changed || reply.itemOpened) setHistoryDraft(reply.itemOpened === true && item?.kind === "history");
      }
      return reply;
    } finally { setRequesting(false); }
  }

  async function attachCodeReferences(kind: CodeReference["kind"], button: HTMLButtonElement) {
    const menu = button.closest("details");
    menu?.removeAttribute("open");
    const namespace = previousNamespace.current;
    setRequesting(true);
    await act(async () => {
      const result = await window.desktop.chooseCodeReferences(kind);
      if (previousNamespace.current !== namespace) return;
      setCodeReferences(result.references);
      if (result.rejected) setNotice("rejectedReferences");
    });
    setRequesting(false);
    menu?.querySelector("summary")?.focus();
  }

  /** Images pasted into the composer are saved in the project's attachment folder and attached as project files. */
  async function attachPastedImages(images: readonly File[]) {
    const namespace = previousNamespace.current;
    setRequesting(true);
    await act(async () => {
      let rejected = 0;
      for (const image of images) {
        // What view_image reads at most (code-attachments.ts); a larger image is refused before it is read.
        if (image.size > 3 * 1024 * 1024) { rejected++; continue; }
        const result = await window.desktop.pasteCodeImage({ name: image.name, mediaType: image.type as "image/png", bytes: new Uint8Array(await image.arrayBuffer()) })
          .catch(() => ({ references: undefined, rejected: 1 }));
        if (previousNamespace.current !== namespace) return;
        if (result.references) setCodeReferences(result.references);
        rejected += result.rejected;
      }
      if (rejected) setNotice("rejectedReferences");
    });
    setRequesting(false);
    composer.current?.focus();
  }

  /** Sends the draft, or with `fromQueue` a message the window held for this task, which leaves the draft, its files and references alone. */
  async function dispatchCode(action: (sentText: string) => Promise<ShellNotice | null | void>, queued = false, fromQueue?: string) {
    if (sendingCode.current) return false;
    sendingCode.current = true;
    const namespace = previousNamespace.current;
    const text = fromQueue ?? prompt;
    const plain = queued || fromQueue !== undefined;
    setNotice(null);
    setRequesting(true);
    nearBottom.current = true;
    const sentText = plain ? text : withPromptAttachments(prompt, promptAttachmentsFor(attachmentScope));
    setCodeSubmission({ namespace, owner: codeDraft, text, sentText, references: plain ? [] : codeReferences, taskId: task?.id,
      userCount, queued, ...(fromQueue !== undefined ? { fromQueue: true as const } : {}) });
    try {
      const issue = await action(sentText);
      if (previousNamespace.current !== namespace || draftProject.current?.owner !== codeDraft) return false;
      if (issue) { setNotice(issue); return false; }
      if (fromQueue === undefined && promptValue.current === prompt) changeDraft("");
      if (!plain) {
        clearPromptAttachments(attachmentScope);
        setCodeReferences([]);
      }
      return true;
    } catch {
      if (previousNamespace.current === namespace && draftProject.current?.owner === codeDraft) setNotice("actionFailed");
      return false;
    } finally {
      sendingCode.current = false;
      setCodeSubmission(null);
      setRequesting(false);
      setStartingCodeTitle("");
    }
  }

  async function queueDraft() {
    if (!queueTarget || !canQueue) return;
    await dispatchCode(async (text) => {
      if (!await window.desktop.queueMessage(queueTarget, { kind: "add", text })) throw new Error("The message was not queued.");
    }, true);
  }

  function setCliItems(key: string, items: CliQueueItem[]) {
    cliQueues.current.set(key, items);
    writeCliQueue(codeDraft, key, items);
    setCliQueueVersion((version) => version + 1);
  }

  function changeCliItems(key: string, operation: Parameters<typeof changeCliQueue>[1]) {
    const next = changeCliQueue(cliQueues.current.get(key) ?? readCliQueue(codeDraft, key), operation);
    if (!next) return false;
    setCliItems(key, next);
    return true;
  }

  function queueCliDraft() {
    if (!cliQueueKey || !canCliQueue || !changeCliItems(cliQueueKey, { kind: "add", text: prompt })) return;
    cliQueueArmed.current.add(cliQueueKey);
    changeDraft("");
  }

  /** Starts a held message as the next turn of the open CLI task. A start that is refused puts it back first and holds the queue. */
  async function sendCliQueued(key: string, itemId: string) {
    const items = cliQueues.current.get(key) ?? readCliQueue(codeDraft, key);
    const item = items.find(({ id }) => id === itemId);
    if (!item || key !== cliQueueKey || sendingCode.current) return;
    cliQueueReleased.current.delete(key);
    setCliItems(key, items.filter(({ id }) => id !== itemId));
    cliQueueSent.current = { key, userCount };
    const sent = await dispatchCode((text) => startCode(text, []), false, item.text);
    if (sent) return;
    cliQueueSent.current = null;
    cliQueueArmed.current.delete(key);
    setCliItems(key, [item, ...(cliQueues.current.get(key) ?? [])]);
  }

  /** While the CLI runs, "send now" stops the turn and sends this message first; once the task has stopped, it sends it at once. */
  function sendCliNow(itemId: string) {
    if (!cliQueueKey) return;
    cliQueueArmed.current.add(cliQueueKey);
    if (snapshot?.busy) {
      changeCliItems(cliQueueKey, { kind: "front", itemId });
      cliQueueReleased.current.add(cliQueueKey);
      void act(() => window.desktop.stop());
      return;
    }
    void sendCliQueued(cliQueueKey, itemId);
  }

  /** Adds text (review comments, a finding to fix) after what is already typed in the instruction box. */
  function insertIntoDraft(text: string) {
    const next = prompt.trimEnd() ? `${prompt.trimEnd()}

${text}` : text;
    if (next.length > MAX_CODE_PROMPT_CHARACTERS) return false;
    changeDraft(next);
    return true;
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (sendingCode.current) return;
    // /review opens the review panel; it is a command for the app, not an instruction for the agent.
    const reviewCommand = parseReviewCommand(prompt);
    if (reviewCommand && task && canReview(task)) {
      window.dispatchEvent(new CustomEvent(REVIEW_OPEN_EVENT, { detail: reviewCommand }));
      changeDraft("");
      return;
    }
    // One instruction can wait to be sent into the running turn; a second one waits in the queue.
    if (canQueue && task?.pendingFollowUp) {
      await queueDraft();
      return;
    }
    if (cliQueueTarget) {
      queueCliDraft();
      return;
    }
    if (!canSendCode) return;
    if (sshGrantMissing) {
      setDelegationForm("ssh");
      return;
    }
    if (canFollowUp && followUpTarget) {
      await dispatchCode(async (text) => {
        if (!await window.desktop.followUp(followUpTarget, text, codeReferences.map(({ id }) => id))) throw new Error("The instruction was not confirmed.");
      });
      return;
    }
    const { executionMode } = codeRoute;
    if (!selectedModel || (!hybridAdaptive && executionMode !== "tomverse_api" && !(cliRoute && executionMode === "provider_cli"))) return;
    if (!continueLiveCliId) setStartingCodeTitle(prompt.trim().replace(/\s+/g, " ").slice(0, 80) || copy.newTask);
    await dispatchCode((text) => startCode(text, codeReferences.map(({ id }) => id)));
  }

  async function startCode(text: string, referenceIds: string[]) {
    const { executionMode } = codeRoute;
    if (!selectedModel) throw new Error("No Code model is selected.");
    const issue = await window.desktop.start({ prompt: text, model: selectedModel.id, mode: codeMode, effort: cliRoute ? "default" : effort,
      // A Code task is always saved. The two that are not: a plugin run, which the host refuses to save, and the CLI fixture's own opt-in.
      saveHistory: pluginConnectionId ? false : cliFixtureModel ? !!snapshot?.cliFixtureHistory && saveNativeHistory : true,
      handoffId: codeHandoff?.id, executionMode: executionMode ?? undefined, pluginConnectionId, workspace: continueLiveCliId ? undefined : workspaceChoice,
      continueLiveCliId,
      ...(codeMode === "agent" && engine.independentReview ? { independentReview: engine.independentReview } : {}),
      referenceIds,
      ...(!cliRoute && engine.limits !== "standard" ? { limits: engine.limits } : {}),
      ...(!cliRoute && engine.goal && codeMode === "agent" ? { goal: true } : {}),
      ...(!cliRoute && engine.orchestrate && executionMode === "tomverse_api" ? { orchestrate: true } : {}),
      permissionProfile: codeMode === "agent" && executionMode === "tomverse_api" ? snapshot?.projectPermissionProfile : undefined });
    if (issue) return issue;
    setApiHandoffTask(null);
    setCodePlugin(undefined);
    setWorkspaceSelection(undefined);
    setHistoryDraft(false);
  }

  function resizeHistory(event: PointerEvent<HTMLDivElement>) {
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const initial = historyWidth;
    const move = (pointer: globalThis.PointerEvent) => setHistoryWidth(Math.max(168, Math.min(360, initial + pointer.clientX - start)));
    const clear = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("lostpointercapture", clear);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("lostpointercapture", clear);
  }

  // The CLI fixture (development builds only) keeps its own opt-in to saved history; no other run has a choice to make.
  const fixtureHistoryControl = cliFixtureModel && <label className="code-retention">
    <input type="checkbox" checked={!pluginConnectionId && !!snapshot?.cliFixtureHistory && saveNativeHistory}
      disabled={!!pluginConnectionId || busy || pausedForInput || !snapshot?.cliFixtureHistory}
      onChange={(event) => setSaveNativeHistory(event.currentTarget.checked)} />
    {copy.saveHistory}
  </label>;
  const codeHistoryControl = pluginConnectionId ? <span className="code-retention">{copy.pluginRunNotSaved}</span> : fixtureHistoryControl;
  const openCodeHistory = () => { select("code"); setHistoryOpen(true); };
  const alertText = notice ? copy[notice].replace("{limit}", MAX_CODE_REFERENCES.toLocaleString(language)) : "";
  const selectedId = snapshot?.codeProjects?.selectedId;
  const currentHistory = surface === "code" && snapshot?.project && <>
    {visibleCodeHistory.length === 0 && visibleActiveCodeRuns.length === 0 && !showStartingCode && <p className="notice" role="status">
      {historyFilter ? copy.noHistoryMatches : copy.emptyCodeHistory}
    </p>}
    <ul>
      {showStartingCode && <li className="code-history-row">
        <button type="button" className="code-history-title" disabled aria-current={task ? undefined : "page"} title={startingCodeTitle}>
          <span>{startingCodeTitle}</span>
          <LoaderCircle size={13} className="code-running-spinner" aria-label={copy.starting} />
        </button>
      </li>}
      {visibleActiveCodeRuns.map((run) => <CodeProjectRunItem key={run.key} run={run} language={language}
        current={run.kind === "foreground" || snapshot.activeCodeRun === run.key} disabled={!canOpenCodeTask || run.kind === "foreground"}
        onOpen={() => {
          setHistoryDraft(false);
          nearBottom.current = true;
          void act(() => window.desktop.openCodeRun(run.key));
        }} />)}
      {visibleCodeHistory.map((entry) => <CodeHistoryRow key={JSON.stringify([accountDraft, snapshot.root, entry.id])} row={entry} language={language}
        current={task?.id === entry.id} busy={Boolean(busy)} canOpen={canOpenCodeTask} canShare={Boolean(snapshot.capabilities?.codeTaskShare && !snapshot.remote)}
        onOpen={() => { setHistoryDraft(true); nearBottom.current = true; void act(() => window.desktop.openHistory(entry.id)); }}
        onDelete={() => deleteLocalTask(entry.id, null)} />)}
    </ul>
    {snapshot.moreHistory && <button className="soft" type="button" onClick={() => void act(() => window.desktop.moreHistory())}>{copy.moreTasks}</button>}
  </>;
  return <div className="desktop" style={{ "--history-width": `${historyWidth}px` } as React.CSSProperties}
    onKeyDown={(event) => {
      if (!settingsView || event.defaultPrevented || event.key !== "Escape" || event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229) return;
      event.preventDefault();
      closeSettings();
    }}>
    <nav className="rail" aria-label={copy.workspaces}>
      <img className="logo" src={logo} width="36" height="36" alt="Tomverse" />
      <div className="rail-tools">
        {nav.map(({ id, label, icon: Icon }) => <button key={id} className="rail-tool" type="button" aria-pressed={surface === id} title={names[id]}
          onClick={() => select(id)}><Icon size={21} aria-hidden="true" /><span>{label ?? names[id]}</span></button>)}
      </div>
      <div className="rail-footer">
        <button className="rail-tool rail-help" type="button" aria-label={controls.help} title={controls.help}
          onClick={() => void act(() => openDocs("help"))}><CircleHelp size={19} aria-hidden="true" /><span>{controls.help}</span></button>
        <button ref={settingsTrigger} type="button" className="rail-tool rail-settings" aria-pressed={surface === "settings"} title={common.settings}
          onClick={() => settingsView ? closeSettings() : openSettings()}>
          <SlidersHorizontal size={19} aria-hidden="true" /><span>{common.settings}</span>
        </button>
        {account && account.stage !== "unavailable" &&
          <button className="rail-tool rail-account" type="button" aria-label={accountShortcut} title={accountShortcut} onClick={() => openSettings("account")}>
            {account.stage === "connected"
              ? <span className="rail-avatar" aria-hidden="true">{Array.from(account.label.trim())[0]?.toLocaleUpperCase(language) || "T"}</span>
              : <><CircleUserRound size={19} aria-hidden="true" /><span>{controls.signIn}</span></>}
          </button>}
      </div>
    </nav>
    {historyOpen && <aside id="desktop-history" className={textHistory ? "history history--chat" : "history"} aria-label={copy.history}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next && next !== historyToggle.current && !event.currentTarget.contains(next) && matchMedia(compactHistoryQuery).matches) {
          setHistoryOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.key !== "Escape" || event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229 || !matchMedia(compactHistoryQuery).matches) return;
        event.preventDefault();
        setHistoryOpen(false);
        historyToggle.current?.focus();
      }}>
      <div className="history-header">
        <h1 ref={historyHeading} className={surface === "code" ? "tomverse-wordmark" : undefined} tabIndex={-1}>
          {names[surface]}
        </h1>
        {surface === "code" && <button ref={historySearchToggle} className="icon" type="button" aria-label={copy.searchHistory} aria-expanded={searchOpen}
          aria-controls={searchOpen ? "code-history-filter" : undefined}
          onClick={() => searchOpen ? closeCodeHistorySearch() : setSearchOpen(true)}><Search size={18} /></button>}
      </div>
      {surface === "plugins" && <div ref={setPluginsLane} className="desktop-plugins-slot" />}
      {nativeImages && <ImageHistoryList workspace={images} onClose={() => setImagesOpen(false)} />}
      {chatRail && <ChatHistory key={`chat:${accountDraft}`} chat={chat} busy={chatAttachments.uploading} canModify={snapshot?.capabilities?.chatWrite === true}
        onImport={openImportedConversations} />}
      {nativeReview && !nativeImages && <ChatHistory key={`review:${accountDraft}`} chat={review} product="review"
        busy={reviewRun.running || reviewAttachments.uploading} canModify={!!snapshot?.capabilities?.review} />}
      {settingsView && <div className="settings-navigation">
        <nav aria-label="Tomverse">
          <span aria-hidden="true">Tomverse</span>
          {ACCOUNT_SETTINGS_TABS.map((tab) => <button key={tab} type="button" data-testid={`desktop-settings-${tab}`}
            aria-current={tab === settingsView || (importsOpen && tab === "data") ? "page" : undefined}
            onClick={() => openSettings(tab)}>{settingsCopy[tab]}</button>)}
        </nav>
        <nav aria-label="Tomverse Code">
          <span aria-hidden="true">Tomverse Code</span>
          {codeSettings.map(({ id, name }) => <button key={id} type="button"
            aria-current={id === settingsView || (id === "list" && cliSettingsProvider) ? "page" : undefined}
            disabled={id === "list" && !cliSettingsEnabled} onClick={() => openSettings(id)}>{name}</button>)}
        </nav>
      </div>}
      {surface === "code" && <>
        <button className="soft new-task" type="button" disabled={!canSwitchCodeTask} onClick={() => {
          setHistoryDraft(false);
          setModelId("");
          setRequesting(true);
          void act(() => window.desktop.newTask()).finally(() => {
            setRequesting(false);
            composer.current?.focus();
          });
        }}><Plus size={14} /> {copy.newTask}</button>
        {searchOpen && <input id="code-history-filter" className="history-search" aria-label={copy.filterHistory} autoFocus value={search}
          onChange={(event) => setSearch(event.currentTarget.value)} onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            event.preventDefault();
            closeCodeHistorySearch();
          }} />}
        <div className="projects">
          {snapshot?.codeProjects?.items.map((project) => <CodeSidebarProject key={JSON.stringify([accountDraft, project.id])}
            project={project} language={language} selected={selectedId === project.id} disabled={!canSwitchCodeTask}
            runs={snapshot.codeProjectRuns?.[project.id] ?? []} revision={snapshot.codeHistoryRevision} filter={historyFilter}
            onOpen={(item) => openSidebarProject(project.id, item)}>
            {selectedId === project.id ? currentHistory : undefined}
          </CodeSidebarProject>)}
          {snapshot?.project && !selectedId && <details open>
            <summary><Folder size={16} /> <span>{projectLabel}</span></summary>
            {currentHistory}
          </details>}
        </div>
        <CreateProjectMenu language={language} disabled={!canSwitchCodeTask} onOpened={codeProjectOpened} />
      </>}
      <div className="resize" role="separator" tabIndex={0} aria-label={copy.resizeHistory} aria-orientation="vertical"
        onPointerDown={resizeHistory} onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            setHistoryWidth((width) => Math.min(360, Math.max(168, width + (event.key === "ArrowRight" ? 12 : -12))));
          }
        }} />
    </aside>}
    <main className="work" onDragOver={(event) => {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault();
    }} onDrop={(event) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      if (nativeImages) return;
      if (nativeChat && !chat.sending) chatAttachments.onDrop(event);
      if (nativeReview && !reviewRun.running) reviewAttachments.onDrop(event);
    }}>
      <header className="header">
        <strong>{nativeImages ? (images.rows.find((row) => row.id === images.selected)?.title ?? chatCopy.imageWorkspace)
          : nativeChat ? (chat.selected ? chatTitle(chat.selected, language) : common.newChat)
          : nativeReview ? (review.selected ? chatTitle(review.selected, language) : chatCopy.newReview)
            : surface === "code" ? (task?.unreadable ? native.unreadableTask : selectedHistoryTitle || task?.title || copy.newCodeTask)
              : settingsTitle ?? names[surface]}</strong>
        <div className="header-tools">
          {selectedExcerpt && handoffSource && <button className="soft" type="button" disabled={busy || chat.sending || chat.writing}
            onMouseDown={(event) => event.preventDefault()} onClick={() => void handoffSelection()}>
            {handoffSource === "chat" ? filesCopy.useInCode : filesCopy.useInChat}
          </button>}
          {surface === "code" && snapshot?.project && <span className="project-label" title={snapshot.root ?? undefined}><Folder size={16} />{projectLabel}</span>}
          {surface === "code" && task?.worktree && <CodeWorkspaceDetails language={language} worktree={task.worktree} />}
          {surface === "code" && task?.id && task.savedLocally && snapshot?.history.some((row) => row.id === task.id) &&
            <details className="chat-conversation-actions">
              <summary className="icon" aria-label={copy.codeActions}><Ellipsis size={18} /></summary>
              <div className="chat-action-menu">
                <button type="button" disabled={busy} onClick={(event) => {
                  const menu = event.currentTarget.closest("details");
                  menu?.removeAttribute("open");
                  if (task.id) void deleteLocalTask(task.id, menu);
                }}>{native.deleteHistoryAccept}</button>
              </div>
            </details>}
          {surface === "code" && snapshot?.project && <ActivityControl snapshot={snapshot} language={language} modelId={selectedModel?.id} effort={effort}
            independentReview={engine.independentReview} onVisibilityChange={setGithubDialogOpen} />}
          {canShowTaskPanel && <button ref={taskPanelToggle} className="icon" type="button" data-testid="code-task-panel-toggle"
            aria-label={taskPanelOpen ? desktopTaskPanelCopy(language).hide : desktopTaskPanelCopy(language).show}
            aria-expanded={taskPanelOpen} aria-controls={taskPanelOpen ? TASK_PANEL_ID : undefined}
            onClick={() => taskPanelOpen ? closeTaskPanel() : setTaskPanel(true)}><PanelRight size={18} /></button>}
          {canShowTerminal && <button className="icon" type="button" aria-label={desktopTerminalCopy[language].title}
            aria-expanded={terminalOpen} aria-controls={terminalOpen ? "code-terminal-panel" : undefined}
            onClick={() => setTerminalPanel(!terminalOpen)}><SquareTerminal size={18} /></button>}
          {surface === "code" && snapshot?.project && !snapshot.remote && snapshot.draftNamespace && !busy &&
            <GitPanel key={"git:" + snapshot.draftNamespace + (task?.id ?? "new")} language={language} onVisibilityChange={setGithubDialogOpen} disabled={Boolean(busy)}
              models={snapshot.models ?? []} defaultModelId={selectedModel?.id} />}
          {(nativeChat || nativeReview) && <button className="soft chat-header-usage" type="button" title={usageLabel}
            onClick={() => openSettings("plan")}><ChartNoAxesColumnIncreasing size={15} aria-hidden="true" /> {usageLabel} {usageValue == null ? "—" : `${usageValue}%`}</button>}
          {canShowBrowser && <button className="icon browser-toggle" type="button" aria-label={codeBrowserLabel(language)} data-testid="browser-toggle"
            aria-expanded={browserOpen} aria-controls={browserOpen ? "code-browser-panel" : undefined}
            title={browserAgentWorking ? desktopCodeBrowserCopy[language].agentUsing : undefined}
            onClick={() => setOpenBrowserScope(browserOpen ? null : browserScope)}><Globe size={18} />
            {browserAgentWorking && <span className="browser-agent-dot" aria-hidden="true" />}</button>}
          <button className="icon" aria-label={theme === "dark" ? copy.useLight : copy.useDark} type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Moon size={17} /> : <Sun size={17} />}</button>
          <button ref={historyToggle} className="icon" type="button" aria-label={historyOpen ? copy.hideHistory : copy.showHistory}
            aria-expanded={historyOpen} aria-controls={historyOpen ? "desktop-history" : undefined}
            onClick={() => setHistoryOpen(!historyOpen)}><PanelLeft size={18} /></button>
          {settingsView ? <button className="icon" type="button" aria-label={common.close} onClick={closeSettings}><X size={18} /></button>
            : nativeChat && !nativeImages && chat.selected
              ? <ChatConversationActions key={chat.selected.id} chat={chat} canModify={snapshot?.capabilities?.chatWrite === true} />
              : nativeReview && review.selected
                ? <ChatConversationActions key={review.selected.id} chat={review} canModify={!!snapshot?.capabilities?.review} busy={reviewRun.running} />
              : <button className="icon" type="button" aria-label={copy.desktopSettings} onClick={() => openSettings()}><Ellipsis size={18} /></button>}
        </div>
      </header>
      {webView && <WebViewer state={webView} language={language} />}
      {handoffNotice && <p className="offline-notice" role="alert">
        {filesCopy[handoffNotice].replace("{limit}", MAX_HANDOFF_EXCERPT_CHARACTERS.toLocaleString(language))}
      </p>}
      {!online && (surface === "code" || nativeChat || nativeReview) && <p id="desktop-offline" className="offline-notice" role="status">
        {copy.offline}
      </p>}
      <div className="code-with-browser"><div className={surface === "code" ? "code-column" : "work-main"}>{surface === "code" ? <>
        <div className="scroll" ref={scroll} onScroll={(event) => {
          const pane = event.currentTarget;
          const viewport = scrollViewport.current;
          // Reflow can dispatch a scroll event before the resize observer restores the tail.
          if (!viewport || viewport.width !== pane.clientWidth || viewport.height !== pane.clientHeight) return;
          nearBottom.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 48;
        }}>
          <div className="content">
            {task ? <TaskConversation task={task} models={task.execution?.executionMode === "tomverse_api" || task.continuation?.stage === "started" ? snapshot?.models ?? [] : models}
              language={language} openSettings={() => openSettings("execution")} onRewound={surface === "code" ? changeDraft : undefined} insertReview={surface === "code" && !snapshot?.remote ? insertIntoDraft : undefined} openProposedTask={surface === "code" ? (text) => void openProposedTask(text) : undefined} showPanel={showTaskPanel}
              engine={surface === "code" ? <CodeEngineBar task={task} language={language} idle={!busy && online} /> : null} /> : !pendingCode && <section className="welcome">
              <h2>{copy.build}</h2>
              {snapshot?.project && <div className="project-picker">
                <span className="project-label" title={snapshot.root ?? undefined}><Folder size={16} />{projectLabel}</span>
                {!snapshot.remote && <span>{copy.localProject}</span>}
              </div>}
              {snapshot?.remoteEnabled && <RemoteProjectPicker language={language} disabled={Boolean(busy)} />}
            </section>}
            {pendingCode && <ol className="thread code-thread" data-testid="pending-code-send">
              <li className="entry entry--user"><div>{pendingCode.text}
                {!!pendingCode.references.length && <ul className="saved-attachments" aria-label={copy.savedReferences}>
                  {pendingCode.references.map(reference => <CodeReferenceItem key={reference.id} reference={reference} copy={copy} source="draft" id={reference.id} />)}
                </ul>}
              </div></li>
              <li className="task-status-label" role="status"><LoaderCircle className="code-running-spinner" size={15} aria-hidden="true" />
                {pendingCode.queued ? copy.queuedFollowUp : copy.starting}</li>
            </ol>}
            {snapshot?.taskApproval && !snapshot.taskApproval.inlineCodeApproval && <ApprovalCard key={snapshot.taskApproval.id} request={snapshot.taskApproval}
              language={language} onReview={(id) => window.desktop.reviewTaskApproval(id)} />}
          </div>
        </div>
        {terminalOpen && <CodeTerminal key={terminalTask ?? "new"} language={language} task={terminalTask}
          enabled={snapshot?.codeTerminal?.enabled === true} onClose={() => setTerminalPanel(false)}
          onAddToPrompt={(text) => changeDraft(prompt.trimEnd() ? prompt.trimEnd() + "\n\n" + text : text)} />}
        <div className="composer-slot">
          {snapshot?.taskApproval?.inlineCodeApproval && !webView && !settingsView && !githubDialogOpen && !taskDrawerShowing &&
            <CodeApprovalSlot key={snapshot.taskApproval.id} request={snapshot.taskApproval} language={language} />}
          {alertText && <p className="notice" role="alert">{alertText}</p>}
          {task && surface === "code" && <BackgroundPanel task={task} language={language} live={!!snapshot?.busy && task.execution?.executionMode === "tomverse_api"} />}
          {task && surface === "code" && <OrchestrationPanel task={task} language={language} live={!!snapshot?.busy && task.execution?.executionMode === "tomverse_api"} />}
          {task && surface === "code" && <SubagentPanel task={task} language={language} />}
          {surface === "code" && <CodeComputer language={language} />}
          {task?.id && !task.liveCli && surface === "code" && <QueuePanel items={task.queued ?? []} language={language} live={!!queueTarget}
            hint={queueTarget ? desktopCodeEngineCopy[language].queueHint : desktopCodeEngineCopy[language].queueLeft}
            run={(operation) => window.desktop.queueMessage(task.id!, operation)} />}
          {cliQueueKey && surface === "code" && <QueuePanel key={cliQueueKey} items={cliQueueItems} language={language} live
            hint={cliStep === "hold" ? desktopCodeEngineCopy[language].queueHeld : desktopCodeEngineCopy[language].queueCliHint}
            run={(operation) => changeCliItems(cliQueueKey, operation)}
            sendNow={{ label: snapshot?.busy ? desktopCodeEngineCopy[language].queueStopAndSend : desktopCodeEngineCopy[language].sendNow,
              disabled: requesting || !online || cliQueueStarting || (!snapshot?.busy && (!continueLiveCliId || sshGrantMissing)), send: sendCliNow }} />}
          {(historyDraft || task?.liveCli) && !busy && !unresolvedApiTask && !waitingForAnswer && !continueApi && !apiHandoffNeedsChoice && !continueLiveCliId && <p className="notice">{copy.newHistoryRequest}</p>}
          {snapshot?.remote && <RemoteProjectStatus language={language} remote={snapshot.remote} />}
          <CodeDelegationPanel key={accountDraft} language={language} ssh={snapshot?.remoteEnabled === true && Boolean(snapshot.remote)}
            remote={snapshot?.remote} grants={snapshot?.delegations ?? []}
            form={delegationForm} setForm={setDelegationForm} busy={Boolean(busy)}
            onSshGranted={keepDraftAfterSshGrant} />
          <div className="code-readiness">
            <span id="code-readiness" role="status">
              {needsCodeProject ? copy.chooseProjectToSend : codeStatus}
            </span>
            {needsCodeProject && <span>{codeStatus}</span>}
            {canReloadCatalog && <button className="soft" type="button" onClick={() => {
              composer.current?.focus();
              void act(() => window.desktop.retryCodeCatalog());
            }}>{copy.reloadCodeModels}</button>}
            {canChooseApi && <button className="soft" type="button" onClick={() => {
              composer.current?.focus();
              setApiHandoffTask(task?.id ?? null);
              void act(() => window.desktop.setCodeExecutionPreference("tomverse_api"));
            }}>{executionCopy.useApi}</button>}
            {!busy && !pausedForInput && online && tomverseRoute && snapshot?.providerCliExec?.length && (task?.liveCli || task?.canContinueConversation) ?
              <button className="soft" type="button" onClick={() => {
                setApiHandoffTask(null);
                void act(() => window.desktop.setCodeExecutionPreference("provider_cli"));
              }}>{executionCopy.providerCli}</button> : null}
            {!busy && online && needsCodeConnection && account?.stage !== "unavailable" &&
              <button className="soft" type="button" onClick={() => {
                const connected = account?.stage === "connected";
                connectionHeading.current = connected ? "desktop-code-key" : "desktop-account";
                openSettings(connected ? "developer" : "account");
              }}>
                {account?.stage === "connected" ? copy.connectCodeKey : controls.account}
              </button>}
          </div>
          {surface === "code" && task && snapshot && isApiRecovery(task) &&
            <CodeRecoveryCard key={`${snapshot.draftNamespace}:${task.id}:${task.status}:${task.transmission.at(-1)?.seq}`}
              task={task} state={snapshot} language={language} disabled={!online || requesting || Boolean(busy) || Boolean(codeHandoff && task.status !== "unknown")} />}
          <form ref={composerForm} className="composer" onSubmit={send} aria-label={copy.codeComposer}>
            <SlashMenu menu={slashMenu} language={language} />
            <div className="code-composer-body">
              {codeHandoff && <HandoffDraft handoff={codeHandoff} busy={Boolean(busy)} language={language} />}
              <textarea ref={composer} aria-label={copy.codeRequest} aria-describedby={online ? "code-readiness" : "desktop-offline"}
                placeholder={nextStepText && !dispatchingCode ? `${nextStepText}  [${desktopNextStepCopy[language].hint}]` : task ? copy.followUp : copy.firstRequest}
                value={hidingDraft ? "" : prompt} readOnly={hidingDraft}
                onChange={(event) => changeDraft(event.currentTarget.value)} maxLength={MAX_CODE_PROMPT_CHARACTERS}
                onPaste={(event) => {
                  if (hidingDraft) return;
                  const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
                  // A saved conversation can carry these project references with the next turn.
                  if (!images.length || !snapshot?.draftNamespace || !snapshot.root || snapshot.remote) return;
                  // Copied text still pastes as text; only an image-only paste is taken over.
                  if (!event.clipboardData.getData("text/plain")) event.preventDefault();
                  void attachPastedImages(images);
                }}
                onKeyDown={(event) => {
                  if (slashMenu.onKeyDown(event)) return;
                  const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
                  if (nextStepText && !dispatchingCode && !composing && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
                    if (event.key === "Tab") { event.preventDefault(); changeDraft(nextStepText); return; }
                    if (event.key === "Escape") { event.preventDefault(); setDismissedNextStep(nextStepScope); return; }
                  }
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                    event.preventDefault(); event.currentTarget.form?.requestSubmit();
                  }
                }} />
              {!hidingDraft && !!codeReferences.length && <ul className="attachment-draft" aria-label={copy.projectReferences}>
                {codeReferences.map((reference) => <CodeReferenceItem key={reference.id} reference={reference} copy={copy} source="draft" id={reference.id}>
                  <button className="icon" type="button" disabled={requesting} aria-label={copy.removeReference.replace("{path}", () => reference.path)}
                    onClick={() => void act(async () => {
                      await window.desktop.removeCodeReference(reference.id);
                      setCodeReferences((current) => current.filter(({ id }) => id !== reference.id));
                    })}><X size={13} /></button>
                </CodeReferenceItem>)}
              </ul>}
              {!hidingDraft && <PromptAttachmentChips scope={attachmentScope} language={language} disabled={Boolean(busy)} />}
            </div>
            <div className="composer-actions">
              {snapshot?.draftNamespace && !snapshot.remote && <details className="model-menu code-attach-menu">
                <summary className="icon" aria-label={copy.attachReferences}><Plus size={18} /></summary>
                <div className="model-popover">
                  <button className="soft" type="button" disabled={busy || pausedForInput || codeReferences.length >= MAX_CODE_REFERENCES}
                    onClick={(event) => void attachCodeReferences("file", event.currentTarget)}><File size={15} /> {copy.attachFiles}</button>
                  <button className="soft" type="button" disabled={busy || pausedForInput || codeReferences.length >= MAX_CODE_REFERENCES}
                    onClick={(event) => void attachCodeReferences("folder", event.currentTarget)}><Folder size={15} /> {copy.attachFolders}</button>
                </div>
              </details>}
              <CodeProjectPicker language={language} view={snapshot?.codeProjects} label={projectLabel} disabled={!canSwitchCodeTask || pausedForInput}
                hasTask={Boolean(task)} cloudOffered={snapshot?.capabilities?.cloudExecution === true} remoteOpen={Boolean(snapshot?.remote)}
                openIsGit={snapshot?.remote || !snapshot?.root ? null : snapshot.codeGitWorkspace ? snapshot.codeGitWorkspace.kind === "git" : null}
                remoteEnabled={snapshot?.remoteEnabled === true} onOpened={codeProjectOpened} onOpenCloud={() => openSettings("execution")} />
              {snapshot?.root && !snapshot.remote && <WorktreeToggle language={language} git={snapshot.codeGitWorkspace} choice={workspaceChoice}
                disabled={Boolean(busy || pausedForInput)} reason={codeMode !== "agent" ? "readOnly" : codeRoute.executionMode !== "tomverse_api" ? "apiOnly" : null}
                select={(choice) => setWorkspaceSelection({ key: workspaceKey, choice })}
                onRemember={(on) => { const id = snapshot.codeProjects?.selectedId; if (id) void window.desktop.codeProjects({ action: "set-worktree", id, worktree: on }); }} />}
              {snapshot?.projectPermissionProfile && codeMode === "agent" && codeRoute.executionMode === "tomverse_api" &&
                <PermissionProfileSelect profile={snapshot.projectPermissionProfile} language={language} disabled={busy || pausedForInput} act={act} />}
              <ComposerPermission view={snapshot?.permissions} language={language} apiRoute={codeRoute.executionMode === "tomverse_api" || liveCli} cliRoute={liveCli} cliProvider={selectedCli ?? undefined}
                activeCliPermission={snapshot?.busy && task?.liveCli && ["starting", "running", "approval", "stopping"].includes(task.status) ? task.liveCliPermission : undefined}
                readOnlyOnly={Boolean(cliFixtureModel && !snapshot?.nativeFixtureEdits)}
                running={Boolean(snapshot?.busy)} disabled={Boolean(requesting)} />
              {codeHistoryControl}
              {pluginNamespace && <CodePluginPicker key={pluginNamespace} language={language} value={pluginConnectionId ?? ""}
                disabled={Boolean(busy || pausedForInput || canFollowUp)} select={(id) => setCodePlugin(id ? { id, namespace: pluginNamespace } : undefined)} />}
              <div className="spacer" />
              {(composerModelId || !catalogUnavailable) && <CodeModelPicker account={accountDraft} language={language} label={copy.modelEffort}
                models={models} selectedId={composerModelId} name={composerModelName}
                detail={composerEffort !== "default" ? ` · ${effortLabel(language, composerEffort)}` : undefined}
                disabled={taskSelectionLocked || requesting} onSelect={setModelId}
                effort={<>
                  <label>{copy.reasoningEffort} <select aria-label={copy.reasoningEffort} value={composerEffort} disabled={busy || taskSelectionLocked || cliRoute}
                    onChange={(event) => setEffort(event.currentTarget.value as StartInput["effort"])}>
                    {effortOptions(selectedModel?.efforts, composerEffort).map((value) => <option value={value} key={value}>{effortLabel(language, value)}</option>)}
                  </select></label>
                  {!taskSelectionLocked && !cliRoute && effort !== "default" && selectedModel && selectedModel.id !== SMART_ADAPTIVE_MODEL_ID && !selectedModel.efforts.includes(effort) &&
                    <small>{copy.effortFallback}</small>}
                </>} />}
              {snapshot?.dictationAvailable && snapshot.draftNamespace && <DraftDictation language={language} disabled={busy}
                maxLength={MAX_CODE_PROMPT_CHARACTERS} scope={snapshot.draftNamespace + ":" + (task?.id ?? "new")} draft={prompt} setDraft={changeDraft} />}
              {codeMode === "ask" && snapshot?.draftNamespace && <ChatDraftPlace language={language}
                draft={prompt} setDraft={changeDraft} maxLength={MAX_CODE_PROMPT_CHARACTERS} disabled={Boolean(busy || pausedForInput)} />}
              {queueTarget && <button className="soft" type="button" disabled={!canQueue} onClick={() => void queueDraft()}>
                {desktopCodeEngineCopy[language].queueAdd}</button>}
              {/* With an empty draft, a spoken instruction takes the Send button's place. Approvals stay on screen: nothing is approved by voice. */}
              {snapshot?.dictationAvailable && snapshot.draftNamespace && !prompt.trim() && !codeHandoff && online && snapshot.root && !requesting
                ? <DraftDictation language={language} disabled={false} maxLength={MAX_CODE_PROMPT_CHARACTERS}
                  scope={snapshot.draftNamespace + ":command:" + (task?.id ?? "new")} draft={prompt} setDraft={changeDraft}
                  onCommand={speakCode} />
                : <button className="send" type="submit" aria-label={cliQueueTarget ? desktopCodeEngineCopy[language].queueAdd
                    : snapshot?.busy || pausedForInput || continueApi ? copy.sendFollowUp : copy.sendCode}
                  title={queueTarget ? desktopCodeEngineCopy[language].sendNow : cliQueueTarget ? desktopCodeEngineCopy[language].queueCliHint : undefined}
                  disabled={!canSendCode && !(canQueue && !!task?.pendingFollowUp) && !canCliQueue}><ArrowUp size={19} /></button>}
              {snapshot?.busy && <button className="icon stop" type="button" aria-label={copy.stopCode} onClick={() => void act(() => window.desktop.stop())}><Square size={15} /></button>}
            </div>
          </form>
        </div>
      </> : nativeImages ? <ImageWorkspace key={images.seedVersion} workspace={images} capability={imageCapability} />
        : nativeChat ? <>{reviewReference && <div className="review-reference" role="status">
          <p>{reviewCopy.referencePrompt}</p>
          <button className="primary" type="button" onClick={() => {
            const previous = chat.newDraft().trimEnd() || chat.draft.trimEnd();
            const combined = previous ? `${previous}\n\n${reviewReference}` : reviewReference;
            setReviewReference("");
            void chat.open(null).then(() => chat.setDraft(combined));
          }}>{reviewCopy.addToDraft}</button>
          <button className="soft" type="button" onClick={() => setReviewReference("")}>{reviewHandoff.cancel}</button>
        </div>}<ChatWorkspace chat={chat} chatWrite={snapshot?.capabilities?.chatWrite === true}
        autoOffered={snapshot?.capabilities?.autoSelection === true} preferredModelId={accountModels?.[0]}
        plan={(usage?.account === accountDraft ? usage?.plan : undefined) ?? snapshot?.capabilities?.review?.plan ?? "Free"}
        imageCapability={imageCapability} onModelImage={openImageModel} onAutoImage={openAutoImage}
        deepResearch={snapshot?.capabilities?.deepResearch} composerTools={snapshot?.capabilities?.composerTools} searchReadiness={snapshot?.capabilities?.searchReadiness}
        connectors={snapshot?.capabilities?.chatPlugin === true} onManageConnectors={() => select("plugins")}
        onImport={openImportedConversations}
        onCompare={snapshot?.capabilities?.review ? (prompt, id) => void act(() => compareFromChat(prompt, id)) : undefined}
        starters={snapshot?.capabilities?.chatStarters} attachments={chatAttachments} online={online}
        dictation={snapshot?.dictationAvailable === true} voiceConversation={snapshot?.capabilities?.voiceConversation}
        deviceLocation={snapshot?.chatLocationAvailable === true}
        handoff={handoff?.target === "chat" ? handoff : undefined} /></> : nativeReview ? <ReviewWorkspace history={review}
          capability={snapshot?.capabilities?.review ?? null} run={reviewRun} preferredModelIds={accountModels}
          analysisEnabled={snapshot?.capabilities?.reviewAnalysis} searchReadiness={snapshot?.capabilities?.searchReadiness}
          imageCapability={imageCapability} onModelImage={openImageModel} onAutoImage={openAutoImage}
          onFollowUp={snapshot?.capabilities?.chatWrite ? openReviewReference : undefined}
          attachments={reviewAttachments} online={online} dictation={snapshot?.dictationAvailable === true}
          composerTools={snapshot?.capabilities?.reviewTools} deviceLocation={snapshot?.chatLocationAvailable === true}
          deepResearch={snapshot?.capabilities?.reviewDeepResearch}
          connectors={snapshot?.capabilities?.reviewPlugin === true} onManageConnectors={() => select("plugins")}
          onImageStarter={imageCapability ? openImageStarter : undefined}
          onImages={(offer) => { images.offerImages(offer); setImagesOpen(true); }} />
        : <div className="scroll"><div className="content">
        {settingsView ? cliSettingsOpen && cliSettingsEnabled && snapshot
          ? <ProviderCliSettings language={language} paths={snapshot.cliPaths} supportedPaths={snapshot.supportedCliPaths}
            provider={cliSettingsProvider}
            goTo={setSettingsView} authFixture={snapshot.cliAuthFixture} protocolCheckAvailable={snapshot.cliProtocolCheckAvailable}
            zai={snapshot.capabilities?.providerCliExec ? { key: snapshot.zaiKey } : undefined} />
          : settingsView === "execution" ? <CodeExecutionSettings key={snapshot?.codeFallback?.scope ?? "disconnected"}
            snapshot={snapshot} language={language} actionFailed={notice === "actionFailed"} act={act}
            engine={engine} changeEngine={changeEngine} />
          : <section className="execution-settings settings">
          <h2 id={settingsView === "account" ? "desktop-account" : undefined} tabIndex={-1}>{settingsTitle}</h2>
          {settingsView === "permissions" && <div className="desktop-setting-section">
            {snapshot?.projectPermissionProfile
              ? <PermissionProfileSelect profile={snapshot.projectPermissionProfile} language={language} disabled={busy} act={act} />
              : <span className="permission"><ShieldCheck size={15} aria-hidden="true" /> {copy.manual}</span>}
            <PermissionSettings view={snapshot?.permissions} language={language} act={act} />
          </div>}
          {settingsView === "local-history" && <>
            <div className="execution-setting-row">
              <div>{fixtureHistoryControl}<small>{privacyCopy.historyDetail}</small></div>
              <button className="soft" type="button" onClick={openCodeHistory}>{privacyCopy.manageHistory}</button>
            </div>
            {snapshot?.capabilities?.codeTaskTitle && <div className="execution-setting-row">
              <label><input type="checkbox" checked={snapshot.codeTaskTitles === true}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  void act(() => window.desktop.setCodeTaskTitles(enabled));
                }} /> {desktopCodeShareCopy[language].automaticTitles}
                <small>{desktopCodeShareCopy[language].automaticTitlesDetail}</small>
              </label>
            </div>}
            {snapshot?.capabilities?.codeTaskShareManagement && <div className="execution-setting-row">
              <CodeSharedLinks language={language} key={accountDraft} />
            </div>}
          </>}
          {settingsView === "account" && <section className="desktop-setting-section">
          <h3>{controls.account}</h3>
          {account?.detail && <p role="status">{native[account.detail]}</p>}
          {account?.stage === "connected" ? <>
            <p role="status">{controls.connectedAs.replace("{account}", () => account.label)}</p>
            {account.storage === "session" && <p>{controls.sessionStorage}</p>}
            <button className="soft" type="button" onClick={() => void act(() => window.desktop.signOut())}>{controls.signOut}</button>
          </> : account?.stage === "restoring" ? <p role="status">{controls.restoring}</p>
            : account?.stage === "signing-out" ? <p role="status">{controls.signingOut}</p>
            : account?.stage === "waiting" ? <>
              <p role="status">{controls.continueSignin}</p>
              <button className="soft" type="button" onClick={() => void act(() => window.desktop.cancelSignIn())}>{controls.cancelSignin}</button>
            </> : <>
              {account?.stage === "failed" && <p role="alert">{controls.signinFailed}</p>}
              {account?.stage === "expired" && <p role="status">{controls.sessionExpired}</p>}
              {account?.stage === "unavailable" ? <p>{controls.signinUnavailable}</p>
                : <button className="soft" type="button" disabled={!account} onClick={() => void act(() => window.desktop.signIn())}>
                  <ExternalLink size={16} /> {controls.signInBrowser}
                </button>}
            </>}
          </section>}
          {accountPanel && account?.stage === "connected" && <AccountSettings key={settingsAccount}
            tab={accountPanel} language={language} onApply={applyAccountPreferences} onContinue={openImportedConversation}
            onOpenImports={() => openSettings("imports")} onBackToData={() => openSettings("data")} />}
          {account?.stage !== "connected" && settingsView === "preferences" &&
            <LocalPreferences language={language} theme={theme} setLanguage={next => void act(() => window.desktop.setLanguage(next))} setTheme={setTheme} />}
          {account?.stage !== "connected" && settingsView === "ai" && <LocalMemoryPrivacy language={language} openHistory={openCodeHistory} />}
          {settingsView === "preferences" && <section className="desktop-setting-section">
          {snapshot?.codeNotifications.available && <label className="code-retention">
            <input type="checkbox" checked={snapshot.codeNotifications.enabled} onChange={(event) => {
              const enabled = event.currentTarget.checked;
              void act(() => window.desktop.setCodeNotifications(enabled));
            }} />
            {controls.notifyCode}
          </label>}
          <h3>{controls.updates}</h3><p>Tomverse Desktop {snapshot?.version}</p>
          <p role="status">{update?.detail ? native[update.detail]
            : update?.stage === "ready" ? controls.updateReady : update?.stage === "downloading" ? controls.updateDownloading
              : update?.stage === "checking" ? controls.updateChecking : ""}</p>
          {update?.stage === "ready"
            ? <button className="soft" disabled={busy} onClick={() => void act(() => window.desktop.installUpdate())}>{controls.restartUpdate}</button>
            : <button className="soft" disabled={update?.stage !== "idle" && update?.stage !== "failed"} onClick={() => void act(() => window.desktop.checkUpdate())}>{controls.checkUpdates}</button>}
          {busy && update?.stage === "ready" && <p>{controls.restartWait}</p>}
          </section>}
          {settingsView === "developer" && account?.stage === "connected" && (codeKey?.stage === "account"
            ? <section className="desktop-setting-section" data-testid="desktop-code-account">
              <h3 id="desktop-code-key" tabIndex={-1}>Tomverse Code</h3>
              <p>{controls.codeAccount}</p>
              {codeCatalog === "planRequired" && <p role="status">{native.codePlanRequired}</p>}
              {codeCatalog === "failed" && <p role="status">{native.codeCatalogFailure}</p>}
            </section>
            : <section className="desktop-setting-section">
            <h3 id="desktop-code-key" tabIndex={-1}>{controls.codeKey}</h3>
            {codeKey?.stage === "connected" && <p>{(codeKey.storage === "session" ? controls.sessionKey : controls.connectedAs)
              .replace("{account}", () => codeKey.prefix)}</p>}
            {codeKey?.detail && <p role="status">{native[codeKey.detail]}</p>}
            {codeCatalog === "planRequired" && <p role="status">{native.codePlanRequired}</p>}
            {codeCatalog === "failed" && <p role="status">{native.codeCatalogFailure}</p>}
            <button className="soft" type="button" disabled={busy || codeKey?.stage === "checking"}
              onClick={() => void act(() => window.desktop.connectCopiedCodeKey())}>
              {codeKey?.stage === "checking" ? controls.checkingKey : controls.connectCopiedKey}
            </button>
          </section>)}
        </section> : surface === "plugins" && account?.stage === "connected" && snapshot?.capabilities?.plugins
          ? <ConnectorWorkspace key={account.label} language={language} lane={historyOpen ? pluginsLane : null} /> : <section className="welcome" data-testid="desktop-surface-unavailable">
          <h2>{names[surface]}</h2>{surface === "plugins" ? account?.stage === "connected" && <p>{mcpConnectorCopy[language].disabled}</p>
            : surface !== "chat" && <p>{copy.unavailable}</p>}
          {surface === "chat" && snapshot?.capabilities?.autoSelection && <p>{copy.autoOffered}</p>}
          {(surface === "chat" || surface === "settings" || account?.stage !== "connected") &&
            <button className="soft" type="button" onClick={() => openSettings("account")}>{controls.signIn}</button>}
        </section>}
        {alertText && <p className="notice" role="alert">{alertText}</p>}
      </div></div>}
      </div>{taskPanelOpen && task && <TaskSidePanel key={task.id ?? "new"} task={task} language={language} mode={panelMode} onClose={closeTaskPanel}
        models={task.execution?.executionMode === "tomverse_api" || task.continuation?.stage === "started" ? snapshot?.models ?? [] : models}
        pullRequest={historyRow?.pullRequest}
        linkedPulls={task.id && task.savedLocally && !busy && historyRow ? <TaskGithubPulls key={snapshot!.draftNamespace + task.id} language={language}
          onVisibilityChange={setGithubDialogOpen} scope={attachmentScope} emptyText={historyRow.pullRequest ? undefined : desktopTaskPanelCopy(language).noPulls} /> : undefined} />}
      {browserMounted && <CodeBrowser language={language}
        // Only Code has an agent, a composer for element comments and a task to share a page with.
        canShare={surface === "code" && snapshot?.codeBrowserInspection === true && task?.status === "running"}
        agentTools={snapshot?.codeBrowserAgent === true}
        agentLive={surface === "code" && (task?.status === "running" || task?.status === "approval")}
        onAttachComments={surface === "code" ? (block) => changeDraft(appendElementComments(prompt, block).slice(0, MAX_CODE_PROMPT_CHARACTERS)) : undefined}
        hidden={!canShowBrowser || (historyOpen && matchMedia(compactHistoryQuery).matches)} occluded={githubDialogOpen || webView !== null || taskDrawerShowing} onClose={() => setOpenBrowserScope(null)} />}
      <WorkspaceContextMenu language={language} messageAt={codeMessageAt}
        openInPane={canShowBrowser ? (url) => { setOpenBrowserScope(browserScope); requestBrowserOpen(url); } : undefined} />
      </div>
    </main>
  </div>;
}

function CodeApprovalSlot({ request, language }: { request: ApprovalRequest; language: Language }) {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = slot.current;
    if (!element) return;
    const update = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const bounds = x >= 0 && y >= 0 && width && height ? { x, y, width, height } : null;
      void window.desktop.layoutCodeApproval(request.id, bounds).catch(() => {});
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    window.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      void window.desktop.layoutCodeApproval(request.id, null).catch(() => {});
    };
  }, [request.id]);
  return <div className="code-approval-slot" ref={slot} data-testid="code-approval-slot"
    aria-label={desktopControlsCopy[language].reviewAction} />;
}

function Approval() {
  const [request, setRequest] = useState<ApprovalRequest | null>(null);
  const language = request?.language ?? readLanguage();
  const copy = desktopControlsCopy[language];
  useEffect(() => {
    applyTheme(localStorage.getItem("tomverse.theme") === "light" ? "light" : "dark");
    void window.approvalHost.approval().then(setRequest, () => setRequest(null));
  }, []);
  useLayoutEffect(() => { document.documentElement.lang = language; }, [language]);
  if (!request) return <main className="approval"><h1>{copy.reviewAction}</h1><p>{copy.waitingForApproval}</p></main>;
  return <main className={request.decisionDelayMs !== undefined ? "approval code-approval-view" : "approval"}><ApprovalCard request={request} language={language}
    onDecision={(decision) => window.approvalHost.decide(decision)} /></main>;
}

function ApprovalCard({ request, language, onReview, onDecision }: {
  request: ApprovalRequest;
  language: Language;
  onReview?: (id: string) => Promise<boolean>;
  onDecision?: (decision: Decision) => Promise<boolean>;
}) {
  const [answering, setAnswering] = useState(false);
  const [settling, setSettling] = useState(!!request.decisionDelayMs);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!request.decisionDelayMs) return;
    const timer = window.setTimeout(() => setSettling(false), request.decisionDelayMs);
    return () => window.clearTimeout(timer);
  }, [request.decisionDelayMs]);
  const copy = desktopControlsCopy[language];
  const native = desktopNativeCopy[language];
  const engineCopy = desktopCodeEngineCopy[language];
  const extensionsCopy = desktopLocalExtensionsCopy[language];
  const inlineCard = useRef<HTMLElement>(null);
  const inline = Boolean(onReview);
  const compactCommand = request.decisionDelayMs !== undefined && !!request.command;
  useEffect(() => { if (inline) inlineCard.current?.scrollIntoView({ block: "nearest" }); }, [inline]);
  async function decide(action: "once" | "run" | "deny") {
    setAnswering(true);
    try {
      if (!await onDecision?.({ id: request.id, action, ...(action === "deny" && request.codeReply && note.trim() ? { note: note.trim() } : {}) })) setAnswering(false);
    } catch { setAnswering(false); }
  }
  return <section ref={inlineCard} className={inline ? "approval-card inline-approval" : "approval-card"}
    aria-label={copy.reviewAction} data-testid={inline ? "inline-approval" : undefined}>
    <header><ShieldCheck size={24} /><h1>{request.projectWrite ? native.cliProjectWriteTitle : copy.reviewAction}</h1></header>
    <div className="approval-content">
      {!compactCommand && request.task && <p className="approval-origin" data-testid="approval-origin">
        {desktopParallelCopy[language].approvalFrom.replace("{kind}", kindLabel(desktopParallelCopy[language], request.task.kind)).replace("{title}", request.task.title)}
        <br />{desktopParallelCopy[language].approvalFolder}: <code>{request.task.folder}</code>
      </p>}
      {request.liveCliPermission && <p className="approval-origin">{runningPermissionLabel(language, request.liveCliPermission)}</p>}
      {!compactCommand && <><p><strong>{request.tool}</strong></p><p><code>{request.root}</code></p></>}
      {request.remote && <RemoteApprovalNote language={language} remote={request.remote} />}
      {request.credentialNamed && <p role="note" data-testid="approval-credential-named"><strong>{engineCopy.approvalCredentialNamed}</strong></p>}
      {request.projectWrite && <p role="note">{native.cliProjectWriteDetail}</p>}
      {!compactCommand && request.explanation && <p>{request.explanation}</p>}
      {request.origin && <ApprovalOrigin origin={request.origin} language={language} />}
      {request.web && <section aria-label={request.tool === "browser_navigate" ? engineCopy.approvalBrowserOpenHeading : engineCopy.approvalWebHeading}>
        <h2>{request.tool === "browser_navigate" ? engineCopy.approvalBrowserOpenHeading : engineCopy.approvalWebHeading}</h2>
        <dl>
          <dt>{engineCopy.approvalWebHost}</dt><dd><code>{request.web.host}</code></dd>
          <dt>{engineCopy.approvalWebAddress}</dt><dd><code>{request.web.url}</code></dd>
        </dl>
        <p role="note">{request.tool === "browser_navigate" ? engineCopy.approvalBrowserOpenNote : engineCopy.approvalWebNote}</p>
      </section>}
      {request.envGrant && <section aria-label={engineCopy.approvalEnvHeading} data-testid="approval-env-grant">
        <h2>{engineCopy.approvalEnvHeading}</h2>
        <ul>{request.envGrant.names.map((name) => <li key={name}><code>{name}</code></li>)}</ul>
        <p role="note">{engineCopy.approvalEnvNote}</p>
        <p>{request.envGrant.reason}</p>
      </section>}
      {request.credentialStart && <section aria-label={engineCopy.approvalCredentialStartHeading} data-testid="approval-credential-start">
        <h2>{engineCopy.approvalCredentialStartHeading}</h2>
        <ul>{request.credentialStart.paths.map((path) => <li key={path}><code>{path}</code></li>)}</ul>
        {request.credentialStart.more > 0 && <p>{engineCopy.approvalCredentialStartMore.replace("{count}", String(request.credentialStart.more))}</p>}
        <p role="note">{engineCopy.approvalCredentialStartNote.replace("{cli}", request.credentialStart.cli)}</p>
      </section>}
      {request.webSearch && <section aria-label={engineCopy.approvalWebSearchHeading} data-testid="approval-web-search">
        <h2>{engineCopy.approvalWebSearchHeading}</h2>
        <dl>
          {request.webSearch.queries.map((query, index) => <Fragment key={index}><dt>{engineCopy.approvalWebSearchQuery}</dt><dd><code>{query}</code></dd></Fragment>)}
        </dl>
        <p role="note">{engineCopy.approvalWebSearchNote}</p>
      </section>}
      {request.browser && <ApprovalBrowser browser={request.browser} copy={engineCopy} />}
      {request.computer && <ApprovalComputer computer={request.computer} language={language} />}
      {request.mcp && <section aria-label={extensionsCopy.approvalHeading}>
        <h2>{extensionsCopy.approvalHeading}</h2>
        <dl>
          <dt>{extensionsCopy.approvalServer}</dt><dd><code>{request.mcp.server}</code></dd>
          <dt>{extensionsCopy.approvalTool}</dt><dd><code>{request.mcp.tool}</code></dd>
          <dd>{request.mcp.scope === "project" ? extensionsCopy.approvalScopeProject : extensionsCopy.approvalScopeUser}</dd>
          <dt>{extensionsCopy.approvalArguments}</dt><dd><pre>{request.mcp.args}</pre></dd>
        </dl>
        <p role="note">{extensionsCopy.approvalNote}</p>
      </section>}
      {request.gitEnable && <p>{desktopGitCopy[language].agentToggle}</p>}
      {request.git && <GitApprovalSection git={request.git} language={language} />}
      {request.command && <section aria-label={copy.commandDetails}>
        <h2>{copy.exactCommand}</h2>
        {request.liveCliPermission === "allow_all" && <p role="note">{native.cliAllowAllCommandsAsk}</p>}
        <pre>{request.command.display}</pre>
        {/* A card that names a credential keeps its details open, inline too: the path it names may sit only in the arguments. */}
        <details open={request.inlineCodeApproval && !request.credentialNamed ? undefined : true} className="approval-command-context">
          <summary>{copy.commandDetails}</summary>
          <dl>
          <dt>{copy.executable}</dt><dd><code>{request.command.file}</code></dd>
          <dt>{copy.arguments}</dt><dd><pre>{JSON.stringify(request.command.args, null, 2)}</pre></dd>
          <dt>{copy.workingDirectory}</dt><dd><code>{request.command.cwd}</code></dd>
          <dt>{copy.environment}</dt><dd><code>{request.command.env.join(", ") || copy.none}</code></dd>
          <dt>{copy.timeout}</dt><dd>{request.command.background ? engineCopy.approvalNoTimeout : `${request.command.timeoutMs} ms`}</dd>
          </dl>
          {compactCommand && request.explanation && <p>{request.explanation}</p>}
        </details>
        {request.command.background && <p role="note"><strong>{engineCopy.approvalBackground}</strong></p>}
        {request.outsideSandbox && <p role="note" data-testid="approval-outside-sandbox"><strong>{engineCopy.approvalOutsideSandbox}</strong></p>}
      </section>}
      {request.files?.map((file) => <section key={file.path} className="diff" aria-label={file.path}>
        <h2>{file.path} · {file.action === "create" || file.action === "update" || file.action === "delete" ? copy[file.action] : file.action}</h2>
        <p>{file.eol} · {file.bom ? copy.bomPresent : copy.bomAbsent}</p>
        <div className="diff-columns">
          <div><h3>{copy.before}</h3><pre>{file.before ?? copy.missingFile}</pre></div>
          <div><h3>{copy.after}</h3><pre>{file.after ?? copy.removedFile}</pre></div>
        </div>
      </section>)}
    </div>
    {request.codeReply && <label className="code-approval-note">
      {copy.approvalNote}
      <textarea rows={1} maxLength={2000} value={note} disabled={answering} onChange={(event) => setNote(event.target.value)} />
    </label>}
    <footer>
      {onReview ? <button className="primary" onClick={() => void onReview(request.id).catch(() => undefined)}>{copy.reviewAction}</button> : <>
        <button className="soft" autoFocus={!request.inlineCodeApproval} disabled={answering || settling} onClick={() => void decide("deny")}>
          {request.inlineCodeApproval ? (request.codeReply && note.trim() ? copy.skipWithNote : copy.skipAction) : copy.deny}
        </button>
        {request.canRemember && <button className="soft" disabled={answering || settling} onClick={() => void decide("run")}>{request.inlineCodeApproval ? copy.allowSameFileForRun : copy.allowRun}</button>}
        <button className="primary" disabled={answering || settling} onClick={() => void decide("once")}>{request.gitEnable ? desktopGitCopy[language].enableProposals : copy.allowOnce}</button>
      </>}
    </footer>
  </section>;
}

/** A task's own window: one task, read-only, with Stop. The main process decides which task; this page never names one. */
function DetachedTask() {
  const [view, setView] = useState<TaskWindowView | null | "gone">(null);
  useEffect(() => {
    applyTheme(localStorage.getItem("tomverse.theme") === "light" ? "light" : "dark");
    void window.taskHost.read().then((next) => setView(next.row || next.task ? next : "gone"), () => setView("gone"));
    return window.taskHost.subscribe((next) => setView(next.row || next.task ? next : "gone"));
  }, []);
  const language = view && view !== "gone" ? view.language : readLanguage();
  useLayoutEffect(() => { document.documentElement.lang = language; }, [language]);
  if (!view) return <main className="task-window"><p role="status">…</p></main>;
  if (view === "gone") return <main className="task-window"><p role="alert">{desktopParallelCopy[language].windowGone}</p></main>;
  return <main className="task-window" data-testid="task-window">
    <LaneTaskView task={view.task} row={view.row} language={language} onStop={() => void window.taskHost.stop()} />
  </main>;
}

const isLoginWindow = location.pathname === "/login";
if (isLoginWindow) document.documentElement.classList.add("dark", "login-window");
createRoot(document.getElementById("root")!).render(
  location.pathname === "/approval" ? <Approval /> : location.pathname === "/task" ? <DetachedTask /> : isLoginWindow ? <Login /> : <Desktop />,
);
