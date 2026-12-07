import { captureTaskReviewBase, disposeTaskReviewBase, reanchorTaskReviewBase, readTaskReviewPatch } from "./review-git";
import { detectSecrets } from "../../../../lib/engineeringAgentSecretPatterns";
import { checkedReviewCandidate, independentReviewProviders, prePublishReview, reviewHasPassedChecks, verificationCommand, type ReviewCheck } from "./independent-review-core";
import type { IndependentReviewRoute } from "../independent-review-contract";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, type Dirent } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import { TASK_LIST_GUIDANCE } from "../reported-task-list";
import {
  ApprovalMemory, GOAL_MAX_CONTINUATIONS, Gateway, GatewayError, normalizeOrchestration, Journal, PermissionGate, PermissionRuleStore, checkBoundaries, RewindError, Runner, UndoError, Workspace, canUndoChange, createSession, deleteSession, forkSession, writeFileAtomic,
  planRewind, readProjectInstructions, reconcile, renderChange, rewindSession, resolveEndpoint, resolveLimits, same, sessionCost, sha256, undoChange, validateSession, viewChange, withWorkspaceReferences,
  startLocalExtensions, IMAGE_MAX_BYTES, MAX_PERSON_PICTURES, type ApprovalView, type CatalogModel, type ImageAttachment, type LocalExtensionSetup, type Output, type WorkspaceReference,
} from "../../../tomverse-cli/src/runtime.js";
import { canonicalDigest, claimLock, SessionLockedError } from "../../../tomverse-cli/src/session.js";
import { tomverseHome } from "../../../tomverse-cli/src/config.js";
import { pathIdentity } from "../../../tomverse-cli/src/patch.js";
import type { TerminalReadReply, TerminalReadRequest } from "../../../tomverse-cli/src/terminal-read.js";
import { ensureLocalDirectory, liveApiHome, recoveryCliHome } from "./native-history";
import { SMART_ADAPTIVE_MODEL_ID } from "../code-model-catalog";
import { carryAttachmentCopies } from "./code-attachments";
import { discoverForRuntime, slashPromptFor } from "./code-extensions";
import { asProposedCodePlan, MAX_CODE_REFERENCES, sessionId as taskIdSchema, type QueueOperation, type ApprovalRequest, type ChangeInspection, type CodeNativeRecoverySummary,
  type CodeNativeUsage, type Decision, type Task } from "../contract";
import { antigravityFixtureExecution, claudeFixtureExecution, codexFixtureExecution, codeRouteFor, kimiFixtureExecution, qwenFixtureExecution, tomverseApiExecution, vibeFixtureExecution, miniMaxFixtureExecution, grokFixtureExecution } from "../code-execution";
import { canAnswerClarification, canContinueConversation, canContinueApiQuota, canRewindJournal, markTurns, canResumeJournal, canResumeQuotaJournal, cleanPlanAnalysis, cleanText, hasCredential, journalChanges,
  journalChecks, journalCommand, journalApiUsage, journalContext, journalEngine, journalEntries, journalPendingFollowUp, journalPlan, journalQuota, journalStatus } from "./journal-view";
import type { Connection, RecordedSession, WorkerCommand, WorkerEvent } from "./messages";
import type { PickedPicture } from "./browser-pick-store";
import { assertProjectRoot, claimCodeProject, type ProjectRoot } from "./project-root";
import { desktopCodeNotice } from "./desktop-notice";
import { cliErrorText, cliRunWithoutAnswer, cliStderrSummary, declinedRequestLabel } from "./cli-run-outcome";
import { createCliContinuationGuard } from "./cli-continuation-guard";
import { apiCliDirectory, canResumeNativeQuota, matchesNativeContinuation, nativeSessionDirectory, readNativeCheckpoint, readNativeHistory, recordNativeRun, restoredNativeTask, retiredHistoryDirectory,
  saveNativeCheckpoint, stagedNativeDirectory } from "./native-history";
import { matchesHistory } from "./history-scope";
import { nativePatches, openNativeEdits, verifiedContinuationEdits } from "./native-patches";
import type { ClaudeTurnObservation } from "./claude-turn";
import { codeProcessLaunch } from "./code-process-launch";
import { codeMemoryFor } from "./code-memory";
import { cliMemoryGuidance, keepMemoryNotes, MEMORY_SEARCHES_PER_TURN, memorySearchResult, splitMemoryNotes, splitMemorySearch } from "./provider-cli-memory";
import type { BrowserAgentRequest } from "../../../tomverse-cli/src/browser-tools";
import type { ComputerAgentRequest } from "../../../tomverse-cli/src/computer-tools";
import { createReviewWorker } from "./review-worker";
import { createGitDraftWorker } from "./git-draft-worker";
import { claudeSearchGuidance, CODEX_PROJECT_WRITE_GUIDANCE, credentialStartCard, readCodexWriteRequest, runProviderCli, type ExecRun } from "./provider-cli-exec";
import { CLI_BROWSER_SERVER, cliBrowserGuidance, cliBrowserToolNames, createCliBrowserTools } from "./provider-cli-browser";
import { cliComputerGuidance, cliComputerToolNames, createCliComputerTools } from "./provider-cli-computer";
import { startNativeMcpServer } from "./native-mcp-server";
import { evaluate as evaluatePermission } from "../../../tomverse-cli/src/permissions.js";
import { inspectLocalGit, readGitInFolder, readLocalGitView } from "./git-worktree";
import { readOnlyShellPlan, runReadOnlyShell, shellReadNote } from "./provider-cli-shell-read";
import { localActionForShell, localGuidance, ordinaryFileRequest, projectFileResult, scriptGuidance, splitLocalProposal, searchProject, type LocalAction } from "./provider-cli-project";
import { managedScriptPlan, runProjectScript, trustedScriptPlan } from "./project-scripts";
import { TASK_PROPOSAL_GUIDANCE } from "./provider-cli-task";
import { describeGitResult, githubCliGuidance, gitInspectionForShell, gitInspectGuidance, gitPrGuidance, isGithubSignInProbe, rejectedCliGitProposal, splitCliGitProposal, type LocalGitInspection } from "./provider-cli-github";
import { githubReadForShell, githubReadGuidance, githubReadSummary, readGithubFile, type GithubRead } from "./provider-cli-github-read";
import { envGrantGuidance, envGrantRequest, envGrantResult, planEnvGrant, redactableValues, withoutGrantedCuts, withoutGrantedEdges, withoutGrantedValues, type EnvGrantAction } from "./env-grant";
import { HOST_COMMAND_LIMIT, hostCommandGuidance, hostCommandResult, type HostCommandAction } from "./host-command";
import { CommandError, planCommand, runCommand } from "../../../tomverse-cli/src/commands.js";
import { createFixtureGhRunner, createGhRunner } from "./github-cli";
import { bindClaudeRead, claudeReadInput } from "./claude-read";
import { approvalRequestFor, cliSummaryDue, createTranscript, holdsText, liveCliConversation, mergeReportedChange, withoutKey } from "./provider-cli-transcript";
import { CLI_SUMMARY_GUIDANCE, keptCliSummary, splitCliSummary } from "./provider-cli-summary";
import { cliModelArgumentPattern, cliPermissionPlan, cliReadOnlyRefused, cliRunsOwnRules, LIVE_CLI_LIMITS, liveCliExecution, liveCliNames, liveCliProviderForModel } from "../provider-cli-exec-contract";
import { startCodeSandbox } from "./code-sandbox";
import { composeLaunch, type SandboxRuntime } from "../../../tomverse-cli/src/sandbox.js";
import type { RemoteWorkspace } from "../../../tomverse-cli/src/remote-workspace.js";
import { RemoteError } from "../../../tomverse-cli/src/remote-target.js";
import { setRemoteShadowBase } from "./remote-project";
import { desktopSshRunner, inspectRemoteChange, openRemoteWorkspace, remoteProjectsEnabled, RemoteRunError, revokeSshDelegation, undoRemoteChange } from "./remote-worker";
import { CLI_TASK_SSH_GUIDANCE, planTaskSsh, readCliSshProposal, runTaskSsh, taskSshGuidance,
  type TaskSshInput, type TaskSshPlan, type TaskSshReply } from "../../../tomverse-cli/src/task-ssh.js";
import { activeSshDelegation } from "./delegations";
import { createCodeSessionTokens } from "./code-session";

const parent = process.parentPort;
declare const DESKTOP_FIXTURE_ALLOWED: boolean;
setRemoteShadowBase(process.env.TOMVERSE_DESKTOP_REMOTE_PROJECTS);
type PluginRequest = Extract<WorkerEvent, { type: "code-plugin" }>;
type PluginResponse = Extract<WorkerCommand, { type: "code-plugin-result" }>;
import { readAgentGitSwitch } from "./git-agent-switch";
import { commandNamesSecretPath } from "../../../tomverse-cli/src/workspace.js";
import type { GitToolAction } from "../../../tomverse-cli/src/git-tools.js";
import type { AgentGitAction, AgentGitResult, AgentReviewRequest } from "../git-actions-contract";
type ActiveRun = {
  runId: string;
  cancelled: boolean;
  abort: AbortController;
  runner?: Runner;
  browserSnapshot?: { requestId: string; settle: (text: string | null) => void };
  browserAgent?: Map<string, (reply: unknown) => void>;
  computerAgent?: Map<string, (reply: unknown) => void>;
  terminalRead?: { requestId: string; settle: (reply: TerminalReadReply | null) => void };
  pluginRequest?: { requestId: string; settle: (result: PluginResponse["result"]) => void };
  gitRequest?: { requestId: string; settle: (result: AgentGitResult | null) => void };
  queueFollowUp?: (text: string, requestId: string, pictures?: PickedPicture[]) => boolean | Promise<boolean>;
  queueOperation?: (operation: QueueOperation) => boolean;
  /** Sends the task to the window again (a background command printed something or ended). */
  refresh?: () => void;
  approval?: { id: string; canRemember: boolean; settle: (action: Decision["action"], note?: string, envValues?: Record<string, string>) => void; /** The subtask or subagent that asked, when one did. */ origin?: string };
};
let active: ActiveRun | undefined;
/** What the main process last said: the permission mode and where the user's rules are. Ask until it says otherwise. */
let permissionSetting: Extract<WorkerCommand, { type: "permissions" }> | undefined;
let scriptLease = new AbortController();
let recovery: { requestId: string; abort: AbortController } | undefined;
let transient: { journal: Journal; scopeHome: string } | undefined;
const send = (event: WorkerEvent) => parent.postMessage(event);
const supportsCodeApi = (model: CatalogModel) => model.tools && model.protocols.includes("chat_completions");
const projectLocks = process.env.TOMVERSE_DESKTOP_PROJECT_LOCKS;
function lockProject(project: ProjectRoot, attachedProject = project) {
  if (!projectLocks) throw new Error("The Code workspace lock location is unavailable.");
  return claimCodeProject(project, projectLocks, attachedProject);
}
const protectedRoots = (root: string) => projectLocks ? [root, projectLocks] : [root];

/** The pictures of elements the person picked, as the runner takes them; one over the size the model request allows is left out. */
function imagesFrom(pictures: readonly PickedPicture[] | undefined): ImageAttachment[] {
  return (pictures ?? []).slice(0, MAX_PERSON_PICTURES).flatMap((picture) => {
    const bytes = Buffer.from(picture.base64, "base64").length;
    if (!bytes || bytes > IMAGE_MAX_BYTES) return [];
    return [{ path: `picked element ${picture.id} of page ${JSON.stringify(picture.url.slice(0, 300))}`, mediaType: picture.mediaType, base64: picture.base64, bytes }];
  });
}

function validateReferences(workspace: Workspace, references: readonly WorkspaceReference[], key: string) {
  return references.map((reference) => {
    const current = workspace.reference(reference.path);
    if (current.kind !== reference.kind || current.path !== reference.path || hasCredential(current.path, key)) {
      throw new Error("A selected project reference changed.");
    }
    return current;
  });
}

function nativeReferencePrompt(command: Extract<WorkerCommand, { type: "start-codex-fixture" | "start-claude-fixture" | "start-structured-cli-fixture" }>, task: Task) {
  if (!task.references?.length) return command.prompt;
  const workspace = new Workspace(command.project.path, protectedRoots(command.protectedRoot));
  task.references = validateReferences(workspace, task.references, command.connectionKey);
  return withWorkspaceReferences(command.prompt, task.references);
}

/** The Desktop session's access token, as the app last sent it (host/code-session.ts). Memory only. */
const codeSessionTokens = createCodeSessionTokens();

const gatewayFor = (connection: Connection, signal?: AbortSignal, maximumKeyCreditCap?: number) => new Gateway(
  resolveEndpoint({ endpoint: connection.endpoint, allowInsecureLocalhost: true }, {}),
  connection.session ? codeSessionTokens.credential(connection) : connection.key,
  (input, init) => fetch(input, { ...init, signal: AbortSignal.any([...(signal ? [signal] : []), ...(init?.signal ? [init.signal] : []), AbortSignal.timeout(90_000)]) }),
  "tomverse-desktop",
  maximumKeyCreditCap,
);

function claimNativeHistory(history: { id: string; directory: string } | undefined) {
  if (!history) return undefined;
  if (!same(realpathSync(history.directory), history.directory)) throw new Error("The CLI history folder changed.");
  const lock = join(history.directory, "lock");
  claimLock(lock, history.id);
  return lock;
}

async function verifyRefusedRequest(gateway: Gateway, requestId: string) {
  const receipt = await gateway.requestStatus({ requestId });
  if (receipt.found && (receipt.receipt.requestId !== requestId || receipt.receipt.status !== "released" ||
      receipt.receipt.chargedCredits !== 0)) throw new Error("The API refusal is not settled.");
  return receipt;
}

type NativeCommand = Extract<WorkerCommand, { type: "start-codex-fixture" | "start-claude-fixture" }>;

function readNativeQuotaResume(command: NativeCommand) {
  const { history, afterQuota } = command;
  const previous = history?.previous;
  const provider = command.type === "start-codex-fixture" ? "openai" : "anthropic";
  if (!history || !afterQuota || !previous?.nativeSession || hasCredential(command.prompt, afterQuota.connection.key)) {
    throw new Error("The saved native task cannot be resumed.");
  }
  const saved = readNativeCheckpoint(history.directory, history.id, command.project.path, provider);
  if (!saved || saved.mode !== command.mode || !saved.nativeSession || !canResumeNativeQuota(restoredNativeTask(saved)) ||
      saved.nativeSession.model !== command.fixture.model || saved.nativeSession.threadId !== previous.nativeSession.threadId ||
      saved.nativeSession.turnId !== previous.nativeSession.turnId) throw new Error("The saved native quota pause changed.");
  return { history, saved, afterQuota };
}

function recordNativeQuotaFollowUp(command: NativeCommand, task: Task, entries: Task["entries"]) {
  const { history, saved, afterQuota } = readNativeQuotaResume(command);
  const entry = { role: "user" as const, text: cleanText(command.prompt, afterQuota.connection.key) };
  const conversation = [...task.entries, entry];
  saveNativeCheckpoint(history.directory, { ...task, entries: conversation, nativeSession: undefined }, saved.mode, true, undefined, saved.apiSource);
  task.entries = conversation;
  entries.push(entry);
  send({ type: "follow-up-queued", runId: command.runId, requestId: afterQuota.requestId, queued: true });
}

function finishNativeQuotaFollowUp(task: Task, previous: Task | undefined,
  resume: ReturnType<typeof readNativeQuotaResume> | undefined, submitted: boolean) {
  if (!submitted) {
    if (previous) Object.assign(task, previous);
    return;
  }
  if (!resume) return;
  if (task.nativeSession?.turnId === previous?.nativeSession?.turnId) {
    task.nativeSession = undefined;
    task.status = "unknown";
    task.quota = undefined;
  }
  try {
    const { history, saved } = resume;
    saveNativeCheckpoint(history.directory, task, saved.mode, false, undefined, saved.apiSource);
  } catch {
    task.status = "unknown";
    task.quota = undefined;
  }
}

function checkpointNativeQuotaProgress(task: Task, resume: ReturnType<typeof readNativeQuotaResume>, last: string | undefined) {
  const latest = JSON.stringify([task.nativeSession, task.nativeRuns, task.plan, task.changes]);
  if (!task.nativeSession || latest === last) return last;
  try {
    saveNativeCheckpoint(resume.history.directory, task, resume.saved.mode, true, undefined, resume.saved.apiSource);
    return latest;
  } catch {
    return last;
  }
}

async function executeCodexFixture(command: Extract<WorkerCommand, { type: "start-codex-fixture" }>) {
  if (active) return;
  const prompt = cleanText(command.prompt);
  const previous = command.history?.previous;
  const entries: Task["entries"] = previous
    ? previous.entries.filter(({ role }) => role !== "plan" && role !== "event") : [{ role: "user", text: prompt }];
  const task: Task = {
    id: command.history?.id ?? null, root: command.project.path, title: previous?.title ?? prompt.slice(0, 80), status: "starting",
    entries: previous?.entries ?? entries,
    execution: codexFixtureExecution, readOnly: command.mode !== "agent", savedLocally: !!command.history, changes: [], checks: [], transmission: [],
    nativeSession: previous?.nativeSession, nativeRuns: previous?.nativeRuns,
    plan: previous?.plan && { ...previous.plan, analysis: undefined }, model: previous?.model, effort: previous?.effort ?? "default",
    references: command.apiSource ? undefined : command.references ?? previous?.references,
  };
  if (recovery) {
    task.status = "failed";
    task.entries.push(desktopCodeNotice("recoveryRunning"));
    send({ type: "finished", runId: command.runId, task });
    return;
  }
  const control: ActiveRun = { runId: command.runId, cancelled: false, abort: new AbortController() };
  active = control;
  transient = undefined;
  const previousPlanPosition = previous?.entries.findIndex(({ role }) => role === "plan") ?? -1;
  let planPosition = previousPlanPosition >= 0 ? previousPlanPosition : undefined;
  let unlockProject: (() => void) | undefined;
  let lock: string | undefined;
  let sourceJournal: Journal | undefined;
  let verifySource: ((signal: AbortSignal) => Promise<void>) | undefined;
  let sourceCheckOutcome: "stopped" | "failed" | undefined;
  let quotaResume: ReturnType<typeof readNativeQuotaResume> | undefined;
  let quotaSubmitted = false;
  let quotaProgress: string | undefined;
  let patches: ReturnType<typeof nativePatches> | undefined;
  let quota: Task["quota"];
  try {
    unlockProject = lockProject(command.project);
    lock = claimNativeHistory(command.history);
    quotaResume = command.afterQuota ? readNativeQuotaResume(command) : undefined;
    if (quotaResume && !!quotaResume.saved.apiSource !== !!command.apiSource) throw new Error("The continuation history changed.");
    let inputPrompt = nativeReferencePrompt(command, task);
    if (command.apiSource) {
      const { scope, connection, ...source } = command.apiSource;
      const history = command.history;
      const gateway = gatewayFor(connection, AbortSignal.any([control.abort.signal, AbortSignal.timeout(5_000)]));
      if (!DESKTOP_FIXTURE_ALLOWED || !history || !command.fixture.allowSavedHistory || (command.mode === "agent" && !command.fixture.allowFileEdits) ||
          (!quotaResume && (previous || source.segmentId !== command.runId)) ||
          source.model !== command.fixture.model || source.version !== command.fixture.version ||
          scope.root !== command.project.path || scope.base !== gateway.endpoint.base || sha256(connection.key) !== scope.keyIdentity ||
          !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(gateway.endpoint.origin)) throw new Error("The CLI continuation is unavailable.");
      const directory = apiCliDirectory(scope.home, history.id);
      const saved = readNativeCheckpoint(directory, history.id, command.project.path, "openai");
      if (history.directory !== directory || !saved?.apiSource || saved.mode !== command.mode ||
          (!quotaResume && saved.nativeSession) || JSON.stringify(saved.apiSource) !== JSON.stringify(source)) throw new Error("The CLI checkpoint changed.");
      sourceJournal = openRecordedSession({ scope, project: command.project, sessionId: history.id, storage: scope.home });
      if (!sourceJournal || sourceJournal.state.id !== history.id) throw new Error("The API checkpoint is unavailable.");
      task.effort = sourceJournal.state.tasks.at(-1)?.effort ?? "default";
      const terminal = sourceJournal.state.generations.at(-1);
      if (terminal?.requestId !== source.requestId) throw new Error("The API refusal changed.");
      await sessionCost(gateway, sourceJournal);
      const refusal = await verifyRefusedRequest(gateway, source.requestId);
      control.abort.signal.throwIfAborted();
      assertProjectRoot(command.project);
      terminal.lookup = refusal.found ? "found" : "not_found";
      terminal.receipt = refusal.found ? refusal.receipt : null;
      terminal.lookupAt = new Date().toISOString();
      sourceJournal.commit();
      Object.assign(task, journalApiUsage(sourceJournal.state, connection.key));
      const readOnly = command.mode !== "agent";
      if (sourceJournal.broken || !canContinueApiQuota(sourceJournal.state, source.requestId, readOnly)) {
        throw new Error("The API requests have not been reconciled.");
      }
      const verified = sourceJournal;
      const edits = readOnly ? [] : verifiedContinuationEdits(verified);
      verifySource = async (signal) => {
        try {
          await verifyRefusedRequest(gatewayFor(connection, AbortSignal.any([signal, AbortSignal.timeout(5_000)])), source.requestId);
          signal.throwIfAborted();
          assertProjectRoot(command.project);
          if (!readOnly) verifiedContinuationEdits(verified);
        } catch (error) {
          if (control.cancelled) sourceCheckOutcome = "stopped";
          else if (!signal.aborted) sourceCheckOutcome = "failed";
          throw error;
        }
      };
      const checkpoint = {
        objective: saved.title,
        tasks: journalPlan(sourceJournal.state, connection.key)?.items.map(({ title, complete, cancelled }) => ({
          title: title.slice(0, 96), status: complete ? "verified" : cancelled ? "cancelled" : "pending",
        })) ?? [],
        ...(source.transfer === "summary_and_changes" ? { edits } : { completedEdits: edits.length }),
      };
      const summary = JSON.stringify(checkpoint);
      if (hasCredential(summary, connection.key)) throw new Error("The checkpoint includes a credential.");
      if (!quotaResume) {
        inputPrompt = `Continue the unfinished work from this checkpoint using read-only tools${readOnly
          ? "." : " to inspect the current workspace first. New file edits require fresh Desktop approval."} Preserve verified results.\n\n` + summary;
      }
    }
    if (command.mode === "agent") {
      if (!command.fixture.allowFileEdits || !command.history || (previous && !quotaResume)) throw new Error("This Codex task cannot edit files.");
      patches = nativePatches({
        ...command.history, project: command.project, protectedRoots: protectedRoots(command.protectedRoot), model: command.fixture.model,
        connectionKey: command.connectionKey, signal: control.abort.signal, resume: !!quotaResume,
        approve: (view, signal) => approveNativePatch(view, signal, control, task),
      });
    }
    const { runCodexFixture } = await import("./codex-fixture-run");
    const previousTurn = previous?.nativeSession && { ...previous.nativeSession, status: quotaResume ? "failed" as const : "interrupted" as const };
    const resume = quotaResume;
    const beforeTurn = resume ? async (signal: AbortSignal) => {
      if (verifySource) await verifySource(signal);
      else await gatewayFor(resume.afterQuota.connection, signal).models();
      signal.throwIfAborted();
      assertProjectRoot(command.project);
      if (patches) verifiedContinuationEdits(patches.journal);
      recordNativeQuotaFollowUp(command, task, entries);
      quotaSubmitted = true;
    } : verifySource;
    const result = await runCodexFixture(command.fixture, { project: command.project, prompt: inputPrompt,
      mode: command.mode, clientVersion: command.clientVersion, signal: control.abort.signal, patchTool: patches?.tool,
      protectedRoots: protectedRoots(command.protectedRoot), connectionKey: command.connectionKey,
      effort: task.effort === "low" || task.effort === "medium" || task.effort === "high" ? task.effort : undefined,
      verifyDestination: command.apiSource && true, verifySource: beforeTurn,
      history: command.history && { home: join(command.history.directory, "profile"), previous: previousTurn },
    }, (observation) => {
      task.status = control.cancelled ? "stopping" : control.approval ? "approval" : "running";
      task.nativeSession = observation.session;
      recordNativeRun(task, observation.usage);
      quota = observation.usageLimitExceeded ? { source: "codex", reason: "usageLimitExceeded",
        threadId: observation.session.threadId, turnId: observation.session.turnId } : undefined;
      task.model = observation.session.model;
      if (patches) task.changes = journalChanges(patches.journal.state);
      task.entries = [...entries, ...observation.messages.map((message) => ({ ...message, text: cleanText(message.text) }))];
      task.streamingAnswer = observation.streamingAnswer && cleanText(observation.streamingAnswer);
      task.pendingFollowUp = observation.pendingFollowUp && cleanText(observation.pendingFollowUp);
      if (observation.rows.length || previous?.plan) {
        planPosition ??= task.entries.length;
        task.entries.splice(planPosition, 0, { role: "plan" });
        const items: NonNullable<Task["plan"]>["items"] = observation.rows.map((row) => ({
          id: row.id, segmentId: command.apiSource?.segmentId ?? observation.session.threadId,
          title: cleanText(row.title), complete: row.state === "completed", cancelled: row.state === "cancelled",
          completionUnverified: row.state === "unverified", nativeAssignment: row.assignment,
          evidenceStart: row.evidenceStart,
          evidence: row.evidence.map((entry) => ({ tool: entry.tool ?? "run_command", state: entry.result, assignment: entry.model, nativeItemId: entry.id })),
        }));
        const updated = new Map(items.map((row) => [row.id, row]));
        const previousRows = previous?.plan?.items ?? [];
        const known = new Set(previousRows.map(({ id }) => id));
        let room = 24 - items.length;
        const retained = previousRows.flatMap((old) => {
          const row = updated.get(old.id);
          if (!row) return room-- > 0 ? [old] : [];
          const evidenceLimit = 64 - row.evidence.length;
          const older = evidenceLimit > 0 ? old.evidence.slice(-evidenceLimit) : [];
          const unresolved = older.some(({ state }) => state === "unconfirmed");
          return [{ ...row, complete: row.complete && !unresolved, evidenceStart: older.length + (row.evidenceStart ?? 0),
            evidence: [...older, ...row.evidence] }];
        });
        task.plan = {
          activeId: observation.rows.find(({ state }) => state === "running")?.id ?? null,
          analysis: cleanPlanAnalysis(observation.analysis, command.connectionKey),
          items: [...retained, ...items.filter(({ id }) => !known.has(id))],
        };
        if (command.mode === "plan") task.plan = asProposedCodePlan(task.plan);
      }
      if (quotaSubmitted && quotaResume) quotaProgress = checkpointNativeQuotaProgress(task, quotaResume, quotaProgress);
      send({ type: "task", runId: command.runId, task });
    }, (steer) => {
      control.queueFollowUp = (text, requestId) => {
        if (control.cancelled) return false;
        assertProjectRoot(command.project);
        return steer(requestId, text);
      };
    });
    task.status = sourceCheckOutcome ?? result;
  } catch (error) {
    task.status = task.nativeSession ? "unknown" : "failed";
    if (error instanceof SessionLockedError) task.entries.push(desktopCodeNotice("workspaceBusy"));
  } finally {
    if (patches) {
      task.changes = journalChanges(patches.journal.state);
      if (task.status === "blocked") {
        try { verifiedContinuationEdits(patches.journal); }
        catch { task.status = "unknown"; }
      }
      patches.journal.release();
    }
    task.streamingAnswer = undefined;
    task.pendingFollowUp = undefined;
    task.quota = task.status === "blocked" ? quota : undefined;
    recordNativeRun(task);
    if (command.afterQuota) finishNativeQuotaFollowUp(task, previous, quotaResume, quotaSubmitted);
    sourceJournal?.release();
    try { if (lock) unlinkSync(lock); } catch { /* An unavailable lock cannot authorize another run. */ }
    unlockProject?.();
    task.canResume = task.readOnly && task.savedLocally && task.status === "stopped" && !!task.nativeSession;
    task.canResumeAfterQuota = canResumeNativeQuota(task);
    task.canCheckRecovery = task.savedLocally && task.status === "unknown" && !!task.nativeSession;
    if (task.status === "unknown") task.entries.push(desktopCodeNotice("runUnknown"));
    if (task.status === "failed" && !task.nativeSession && !task.entries.some((entry) => entry.role === "event" && entry.notice === "workspaceBusy")) {
      task.entries.push(desktopCodeNotice("runtimeFailed"));
    }
    active = undefined;
    send({ type: "finished", runId: command.runId, task });
  }
}

async function followUp(data: Extract<WorkerCommand, { type: "follow-up" }>) {
  const run = active;
  let queued = false;
  try {
    if (run?.runId === data.runId) queued = await run.queueFollowUp?.(data.text, data.requestId, data.pictures) === true;
  } catch { /* A changed root or unwritable checkpoint cannot accept the instruction. */ }
  send({ type: "follow-up-queued", runId: data.runId, requestId: data.requestId, queued });
}

async function executeStructuredFixture(command: Extract<WorkerCommand, { type: "start-claude-fixture" | "start-structured-cli-fixture" }>) {
  if (active) return;
  const cliTask = command.type === "start-structured-cli-fixture";
  const execution = cliTask ? (command.provider === "google" ? antigravityFixtureExecution : command.provider === "xai" ? grokFixtureExecution : command.provider === "minimax" ? miniMaxFixtureExecution : command.provider === "mistral" ? vibeFixtureExecution : command.provider === "moonshot" ? kimiFixtureExecution : qwenFixtureExecution) : claudeFixtureExecution;
  const prompt = cleanText(command.prompt);
  const previous = command.history?.previous;
  const entries: Task["entries"] = previous
    ? previous.entries.filter(({ role }) => role !== "plan" && role !== "event")
    : [{ role: "user", text: prompt }];
  const task: Task = {
    id: command.history?.id ?? null, root: command.project.path, title: previous?.title ?? prompt.slice(0, 80), status: "starting",
    entries: previous?.entries ?? entries, plan: previous?.plan && { ...previous.plan, analysis: undefined },
    model: previous?.model, nativeSession: previous?.nativeSession,
    effort: previous?.effort ?? "default", nativeRuns: previous?.nativeRuns,
    references: command.references ?? previous?.references,
    execution, readOnly: command.mode !== "agent", savedLocally: !!command.history, changes: [], checks: [], transmission: [],
  };
  if (recovery) {
    task.status = "failed";
    task.entries.push(desktopCodeNotice("recoveryRunning"));
    send({ type: "finished", runId: command.runId, task });
    return;
  }
  const control: ActiveRun = { runId: command.runId, cancelled: false, abort: new AbortController() };
  active = control;
  transient = undefined;
  const previousPlanPosition = previous?.entries.findIndex(({ role }) => role === "plan") ?? -1;
  let planPosition = previousPlanPosition >= 0 ? previousPlanPosition : undefined;
  let unlockProject: (() => void) | undefined;
  let lock: string | undefined;
  let quotaResume: ReturnType<typeof readNativeQuotaResume> | undefined;
  let quotaSubmitted = false;
  let quotaProgress: string | undefined;
  let patches: ReturnType<typeof nativePatches> | undefined;
  try {
    unlockProject = lockProject(command.project);
    lock = claimNativeHistory(command.history);
    const inputPrompt = nativeReferencePrompt(command, task);
    quotaResume = !cliTask && command.afterQuota ? readNativeQuotaResume(command) : undefined;
    const resume = quotaResume;
    if (command.mode === "agent") {
      if (!command.fixture.allowFileEdits || !command.history || (previous && !resume && previous.status !== "stopped")) {
        throw new Error("This CLI task cannot edit files.");
      }
      patches = nativePatches({
        ...command.history, project: command.project, protectedRoots: protectedRoots(command.protectedRoot), model: command.fixture.model,
        connectionKey: command.connectionKey, signal: control.abort.signal, resume: !!previous,
        approve: (view, signal) => approveNativePatch(view, signal, control, task),
      });
    }
    const publish = (observation: Omit<ClaudeTurnObservation, "status" | "usage"> & { usage?: CodeNativeUsage }) => {
      task.status = control.cancelled ? "stopping" : control.approval ? "approval" : "running";
      task.nativeSession = observation.session;
      recordNativeRun(task, observation.usage);
      task.model = observation.session.model;
      if (patches) task.changes = journalChanges(patches.journal.state);
      task.entries = [...entries, ...observation.messages.map((message) => ({ ...message, text: cleanText(message.text) }))];
      task.streamingAnswer = observation.streamingAnswer && cleanText(observation.streamingAnswer);
      task.pendingFollowUp = observation.pendingFollowUp && cleanText(observation.pendingFollowUp);
      if (observation.plan) {
        task.plan = {
          ...observation.plan,
          analysis: cleanPlanAnalysis(observation.plan.analysis, command.connectionKey),
          items: observation.plan.items.map((row) => ({
            ...row, segmentId: observation.session.threadId, title: cleanText(row.title),
          })),
        };
        planPosition ??= task.entries.length;
        task.entries.splice(planPosition, 0, { role: "plan" });
      }
      if (quotaSubmitted && quotaResume) quotaProgress = checkpointNativeQuotaProgress(task, quotaResume, quotaProgress);
      send({ type: "task", runId: command.runId, task });
    };
    const prior = previous?.nativeSession && { session: previous.nativeSession, plan: previous.plan };
    const profile = command.history && join(command.history.directory, cliTask && command.provider === "minimax" ? "m" : "profile");
    const input = { project: command.project, prompt: inputPrompt, mode: command.mode,
      signal: control.abort.signal, patchTool: patches?.tool };
    const beforeStart = previous ? async (signal: AbortSignal) => {
      if (resume) await gatewayFor(resume.afterQuota.connection, signal).models();
      signal.throwIfAborted();
      assertProjectRoot(command.project);
      if (patches) verifiedContinuationEdits(patches.journal);
      if (resume && !cliTask) {
        recordNativeQuotaFollowUp(command, task, entries);
        quotaSubmitted = true;
      }
    } : undefined;
    const result = cliTask
      ? await import("./structured-cli-fixture-run").then(({ runStructuredCliFixture }) => runStructuredCliFixture(command.fixture, {
        ...input, retainedProfile: profile, previous: prior, beforeStart, clientVersion: command.clientVersion,
        protectedRoots: protectedRoots(command.protectedRoot), connectionKey: command.connectionKey, provider: command.provider,
        beforeFollowUp: () => {
          if (patches) verifiedContinuationEdits(patches.journal);
        },
      }, ({ status, session, plan, answer, messages, pendingFollowUp, usage }) => publish({
        session, plan, usage,
        messages, pendingFollowUp, streamingAnswer: status ? undefined : answer,
      }), (queue) => {
        control.queueFollowUp = (text) => {
          if (control.cancelled || control.approval) return false;
          assertProjectRoot(command.project);
          return queue(text);
        };
      }))
      : await import("./claude-fixture-run").then(({ runClaudeFixture }) => runClaudeFixture(command.fixture, {
        ...input, beforeStart, history: profile ? { home: profile, previous: prior } : undefined,
      }, publish, (steer) => {
        control.queueFollowUp = (text, requestId) => {
          if (control.cancelled) return false;
          assertProjectRoot(command.project);
          return steer(requestId, text);
        };
      }));
    task.status = result.status;
    if (result.status === "blocked") task.quota = result.quota;
  } catch (error) {
    task.status = task.nativeSession ? "unknown" : "failed";
    if (error instanceof SessionLockedError) task.entries.push(desktopCodeNotice("workspaceBusy"));
  } finally {
    if (patches) {
      task.changes = journalChanges(patches.journal.state);
      if (task.status === "blocked" || task.status === "stopped") {
        try { verifiedContinuationEdits(patches.journal); }
        catch { task.status = "unknown"; task.quota = undefined; }
      }
      patches.journal.release();
    }
    task.streamingAnswer = undefined;
    task.pendingFollowUp = undefined;
    recordNativeRun(task);
    if (!cliTask && command.afterQuota) finishNativeQuotaFollowUp(task, previous, quotaResume, quotaSubmitted);
    try { if (lock) unlinkSync(lock); } catch { /* An unavailable lock cannot authorize another run. */ }
    unlockProject?.();
    task.canResume = task.savedLocally && task.status === "stopped" && !!task.nativeSession;
    task.canResumeAfterQuota = canResumeNativeQuota(task);
    task.canCheckRecovery = !cliTask && task.savedLocally && task.status === "unknown" && !!task.nativeSession;
    if (task.status === "unknown") task.entries.push(desktopCodeNotice("runUnknown"));
    if (task.status === "failed" && !task.entries.some((entry) => entry.role === "event" && entry.notice === "workspaceBusy")) {
      task.entries.push(desktopCodeNotice("runtimeFailed"));
    }
    active = undefined;
    send({ type: "finished", runId: command.runId, task });
  }
}

/** A reference check needs a key to look for; a provider CLI run has no Tomverse connection, so this value never occurs in text. */
const noConnectionKey = " no-tomverse-connection";
const liveCliPublishMs = 120;

/**
 * One task run by the person's own provider CLI. The CLI does the work inside the permission it was started with; this only
 * reads what it reports, shows it as the task, asks the person where the CLI asks (Claude Code), and stops the whole process
 * tree on request. It sends nothing to a Tomverse API and uses no Tomverse credit.
 */
async function finishedReview(route: IndependentReviewRoute | undefined, task: Task, project: ProjectRoot,
  base: Awaited<ReturnType<typeof captureTaskReviewBase>> | undefined, checks: ReviewCheck[], providers: string[], credentials: string[], run?: string) {
  if (!route || task.status !== "completed" || task.readOnly) return;
  const candidate = await taskReviewCandidate(route, project, base, checks, providers, credentials);
  return candidate && "diff" in candidate && run ? { ...candidate, run } : candidate;
}

/**
 * The task's changes so far as an independent review would read them (undefined when nothing changed). It is what the run's end sends
 * to a reviewer, and what a pull request proposal sends before its card opens, so both read the same changes the same way.
 */
async function taskReviewCandidate(route: IndependentReviewRoute, project: ProjectRoot,
  base: Awaited<ReturnType<typeof captureTaskReviewBase>> | undefined, checks: ReviewCheck[], providers: string[], credentials: string[], committed = false) {
  if (!base || typeof base === "string") return { route, reason: base ?? "workspace" } as const;
  const patch = await readTaskReviewPatch(project, base, { committed });
  if ("reason" in patch) return patch.reason === "empty" ? undefined : { route, reason: patch.reason };
  if (!reviewHasPassedChecks(checks)) return { route, reason: "no-checks" } as const;
  if (credentials.some((key) => key && patch.diff.includes(key))) return { route, reason: "secret" } as const;
  const candidate = checkedReviewCandidate(route, patch.diff, providers);
  return committed && "diff" in candidate ? { ...candidate, head: patch.head } : candidate;
}

async function executeProviderCli(command: Extract<WorkerCommand, { type: "start-provider-cli" }>) {
  if (active) return;
  // The Z.ai key is the one provider key a run holds: it never appears in what the task shows or saves.
  const zaiKey = command.zai?.key;
  // Variables the person approved for this turn (an env card): only the commands Desktop runs for the CLI get them (an outside-the-sandbox
  // command, a trusted script), never the CLI process, whose model would otherwise be able to read them; their values never show.
  const grantedEnv: Record<string, string> = {};
  const clean = (text: string) => withoutGrantedValues(withoutKey(cleanText(text, noConnectionKey), zaiKey), redactableValues(grantedEnv));
  const prompt = clean(command.prompt);
  const plan = cliPermissionPlan(command.provider, command.permission);
  const task: Task = {
    ...liveCliConversation(command.previous, prompt, command.references),
    id: command.history?.id ?? null, root: command.project.path, status: "starting", effort: "default",
    execution: liveCliExecution(command.provider),
    readOnly: plan.grants === "read_only", liveCliPermission: plan.grants, savedLocally: !!command.history, liveCli: true,
    liveCliModel: command.modelName ?? null, liveCliSelection: command.selection, liveCliTests: command.previous?.liveCliTests,
    cliSummary: command.previous?.cliSummary, checks: [], transmission: [],
  };
  if (recovery) {
    task.status = "failed";
    task.entries.push(desktopCodeNotice("recoveryRunning"));
    send({ type: "finished", runId: command.runId, task });
    return;
  }
  const control: ActiveRun = { runId: command.runId, cancelled: false, abort: new AbortController() };
  active = control;
  transient = undefined;
  let unlockProject: (() => void) | undefined;
  let lock: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refusedReadOnly = false;
  let refusedStart = false;
  let reviewBase: Awaited<ReturnType<typeof captureTaskReviewBase>> | undefined;
  let browserServer: Awaited<ReturnType<typeof startNativeMcpServer>> | undefined;
  const reviewChecks = new Map<string, ReviewCheck>();
  const publishReview = prePublishReview({ route: command.independentReview, taskId: () => task.id, root: command.project.path,
    candidate: (route) => taskReviewCandidate(route, command.project, reviewBase, [...reviewChecks.values()],
      independentReviewProviders([], command.provider, () => undefined), [...(zaiKey ? [zaiKey] : []), ...Object.values(grantedEnv)], true) });
  let reviewHeld = false;
  let reviewCliPass = 0;
  const source = () => ({ cli: liveCliNames[command.provider], model: task.liveCliModel ?? undefined });
  let transcript = createTranscript(clean, source);
  const earlierChanges: Task["changes"] = [];
  const leading: Task["entries"] = [...task.entries];
  const turnStart = leading.length - 1;
  task.failureDetail = undefined;
  task.failureNotice = undefined;
  const changes = () => {
    const byId = new Map((command.previous?.changes ?? []).map((change) => [change.id, change]));
    for (const change of earlierChanges) byId.set(change.id, mergeReportedChange(byId.get(change.id), change));
    for (const change of transcript.changes) byId.set(change.id, mergeReportedChange(byId.get(change.id), change));
    return [...byId.values()].slice(-LIVE_CLI_LIMITS.changes);
  };
  const refresh = () => {
    timer = undefined;
    task.entries = [...leading, ...transcript.entries];
    task.changes = changes();
    // The answer being written is cleaned whole on every update, so a key split across stream pieces is caught too.
    task.streamingAnswer = transcript.streaming ? clean(transcript.streaming) : undefined;
    task.status = control.cancelled ? "stopping" : control.approval ? "approval" : "running";
    send({ type: "task", runId: command.runId, task });
  };
  // The CLI can print faster than the window can draw: updates are sent at most this often.
  const refreshSoon = () => { timer ??= setTimeout(refresh, liveCliPublishMs); };
  // One card at a time: the CLI's own requests and the browser server's can arrive together, and the run holds one open approval.
  let asking: Promise<unknown> = Promise.resolve();
  const askDecision = (request: ApprovalRequest, signal: AbortSignal) => {
    const next = asking.then(() => askOne(request, signal));
    asking = next.catch(() => undefined);
    return next;
  };
  const askOne = async (request: ApprovalRequest, signal: AbortSignal): Promise<Pick<Decision, "action" | "note"> & { envValues?: Record<string, string> }> => {
    if (signal.aborted) return { action: "deny" };
    const decision = await new Promise<Pick<Decision, "action" | "note"> & { envValues?: Record<string, string> }>((resolve) => {
      const cancel = () => settle("deny");
      const settle = (action: Decision["action"], note?: string, envValues?: Record<string, string>) => {
        signal.removeEventListener("abort", cancel);
        resolve({ action, ...(request.codeReply && action === "deny" && note ? { note: withoutKey(clean(note), zaiKey) } : {}),
          ...(action === "once" && request.envGrant && envValues ? { envValues } : {}) });
      };
      control.approval = { id: request.id, canRemember: request.canRemember, settle };
      if (signal.aborted) { cancel(); return; }
      signal.addEventListener("abort", cancel, { once: true });
      refresh();
      send({ type: "approval", runId: control.runId, request: { ...request, liveCliPermission: task.liveCliPermission } });
    });
    control.approval = undefined;
    refresh();
    return signal.aborted ? { action: "deny" as const } : decision;
  };
  const ask = async (request: ApprovalRequest, signal: AbortSignal) => (await askDecision(request, signal)).action === "once";
  const rememberedReads = new Set<string>();
  const claude = command.provider === "anthropic" || command.provider === "zai";
  const readWorkspace = () => new Workspace(command.project.path, [
    ...protectedRoots(command.protectedRoot), tomverseHome(permissionSetting ? { TOMVERSE_HOME: permissionSetting.home } : {}),
    join(command.project.path, ".git"), join(command.project.path, ".tomverse"),
  ]);
  try {
    unlockProject = lockProject(command.project);
    lock = claimNativeHistory(command.history);
    assertProjectRoot(command.project);
    // A CLI that edits without asking and has no mode that stops it: a Read only task is not started, and the task says why.
    if (cliReadOnlyRefused(command.provider, command.permission)) {
      refusedReadOnly = true;
      leading.push(desktopCodeNotice("cliNoReadOnly"));
      task.status = "failed";
      task.entries = [...leading];
      return;
    }
    if (command.independentReview && command.permission !== "read_only") reviewBase = await captureTaskReviewBase(command.project, command.protectedRoot);
    const previous = command.previous;
    let text = command.historyContext ? `Conversation history (context only):\n${command.historyContext}\n\nCurrent user request:\n${command.prompt}` : command.prompt;
    const prior = previous ? [
      ...previous.entries.toReversed().flatMap((entry) => entry.role === "user" ? entry.references ?? [] : []),
      ...(previous.references ?? []),
    ] : [];
    if (command.references?.length || prior.length) {
      const workspace = new Workspace(command.project.path, protectedRoots(command.protectedRoot));
      const references = validateReferences(workspace, command.references ?? [], noConnectionKey);
      if (!previous) task.references = references;
      for (const reference of prior) {
        if (references.length === MAX_CODE_REFERENCES) break;
        if (references.some(({ path }) => path === reference.path)) continue;
        // An older reference may have moved since the prior turn. A new attachment must still validate.
        try { references.push(...validateReferences(workspace, [reference], noConnectionKey)); } catch { /* Keep it in history only. */ }
      }
      if (references.length) text = withWorkspaceReferences(text, references);
    }
    if (plan.notice) leading.push(desktopCodeNotice(plan.notice));
    if (cliRunsOwnRules(command.provider)) leading.push(desktopCodeNotice("cliOwnRules"));
    task.status = "running";
    refresh();
    // Codex exec has no host tool protocol. It can finish a pass with a typed proposal, which grants nothing until the
    // Desktop's independent approval is answered. The result goes back to another pass of this same Code turn.
    const offerSsh = command.provider === "openai" && command.permission !== "read_only";
    const projectRules = () => {
      const source = command.sourceProject ?? command.project;
      assertProjectRoot(source);
      return new PermissionRuleStore({ root: source.path,
        env: permissionSetting ? { TOMVERSE_HOME: permissionSetting.home } : {} }).effective();
    };
    const gitRequested = !!command.githubSignIn && !command.project.remote && command.permission !== "read_only";
    // The same notes file as the Tomverse API runtime (and a worktree task uses the project it was made from), so a fact one CLI
    // learned reaches the next task whichever CLI or model runs it. A private task (no saved history) and a remote one keep none.
    const memory = task.savedLocally && !command.project.remote
      ? codeMemoryFor(process.env.TOMVERSE_DESKTOP_CODE_MEMORY, command.sourceProject ?? command.project, clean) : undefined;
    let memorySearches = 0;
    const keptNotes: string[] = [];
    let gitActionsClosed = false;
    const usedGitActions = new Set<AgentGitAction["kind"]>();
    let rejectedGitReplies = 0;
    const canInspect = (kind: "file" | "git" | "script" = "git") => {
      if (command.permission !== "allow_all" || permissionSetting?.mode !== "allow_all" || command.project.remote) return false;
      // An unrelated network or plugin rule must not turn every local file read into an approval.
      // A trusted script may use everything the account can access, so every restrictive rule matters there.
      try { return projectRules().every(rule => rule.effect === "allow" || (kind !== "script" &&
        rule.tool !== "run_command" && (kind !== "file" || rule.tool !== "apply_patch"))); } catch { return false; }
    };
    // A CLI that can read credential files without asking starts in a project holding them only once the person approves, in every
    // mode but Allow all on a project without restrictive rules, which starts it without the card (owner decision 2026-12-07).
    const credentialCard = canInspect("script") ? null : await credentialStartCard(command.provider, command.project.path, clean);
    if (credentialCard && !await ask(credentialCard, control.abort.signal)) {
      refusedStart = true;
      leading.push(desktopCodeNotice("cliCredentialsDeclined"));
      task.status = "failed";
      task.entries = [...leading];
      return;
    }
    const readMetadata = async (input: LocalGitInspection) => {
      try {
        if (canInspect()) {
          const value = await inspectLocalGit(command.project, input);
          if (canInspect()) return JSON.stringify(value);
        }
      } catch { /* A missing revision or a changed project is not evidence of missing files. */ }
      return "The host could not verify the requested local Git metadata.";
    };
    const scriptGrant = () => permissionSetting?.mode === "allow_all" && command.projectTrustKey &&
      command.projectTrustKey === permissionSetting.projectTrustKey && !command.sourceProject ? permissionSetting.trustedScripts : undefined;
    const unconfirmedScripts = new Set<string>();
    // GitHub reads go through this computer's own gh sign-in (provider-cli-github-read.ts), the same for every CLI. Allow all on a
    // project without restrictive rules reads at once; any other mode asks the person first. Nothing is written and no token is held.
    const githubReads = new Set<string>();
    const readGithub = async (read: GithubRead, signal: AbortSignal) => {
      if (command.project.remote) return "GitHub reads run on this computer only, not for a remote project.";
      const summary = githubReadSummary(read);
      if (githubReads.has(summary)) return "This GitHub read already ran in this turn. Use its earlier result.";
      if (githubReads.size >= 8) return "This turn reached its GitHub read limit.";
      // A project rule that refuses fetching github.com (the web_fetch rule the API run applies) refuses this read; unreadable rules refuse it too.
      // Checked before the card and again right before the read, so a rule added while the card waited still applies.
      const ruleRefusal = () => {
        try {
          const url = "https://github.com/" + read.repo;
          const verdict = evaluatePermission({ approvalId: "github", toolCallId: "github", toolName: "web_fetch", input: { url }, web: { url, host: "github.com" } },
            { mode: "ask", rules: projectRules() });
          return verdict.kind === "deny" ? "A project permission rule refuses reading " + summary + "." : null;
        } catch { return "The project permission rules could not be read, so Desktop did not read GitHub."; }
      };
      const refused = ruleRefusal();
      if (refused) return refused;
      const direct = () => runMode === "allow_all" && canInspect("script");
      if (!direct()) {
        const decision = await askDecision({ id: randomUUID(), root: clean(command.project.path), tool: "GitHub read", canRemember: false,
          inlineCodeApproval: true, atPcOnly: true, explanation: clean("Read " + summary + " with this computer's gh sign-in.") }, signal);
        if (decision.action !== "once" && decision.action !== "run") return "The person declined this GitHub read.";
      }
      signal.throwIfAborted();
      const refusedNow = ruleRefusal();
      if (refusedNow) return refusedNow;
      githubReads.add(summary);
      leading.push({ role: "event", text: clean("GitHub read · " + summary) });
      refresh();
      const run = command.ghFixture && DESKTOP_FIXTURE_ALLOWED ? createFixtureGhRunner(command.ghFixture) : createGhRunner(process.env, command.project.path);
      // The decoded text is checked before JSON escaping (withhold), and the whole answer again after it.
      const result = await readGithubFile(run, read, { signal, withhold: (text) => detectSecrets(text).length > 0 });
      return detectSecrets(result).length ? JSON.stringify({ repo: read.repo, path: read.path, error: "The content looks like it holds a credential, so Desktop withheld it." }) : clean(result);
    };
    // Environment variables the command environment withholds (env-grant.ts): asked on a card at this computer in every mode but
    // Allow all (handed over without it there, owner decision 2026-12-07), never remembered past this turn. The values come from the main process with the answer and reach the CLI of the next passes.
    let envCards = 0;
    const grantEnv = async (action: EnvGrantAction, signal: AbortSignal) => {
      const request = { names: action.names, reason: action.reason };
      if (command.project.remote) return envGrantResult(request, { approved: false, refused: "A remote project's commands run on the other machine; Desktop does not pass this computer's variables there." });
      if (runMode === "read_only" || permissionSetting?.mode === "read_only") return envGrantResult(request, { approved: false, refused: "Read only: Desktop runs no command for this task." });
      const { names, already, blocked } = planEnvGrant(action.names, grantedEnv);
      if (!names.length) return envGrantResult(request, { approved: false, refused: "There is nothing new to ask for.", already, blocked, hostOnly: true });
      if (++envCards > 3) return envGrantResult(request, { approved: false, refused: "This turn reached its limit of environment requests." });
      // Allow all hands the variables over without the card (owner decision 2026-12-07); the main process checks its own mode too.
      const decision = await askDecision({ id: randomUUID(), root: clean(command.project.path), tool: "Environment variables", canRemember: false,
        atPcOnly: true, envGrant: { names, reason: clean(action.reason) }, ...(canInspect("script") ? { envGrantAuto: true as const } : {}) }, signal);
      if (decision.action !== "once" || signal.aborted) return envGrantResult({ ...request, names }, { approved: false, already, blocked, hostOnly: true });
      const values = decision.envValues ?? {};
      for (const name of names) if (typeof values[name] === "string") grantedEnv[name] = values[name]!;
      leading.push({ role: "event", text: "Environment · " + names.join(", ") });
      refresh();
      return envGrantResult({ ...request, names }, { approved: true, values: Object.fromEntries(names.filter((name) => Object.hasOwn(grantedEnv, name)).map((name) => [name, ""])), already, blocked, hostOnly: true });
    };
    // One command the CLI's own sandbox stopped (host-command.ts): shown on a card at this computer outside Allow all, never remembered,
    // and run here once, outside that sandbox, with the variables granted this turn. Project deny rules and the command boundaries
    // (sending data elsewhere, credentials, the app's data) refuse it before the card; an uncertain outcome is never run again.
    let hostCommands = 0;
    const uncertainHostCommands = new Set<string>();
    const runOutsideSandbox = async (action: HostCommandAction, signal: AbortSignal) => {
      const display = action.command ?? (action.argv ?? []).join(" ");
      const answer = (outcome: Parameters<typeof hostCommandResult>[1], shown = display) =>
        hostCommandResult(shown, outcome, (text) => withoutGrantedCuts(clean(text), redactableValues(grantedEnv)), (text) => detectSecrets(text).length > 0);
      if (command.project.remote) return answer({ status: "refused", reason: "A remote project's commands run on the other machine, not here." });
      if (runMode === "read_only" || permissionSetting?.mode === "read_only") return answer({ status: "refused", reason: "Read only: Desktop runs no command for this task." });
      let plan: ReturnType<typeof planCommand>;
      try {
        assertProjectRoot(command.project);
        const folder = readWorkspace().resolve(action.cwd ?? ".", "read");
        plan = planCommand({ argv: action.argv, command: action.command, timeoutSeconds: action.timeoutSeconds }, folder.absolute, 600_000, [], grantedEnv);
      } catch (error) {
        return answer({ status: "refused", reason: error instanceof CommandError ? error.message : "The working folder is not inside this project." });
      }
      const key = JSON.stringify([plan.cwd, plan.file, plan.args]);
      if (uncertainHostCommands.has(key)) return answer({ status: "refused", reason: "This command's earlier run has an uncertain outcome; it is not run again in this turn." }, plan.display);
      const view: ApprovalView = { approvalId: randomUUID(), toolCallId: randomUUID(), toolName: "run_command", root: command.project.path,
        input: { ...(action.argv ? { argv: action.argv } : { command: action.command }), ...(action.cwd ? { cwd: action.cwd } : {}) }, command: plan, explanation: action.reason };
      const refusal = () => {
        const boundary = checkBoundaries(view, { protectedDirs: [tomverseHome(permissionSetting ? { TOMVERSE_HOME: permissionSetting.home } : {}), ...protectedRoots(command.protectedRoot)] });
        if (boundary) return boundary.reason + " Desktop runs outside the sandbox only commands that stay on this computer and touch no credentials or app data.";
        try {
          const verdict = evaluatePermission(view, { mode: "ask", rules: projectRules() });
          return verdict.kind === "deny" ? verdict.reason : null;
        } catch { return "The project permission rules could not be read, so Desktop runs no command outside the sandbox."; }
      };
      const refused = redactableValues(grantedEnv).some((value) => [plan.display, plan.file, plan.cwd, ...plan.args].some((text) => text.includes(value)))
        ? "The command holds a granted variable's value; use the variable's name instead." : refusal();
      if (refused) return answer({ status: "refused", reason: refused }, plan.display);
      if (++hostCommands > HOST_COMMAND_LIMIT) return answer({ status: "refused", reason: "This turn reached its limit of commands run outside the sandbox." }, plan.display);
      // Allow all runs it without the card (owner decision 2026-12-06, again 2026-12-07 for a command that gets a granted
      // variable); the boundaries and project rules above still refuse. Such a command can pass a value back to the model in a form
      // the redaction does not catch, as under Codex's full access and Claude Code's bypass mode.
      if (!canInspect("script")) {
        const decision = await askDecision({ ...describeApproval(view, new ApprovalMemory(), clean), canRemember: false, atPcOnly: true, outsideSandbox: true }, signal);
        if (decision.action !== "once" || signal.aborted) return answer({ status: "declined" }, plan.display);
      }
      if (signal.aborted) return answer({ status: "declined" }, plan.display);
      assertProjectRoot(command.project);
      const refusedNow = refusal();
      if (refusedNow) return answer({ status: "refused", reason: refusedNow }, plan.display);
      const label = plan.display.length > 200 ? plan.display.slice(0, 199) + "…" : plan.display;
      leading.push({ role: "event", text: clean("Outside the sandbox · " + label) });
      refresh();
      uncertainHostCommands.add(key);
      const result = await runCommand(plan, AbortSignal.any([signal, scriptLease.signal]), undefined, [], undefined, grantedEnv);
      const confirmed = !result.cancelled && !result.timedOut && result.exitCode !== null && result.processTreeChecked && !result.residualProcesses.length;
      if (confirmed || result.spawnError) uncertainHostCommands.delete(key);
      const state = result.spawnError ? "failed" : !confirmed ? "unconfirmed" : result.exitCode === 0 ? "done" : "failed";
      reviewChecks.set(key, { command: clean(label).slice(0, 240), state, exitCode: result.exitCode ?? undefined });
      leading.push({ role: "event", text: clean("Outside the sandbox · " + label + " · " + (result.spawnError ? "did not start" : result.cancelled ? "cancelled" : result.timedOut ? "timed out" : !confirmed ? "outcome unknown" : "exit " + result.exitCode)) });
      refresh();
      return answer({ status: "ran", result, confirmed }, plan.display);
    };
    const runLocal = async (action: LocalAction, signal: AbortSignal) => {
      signal.throwIfAborted();
      if (action.kind === "env") return grantEnv(action, signal).catch(() => "The environment request was stopped before it finished.");
      if (action.kind === "command") return runOutsideSandbox(action, signal).catch(() => "The command request was stopped before it finished.");
      if (action.kind === "github") return readGithub(action, signal).catch(() => "The GitHub read was stopped before it finished.");
      const redact = (text: string) => detectSecrets(text).length ? "[private output withheld]" : clean(text);
      try {
        const permissionKind = action.kind === "script" || action.kind === "git" ? action.kind : "file";
        if (!canInspect(permissionKind)) return "Project permission changed.";
        if (action.kind === "script") {
          const plan = trustedScriptPlan(command.project.path, action, scriptGrant() ?? []);
          if (!plan) return "This npm script needs project trust. Review the project script setting in the permission menu.";
          const id = JSON.stringify([plan.cwd, action.name]);
          if (unconfirmedScripts.has(id)) return "This verification is running or its outcome is uncertain. Check the recorded result before retrying.";
          assertProjectRoot(command.project);
          unconfirmedScripts.add(id);
          const label = "npm run " + action.name;
          leading.push({ role: "event", text: label });
          refresh();
          const result = await runProjectScript(plan, AbortSignal.any([signal, scriptLease.signal]), grantedEnv);
          const confirmed = !result.cancelled && !result.timedOut && result.exitCode !== null && result.processTreeChecked && !result.residualProcesses.length;
          if (confirmed) unconfirmedScripts.delete(id);
          const state = !confirmed ? "unconfirmed" : !result.spawnError && result.exitCode === 0 ? "done" : "failed";
          reviewChecks.set(id, { command: label, state, exitCode: result.exitCode ?? undefined });
          leading.push({ role: "event", text: label + " · " + (result.cancelled ? "cancelled" : result.timedOut ? "timed out" : !confirmed ? "outcome unknown" : "exit " + result.exitCode) });
          refresh();
          return JSON.stringify({ script: action.name, folder: action.folder ?? ".", exitCode: result.exitCode, confirmed, timedOut: result.timedOut, cancelled: result.cancelled, started: !result.spawnError });
        }
        const value = action.kind === "git" ? await readLocalGitView(command.project, action.view)
          : action.kind === "search" ? await searchProject(command.project, readWorkspace(), action, signal)
          : projectFileResult(command.project, readWorkspace(), action, redact);
        return canInspect(permissionKind) ? redact(JSON.stringify(value)) : "Project permission changed.";
      } catch { return "Desktop could not verify this project action. Check the selected project and its permission rules."; }
    };
    const acpResults: { request: LocalAction; result: string }[] = [];
    const proposals: { local: LocalAction | null; ssh: TaskSshInput | null; write: string | null; git: NonNullable<ReturnType<typeof splitCliGitProposal>>["proposal"] | null; gitRejected: string | null; memorySearch: string | null } = { local: null, ssh: null, write: null, git: null, gitRejected: null, memorySearch: null };
    let runMode = command.permission;
    // The browser panel for every provider CLI (the person's switch, on by default, read by the main process): a loopback server of this
    // run whose tools take every decision themselves (provider-cli-browser.ts); the main process checks each request against the live run.
    // Each CLI adapter passes it on in its own way and adds the guidance only when the CLI was given it (provider-cli-exec.ts).
    const browserTools = command.browserAgent && !command.project.remote ? createCliBrowserTools({
      host: (request, signal) => requestBrowserAgent(control, request, signal), web: command.browserWeb === true, chrome: command.browserChrome === true,
      // A deny rule for the site (web_fetch, the rule the API run applies to browser_navigate) refuses it; unreadable rules refuse every site.
      siteRule: (url, host) => {
        try {
          // PermissionRuleStore.effective() throws when a rules file cannot be read (it never yields evaluate's "unreadable",
          // which evaluate would answer with a card); the catch below refuses every public site then, a site approved earlier
          // in the run included, so no site opens without its rules having been checked.
          const verdict = evaluatePermission({ approvalId: "browser", toolCallId: "browser", toolName: "browser_navigate", input: { url }, web: { url, host } },
            { mode: "ask", rules: projectRules() });
          if (verdict.kind === "deny") return { refuse: verdict.reason };
          // Anything that asks but the ordinary "a site you approved" boundary (an ask rule, say) is asked at every open.
          if (verdict.kind === "human" && !(verdict.policy.source === "boundary" && verdict.policy.detail === "web_host")) return { askEachTime: true };
          return null;
        } catch { return { refuse: "The permission rules could not be read, so no public site is opened." }; }
      },
      // The stricter of the run's grant and the person's mode now; Allow all also needs a project without restrictive rules.
      mode: () => permissionSetting?.mode === "read_only" ? "read_only" : runMode === "allow_all" && !canInspect() ? "ask" : runMode,
      ask: async (request, signal) => (await askDecision(request, signal)).action, root: command.project.path, clean }) : undefined;
    // The screen (the person's switch, off by default) rides on the same loopback server; provider-cli-computer.ts takes its decisions.
    const computerTools = command.computerUse && !command.project.remote ? createCliComputerTools({
      host: (request, signal) => requestComputerAgent(control, request, signal),
      mode: () => permissionSetting?.mode === "read_only" ? "read_only" : runMode,
      ask: async (request, signal) => (await askDecision(request, signal)).action, root: command.project.path, clean }) : undefined;
    browserServer = browserTools || computerTools ? await startNativeMcpServer({ register: (server, signalOf) => {
      browserTools?.register(server, signalOf);
      computerTools?.register(server, signalOf);
    } }, control.abort.signal, async () => undefined) : undefined;
    const acts = runMode !== "read_only";
    const browserMcp = browserServer && { name: CLI_BROWSER_SERVER, url: browserServer.descriptor.url, headers: browserServer.descriptor.headers,
      tools: [...(browserTools ? cliBrowserToolNames(acts) : []), ...(computerTools ? cliComputerToolNames(acts) : [])],
      guidance: [...(browserTools ? [cliBrowserGuidance({ web: command.browserWeb === true, chrome: command.browserChrome === true, acts })] : []),
        ...(computerTools ? [cliComputerGuidance(acts)] : [])].join(" ") };
    // The last request of the current pass that Desktop refused or the person declined, named in a failure that follows it.
    let declined: string | undefined;
    // A request answered no (refused unseen or declined on the card, not one Desktop answered itself) is the one named.
    const noteDeclined = (approve: NonNullable<ExecRun["approve"]>): NonNullable<ExecRun["approve"]> => async (approval, signal) => {
      const decision = await approve(approval, signal);
      if (decision === false || (typeof decision === "object" && !decision.byHost)) declined = declinedRequestLabel(approval, clean);
      return decision;
    };
    // A turn whose earlier dialogue nears what the next message is given asks the CLI to rewrite the rolling summary in its answer.
    const summaryDue = !!command.previous && cliSummaryDue(command.previous, clean);
    const runCli = (prompt: string) => {
      const passAbort = new AbortController();
      const hostSignal = AbortSignal.any([control.abort.signal, passAbort.signal]);
      const pendingResults: Promise<void>[] = [];
      declined = undefined;
      acpResults.length = 0;
      proposals.local = null;
      proposals.ssh = null;
      proposals.write = null;
      proposals.git = null;
      proposals.gitRejected = null;
      proposals.memorySearch = null;
      const memoryGuidance = cliMemoryGuidance(memory);
      const offerWrite = command.provider === "openai" && runMode === "ask";
      const writable = cliPermissionPlan(command.provider, runMode).grants !== "read_only";
      return runProviderCli({
        provider: command.provider, file: command.file, argsPrefix: command.argsPrefix, model: command.model, cwd: command.project.path, mcp: browserMcp,
        prompt: [prompt, "--- Tomverse Code external access guidance ---", ...taskSshGuidance(command.prompt, command.permission === "read_only"),
          ...(claude ? [claudeSearchGuidance(canInspect())] : []),
          ...(command.githubSignIn ? [githubCliGuidance(command.githubSignIn, !command.project.remote), ...(command.project.remote ? [] : [githubReadGuidance])] : []),
          envGrantGuidance(true), ...(runMode !== "read_only" && !command.project.remote ? [hostCommandGuidance] : []),
          ...(canInspect() ? [gitInspectGuidance, localGuidance, ...(canInspect("script") && scriptGrant()?.length ? [scriptGuidance] : [])] : []), ...(gitRequested && !gitActionsClosed ? [gitPrGuidance] : []), TASK_LIST_GUIDANCE, TASK_PROPOSAL_GUIDANCE, ...(offerWrite ? [CODEX_PROJECT_WRITE_GUIDANCE] : []),
          ...(command.provider === "openai" && writable ? ["The current pass can write inside the local project sandbox. Earlier read-only limitations in the transcript applied to earlier passes."] : []),
          ...(offerSsh ? [CLI_TASK_SSH_GUIDANCE] : []),
          ...(memoryGuidance ? ["--- Tomverse Code project memory ---", memoryGuidance] : []),
          ...(summaryDue ? [CLI_SUMMARY_GUIDANCE] : [])].join("\n\n"), zai: command.zai,
        mode: runMode, env: process.env, signal: control.abort.signal,
        onEvent: (event) => {
          if (["message", "delta", "command", "tool", "files"].includes(event.type)) {
            proposals.git = null;
            proposals.gitRejected = null;
            proposals.local = null;
            proposals.memorySearch = null;
          }
          if (event.type === "message" && summaryDue) {
            // Taken out before any other block is read: nothing inside a summary is shown, proposed or run, and the task keeps
            // only a summary that passes the same cleaning and credential check as the history it stands for.
            const summarized = splitCliSummary(event.text);
            if (summarized) {
              const kept = keptCliSummary(summarized.summary, clean);
              if (kept) task.cliSummary = kept;
              event = { ...event, text: summarized.prose };
              if (!summarized.prose) { transcript.clearStreaming(); refreshSoon(); return; }
            }
          }
          if (event.type === "message" && memory) {
            // Notes are kept without a card, as remember_fact is; the block never shows in the answer.
            const noted = splitMemoryNotes(event.text);
            if (noted) {
              keptNotes.push(...keepMemoryNotes(memory, noted.notes));
              event = { ...event, text: noted.prose };
            }
            const search = memorySearches < MEMORY_SEARCHES_PER_TURN ? splitMemorySearch(event.text) : null;
            if (search) {
              proposals.memorySearch = search.query;
              transcript.clearStreaming();
              if (search.prose) transcript.apply({ ...event, text: search.prose });
              refreshSoon();
              return;
            }
            if (noted && !noted.prose) { transcript.clearStreaming(); refreshSoon(); return; }
          }
          if (event.type === "message") {
            const local = splitLocalProposal(event.text);
            // A GitHub read is offered in every mode: outside Allow all it asks the person (readGithub).
            if (local && (canInspect() || local.proposal.kind === "env" || local.proposal.kind === "command" || (local.proposal.kind === "github" && !command.project.remote))) {
              proposals.local = local.proposal;
              proposals.ssh = null;
              proposals.write = null;
              transcript.clearStreaming();
              // As with a Git proposal, the explanation written before the block stays; the block itself is answered by Desktop.
              if (local.prose) transcript.apply({ ...event, text: local.prose });
              refreshSoon();
              return;
            }
            const split = splitCliGitProposal(event.text);
            const git = split?.proposal;
            if (git && (git.kind === "inspect" ? canInspect() : gitRequested)) {
              proposals.git = git;
              proposals.ssh = null;
              proposals.write = null;
              transcript.clearStreaming();
              // The explanation written before the block stays in the conversation; the block itself becomes the card.
              if (split.prose) transcript.apply({ ...event, text: split.prose });
              refreshSoon();
              return;
            }
            // A closing block that cannot become a card would otherwise end the run as plain JSON with nothing pushed or said.
            const rejected = gitRequested && !gitActionsClosed ? rejectedCliGitProposal(event.text) : null;
            if (rejected) {
              proposals.gitRejected = rejected.reason;
              proposals.ssh = null;
              proposals.write = null;
              transcript.clearStreaming();
              if (rejected.prose) transcript.apply({ ...event, text: rejected.prose });
              refreshSoon();
              return;
            }
          }
          if (command.provider === "openai" && event.type === "message") {
            const proposal = readCliSshProposal(event.text);
            const write = readCodexWriteRequest(event.text);
            proposals.ssh = offerSsh ? proposal : null;
            proposals.write = offerWrite ? write : null;
            if (proposal || (write && offerWrite)) {
              transcript.clearStreaming();
              if (proposal && !offerSsh) transcript.apply({ ...event, text: "Read-only mode does not allow remote commands." });
              refreshSoon();
              return;
            }
          } else if (event.type === "delta" || event.type === "command" || event.type === "tool" || event.type === "files") {
            proposals.ssh = null;
            proposals.write = null;
          }
          if (event.type === "protection_compacted") leading.push(desktopCodeNotice("cliCredentialsCompacted"));
          const observedModel = event.type === "session" || event.type === "message" ? event.model : undefined;
          if (observedModel && cliModelArgumentPattern.test(observedModel)) {
            task.liveCliModel = observedModel === command.model ? command.modelName ?? clean(observedModel) : clean(observedModel);
          }
          if (event.type === "command") {
            const id = `${reviewCliPass}:${event.id}`;
            const label = event.command || reviewChecks.get(id)?.command;
            if (label && (command.independentReview || verificationCommand.test(label))) {
              if (!command.independentReview && !reviewChecks.has(id) && reviewChecks.size >= 24) {
                reviewChecks.delete(reviewChecks.keys().next().value!);
              }
              reviewChecks.set(id, { command: label, state: event.state, exitCode: event.exitCode ?? (event.state === "done" ? 0 : undefined) });
            }
          }
          if (event.type === "tool" && event.state === "done" && event.readPath) {
            const path = relative(task.root, resolve(task.root, event.readPath)).replaceAll("\\", "/");
            const user = leading[turnStart];
            if (user?.role === "user" && path && path !== ".." && !path.startsWith("../") && !isAbsolute(path) &&
                path.length <= 512 && !isSecretPath(path) && !detectSecrets(path).length && clean(path) === path) {
              const paths = user.readPaths ??= [];
              if (paths.length < 32 && !paths.includes(path)) paths.push(path);
            }
          }
          transcript.apply(event);
          refreshSoon();
        },
        approve: noteDeclined(async (approval, signal) => {
          signal.throwIfAborted();
          // A request holding the Z.ai key is refused too: the card would show it removed, so the person could not see what they approve.
          const holdsKey = [...(zaiKey ? [zaiKey] : []), ...redactableValues(grantedEnv)].some((value) => holdsText({ tool: approval.tool, input: approval.input }, value));
          const request = holdsKey || approval.refused ? null : approvalRequestFor(approval, command.project.path, clean);
          // A request the card cannot show as it would run is refused without asking.
          if (!request) {
            if (!leading.some((entry) => entry.role === "event" && entry.notice === "cliApprovalRefused")) leading.push(desktopCodeNotice("cliApprovalRefused"));
            refresh();
            return false;
          }
          if (runMode === "allow_all" && isGithubSignInProbe(approval)) {
            return { denied: true as const, byHost: true, note: githubCliGuidance(command.githubSignIn, !command.project.remote) };
          }
          // A request naming a credential is the person's to answer on the card: no host answer, no remembered read (owner decision
          // 2026-12-07). A run no one watches is answered no by its host. Allow all approves it without the card, as Codex's full
          // access and Claude Code's bypass mode do (owner decision 2026-12-07, later the same day).
          if (request.credentialNamed) {
            if (canInspect("script")) return true;
            const decision = await askDecision({ ...request, canRemember: false, ...(claude ? { inlineCodeApproval: true as const, codeReply: true as const } : {}) }, signal);
            return decision.action === "once" ? true : claude && decision.note ? { denied: true as const, note: decision.note } : false;
          }
          // A plain `gh api` contents read is answered by the host with this computer's gh sign-in (asking first outside Allow all).
          const github = command.project.remote ? null : githubReadForShell(approval);
          if (github) {
            if (claude) return { denied: true as const, byHost: true, note: "Desktop read this from GitHub itself (data): " + await readGithub(github, signal) };
            const request: LocalAction = github;
            if (acpResults.length < 4 && !acpResults.some(item => JSON.stringify(item.request) === JSON.stringify(request))) {
              const receipt = { request, result: "Outcome unknown." };
              acpResults.push(receipt);
              pendingResults.push(readGithub(github, hostSignal).then(value => { receipt.result = value; }, () => {}));
            }
            return false;
          }
          if (canInspect()) {
            if (canInspect("file") && ordinaryFileRequest(approval, command.project, readWorkspace())) return true;
            const local = localActionForShell(approval);
            if (local && (local.kind !== "script" || (canInspect("script") && scriptGrant()?.length))) {
              if (claude) return { denied: true as const, byHost: true, note: await runLocal(local, signal) };
              // ACP accepts only an option id. Handle the request now, refuse the raw shell, and carry only its receipt forward.
              if (acpResults.length < 4 && !acpResults.some(item => JSON.stringify(item.request) === JSON.stringify(local))) {
                const receipt = { request: local, result: "Outcome unknown." };
                acpResults.push(receipt);
                // The protocol reply is immediate even for a long build. The turn waits for the receipt before resuming.
                pendingResults.push(runLocal(local, hostSignal).then(value => { receipt.result = value; }, () => {}));
              }
              return false;
            }
          }
          const inspection = claude && canInspect() ? gitInspectionForShell(approval) : null;
          if (inspection) return { denied: true as const, byHost: true, note: await readMetadata(inspection) };
          // Allow all: a read-only inspection line (cd into the project, ls, cat, head, Git history and status reads) is answered
          // with host reads instead of the card. The shell string itself never runs.
          const shellRead = claude && canInspect() && canInspect("file") ? readOnlyShellPlan(approval, command.project.path) : null;
          let hostReadFailed = false;
          if (shellRead) {
            const redact = (value: string) => detectSecrets(value).length ? "[private output withheld]" : clean(value);
            try {
              const results = await runReadOnlyShell(shellRead, { project: command.project, workspace: readWorkspace, redact,
                git: (folder, args, scoped) => readGitInFolder(command.project, folder, args, scoped) }, signal);
              if (canInspect() && canInspect("file")) return { denied: true as const, byHost: true, note: shellReadNote(results) };
            } catch { hostReadFailed = true; /* A changed project or permission falls back to the card. */ }
          }
          // Allow all (owner decision 2026-12-06): like Codex's full access and Claude Code's bypass mode, every request runs
          // without the card. A request naming a credential went to the card above, one holding a granted value was refused, and
          // an ACP request its classifier refused stays refused (provider-cli-acp.ts); a project with a restrictive rule still asks.
          // That refusal reads the names in the request only: a command it approves can read whatever the account can (a link
          // to a .env, a path built at run time), as under Codex's full access and Claude Code's bypass mode.
          if (canInspect("script") && !hostReadFailed) return true;
          if (!claude) return ask(request, signal);
          const input = approval.tool === "Read" ? claudeReadInput.strict().safeParse(approval.input) : undefined;
          const readKey = () => input?.success && clean(input.data.file_path) === input.data.file_path && permissionSetting?.mode !== "read_only"
            ? bindClaudeRead(readWorkspace(), command.project, input.data.file_path) : undefined;
          const initial = readKey();
          if (initial && rememberedReads.has(initial)) return true;
          const decision = await askDecision({ ...request, inlineCodeApproval: true, codeReply: true, atPcOnly: true,
            canRemember: !!initial }, signal);
          if (decision.action === "run") {
            if (!initial || readKey() !== initial) return false;
            if (rememberedReads.size < 64) rememberedReads.add(initial);
            return true;
          }
          return decision.action === "once" ? true : decision.note ? { denied: true as const, note: decision.note } : false;
        }),
      }).then(result => {
        if (result.status !== "completed") passAbort.abort();
        return result;
      }, error => {
        passAbort.abort();
        throw error;
      }).finally(() => Promise.all(pendingResults));
    };
    const originalPrompt = text;
    let currentPrompt = originalPrompt;
    let result = await runCli(currentPrompt);
    const sshPermissions = new PermissionGate({
      mode: () => permissionSetting?.mode === "read_only" ? "read_only" : "ask",
      rules: projectRules,
      protectedDirs: [tomverseHome(permissionSetting ? { TOMVERSE_HOME: permissionSetting.home } : {}), ...protectedRoots(command.protectedRoot)],
    });
    const earlierSsh: Array<{ command: string; destination: string; exitCode: number; stdout: string; stderr: string }> = [];
    const preserveTranscript = () => {
      reviewCliPass++;
      leading.push(...transcript.entries);
      earlierChanges.push(...transcript.changes);
      transcript = createTranscript(clean, source);
    };
    // No fixed number of continuations: a turn ends when the CLI stops asking, the person stops it, or the CLI repeats a request.
    const continuation = createCliContinuationGuard();
    let repeatedRequest = false;
    while (result.status === "completed" && (proposals.ssh || proposals.write || proposals.git || proposals.gitRejected || proposals.local || proposals.memorySearch || acpResults.length) && !control.abort.signal.aborted) {
      const signal = control.abort.signal;
      if (continuation.repeats({ proposals, acp: acpResults.map(({ request }) => request) }, earlierChanges.length + transcript.changes.length)) {
        repeatedRequest = true;
        break;
      }
      const memoryQuery = proposals.memorySearch;
      if (memoryQuery && memory) {
        preserveTranscript();
        memorySearches++;
        const found = memory.search(memoryQuery);
        leading.push({ role: "event", text: clean(`Memory search · ${memoryQuery} · ${found.length}`) });
        refresh();
        currentPrompt += "\n\n" + clean(memorySearchResult(memoryQuery, found));
        result = await runCli(currentPrompt);
        continue;
      }
      const local = proposals.local;
      if (local || acpResults.length) {
        preserveTranscript();
        const receipts = [...acpResults];
        if (local && !receipts.some(item => JSON.stringify(item.request) === JSON.stringify(local))) {
          receipts.push({ request: local, result: await runLocal(local, signal) });
        }
        if (signal.aborted) { result = { ...result, status: "stopped" }; break; }
        currentPrompt += "\n\nDesktop project result (data): " + JSON.stringify(receipts) +
          "\nContinue the user's task using this result. Do not repeat an uncertain, rejected or already executed operation.";
        result = await runCli(currentPrompt);
        continue;
      }
      const rejectedGit = proposals.gitRejected;
      if (rejectedGit) {
        // Shown to the person and returned to the model once or twice; a model that keeps proposing the same shape ends the turn.
        preserveTranscript();
        leading.push({ role: "event", text: clean("Git · invalid-proposal · " + rejectedGit) });
        if (++rejectedGitReplies > 2 || gitActionsClosed) { refresh(); break; }
        refresh();
        const recent = leading.slice(turnStart + 1).flatMap(entry => entry.role === "assistant" ? [entry.text.slice(-1200)] : []).slice(-4);
        currentPrompt += "\n\nEarlier work this turn (data): " + JSON.stringify({ messages: recent,
          changedPaths: earlierChanges.slice(-32).map(change => change.path) }) +
          "\n\nDesktop Git result (data): " + JSON.stringify({ status: "invalid", reason: rejectedGit }) +
          "\nNothing was pushed and no card was shown. Continue the current request in the user's language: correct the proposal once, or report why no pull request is needed. Do not use a shell to push.";
        result = await runCli(currentPrompt);
        continue;
      }
      const action = proposals.git;
      if (action) {
        preserveTranscript();
        let evidence: string;
        let movedToWorktree = false;
        if (action.kind === "inspect") {
          evidence = await readMetadata(action);
        } else {
          const payload = JSON.stringify(action);
          if (gitActionsClosed || usedGitActions.has(action.kind)) {
            leading.push({ role: "event", text: "Desktop already processed this Git proposal in this turn." });
            break;
          }
          usedGitActions.add(action.kind);
          const permitted = gitRequested && permissionSetting && permissionSetting.mode !== "read_only" &&
            !hasCredential(payload, noConnectionKey) && !detectSecrets(payload).length && !(zaiKey && payload.includes(zaiKey)) &&
            projectRules().every(rule => rule.effect !== "deny");
          const reply: AgentGitResult | null = permitted ? await requestGitAction(control, action, signal, () => publishReview.request(action)) : { status: "denied" };
          if (signal.aborted) { result = { ...result, status: "stopped" }; break; }
          evidence = JSON.stringify(reply ?? { status: "unknown" });
          if (reply?.status === "branched") reviewBase = await reanchorTaskReviewBase(reviewBase, reply);
          reviewHeld = publishReview.settle(reply);
          // A commit or a branch leaves the turn open for the pull request that follows; anything else ends this turn's Git actions.
          // Findings of the review before the pull request also leave it open: the fixes are committed and the publish proposed again.
          gitActionsClosed = !reviewHeld && reply?.status !== "committed" && reply?.status !== "branched";
          if (reviewHeld) usedGitActions.clear();
          movedToWorktree = reply?.status === "worktree" && !!reply.path;
          leading.push({ role: "event", text: clean(describeGitResult(reply)) });
        }
        refresh();
        const recent = leading.slice(turnStart + 1).flatMap(entry => entry.role === "assistant" ? [entry.text.slice(-1200)] : []).slice(-4);
        currentPrompt += "\n\nEarlier work this turn (data): " + JSON.stringify({ messages: recent,
          changedPaths: earlierChanges.slice(-32).map(change => change.path) }) + "\n\nDesktop Git result (data): " + clean(evidence) +
          (reviewHeld ? "\nContinue the current request in the user's language: deal with the review findings as the result says, then propose the commit and the publish again."
            : movedToWorktree ? "\nThe work goes on in the new worktree, in a new Code task that starts with your brief when this turn ends. In one or two sentences in the user's language, say so; change nothing more in this folder."
            : "\nContinue the current request in the user's language. Report the actual outcome, including a confirmed PR URL. Do not repeat a declined or uncertain action or use a shell to retry it.");
        reviewHeld = false;
        result = await runCli(currentPrompt);
        continue;
      }
      const writeReason = proposals.write;
      if (writeReason) {
        const canAsk = () => {
          if (runMode !== "ask" || permissionSetting?.mode !== "ask" || signal.aborted) return false;
          // Codex's sandbox cannot enforce command- or file-specific Ask and Deny rules.
          try { return projectRules().every(({ effect }) => effect === "allow"); } catch { return false; }
        };
        const rejected = !canAsk() || hasCredential(writeReason, noConnectionKey);
        const allowed = !rejected && await ask({ id: randomUUID(), root: clean(command.project.path), tool: liveCliNames.openai,
          projectWrite: true, explanation: clean(writeReason), canRemember: false, atPcOnly: true }, signal);
        if (!allowed || !canAsk()) {
          result = { ...result, status: signal.aborted ? "stopped" : result.status };
          if (!signal.aborted) leading.push(desktopCodeNotice("cliProjectWriteDeclined"));
          break;
        }
        assertProjectRoot(command.project);
        preserveTranscript();
        runMode = "auto_review";
        task.liveCliPermission = cliPermissionPlan(command.provider, runMode).grants;
        task.readOnly = false;
        leading.push(desktopCodeNotice("cliProjectWriteGranted"));
        refresh();
        currentPrompt += `\n\nThe user approved one continuation with local project writes in the sandbox. Continue the same request. The proposed changes were: ${JSON.stringify(writeReason)}`;
        result = await runCli(currentPrompt);
        runMode = command.permission;
        continue;
      }
      const input = proposals.ssh;
      if (!input) break;
      let display = "";
      let reply: TaskSshReply;
      try {
        if (hasCredential(JSON.stringify(input), noConnectionKey)) throw new Error("Credential present in the proposed remote operation.");
        const plan = planTaskSsh(input);
        display = plan.command.display;
        const view = taskSshView(plan, input, randomUUID());
        const assertAccess = () => {
          assertProjectRoot(command.project);
          signal.throwIfAborted();
          if (sshPermissions.preview(view).kind === "deny") throw new Error("The request is outside the current permission rules.");
        };
        reply = await runTaskSsh(plan, { runner: desktopSshRunner(DESKTOP_FIXTURE_ALLOWED), signal,
          enabled: remoteProjectsEnabled, assertAllowed: assertAccess, redact: clean,
          approve: () => ask(taskSshApproval(view), signal) });
        if (reply.status === "ok") leading.push({ role: "event", text: clean(`SSH · ${plan.remote.target}\n${plan.command.display}\nExit code: ${reply.exitCode}`) });
      } catch (error) {
        reply = { status: "error", reason: clean(error instanceof Error ? error.message : "Invalid SSH operation.") };
      }
      if (signal.aborted) { result = { ...result, status: "stopped" }; break; }
      if (reply.status === "manual") {
        transcript.apply({ type: "message", id: randomUUID(),
          text: `${reply.reason}\n\nRun on your computer to sign in:\n\n    ${reply.connect}\n\nThen run in the server's shell:\n\n    ${reply.command}\n\n${reply.expectedOutput}` });
        break;
      }
      if (reply.status !== "ok") {
        transcript.apply({ type: "message", id: randomUUID(), text: reply.reason });
        break;
      }
      preserveTranscript();
      refresh();
      const evidence = { command: display.slice(0, 2000), destination: input.destination, exitCode: reply.exitCode,
        stdout: reply.stdout.slice(0, 12_000), stderr: reply.stderr.slice(0, 4_000) };
      const prior = { ssh: earlierSsh, localChanges: earlierChanges.slice(-32).map(({ path, kind, current }) => ({ path, kind, current })) };
      currentPrompt = `${originalPrompt}\n\nEarlier work in this same turn (data):\n${JSON.stringify(prior)}\n\nContinue the current task with this user-approved SSH result as data:\n${JSON.stringify(evidence)}`;
      result = await runCli(currentPrompt);
      earlierSsh.push({ ...evidence, stdout: evidence.stdout.slice(0, 2000), stderr: evidence.stderr.slice(0, 600) });
    }
    clearTimeout(timer);
    transcript.clearStreaming();
    // A turn the CLI reports as finished with no answer is not a finished task (Antigravity ends its turn silently once a request is
    // declined): it fails with the reason, which the saved task keeps, instead of reopening as an empty completed task.
    const withoutAnswer = result.status === "completed" && !repeatedRequest && !control.abort.signal.aborted ? cliRunWithoutAnswer({ cli: liveCliNames[command.provider],
      turn: [...leading.slice(turnStart + 1), ...transcript.entries], declined, exitCode: result.exitCode, stderr: result.stderr, clean }) : null;
    // A turn stopped on a repeated request is not finished: it reads as stopped, with the reason after the last step, so it can be continued.
    task.status = withoutAnswer ? "failed" : repeatedRequest ? "stopped" : result.status;
    task.entries = [...leading, ...transcript.entries];
    task.changes = changes();
    task.stopNotice = repeatedRequest ? "cliRepeatedRequest" : undefined;
    if (repeatedRequest) task.entries.push(desktopCodeNotice("cliRepeatedRequest"));
    if (keptNotes.length) task.entries.push({ role: "event", text: clean(`Memory · ${keptNotes.join(" · ")}`) });
    if (result.notice) task.entries.push(desktopCodeNotice(result.notice));
    if (withoutAnswer) {
      task.entries.push(desktopCodeNotice("cliEndedWithoutAnswer"), { role: "event", text: withoutAnswer });
      task.failureDetail = withoutAnswer;
      task.failureNotice = "cliEndedWithoutAnswer";
    } else if (result.status === "failed" || result.status === "unknown") {
      const stderr = cliStderrSummary(result.stderr, clean);
      const detail = [result.error ? cliErrorText(result.error, clean) : "", result.exitCode !== null ? `Exit code: ${result.exitCode}` : "",
        stderr ? `Error output:\n${stderr}` : ""].filter(Boolean).join("\n").slice(0, 1_500);
      if (detail) task.entries.push({ role: "event", text: detail });
      if (detail && result.status === "failed") task.failureDetail = detail;
    }
  } catch (error) {
    clearTimeout(timer);
    task.status = "failed";
    task.entries = [...leading, ...transcript.entries];
    task.changes = changes();
    if (error instanceof SessionLockedError) task.entries.push(desktopCodeNotice("workspaceBusy"));
  } finally {
    clearTimeout(timer);
    task.streamingAnswer = undefined;
    const tests = [...reviewChecks.values()].filter(({ command: label }) => verificationCommand.test(label));
    if (tests.length) task.liveCliTests = [...(command.previous?.liveCliTests ?? []), ...tests.map((check) => ({
      command: detectSecrets(check.command).length ? "[redacted test command]" : clean(check.command).slice(0, 240), state: check.state, exitCode: check.exitCode,
    }))].slice(-24);
    const independentReview = await finishedReview(command.independentReview, task, command.project, reviewBase,
      [...reviewChecks.values()], independentReviewProviders([], command.provider, () => undefined), [...(zaiKey ? [zaiKey] : []), ...Object.values(grantedEnv)], publishReview.run)
      .finally(() => { try { disposeTaskReviewBase(reviewBase); } catch { /* The snapshot folder is removed when the process ends. */ } });
    try { if (lock) unlinkSync(lock); } catch { /* An unavailable lock cannot authorize another run. */ }
    unlockProject?.();
    await browserServer?.close().catch(() => undefined);
    if (task.status === "unknown") task.entries.push(desktopCodeNotice("runUnknown"));
    if (task.status === "failed" && !refusedReadOnly && !refusedStart && !task.entries.slice(turnStart).some((entry) =>
      entry.role === "event" && (entry.notice === "workspaceBusy" || entry.notice === "cliCredentialProfileTooLong" || entry.notice === "cliEndedWithoutAnswer"))) {
      task.entries.push(desktopCodeNotice("runtimeFailed"));
    }
    active = undefined;
    send({ type: "finished", runId: command.runId, task, independentReview });
  }
}

async function approveNativePatch(view: ApprovalView, signal: AbortSignal, control: ActiveRun, task: Task) {
  signal.throwIfAborted();
  const request = { ...describeApproval(view, new ApprovalMemory()), canRemember: false };
  task.status = "approval";
  if (task.nativeSession) task.pendingNativeApproval = { callId: view.toolCallId, turnId: task.nativeSession.turnId };
  send({ type: "task", runId: control.runId, task });
  const action = await new Promise<Decision["action"]>((resolve) => {
    const cancel = () => settle("deny");
    const settle = (choice: Decision["action"]) => {
      signal.removeEventListener("abort", cancel);
      resolve(choice);
    };
    control.approval = { id: request.id, canRemember: false, settle };
    signal.addEventListener("abort", cancel, { once: true });
    send({ type: "approval", runId: control.runId, request });
  });
  control.approval = undefined;
  task.pendingNativeApproval = undefined;
  return action === "once" && !signal.aborted;
}

/** The commands the task keeps running in the background, for the Code screen: what they are, whether they run, and their newest output. */
function backgroundView(runner: Runner | undefined, clean: (text: string) => string): Task["background"] {
  const list = runner?.background.list() ?? [];
  if (!runner || !list.length) return undefined;
  return list.slice(-8).map((info) => ({
    handle: info.handle, command: clean(info.display).slice(0, 300), state: info.state, startedAt: info.startedAt,
    ...(info.state !== "running" ? { exitCode: info.exitCode ?? null } : {}),
    output: clean(runner.background.peek(info.handle, 4096)),
  }));
}

function describeApproval(view: ApprovalView, memory: ApprovalMemory, clean: (text: string) => string = (text) => cleanText(text)): ApprovalRequest {
  const command = view.command;
  return {
    id: randomUUID(),
    root: clean(view.root ?? ""),
    ...(view.remote ? { remote: { target: clean(view.remote.target), folder: clean(view.remote.folder) } } : {}),
    tool: view.toolName,
    explanation: view.explanation && clean(view.explanation),
    canRemember: memory.canRemember(view),
    ...(view.web ? { web: { url: clean(view.web.url), host: clean(view.web.host) } } : {}),
    ...(view.webSearch ? { webSearch: { queries: view.webSearch.queries.map(clean) } } : {}),
    ...(view.browser ? { browser: { action: view.browser.action, origin: clean(view.browser.origin), url: clean(view.browser.url),
      selector: clean(view.browser.selector), ...(view.browser.text !== undefined ? { text: clean(view.browser.text) } : {}),
      ...(view.browser.clear ? { clear: true } : {}), ...(view.browser.submit ? { submit: true } : {}) } } : {}),
    ...(view.computer ? { computer: { action: view.computer.action, window: { title: clean(view.computer.window.title), app: clean(view.computer.window.app) },
      ...(view.computer.x !== undefined ? { x: view.computer.x, y: view.computer.y } : {}), ...(view.computer.button ? { button: view.computer.button } : {}),
      ...(view.computer.double ? { double: true } : {}), ...(view.computer.text !== undefined ? { text: clean(view.computer.text) } : {}),
      ...(view.computer.key ? { key: view.computer.key } : {}), ...(view.computer.dy !== undefined ? { dx: view.computer.dx, dy: view.computer.dy } : {}) } } : {}),
    ...(view.mcp ? { mcp: { server: clean(view.mcp.server), tool: clean(view.mcp.tool), scope: view.mcp.scope, args: clean(JSON.stringify(view.input, null, 2) ?? "").slice(0, 4_000) } } : {}),
    command: command && {
      mode: command.mode, file: clean(command.file), args: command.args.map(clean), cwd: clean(command.cwd),
      display: clean(command.display), env: command.envNames.map(clean), timeoutMs: command.timeoutMs,
      ...(command.background ? { background: true } : {}),
    },
    ...(view.origin ? { origin: { id: clean(view.origin.id), title: clean(view.origin.title).slice(0, 120) } } : {}),
    files: view.patch?.map((edit) => ({
      path: clean(edit.path), action: edit.action, eol: edit.eol, bom: edit.bom, preimage: edit.preimage,
      postimage: edit.postimage, before: edit.beforeText === null ? null : clean(edit.beforeText),
      after: edit.afterText === null ? null : clean(edit.afterText),
    })),
  };
}

function taskSshView(plan: TaskSshPlan, input: TaskSshInput, toolCallId: string): ApprovalView {
  if (commandNamesSecretPath(plan.command.display, { everyWord: true })) throw new Error("The command names a credential file.");
  return { approvalId: randomUUID(), toolCallId, toolName: "run_command", input, root: plan.target.folder,
    remote: plan.remote, command: plan.command, explanation: plan.reason };
}

function taskSshApproval(view: ApprovalView): ApprovalRequest {
  return { ...describeApproval(view, new ApprovalMemory()), tool: "SSH", canRemember: false, atPcOnly: true };
}

function requestBrowserSnapshot(control: ActiveRun, signal: AbortSignal) {
  return new Promise<string | null>((resolve) => {
    const stop = AbortSignal.any([signal, control.abort.signal, AbortSignal.timeout(6_000)]);
    if (control.browserSnapshot || stop.aborted) { resolve(null); return; }
    const requestId = randomUUID();
    const settle = (text: string | null) => {
      stop.removeEventListener("abort", aborted);
      control.browserSnapshot = undefined;
      resolve(text?.slice(0, 6_000) ?? null);
    };
    const aborted = () => settle(null);
    stop.addEventListener("abort", aborted, { once: true });
    control.browserSnapshot = { requestId, settle };
    send({ type: "browser-snapshot", runId: control.runId, requestId });
  });
}

/** One request of the agent's browser tools; the main process answers it (or refuses it) and the runner never touches the page. */
function requestBrowserAgent(control: ActiveRun, request: BrowserAgentRequest, signal: AbortSignal) {
  return new Promise<unknown>((resolve) => {
    // The main process has its own, shorter limits and answers first; these only end a request nobody answers.
    const stop = AbortSignal.any([signal, control.abort.signal, AbortSignal.timeout(request.tool === "navigate" ? 40_000 : 30_000)]);
    if (stop.aborted) { resolve(null); return; }
    const requestId = randomUUID();
    const pending = control.browserAgent ??= new Map();
    const settle = (reply: unknown) => {
      stop.removeEventListener("abort", aborted);
      pending.delete(requestId);
      resolve(reply);
    };
    const aborted = () => settle(null);
    stop.addEventListener("abort", aborted, { once: true });
    pending.set(requestId, settle);
    send({ type: "browser-agent", runId: control.runId, requestId, request });
  });
}

/** One request of the computer tools; the main process answers it (or refuses it) and the runner never touches a window. */
function requestComputerAgent(control: ActiveRun, request: ComputerAgentRequest, signal: AbortSignal) {
  return new Promise<unknown>((resolve) => {
    const stop = AbortSignal.any([signal, control.abort.signal, AbortSignal.timeout(40_000)]);
    if (stop.aborted) { resolve(null); return; }
    const requestId = randomUUID();
    const pending = control.computerAgent ??= new Map();
    const settle = (reply: unknown) => {
      stop.removeEventListener("abort", aborted);
      pending.delete(requestId);
      resolve(reply);
    };
    const aborted = () => settle(null);
    stop.addEventListener("abort", aborted, { once: true });
    pending.set(requestId, settle);
    send({ type: "computer-agent", runId: control.runId, requestId, request });
  });
}

function requestTerminalRead(control: ActiveRun, request: TerminalReadRequest, signal: AbortSignal) {
  return new Promise<TerminalReadReply | null>((resolve) => {
    const stop = AbortSignal.any([signal, control.abort.signal, AbortSignal.timeout(6_000)]);
    if (control.terminalRead || stop.aborted) { resolve(null); return; }
    const requestId = randomUUID();
    const settle = (reply: TerminalReadReply | null) => {
      stop.removeEventListener("abort", aborted);
      control.terminalRead = undefined;
      resolve(reply);
    };
    const aborted = () => settle(null);
    stop.addEventListener("abort", aborted, { once: true });
    control.terminalRead = { requestId, settle };
    send({ type: "terminal-read", runId: control.runId, requestId, lines: request.lines,
      ...(request.terminal === undefined ? {} : { terminal: request.terminal }) });
  });
}

/** Asks the main process to commit or push. It opens an approval card the agent cannot answer; no time limit, since a person answers it. */
async function requestGitAction(control: ActiveRun, action: GitToolAction | AgentGitAction, signal: AbortSignal, prepareReview?: () => Promise<AgentReviewRequest | undefined>) {
  // The task's changes go along with a pull request proposal: the main process reviews them before it opens the card.
  const review = prepareReview && !control.gitRequest && !signal.aborted ? await prepareReview().catch(() => undefined) : undefined;
  return new Promise<AgentGitResult | null>((resolve) => {
    const stop = AbortSignal.any([signal, control.abort.signal]);
    if (control.gitRequest || stop.aborted) { resolve(null); return; }
    const requestId = randomUUID();
    const settle = (result: AgentGitResult | null) => {
      stop.removeEventListener("abort", aborted);
      control.gitRequest = undefined;
      resolve(result);
    };
    const aborted = () => settle(null);
    stop.addEventListener("abort", aborted, { once: true });
    control.gitRequest = { requestId, settle };
    send({ type: "git-action", runId: control.runId, requestId, action: action as AgentGitAction, ...(review ? { review } : {}) });
  });
}

function requestCodePlugin(control: ActiveRun, action: PluginRequest["action"], signal: AbortSignal) {
  return new Promise<PluginResponse["result"]>((resolve) => {
    const stop = AbortSignal.any([signal, control.abort.signal, AbortSignal.timeout(16_000)]);
    if (control.pluginRequest || stop.aborted) { resolve(null); return; }
    const requestId = randomUUID();
    const settle = (result: PluginResponse["result"]) => {
      stop.removeEventListener("abort", aborted);
      control.pluginRequest = undefined;
      resolve(result);
    };
    const aborted = () => {
      send({ type: "code-plugin-cancel", runId: control.runId, requestId });
      settle(null);
    };
    stop.addEventListener("abort", aborted, { once: true });
    control.pluginRequest = { requestId, settle };
    send({ type: "code-plugin", runId: control.runId, requestId, action });
  });
}

// Publish the first checkpoint atomically. A stopped process can leave staging files, but a
// history reader will see either the original CLI conversation or a complete API checkpoint.
function createHandoffJournal(home: string, init: Parameters<typeof createSession>[1], id: string, ownerHome: string) {
  const staging = mkdtempSync(join(home, ".starting-"));
  try {
    const journal = createSession(staging, { ...init, sessionId: id });
    journal.release();
    const prepared = nativeSessionDirectory(staging, id);
    writeFileAtomic(join(prepared, "desktop-scope"), basename(ownerHome));
    const target = nativeSessionDirectory(home, id);
    if (existsSync(target)) throw new Error("The API handoff already exists.");
    const identity = pathIdentity(prepared, "directory");
    renameSync(prepared, target);
    try { return Journal.open(home, id); }
    catch (error) {
      // The project and source are locked and this worker has not called the API. Withdraw
      // only the directory we just published, if nobody else has opened it.
      if (!existsSync(join(target, "lock")) && pathIdentity(target, "directory") === identity) renameSync(target, prepared);
      throw error;
    }
  } finally {
    try { rmdirSync(join(staging, "sessions")); rmdirSync(staging); } catch { /* Keep an uncommitted staging checkpoint for inspection. */ }
  }
}

async function execute(command: Extract<WorkerCommand, { type: "start" | "resume" }>) {
  if (active) return;
  const resuming = command.type === "resume";
  const usesCodePlugin = command.type === "start" && Boolean(command.input.pluginConnectionId);
  const continuation = command.type === "start" ? command.continuation : undefined;
  const cliHandoff = command.type === "start" ? command.cliHandoff : undefined;
  let cliBeforeStart: Task | undefined;
  const afterQuota = resuming ? command.afterQuota : undefined;
  const afterClarification = resuming ? command.afterClarification : undefined;
  const nextTurn = resuming ? command.nextTurn : undefined;
  const resumedInstruction = afterQuota ?? afterClarification ?? nextTurn;
  // Variables the person approved on an environment card for this task: its commands get them, and their values never show.
  const grantedEnv: Record<string, string> = {};
  const clean = (text: string) => withoutGrantedValues(cleanText(text, command.connection.key), redactableValues(grantedEnv));
  const task: Task = resuming ? { ...command.previous, entries: [...command.previous.entries] } : {
    id: null, root: command.project.path, title: clean(command.input.prompt.slice(0, 80)), status: "starting",
    entries: [{ role: "user", text: clean(command.input.prompt) }], effort: command.input.effort, changes: [], checks: [], transmission: [],
    readOnly: command.input.mode !== "agent", savedLocally: !usesCodePlugin && command.input.saveHistory !== false,
  };
  if (recovery) {
    if (!resuming) task.status = "failed";
    task.entries.push(desktopCodeNotice("recoveryRunning"));
    send({ type: "finished", runId: command.runId, task });
    return;
  }
  const control: ActiveRun = { runId: command.runId, cancelled: false, abort: new AbortController() };
  active = control;
  if (!resuming) transient = undefined;
  const publish = () => {
    if (journal) Object.assign(task, journalEngine(journal.state, command.connection.key));
    task.background = backgroundView(control.runner, clean);
    send({ type: "task", runId: command.runId, task });
  };
  let backgroundTimer: ReturnType<typeof setTimeout> | undefined;
  control.refresh = () => {
    if (backgroundTimer || active !== control) return;
    backgroundTimer = setTimeout(() => {
      backgroundTimer = undefined;
      if (active === control) publish();
    }, 400);
  };
  const addEvent = (event: string | ReturnType<typeof desktopCodeNotice>, toolActivity?: "normal" | "failed") => {
    const entry = typeof event === "string" ? { role: "event" as const, text: event } : event;
    task.entries.push({ ...entry, ...(toolActivity && { toolActivity }), text: clean(entry.text).slice(0, 1_200) });
    if (task.entries.length > 96) task.entries.splice(1, 1);
  };
  let journal: ReturnType<typeof createSession> | undefined;
  let extensions: LocalExtensionSetup | undefined;
  let recorded: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  let sourceLock: string | undefined;
  let sourceEdits: Journal | undefined;
  let continuationPrompt: string | undefined;
  let sandbox: SandboxRuntime | null = null;
  let resumedInstructionSaved = false;
  let catalog: CatalogModel[] | undefined;
  const reviewRoute = command.type === "start" ? command.input.independentReview : undefined;
  let reviewBase: Awaited<ReturnType<typeof captureTaskReviewBase>> | undefined;
  // What the run has done so far, as the independent review reads it: the end of the run and a pull request proposal use the same.
  const reviewChecksNow = (): ReviewCheck[] => reviewRoute && journal ? journal.state.tools.flatMap((tool) => {
    if (tool.toolName !== "run_command" || !tool.command) return [];
    const output = tool.output && typeof tool.output === "object" ? tool.output as Record<string, unknown> : {};
    return [{ command: [tool.command.file, ...tool.command.args].join(" "), state: typeof output.status === "string" ? output.status : tool.state,
      exitCode: typeof output.exitCode === "number" ? output.exitCode : undefined }];
  }) : [];
  const reviewProvidersNow = () => independentReviewProviders(reviewRoute && journal ? journal.state.generations.map((generation) => ({
    ...generation, model: generation.routedModel || generation.receipt?.modelId,
  })) : [], undefined, (id) => catalog?.find((item) => item.id === id)?.provider);
  const publishReview = prePublishReview({ route: reviewRoute, taskId: () => task.id, root: command.project.path,
    candidate: (route) => taskReviewCandidate(route, command.project, reviewBase, reviewChecksNow(), reviewProvidersNow(), [command.connection.key, ...Object.values(grantedEnv)], true) });
  let partial = "";
  let streamTimer: ReturnType<typeof setTimeout> | undefined;
  let outputPreview = "";
  let outputTail = { stream: "", text: "" };
  const updateStream = () => {
    clearTimeout(streamTimer);
    streamTimer = undefined;
    if (outputPreview && !control.cancelled) addEvent(outputPreview, "normal");
    outputPreview = "";
    publish();
  };
  const assertAllowed = () => {
    if (control.cancelled) throw new Error("Task stopped.");
    assertProjectRoot(command.project);
  };
  try {
    assertAllowed();
    const delegation = command.project.remote ? activeSshDelegation(command.delegation, command.project.remote) : null;
    if (command.project.remote && !delegation) throw new Error("Approve an SSH delegation for this account and project folder in Code.");
    if (usesCodePlugin && command.type === "start" && (command.input.mode !== "ask" || command.input.saveHistory !== false)) {
      throw new Error("Code plugins require an Ask task without local history.");
    }
    unlockProject = lockProject(command.project);
    if (cliHandoff && command.type === "start") {
      if (continuation || command.preference !== "tomverse_api" || !task.savedLocally || usesCodePlugin || !command.scope.ownerHome ||
          liveApiHome(cliHandoff.originHome, cliHandoff.id, cliHandoff.sequence) !== command.scope.home ||
          cliHandoff.home !== (cliHandoff.sequence === 1 ? cliHandoff.originHome : recoveryCliHome(liveApiHome(cliHandoff.originHome, cliHandoff.id, cliHandoff.sequence - 1), cliHandoff.id)) ||
          sha256(command.connection.key) !== command.scope.keyIdentity) throw new Error("The selected API handoff changed.");
      sourceLock = claimNativeHistory({ id: cliHandoff.id, directory: nativeSessionDirectory(cliHandoff.home, cliHandoff.id) });
      const source = readNativeHistory(cliHandoff.home, cliHandoff.id, command.project.path, { liveHome: cliHandoff.provider });
      if (!source || sha256(JSON.stringify(source)) !== cliHandoff.checkpointHash) throw new Error("The saved CLI task is unavailable.");
      const prefix = restoredNativeTask(source);
      const provider = liveCliProviderForModel(source.liveCliSelection ?? "") ?? cliHandoff.provider;
      cliBeforeStart = { ...prefix, liveCli: true, execution: liveCliExecution(provider) };
      task.entries.unshift(...prefix.entries);
      task.title = prefix.title;
      task.id = source.id;
      ensureLocalDirectory(join(command.scope.home, "sessions"));
    }
    if (reviewRoute && !task.readOnly) reviewBase = await captureTaskReviewBase(command.project, command.protectedRoot);
    if (resuming) {
      if ((command.storage !== null && command.storage !== command.scope.home) ||
          sha256(command.connection.key) !== command.scope.keyIdentity) throw new Error("The saved task cannot be resumed.");
      recorded = openRecordedSession(command);
      if (!recorded || recorded.broken || recorded.state.id !== command.sessionId) throw new Error("The saved task cannot be resumed.");
      if (afterQuota) {
        const quota = journalQuota(recorded.state);
        const savedContinuation = recorded.state.codeContinuation;
        if (!recorded.persisted || !canResumeQuotaJournal(recorded.state) || quota?.source !== "tomverse_api" ||
            quota.requestId !== afterQuota.refusedRequestId || hasCredential(afterQuota.text, command.connection.key) ||
            savedContinuation?.segmentId !== afterQuota.continuation?.segmentId ||
            savedContinuation?.maximumKeyCreditCap !== afterQuota.continuation?.maximumKeyCreditCap) {
          throw new Error("The saved quota pause cannot be resumed.");
        }
      } else if (nextTurn) {
        if (!recorded.persisted || !canContinueConversation(recorded.state) || existsSync(recoveryCliHome(command.scope.home, command.sessionId)) ||
            hasCredential(nextTurn.text, command.connection.key) ||
            (nextTurn.recovery && (journalStatus(recorded.state) !== "failed" || nextTurn.recovery.seq !== recorded.state.generations.at(-1)?.seq ||
              nextTurn.recovery.model === SMART_ADAPTIVE_MODEL_ID))) {
          throw new Error("The saved conversation cannot be continued.");
        }
      } else if (afterClarification) {
        if (!canAnswerClarification(recorded.state) || hasCredential(afterClarification.text, command.connection.key)) {
          throw new Error("The saved clarification cannot be answered.");
        }
      } else if (!canResumeJournal(recorded.state)) throw new Error("The saved task cannot be resumed.");
    }
    const savedCap = recorded?.state.codeContinuation?.maximumKeyCreditCap;
    const gateway = gatewayFor(command.connection, control.abort.signal, continuation?.maximumKeyCreditCap ?? savedCap);
    if (resuming && gateway.endpoint.base !== command.scope.base) throw new Error("The saved task cannot be resumed.");
    if (continuation && command.type === "start") {
      if (!DESKTOP_FIXTURE_ALLOWED || gateway.endpoint.base !== command.scope.base ||
          !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(gateway.endpoint.origin) ||
          !command.input.saveHistory || command.references.length > 0 ||
          command.input.model !== continuation.model || sha256(command.connection.key) !== command.scope.keyIdentity) {
        throw new Error("The continuation route is unavailable.");
      }
      const { sourceHome, sourceProvider, taskId, ...expected } = continuation;
      const directory = nativeSessionDirectory(sourceHome, taskId);
      sourceLock = claimNativeHistory({ id: taskId, directory });
      const source = readNativeHistory(sourceHome, taskId, command.project.path, sourceProvider);
      if (!source?.continuation || source.mode !== command.input.mode ||
          JSON.stringify(source.continuation) !== JSON.stringify(expected)) {
        throw new Error("The saved continuation could not be verified.");
      }
      if (source.mode === "agent") sourceEdits = openNativeEdits(directory, taskId, command.project);
      const edits = sourceEdits ? verifiedContinuationEdits(sourceEdits) : [];
      const checkpoint = {
        objective: source.title,
        tasks: source.plan?.items.map(({ title, complete, cancelled }) => ({
          title: title.slice(0, 96), status: complete ? "verified" : cancelled ? "cancelled" : "pending",
        })) ?? [],
        ...(expected.transfer === "summary_and_changes" ? { edits } : { completedEdits: edits.length }),
      };
      const data = JSON.stringify(checkpoint);
      if (hasCredential(data, command.connection.key)) throw new Error("The continuation includes a credential.");
      continuationPrompt = `Continue the remaining parts of this Code task. ${source.mode === "agent"
        ? "Inspect the current workspace before proposing any additional change. New modifications require fresh user approval."
        : "Use read-only tools and check the current workspace as needed."} Preserve verified results and avoid repeating finished changes.\n\n` + data;
      await gateway.verifyCappedContinuation(control.abort.signal);
      assertAllowed();
    }
    if (afterQuota) {
      const signal = AbortSignal.any([control.abort.signal, AbortSignal.timeout(8_000)]);
      await verifyRefusedRequest(gatewayFor(command.connection, signal), afterQuota.refusedRequestId);
      assertAllowed();
    }
    catalog = await gateway.models();
    assertAllowed();
    if (sourceEdits) verifiedContinuationEdits(sourceEdits);
    const checkpoint = recorded?.state;
    const codePermission = resuming ? checkpoint?.codePermission
      : command.input.permissionProfile === "accept_edits" ? "desktop-accept-edits-v1" : undefined;
    if (codePermission && (codePermission !== "desktop-accept-edits-v1" || !DESKTOP_FIXTURE_ALLOWED || continuation ||
        !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(gateway.endpoint.origin) ||
        (resuming ? checkpoint?.codeMode : command.input.mode) !== "agent")) {
      throw new Error("The saved permission profile is unavailable.");
    }
    const modelId = resuming ? nextTurn?.recovery?.model ?? checkpoint?.model.pinned ?? checkpoint?.model.requested : command.input.model;
    const model = catalog.find((item) => item.id === modelId && supportsCodeApi(item));
    if (!model) throw new Error("The selected model is unavailable.");
    const execution = resuming ? tomverseApiExecution : codeRouteFor(command.preference, model);
    if (execution.executionMode !== "tomverse_api") throw new Error("The selected Code execution route is unavailable.");
    if (!continuation) task.execution = execution;
    const workspace = new Workspace(command.project.path, protectedRoots(command.protectedRoot));
    // A project on another machine: connect first, so a task never starts against a machine it cannot reach.
    let remote: RemoteWorkspace | undefined;
    if (command.project.remote) {
      if (!delegation) throw new Error("Approve an SSH delegation for this account and project folder in Code.");
      if (command.type === "start" && command.input.orchestrate) throw new Error("Orchestration is not available in a remote project.");
      try {
        remote = await openRemoteWorkspace(command.project, { fixtureAllowed: DESKTOP_FIXTURE_ALLOWED, signal: control.abort.signal, delegation });
      } catch (error) {
        addEvent(desktopCodeNotice(error instanceof RemoteRunError ? error.notice : "remoteUnavailable"));
        if (error instanceof RemoteError) addEvent(error.message);
        if (!control.abort.signal.aborted) {
          try {
            const check = planTaskSsh({ ...command.project.remote, argv: ["pwd", "-P"],
              reason: "Check access to the selected remote folder.", expectedOutput: "The resolved folder path or the SSH error, with secrets removed." });
            addEvent(`Run on your computer to sign in: ${check.manual.connect}\nThen run in the server's shell: ${check.manual.command}\n${check.manual.expectedOutput}`);
          } catch { /* Keep the actual connection error if the selected target no longer parses. */ }
        }
        throw error;
      }
      remote.onLost(() => { addEvent(desktopCodeNotice("remoteLost")); publish(); });
    }
    if (nextTurn && command.sourceProject && nextTurn.copiedPaths.length) {
      assertProjectRoot(command.sourceProject);
      await carryAttachmentCopies(new Workspace(command.sourceProject.path, protectedRoots(command.protectedRoot)), command.project.path, nextTurn.copiedPaths, assertAllowed);
    }
    const savedReferences = nextTurn?.references ?? (resuming ? checkpoint?.tasks.at(-1)?.references ?? [] : command.references);
    const references = validateReferences(workspace, savedReferences, command.connection.key);
    if (!resuming) task.references = references;
    if (resuming) {
      if (!recorded) throw new Error("The saved task cannot be resumed.");
      validateSession(recorded, gateway.endpoint, gateway.keyPrefix);
      if (afterQuota && recorded.state.codeContinuation) {
        const signal = AbortSignal.any([control.abort.signal, AbortSignal.timeout(8_000)]);
        if (!DESKTOP_FIXTURE_ALLOWED || !Number.isSafeInteger(savedCap) || !savedCap || savedCap <= 0 ||
            !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(gateway.endpoint.origin)) {
          throw new Error("The capped continuation route is unavailable.");
        }
        await gateway.verifyCappedContinuation(signal);
        assertAllowed();
      }
      journal = recorded;
    } else {
      const storage = task.savedLocally ? command.scope.home : null;
      if (storage) mkdirSync(storage, { mode: 0o700, recursive: true });
      const init: Parameters<typeof createSession>[1] = {
        root: workspace.root, endpoint: gateway.endpoint, keyPrefix: gateway.keyPrefix, keyIdentity: sha256(command.connection.key), model,
        readOnly: command.input.mode !== "agent",
        codeMode: command.input.mode,
        codePermission,
        limits: resolveLimits(command.input.limits),
        ...(command.input.goal && command.input.mode === "agent" ? { goal: { maxContinuations: GOAL_MAX_CONTINUATIONS } } : {}),
        ...(command.input.orchestrate ? { orchestrate: normalizeOrchestration() } : {}),
        ...(continuation && { sessionId: continuation.taskId, codeContinuation: {
          segmentId: continuation.segmentId, maximumKeyCreditCap: continuation.maximumKeyCreditCap,
        } }),
      };
      journal = cliHandoff && storage && command.scope.ownerHome ? createHandoffJournal(storage, init, cliHandoff.id, command.scope.ownerHome) : createSession(storage, init);
    }
    task.execution = execution;
    task.id = journal.state.id;
    task.model = model.name;
    task.status = "running";
    task.quota = undefined;
    task.canResume = false;
    task.canResumeAfterQuota = false;
    task.canContinueConversation = false;
    task.canAnswerClarification = false;
    task.canRewind = undefined;
    task.pendingFollowUp = journalPendingFollowUp(journal.state, command.connection.key);
    assertAllowed();
    const instructions = continuation || savedCap !== undefined ? null : remote ? await remote.readInstructions(control.abort.signal) : readProjectInstructions(workspace);
    if (instructions?.truncated) addEvent(desktopCodeNotice("instructionClipped"));
    publish();
    const permissionEnv: NodeJS.ProcessEnv = permissionSetting ? { TOMVERSE_HOME: permissionSetting.home } : {};
    // A managed worktree is a new folder: the project allow rules the person confirmed for the project it was made from cover it too,
    // as long as the rules in the worktree are exactly the ones that were confirmed.
    const rulesFor = () => new PermissionRuleStore({ root: workspace.root, env: permissionEnv, trustRoot: command.sourceProject?.path ?? null });
    // "Allow for this run" is remembered for this run only, as the button says. Rules that last are written by the person
    // in Settings > Task permissions, never as a side effect of an approval card.
    const memory = new ApprovalMemory();
    const protectedDirs = [tomverseHome(permissionEnv), ...protectedRoots(command.protectedRoot)];
    const permissions = new PermissionGate({
      mode: () => remote && permissionSetting?.mode !== "read_only" ? "ask" : permissionSetting?.mode ?? "ask",
      rules: () => {
        const rules = rulesFor().effective();
        return remote ? rules.filter(({ effect }) => effect !== "allow") : rules;
      },
      protectedDirs,
    });
    const taskSsh = async (input: TaskSshInput, signal: AbortSignal, toolCallId: string): Promise<TaskSshReply> => {
      if (permissionSetting?.mode === "read_only" || control.cancelled || signal.aborted) {
        return { status: "rejected", reason: "This task cannot run remote commands." };
      }
      if (control.approval) return { status: "error", reason: "Another action is awaiting a decision." };
      if (hasCredential(JSON.stringify(input), command.connection.key)) {
        return { status: "rejected", reason: "Credential present in the proposed remote operation." };
      }
      let plan: TaskSshPlan;
      let view: ApprovalView;
      try {
        plan = planTaskSsh(input);
        view = taskSshView(plan, input, toolCallId);
      }
      catch (error) { return { status: "error", reason: clean(error instanceof Error ? error.message : "Invalid SSH operation.") }; }
      const isAllowed = () => permissionSetting?.mode !== "read_only" && permissions.preview(view).kind !== "deny";
      if (!isAllowed()) return { status: "rejected", reason: "The request is outside the current permission rules." };
      const session = journal!;
      return runTaskSsh(plan, {
        signal, enabled: remoteProjectsEnabled, runner: desktopSshRunner(DESKTOP_FIXTURE_ALLOWED), redact: clean,
        assertAllowed: () => {
          assertAllowed();
          if (!isAllowed()) throw new Error("The permission rules changed.");
        },
        approve: async () => {
          if (control.approval || control.cancelled || signal.aborted) return false;
          const request = taskSshApproval(view);
          task.status = "approval";
          publish();
          const action = await new Promise<Decision["action"]>((settle) => {
            control.approval = { id: request.id, canRemember: false, settle };
            send({ type: "approval", runId: command.runId, request });
          });
          control.approval = undefined;
          task.status = control.cancelled ? "stopping" : "running";
          publish();
          const approved = action === "once" && !control.cancelled && !signal.aborted;
          session.state.approvals.push({
            approvalId: view.approvalId, toolCallId, toolName: "run_ssh_command", inputDigest: canonicalDigest(input),
            binding: { cwd: plan.command.cwd, program: plan.command.file }, decision: approved ? "approved" : "denied",
            decidedAt: new Date().toISOString(),
          });
          session.commit();
          return approved;
        },
      });
    };
    const output: Output = {
      json: false,
      info: (text, kind) => { addEvent(text, kind === "tool" ? "normal" : undefined); publish(); },
      stream: (text) => {
        const last = task.entries.at(-1);
        if (text === "\n" && last?.role !== "assistant") return;
        if (!partial || last?.role !== "assistant") {
          if (partial && last?.role !== "assistant") partial = "";
          task.entries.push({ role: "assistant", text: "" });
          if (task.entries.length > 96) task.entries.splice(1, 1);
        }
        partial = (partial + text).slice(0, 24_000);
        const response = task.entries.at(-1);
        if (response?.role === "assistant") response.text = clean(partial);
        streamTimer ??= setTimeout(updateStream, 48);
      },
      event: (event) => {
        if (event.type === "follow_up_included" && typeof event.text === "string") {
          task.pendingFollowUp = undefined;
          task.entries.push({ role: "user", text: clean(event.text) });
          if (typeof event.notice === "string") addEvent(event.notice);
          if (task.entries.length > 96) task.entries.splice(1, 1);
          publish();
        }
        if (event.type === "command_output") {
          if (!control.cancelled && typeof event.text === "string") {
            const stream = event.stream === "stderr" ? "stderr" : "stdout";
            outputTail = { stream, text: ((outputTail.stream === stream ? outputTail.text : "") + event.text).slice(-16_384) };
            outputPreview = `${stream} · ${withoutGrantedEdges(clean(outputTail.text).slice(-320), redactableValues(grantedEnv)).trimEnd()}`;
            streamTimer ??= setTimeout(updateStream, 125);
          }
          return;
        }
        if (event.type === "subtask_updated" || event.type === "orchestration") control.refresh?.();
        if ((event.type === "goal_check" || event.type === "queued_follow_up_started" || event.type === "subagent_started" || event.type === "subagent_finished") && journal) publish();
        if (event.type === "response" && journal) {
          Object.assign(task, journalApiUsage(journal.state, command.connection.key));
          task.context = journalContext(journal.state);
          task.actual = task.transmission.findLast((record) => record.purpose === "agent")?.appliedEffort;
          publish();
        }
        if (event.type === "task_plan" && journal) {
          const previousPlan = task.plan;
          task.plan = journalPlan(journal.state, command.connection.key);
          if (previousPlan && !previousPlan.items.length && task.plan?.items.length) {
            task.entries = task.entries.filter((entry) => entry.role !== "plan");
          }
          if (task.plan && !task.entries.some((entry) => entry.role === "plan")) task.entries.push({ role: "plan" });
          publish();
        }
        if (event.type === "tool_result" && typeof event.tool === "string" && event.tool !== "update_task_plan") {
          const state = journal?.state;
          const status = typeof event.status === "string" ? event.status : "returned";
          addEvent(`${event.tool} · ${status}`, ["failed", "error", "denied", "declined"].includes(status) ? "failed" : "normal");
          if (state) {
            task.changes = journalChanges(state);
            task.checks = journalChecks(state);
          }
          publish();
        }
      },
    };
    const mode = journal.state.codeMode ?? (journal.state.readOnly ? journal.state.tasks.at(-1)?.plan ? "plan" : "ask" : "agent");
    if (!usesCodePlugin && !remote) {
      // The person's own MCP servers and hooks, and the project's once approved in Settings; a failing one is reported, never fatal.
      extensions = await startLocalExtensions({
        root: workspace.root, sessionId: () => journal!.state.id, home: process.env.TOMVERSE_DESKTOP_EXTENSIONS_HOME,
        claudeDir: process.env.TOMVERSE_DESKTOP_CLAUDE_DIR, signal: control.abort.signal, startupTimeoutMs: 15_000,
        connectServers: !journal.state.readOnly && mode !== "plan",
      }).catch(() => undefined);
      assertAllowed();
      for (const server of extensions?.mcp.status() ?? []) {
        if (server.state === "pending_approval") addEvent(`MCP server ${server.id} is waiting for your approval in Settings.`);
        else if (server.state === "failed" || server.state === "needs_auth") addEvent(`MCP server ${server.id} is not available: ${server.detail ?? server.state}`);
      }
    }
    // The folder commands may write is the one the agent works in: for a task in a managed worktree, that worktree.
    // Commands of a remote project run on the other machine, outside this computer's sandbox: none is started for them.
    sandbox = remote ? null : await startCodeSandbox(process.env.TOMVERSE_DESKTOP_CODE_SANDBOX, workspace.root);
    if (sandbox && !sandbox.enforcement.available) addEvent(desktopCodeNotice("sandboxUnavailable"));
    let envCards = 0;
    const requestEnvironment = async (input: { names: string[]; reason: string }, signal: AbortSignal) => {
      const parsed = envGrantRequest.safeParse(input);
      if (!parsed.success) return JSON.stringify({ kind: "env", status: "refused", reason: "Give 1 to 8 variable names and a short reason." });
      const request = parsed.data;
      if (remote) return envGrantResult(request, { approved: false, refused: "A remote project's commands run on the other machine; Desktop does not pass this computer's variables there." });
      const { names, already, blocked } = planEnvGrant(request.names, grantedEnv);
      if (!names.length) return envGrantResult(request, { approved: false, refused: "There is nothing new to ask for.", already, blocked });
      if (++envCards > 3 || control.approval || control.cancelled || signal.aborted) {
        return envGrantResult(request, { approved: false, refused: "Desktop could not ask now. Do not repeat this request in this turn." });
      }
      const approval: ApprovalRequest = { id: randomUUID(), root: clean(command.project.path), tool: "Environment variables", canRemember: false,
        atPcOnly: true, envGrant: { names, reason: clean(request.reason) } };
      task.status = "approval";
      publish();
      const answer = await new Promise<{ action: Decision["action"]; values?: Record<string, string> }>((settle) => {
        const cancel = () => settle({ action: "deny" });
        signal.addEventListener("abort", cancel, { once: true });
        control.approval = { id: approval.id, canRemember: false, settle: (action, _note, values) => {
          signal.removeEventListener("abort", cancel);
          settle({ action, values });
        } };
        send({ type: "approval", runId: command.runId, request: approval });
      });
      control.approval = undefined;
      task.status = control.cancelled ? "stopping" : "running";
      publish();
      if (answer.action !== "once" || control.cancelled || signal.aborted) return envGrantResult({ ...request, names }, { approved: false, already, blocked });
      for (const name of names) if (typeof answer.values?.[name] === "string") grantedEnv[name] = answer.values[name]!;
      addEvent("Environment · " + names.join(", "));
      return envGrantResult({ ...request, names }, { approved: true, values: Object.fromEntries(names.filter((name) => Object.hasOwn(grantedEnv, name)).map((name) => [name, ""])), already, blocked });
    };
    control.runner = new Runner({
      requestEnvironment, grantedEnvironment: () => ({ ...grantedEnv }),
      gateway, journal, workspace, catalog, output, productName: "Tomverse Code", commandEnv: [], launchCommand: remote ? undefined : composeLaunch(sandbox?.launch, codeProcessLaunch), sandboxed: sandbox?.enforcement.available === true, permissions,
      ...(remote ? { remote } : {}),
      trustedVerification: mode === "agent" && !remote && !command.sourceProject && !usesCodePlugin && command.projectTrustKey &&
        (sandbox && !sandbox.enforcement.available && sandbox.settings.mode === "workspace-write") ? (plan, signal) => {
          assertAllowed();
          const setting = permissionSetting;
          if (setting?.mode !== "allow_all" || !setting.trustedScripts?.length || setting.projectTrustKey !== command.projectTrustKey) return;
          // A package script can call other programs. Keep restrictive project rules on the normal execution path.
          try {
            if (rulesFor().effective().some(rule => rule.effect !== "allow")) return;
            const verified = managedScriptPlan(command.project.path, plan, setting.trustedScripts);
            if (verified) return runProjectScript(verified, AbortSignal.any([signal, scriptLease.signal]), grantedEnv);
          } catch { /* A missing or changed script gets no host-account execution grant. */ }
          return;
        } : undefined,
      taskSsh: command.taskSsh === true && !remote && !usesCodePlugin && !continuation ? taskSsh : undefined,
      instructions: instructions?.text ?? null, instructionsTruncated: instructions?.truncated,
      assertAllowed, redactText: (text) => withoutGrantedCuts(clean(text), redactableValues(grantedEnv)), captureTransmission: true, echoCommandOutput: false,
      onBackgroundActivity: () => control.refresh?.(),
      web: {},
      // The main process gives it only where the server offers it (desktopCodeWebSearch); each call is an approval card.
      webSearch: command.webSearch === true,
      ...(extensions ? { mcp: extensions.mcp, lifecycleHooks: extensions.hooks } : {}),
      backgroundCommands: !remote,
      images: true,
      subagents: true,
      // A private task (no saved history) and a capped continuation keep and read no notes; so does a person who turned memory off.
      nestedInstructions: !remote && !continuation && savedCap === undefined,
      // Skills and agent definitions are folder contents like the instruction files: a capped continuation sends none of them.
      // Installed plugins are read from the same Tomverse folder the settings screens use (the worker's own environment has no TOMVERSE_HOME).
      extensions: !continuation && savedCap === undefined ? discoverForRuntime(workspace.root) : undefined,
      memory: !continuation && savedCap === undefined && task.savedLocally && !usesCodePlugin
        ? codeMemoryFor(process.env.TOMVERSE_DESKTOP_CODE_MEMORY, command.sourceProject ?? command.project, clean) : undefined,
      taskPlan: mode === "ask" ? undefined : mode,
      progressInstructions: mode === "ask" ? TASK_LIST_GUIDANCE : undefined,
      codePlugin: usesCodePlugin ? (action, signal) => requestCodePlugin(control, action, signal) : undefined,
      git: !usesCodePlugin && !remote && readAgentGitSwitch(process.env.TOMVERSE_DESKTOP_GIT_AGENT_SWITCH) ? async (action, signal) => {
        const reply = await requestGitAction(control, action, signal, () => publishReview.request(action));
        if (reply?.status === "branched") reviewBase = await reanchorTaskReviewBase(reviewBase, reply);
        publishReview.settle(reply);
        // The API runtime's Git tools have no worktree action; a worktree reply cannot belong to them.
        return reply?.status === "worktree" ? { status: "error" } : reply;
      } : undefined,
      // The main process decides which host tools a run gets (the person's settings) and checks every request again; a run that
      // resumes gets the same tools as one that starts.
      browserSnapshot: command.browserSnapshot ? (signal) => requestBrowserSnapshot(control, signal) : undefined,
      browserAgent: command.browserAgent ? (request, signal) => requestBrowserAgent(control, request, signal) : undefined,
      browserWeb: command.browserAgent && command.browserWeb === true,
      browserChrome: command.browserAgent && command.browserChrome === true,
      computerAgent: command.computerUse ? (request, signal) => requestComputerAgent(control, request, signal) : undefined,
      terminalRead: command.terminalRead ? (request, signal) => requestTerminalRead(control, request, signal) : undefined,
      expandFollowUp: continuation || savedCap !== undefined ? undefined : (text) => {
        const slash = slashPromptFor(workspace.root, text);
        return slash ? { prompt: slash.prompt, notice: slash.notice } : null;
      },
      prompter: {
        confirm: async () => false,
        approve: async (view) => {
          if (control.cancelled) return false;
          assertAllowed();
          const details = [view.root, view.explanation, view.web?.url, ...(view.webSearch?.queries ?? []), view.mcp && JSON.stringify(view.input), view.browser?.url, view.browser?.selector, view.browser?.text, view.computer?.text, view.computer?.window.title, view.command?.display, view.command?.file, view.command?.cwd,
            ...(view.command?.args ?? []), ...(view.command?.envNames ?? []),
            ...(view.patch?.flatMap((file) => [file.path, file.beforeText, file.afterText]) ?? []),
          ];
          const granted = redactableValues(grantedEnv);
          if (details.some((text) => typeof text === "string" && (hasCredential(text, command.connection.key) || granted.some((value) => text.includes(value))))) {
            addEvent(desktopCodeNotice("actionCredential"));
            publish();
            return { approved: false, reason: "Credential present in the proposed operation." };
          }
          if (codePermission && view.patch?.length && view.patch.every(({ action }) => action === "create" || action === "update")) {
            return { approved: true };
          }
          const remembered = remote ? null : memory.match(view);
          if (remembered) return { approved: true, remembered };
          // The boundary is read here, from the same request and with the same folders as the gate read it.
          const request: ApprovalRequest = { ...describeApproval(view, memory, clean), ...(remote ? { canRemember: false } : {}),
            ...(checkBoundaries(view, { protectedDirs }) ? { atPcOnly: true as const } : {}) };
          task.status = "approval";
          publish();
          const action = await new Promise<Decision["action"]>((settle) => {
            control.approval = { id: request.id, canRemember: request.canRemember, settle, ...(view.origin ? { origin: view.origin.id } : {}) };
            send({ type: "approval", runId: command.runId, request });
          });
          control.approval = undefined;
          task.status = control.cancelled ? "stopping" : "running";
          publish();
          if (control.cancelled || action === "deny") return false;
          assertAllowed();
          const remember = action === "run" ? memory.remember(view) : null;
          return { approved: true, ...(remember ? { remember } : {}) };
        },
      },
    });
    const runner = control.runner;
    control.queueFollowUp = (text, _requestId, pictures) => {
      if (control.cancelled || control.approval || hasCredential(text, command.connection.key) || !runner.queueFollowUp(text, imagesFrom(pictures))) return false;
      task.pendingFollowUp = clean(text);
      publish();
      return true;
    };
    control.queueOperation = (operation) => {
      if (control.cancelled || ("text" in operation && hasCredential(operation.text, command.connection.key))) return false;
      assertProjectRoot(command.project);
      const done = operation.kind === "add" ? runner.enqueue(operation.text) !== null
        : operation.kind === "edit" ? runner.editQueued(operation.itemId, operation.text)
        : operation.kind === "remove" ? runner.removeQueued(operation.itemId)
        : runner.moveQueued(operation.itemId, operation.direction);
      if (done) publish();
      return done;
    };
    if (nextTurn) {
      // A new user turn starts only after verifying the preceding turn. It never replays the failed step.
      journal.closeGenerations(journal.unresolvedGenerations());
      const slash = nextTurn.recovery ? undefined : slashPromptFor(workspace.root, nextTurn.text);
      if (nextTurn.recovery) task.effort = "default";
      await runner.runTask(slash?.prompt ?? nextTurn.text, task.effort, { references, visiblePrompt: nextTurn.text,
        selectedModel: nextTurn.recovery ? model : undefined, onRecorded: () => {
        resumedInstructionSaved = true;
        task.entries.push({ role: "user", text: clean(nextTurn.text), references });
        task.plan = undefined;
        send({ type: "follow-up-queued", runId: command.runId, requestId: nextTurn.requestId, queued: true });
        publish();
      } });
    } else if (resuming) {
      await control.runner.loop(resumedInstruction && { text: resumedInstruction.text, confirmed: () => {
        resumedInstructionSaved = true;
        send({ type: "follow-up-queued", runId: command.runId, requestId: resumedInstruction.requestId, queued: true });
      } });
    } else {
      // `/name arguments` of a skill or command stands for its text; the task still shows what the person typed.
      const slash = continuation ? null : slashPromptFor(workspace.root, command.input.prompt);
      if (slash) { addEvent(slash.notice); publish(); }
      const request = slash?.prompt ?? command.input.prompt;
      const requested = cliHandoff ? `Conversation history (context only):\n${cliHandoff.context}\n\nCurrent user request:\n${request}` : request;
      const prompt = continuationPrompt ?? (command.input.mode === "plan"
        ? `Review this request using read-only tools. Return the objective, evidence, assumptions, intended changes, verification and completion criteria as a public plan. Do not make changes.\n\n${requested}`
        : requested);
      if (sourceEdits) verifiedContinuationEdits(sourceEdits);
      await control.runner.runTask(prompt, command.input.effort, continuation || cliHandoff || references.length || slash
        ? { visiblePrompt: command.input.prompt, references } : undefined, imagesFrom(command.pictures));
      if (!continuation && command.input.mode === "plan" && !references.length && !slash) {
        const first = journal.state.messages.find((message) => message.role === "user");
        if (first && first.content === prompt) first.content = command.input.prompt;
        const record = journal.state.tasks[0];
        if (record) record.prompt = command.input.prompt;
        journal.commit();
      }
    }
    task.status = journal.broken ? "unknown" : journalStatus(journal.state);
    const finalEntries = journalEntries(journal.state, command.connection.key);
    if (!task.entries.some((entry) => entry.role === "assistant")) {
      task.entries.push(...finalEntries.filter((entry) => entry.role === "assistant"));
    }
  } catch (error) {
    if (cliBeforeStart && cliHandoff && !journal && !existsSync(nativeSessionDirectory(command.scope.home, cliHandoff.id))) Object.assign(task, cliBeforeStart);
    else if (cliHandoff && !journal && task.id) { task.execution = tomverseApiExecution; task.status = "unknown"; }
    else task.status = resumedInstruction && !resumedInstructionSaved && !journal?.broken
      ? nextTurn && resuming ? command.previous.status : afterClarification ? "clarification" : "blocked"
      : !journal && (resuming || control.cancelled) ? "stopped" : journal ? "unknown" : "failed";
    addEvent(desktopCodeNotice(error instanceof SessionLockedError ? "workspaceBusy"
      : task.status === "unknown" ? "runUnknown" : control.cancelled ? "runStoppedEarly" : "runtimeFailed"));
  } finally {
    control.queueFollowUp = undefined;
    control.queueOperation = undefined;
    control.refresh = undefined;
    clearTimeout(backgroundTimer);
    clearTimeout(streamTimer);
    // Whatever way the task ended, nothing it started may keep running.
    await control.runner?.stopBackground("task_ended").catch(() => undefined);
    await extensions?.close().catch(() => undefined);
    await sandbox?.close().catch(() => undefined);
    task.background = backgroundView(control.runner, clean);
    if (journal) {
      if (!control.cancelled && (!resumedInstruction || resumedInstructionSaved) && journal.state.generations.length) {
        // Receipt reads may fail or lag while the server settles. Finish with the evidence available.
        const receiptSignal = AbortSignal.any([control.abort.signal, AbortSignal.timeout(3_000)]);
        await sessionCost(gatewayFor(command.connection, receiptSignal), journal, catalog).catch(() => undefined);
      }
      task.changes = journalChanges(journal.state);
      task.checks = journalChecks(journal.state);
      Object.assign(task, journalApiUsage(journal.state, command.connection.key), journalEngine(journal.state, command.connection.key));
      task.context = journalContext(journal.state);
      task.actual = task.transmission.findLast((record) => record.purpose === "agent")?.appliedEffort;
      task.plan = journalPlan(journal.state, command.connection.key);
      task.pendingFollowUp = journalPendingFollowUp(journal.state, command.connection.key);
      if (task.status === "blocked" || task.status === "failed" || (task.status === "unknown" && journalStatus(journal.state) === "failed")) {
        task.status = journal.broken ? "unknown" : journalStatus(journal.state);
        task.quota = task.status === "blocked" ? journalQuota(journal.state) : undefined;
      }
      task.canCheckRecovery = (!usesCodePlugin && task.status === "unknown") || undefined;
      markTurns(task.entries, journal.state);
      task.canRewind = (!usesCodePlugin && !journal.broken && journal.persisted && canRewindJournal(journal.state)) || undefined;
      task.canResume = (!usesCodePlugin && !journal.broken && canResumeJournal(journal.state)) || undefined;
      task.canContinueConversation = (journal.persisted && !journal.broken && canContinueConversation(journal.state)) || undefined;
      task.canResumeAfterQuota = (journal.persisted && !journal.broken && canResumeQuotaJournal(journal.state)) || undefined;
      task.canAnswerClarification = (!usesCodePlugin && !journal.broken && canAnswerClarification(journal.state)) || undefined;
      if (!usesCodePlugin && !journal.persisted) transient = { journal, scopeHome: command.scope.home };
      journal.release();
    }
    const independentReview = await finishedReview(reviewRoute, task, command.project, reviewBase, reviewChecksNow(), reviewProvidersNow(), [command.connection.key, ...Object.values(grantedEnv)], publishReview.run)
      .finally(() => { try { disposeTaskReviewBase(reviewBase); } catch { /* The snapshot folder is removed when the process ends. */ } });
    if (recorded && recorded !== journal) recorded.release();
    sourceEdits?.release();
    if (sourceLock) {
      try { unlinkSync(sourceLock); } catch { /* The checkpoint retains the confirmed attempt. */ }
    }
    unlockProject?.();
    active = undefined;
    send({ type: "finished", runId: command.runId, task, independentReview });
  }
}

function openRecordedSession(command: Omit<RecordedSession, "requestId">, attachedProject = command.project): Journal | undefined {
  assertProjectRoot(attachedProject);
  const { scope, sessionId, storage } = command;
  if (storage === null) {
    if (transient?.journal.state.id === sessionId && transient.scopeHome === scope.home &&
        matchesHistory(transient.journal.state, scope, scope.home)) return transient.journal;
    return undefined;
  }
  const journal = Journal.open(storage, sessionId);
  if (matchesHistory(journal.state, scope, storage)) return journal;
  journal.release();
  return undefined;
}

async function checkNativeRecovery(command: Extract<WorkerCommand, { type: "check-native-recovery" }>, signal: AbortSignal): Promise<WorkerEvent> {
  const reply = { type: "recovery-detail", requestId: command.requestId } as const;
  const { directory } = command;
  if (!same(realpathSync(directory), directory) || !command.fixture.allowSavedHistory) return { ...reply, recovery: { status: "unavailable" } };
  const lock = join(directory, "lock");
  claimLock(lock, command.sessionId);
  try {
    const saved = readNativeCheckpoint(directory, command.sessionId, command.project.path, command.provider);
    if (saved?.status !== "unknown" || !saved.nativeSession || saved.nativeSession.model !== command.fixture.model ||
        saved.nativeSession.threadId !== command.session.threadId || saved.nativeSession.turnId !== command.session.turnId ||
        saved.apiSource?.segmentId !== command.segmentId || (saved.apiSource && saved.apiSource.version !== command.fixture.version)) {
      return { ...reply, recovery: { status: "unavailable" } };
    }
    const session = saved.nativeSession;
    const profile = join(directory, "profile");
    const observed = command.provider === "anthropic"
      ? await import("./claude-transcript").then(async ({ inspectClaudeTranscript }) => {
        const commands = await inspectClaudeTranscript({ profile, project: command.project, session, signal,
          version: command.fixture.version, plan: saved.plan });
        return commands && { commands, status: "unconfirmed" as const };
      })
      : await import("./codex-fixture-run").then(({ inspectCodexFixtureHistory }) => inspectCodexFixtureHistory(command.fixture, {
        project: command.project, clientVersion: command.clientVersion, home: profile, signal, session,
      }));
    signal.throwIfAborted();
    assertProjectRoot(command.project);
    const notes: string[] = [];
    let changes: Task["changes"] | undefined;
    if (saved.mode === "agent" && command.fixture.allowFileEdits) {
      const edits = openNativeEdits(directory, saved.id, command.project);
      try {
        notes.push(...reconcile(edits).map((note) => cleanText(note)));
        if (edits.broken) throw edits.broken;
        changes = journalChanges(edits.state);
      } finally {
        edits.release();
      }
    }
    if (!observed && !changes) return { ...reply, recovery: { status: "unavailable" } };

    const { commands, status } = observed ?? { commands: new Map<string, "succeeded" | "failed" | "unconfirmed">(), status: "unconfirmed" };
    let changed = false;
    const rows = saved.plan?.items.map((row) => ({ ...row, evidence: row.evidence.map((entry) => {
      const { nativeItemId, assignment } = entry;
      if (entry.tool === "apply_patch" || !nativeItemId || assignment.threadId !== session.threadId || assignment.turnId !== session.turnId) return entry;
      const state = commands.get(nativeItemId) ?? "unconfirmed";
      if (!commands.has(nativeItemId)) commands.set(nativeItemId, state);
      if (state === "unconfirmed" || entry.state !== "unconfirmed") return entry;
      changed = true;
      return { ...entry, state };
    }) }));
    const native: CodeNativeRecoverySummary = {
      turn: status === "inProgress" ? "running" as const : status === "interrupted" ? "stopped" as const : status,
      passed: 0, failed: 0, unconfirmed: 0,
    };
    for (const outcome of commands.values()) {
      if (outcome === "succeeded") native.passed++;
      else if (outcome === "failed") native.failed++;
      else native.unconfirmed++;
    }
    if (changed || changes) {
      const task = restoredNativeTask(saved);
      signal.throwIfAborted();
      assertProjectRoot(command.project);
      saveNativeCheckpoint(directory, { ...task, changes: changes ?? task.changes,
        plan: changed && rows ? { activeId: null, analysis: task.plan?.analysis, items: rows } : task.plan }, saved.mode, false, saved.continuation, saved.apiSource);
    }
    return { ...reply, recovery: { status: "checked", notes, native } };
  } finally {
    unlinkSync(lock);
  }
}

async function checkRecovery(command: Extract<WorkerCommand, { type: "check-recovery" | "check-native-recovery" }>): Promise<WorkerEvent> {
  const reply = { type: "recovery-detail", requestId: command.requestId } as const;
  if (active || recovery) return { ...reply, recovery: { status: "locked" } };
  const abort = new AbortController();
  recovery = { requestId: command.requestId, abort };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  try {
    unlockProject = lockProject(command.project);
    if (command.type === "check-native-recovery") {
      return DESKTOP_FIXTURE_ALLOWED ? await checkNativeRecovery(command, abort.signal) : { ...reply, recovery: { status: "unavailable" } };
    }
    const key = command.connection.key;
    const endpoint = resolveEndpoint({ endpoint: command.connection.endpoint, allowInsecureLocalhost: true }, {});
    if (endpoint.base !== command.scope.base || sha256(key) !== command.scope.keyIdentity) {
      return { ...reply, recovery: { status: "unavailable" } };
    }
    journal = openRecordedSession(command);
    if (!journal || journalStatus(journal.state) !== "unknown") {
      return { ...reply, recovery: { status: "unavailable" } };
    }
    const notes = reconcile(journal).map((note) => cleanText(note, key));
    if (journal.state.generations.length) {
      const receiptSignal = AbortSignal.any([abort.signal, AbortSignal.timeout(3_000)]);
      await sessionCost(gatewayFor(command.connection, receiptSignal), journal);
      if (journal.broken) throw journal.broken;
    }
    abort.signal.throwIfAborted();
    assertProjectRoot(command.project);
    const { transmission, apiUsage } = journalApiUsage(journal.state, key);
    const status = journalStatus(journal.state);
    return { ...reply, recovery: { status: "checked", notes }, evidence: {
      ...(status === "failed" && transmission.at(-1)?.receipt.status === "refunded" && {
        status, canCheckRecovery: false, canContinueConversation: command.storage === command.scope.home && journal.persisted && canContinueConversation(journal.state),
      }),
      changes: journalChanges(journal.state), checks: journalChecks(journal.state), transmission, apiUsage,
      actual: transmission.findLast((record) => record.purpose === "agent")?.appliedEffort,
    } };
  } catch (error) {
    return { ...reply, recovery: { status: error instanceof SessionLockedError ? "locked" : "unavailable" } };
  } finally {
    journal?.release();
    unlockProject?.();
    recovery = undefined;
  }
}

/** One model request that replaces the earlier part of a saved task's history with a summary. Nothing runs and no file is touched. */
async function compactRecorded(command: Extract<WorkerCommand, { type: "compact-history" }>): Promise<WorkerEvent> {
  const reply = { type: "history-compacted", requestId: command.requestId } as const;
  if (active || recovery) return { ...reply, result: "unavailable" };
  const abort = new AbortController();
  recovery = { requestId: command.requestId, abort };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  try {
    unlockProject = lockProject(command.project);
    const key = command.connection.key;
    const endpoint = resolveEndpoint({ endpoint: command.connection.endpoint, allowInsecureLocalhost: true }, {});
    if (endpoint.base !== command.scope.base || sha256(key) !== command.scope.keyIdentity) return { ...reply, result: "unavailable" };
    journal = openRecordedSession(command);
    if (!journal || journal.broken || journal.state.codeContinuation || journal.state.pendingApprovals.length ||
        journalStatus(journal.state) === "unknown" || !journal.persisted) return { ...reply, result: "unavailable" };
    const gateway = gatewayFor(command.connection, abort.signal);
    validateSession(journal, gateway.endpoint, gateway.keyPrefix);
    const catalog = await gateway.models();
    abort.signal.throwIfAborted();
    assertProjectRoot(command.project);
    const workspace = new Workspace(command.project.path, protectedRoots(command.protectedRoot));
    const mode = journal.state.codeMode ?? (journal.state.readOnly ? "ask" : "agent");
    const runner = new Runner({
      gateway, journal, workspace, catalog, productName: "Tomverse Code", commandEnv: [], instructions: null, prompter: null,
      output: { json: false, info: () => undefined, stream: () => undefined, event: () => undefined },
      assertAllowed: () => assertProjectRoot(command.project), redactText: (text) => cleanText(text, key), captureTransmission: true,
      taskPlan: mode === "ask" ? undefined : mode,
    });
    const outcome = await runner.maybeCompact(true, 180_000);
    if (journal.broken) throw journal.broken;
    await sessionCost(gatewayFor(command.connection, AbortSignal.any([abort.signal, AbortSignal.timeout(3_000)])), journal, catalog).catch(() => undefined);
    return { ...reply, result: outcome === "compacted" ? "compacted" : outcome === "skipped" ? "nothing" : "failed" };
  } catch (error) {
    return { ...reply, result: error instanceof SessionLockedError ? "unavailable" : journal?.broken ? "failed" : "unavailable" };
  } finally {
    journal?.release();
    unlockProject?.();
    recovery = undefined;
  }
}

function readRecorded<T>(command: Extract<WorkerCommand, { type: "read-change" | "read-command" }>, read: (journal: Journal) => T): T | null {
  if (active) return null;
  let journal: Journal | undefined;
  try {
    journal = openRecordedSession(command, command.sourceProject ?? command.project);
    return journal ? read(journal) : null;
  } catch {
    return null;
  } finally {
    journal?.release();
  }
}

function readRecordedChange(journal: Journal, id: string, { undoAvailable = true, checkoutAvailable = true } = {}): ChangeInspection | null {
  const change = journal.state.changes.find((item) => item.changeId === id);
  if (!change) return null;
  const current = checkoutAvailable ? viewChange(journal, change).current : "outside";
  let text: string | null = null;
  if ((change.state === "applied" || change.state === "undone") &&
      (checkoutAvailable || change.postimage.backup !== undefined || change.postimage.sha256 === null)) {
    try { text = cleanText(renderChange(journal, change)); }
    catch { /* The saved diff may be unavailable on an older record. */ }
  }
  return { current, text, canUndo: checkoutAvailable && undoAvailable && journalStatus(journal.state) !== "unknown" && canUndoChange(journal, change) };
}

/** A change of a task in a remote project: where it stands is asked of the remote machine. */
async function readRemoteRecorded(command: Extract<WorkerCommand, { type: "read-change" }>): Promise<WorkerEvent> {
  const reply = { type: "change-diff", requestId: command.requestId } as const;
  const delegation = command.project.remote && activeSshDelegation(command.delegation, command.project.remote);
  if (active || !delegation) return { ...reply, inspection: null };
  let journal: Journal | undefined;
  try {
    journal = openRecordedSession(command, command.sourceProject ?? command.project);
    if (!journal) return { ...reply, inspection: null };
    return { ...reply, inspection: await inspectRemoteChange(journal, command.recordId, command.project, {
      clean: (text) => cleanText(text), unknown: journalStatus(journal.state) === "unknown", fixtureAllowed: DESKTOP_FIXTURE_ALLOWED,
      delegation, undoAvailable: delegation.operations.write,
    }) };
  } catch {
    return { ...reply, inspection: null };
  } finally {
    journal?.release();
  }
}

/** Puts one change of a remote task back on the remote machine. */
async function undoRemoteRecorded(command: Extract<WorkerCommand, { type: "undo-change" }>): Promise<WorkerEvent> {
  const reply = { type: "change-undone", requestId: command.requestId } as const;
  const delegation = command.project.remote && activeSshDelegation(command.delegation, command.project.remote);
  if (active || recovery || !delegation?.operations.write) return { ...reply, result: "unavailable" };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  let undoStarted = false;
  try {
    unlockProject = lockProject(command.project);
    journal = openRecordedSession(command);
    if (!journal || journalStatus(journal.state) === "unknown") return { ...reply, result: "unavailable" };
    assertProjectRoot(command.project);
    undoStarted = true;
    const outcome = await undoRemoteChange(journal, command.recordId, command.project, { fixtureAllowed: DESKTOP_FIXTURE_ALLOWED, delegation });
    return outcome === "undone" ? { ...reply, result: "undone", changes: journalChanges(journal.state) } : { ...reply, result: outcome };
  } catch {
    return { ...reply, result: undoStarted ? "unconfirmed" : "unavailable" };
  } finally {
    journal?.release();
    unlockProject?.();
  }
}

function undoRecordedChange(command: Extract<WorkerCommand, { type: "undo-change" }>): WorkerEvent {
  const reply = { type: "change-undone", requestId: command.requestId } as const;
  if (active || recovery) return { ...reply, result: "unavailable" };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  let undoStarted = false;
  try {
    unlockProject = lockProject(command.project);
    journal = openRecordedSession(command);
    if (!journal || journalStatus(journal.state) === "unknown") {
      return { ...reply, result: "unavailable" };
    }
    assertProjectRoot(command.project);
    undoStarted = true;
    undoChange(journal, command.recordId, () => assertProjectRoot(command.project), true);
    return { ...reply, result: "undone", changes: journalChanges(journal.state) };
  } catch (error) {
    if (!undoStarted) return { ...reply, result: "unavailable" };
    return { ...reply, result: error instanceof UndoError ? "conflict" : "unconfirmed" };
  } finally {
    journal?.release();
    unlockProject?.();
  }
}

/** What a rewind to a turn would do, for the confirmation the person sees before anything is changed. */
function planRecordedRewind(command: Extract<WorkerCommand, { type: "plan-rewind" }>): WorkerEvent {
  const reply = { type: "rewind-planned", requestId: command.requestId } as const;
  if (active || recovery) return { ...reply, plan: null };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  try {
    unlockProject = lockProject(command.project);
    journal = openRecordedSession(command);
    if (!journal || journalStatus(journal.state) === "unknown") return { ...reply, plan: null };
    assertProjectRoot(command.project);
    const plan = planRewind(journal, command.turn, true);
    return { ...reply, plan: {
      text: cleanText(plan.text), conversationAvailable: plan.conversationAvailable, ...(plan.blocked ? { blocked: true as const } : {}),
      files: plan.files.slice(0, 40).map((file) => command.project.remote
        ? { path: cleanText(file.path), kind: file.kind, outcome: "conflict" as const, reason: "Files of a remote project are put back one change at a time from the change list." }
        : { path: cleanText(file.path), kind: file.kind, outcome: file.outcome, ...(file.reason ? { reason: cleanText(file.reason) } : {}) }),
      commands: plan.commands.slice(0, 20).map((entry) => cleanText(entry.display)),
    } };
  } catch {
    return { ...reply, plan: null };
  } finally {
    journal?.release();
    unlockProject?.();
  }
}

/** Takes a saved task back to the start of a turn. Files that changed since are reported, never forced. */
function rewindRecorded(command: Extract<WorkerCommand, { type: "rewind-history" }>): WorkerEvent {
  const reply = { type: "history-rewound", requestId: command.requestId, undone: 0, conflicts: 0 } as const;
  if (active || recovery) return { ...reply, result: "unavailable" };
  // Files of a remote project are put back one change at a time from the change list; only the conversation can be cut here.
  if (command.project.remote && command.mode !== "conversation") return { ...reply, result: "unavailable" };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  let started = false;
  try {
    unlockProject = lockProject(command.project);
    journal = openRecordedSession(command);
    if (!journal || journalStatus(journal.state) === "unknown") return { ...reply, result: "unavailable" };
    assertProjectRoot(command.project);
    started = true;
    const outcome = rewindSession(journal, command.turn, command.mode, {
      beforeWrite: () => assertProjectRoot(command.project), requireIdentity: true, redactText: (text) => cleanText(text),
    });
    return { ...reply, result: "rewound", text: cleanText(outcome.text), undone: outcome.undone.length, conflicts: outcome.conflicts.length };
  } catch (error) {
    if (error instanceof RewindError || !started) return { ...reply, result: "unavailable" };
    return { ...reply, result: "unconfirmed" };
  } finally {
    journal?.release();
    unlockProject?.();
  }
}

/** Copies a saved task's conversation through a turn into a new saved task. No file is touched. */
function forkRecorded(command: Extract<WorkerCommand, { type: "fork-history" }>): WorkerEvent {
  const reply = { type: "history-forked", requestId: command.requestId } as const;
  // Only the task's own history store is written to, never a legacy one.
  if (active || recovery || command.storage === null || command.storage !== command.scope.home) return { ...reply, result: "unavailable" };
  let journal: Journal | undefined;
  let unlockProject: (() => void) | undefined;
  try {
    unlockProject = lockProject(command.project);
    journal = openRecordedSession(command);
    if (!journal || journalStatus(journal.state) === "unknown") return { ...reply, result: "unavailable" };
    assertProjectRoot(command.project);
    const forked = forkSession(command.storage, journal, command.turn);
    const id = forked.journal.state.id;
    forked.journal.release();
    return { ...reply, result: "forked", id };
  } catch (error) {
    return { ...reply, result: error instanceof RewindError ? "unavailable" : "unconfirmed" };
  } finally {
    journal?.release();
    unlockProject?.();
  }
}

type DeleteRecordedHistory = Extract<WorkerCommand, { type: "delete-history" }>;

function assertHistoryDirectory(directory: string, identity: string) {
  if (!same(realpathSync(directory), directory) || pathIdentity(directory, "directory") !== identity) {
    throw new Error("The history directory changed.");
  }
}

function releaseHistoryLock(directory: string, identity: string) {
  try {
    assertHistoryDirectory(directory, identity);
    unlinkSync(join(directory, "lock"));
  } catch { /* A committed deletion can have removed the lock and its directory. */ }
}

function removeRetiredHistory(directory: string, identity: string) {
  assertHistoryDirectory(directory, identity);
  rmSync(directory, { recursive: true, maxRetries: 5, retryDelay: 100 });
}

function cleanDeletedHistory(profile: string) {
  try {
    const code = join(realpathSync(profile), "code");
    if (!same(realpathSync(code), code)) return;
    for (const scope of readdirSync(code, { withFileTypes: true })) {
      if (!scope.isDirectory() || !/^[0-9a-f]{64}$/.test(scope.name)) continue;
      const sessions = join(code, scope.name, "sessions");
      let entries: Dirent[];
      try {
        if (!same(realpathSync(sessions), sessions)) continue;
        entries = readdirSync(sessions, { withFileTypes: true });
      } catch { continue; }
      for (const entry of entries) {
        const match = /^\.deleted-(.+)\.(\d+)-(\d+)$/.exec(entry.name);
        const id = taskIdSchema.safeParse(match?.[1]);
        if (!entry.isDirectory() || !match || !id.success) continue;
        const directory = join(sessions, entry.name);
        const identity = `${match[2]}:${match[3]}`;
        try {
          assertHistoryDirectory(directory, identity);
          claimLock(join(directory, "lock"), id.data);
          try { removeRetiredHistory(directory, identity); }
          finally { releaseHistoryLock(directory, identity); }
        } catch { /* A live deletion or an inaccessible folder can be checked at the next startup. */ }
      }
    }
  } catch { /* A profile without local Code history has no pending deletions. */ }
}

function hasSplitHistory(code: string, id: string) {
  return readdirSync(code).some((namespace) =>
    /^(codex|claude)-[0-9a-f]{64}$/.test(namespace) && pathIdentity(nativeSessionDirectory(join(code, namespace), id), "directory") !== null);
}

function deletePairedHistory(command: DeleteRecordedHistory, home: string, markVerified: () => void) {
  const { nativeSource: source, sessionId, scope } = command;
  if (!source || command.storage !== scope.home) throw new Error("The continuation source is unavailable.");
  const prefix = source.provider === "openai" ? "codex-" : "claude-";
  const namespace = basename(source.home);
  if (!namespace.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(namespace.slice(prefix.length)) ||
      !same(source.home, join(dirname(scope.home), namespace))) throw new Error("The continuation source is outside its scope.");
  const original = nativeSessionDirectory(join(dirname(home), namespace), sessionId);
  const staged = stagedNativeDirectory(home, sessionId);
  const api = nativeSessionDirectory(home, sessionId);
  let apiPath = api;
  let sourcePath = same(source.directory, staged) ? staged : original;
  if (!same(sourcePath, source.directory)) throw new Error("The continuation source changed.");
  assertHistoryDirectory(apiPath, command.directoryIdentity);
  claimLock(join(apiPath, "lock"), sessionId);
  let sourceLocked = false;
  try {
    assertHistoryDirectory(sourcePath, source.identity);
    claimLock(join(sourcePath, "lock"), sessionId);
    sourceLocked = true;
    assertProjectRoot(command.project);
    assertHistoryDirectory(apiPath, command.directoryIdentity);
    assertHistoryDirectory(sourcePath, source.identity);
    const otherSourcePath = sourcePath === staged ? original : staged;
    if (pathIdentity(otherSourcePath, "directory")) throw new Error("The continuation has more than one source directory.");
    const saved = Journal.read(apiPath);
    const native = readNativeCheckpoint(sourcePath, sessionId, scope.root, source.provider);
    if (saved.id !== sessionId || !matchesHistory(saved, scope, command.storage) || !matchesNativeContinuation(native, saved)) {
      throw new Error("The two checkpoints no longer describe the same continuation.");
    }
    markVerified();

    // If interrupted here, the source remains readable from inside the API record.
    if (sourcePath === original) {
      renameSync(original, staged);
      sourcePath = staged;
    }
    assertProjectRoot(command.project);
    assertHistoryDirectory(apiPath, command.directoryIdentity);
    assertHistoryDirectory(sourcePath, source.identity);
    const removed = retiredHistoryDirectory(apiPath, command.directoryIdentity);
    if (pathIdentity(removed, "directory")) throw new Error("A deletion is already pending.");
    // One rename removes both histories from their live namespace.
    renameSync(apiPath, removed);
    apiPath = removed;
    sourcePath = join(removed, basename(staged));
    removeRetiredHistory(apiPath, command.directoryIdentity);
  } finally {
    if (sourceLocked) releaseHistoryLock(sourcePath, source.identity);
    releaseHistoryLock(apiPath, command.directoryIdentity);
  }
}

function deleteRecordedHistory(command: DeleteRecordedHistory): WorkerEvent {
  const reply = { type: "history-deleted", requestId: command.requestId } as const;
  if (active || recovery) return { ...reply, result: "unavailable" };
  let verified = false;
  let unlockProject: (() => void) | undefined;
  try {
    const attachedProject = command.sourceProject ?? command.project;
    assertProjectRoot(attachedProject);
    const { storage, scope, sessionId, protectedRoot } = command;
    const namespace = basename(storage);
    if ((storage !== scope.home && storage !== scope.legacyHome) || !/^[0-9a-f]{64}$/.test(namespace) ||
        !same(storage, join(protectedRoot, "code", namespace))) return { ...reply, result: "unavailable" };
    const home = join(realpathSync(protectedRoot), "code", namespace);
    const expectedDirectory = join(home, "sessions", sessionId);
    if (!same(realpathSync(expectedDirectory), expectedDirectory)) return { ...reply, result: "unavailable" };

    unlockProject = lockProject(command.project, attachedProject);
    if (DESKTOP_FIXTURE_ALLOWED && command.nativeSource) {
      deletePairedHistory(command, home, () => { verified = true; });
      return { ...reply, result: "deleted" };
    }
    deleteSession(home, sessionId, (directory) => {
      if (!same(directory, expectedDirectory) || pathIdentity(directory, "directory") !== command.directoryIdentity) return false;
      assertProjectRoot(attachedProject);
      let saved: Journal["state"] | undefined;
      try { saved = Journal.read(directory); } catch { /* The scoped primary folder can contain a damaged checkpoint. */ }
      if (pathIdentity(stagedNativeDirectory(home, sessionId), "directory") ||
          (saved?.codeContinuation && hasSplitHistory(dirname(home), sessionId))) return false;
      verified = saved ? saved.id === sessionId && matchesHistory(saved, scope, storage)
        : storage === scope.home && (existsSync(join(directory, "session.json")) || existsSync(join(directory, "session.prev.json")));
      return verified;
    });
    return { ...reply, result: "deleted" };
  } catch (error) {
    return { ...reply, result: error instanceof SessionLockedError ? "locked" : verified ? "unconfirmed" : "unavailable" };
  } finally {
    unlockProject?.();
  }
}

const reviewWorker = createReviewWorker({
  open: (command) => openRecordedSession(command),
  lock: (project) => lockProject(project),
  busy: () => Boolean(active || recovery),
  hold: (requestId, abort) => {
    recovery = { requestId, abort };
    return () => { if (recovery?.requestId === requestId) recovery = undefined; };
  },
  gateway: (connection, signal) => gatewayFor(connection, signal),
  protectedRoots,
});

const gitDraftWorker = createGitDraftWorker({
  lock: (project) => lockProject(project),
  busy: () => Boolean(active || recovery),
  hold: (requestId, abort) => {
    recovery = { requestId, abort };
    return () => { if (recovery?.requestId === requestId) recovery = undefined; };
  },
  gateway: (connection, signal) => gatewayFor(connection, signal),
  protectedRoots,
});

parent.on("message", ({ data }: { data: WorkerCommand }) => {
  if (data.type === "permissions") {
    if (data.mode !== "allow_all" || data.projectTrustKey !== permissionSetting?.projectTrustKey ||
        JSON.stringify(data.trustedScripts) !== JSON.stringify(permissionSetting?.trustedScripts)) {
      scriptLease.abort();
      scriptLease = new AbortController();
    }
    permissionSetting = data;
  } else if (DESKTOP_FIXTURE_ALLOWED && data.type === "clean-deleted-history") {
    cleanDeletedHistory(data.protectedRoot);
  } else if (data.type === "read-change" && data.project.remote) {
    void readRemoteRecorded(data).then(send);
  } else if (data.type === "read-change") {
    let checkoutAvailable = false;
    try { assertProjectRoot(data.project); checkoutAvailable = true; } catch { /* Only saved snapshots are available. */ }
    send({ type: "change-diff", requestId: data.requestId, inspection: readRecorded(data, (journal) =>
      readRecordedChange(journal, data.recordId, { checkoutAvailable })) });
  } else if (DESKTOP_FIXTURE_ALLOWED && data.type === "read-native-change") {
    let journal: Journal | undefined;
    let inspection: ChangeInspection | null = null;
    try {
      if (!active && readNativeCheckpoint(data.directory, data.taskId, data.project.path, data.provider)?.mode === "agent") {
        journal = openNativeEdits(data.directory, data.taskId, data.project);
        inspection = readRecordedChange(journal, data.recordId, { undoAvailable: false });
      }
    } catch { /* A moved or unreadable record has no verified diff. */ }
    finally { journal?.release(); }
    send({ type: "change-diff", requestId: data.requestId, inspection });
  } else if (data.type === "read-command") {
    send({ type: "command-detail", requestId: data.requestId, inspection: readRecorded(data, (journal) => journalCommand(journal.state, data.recordId)) });
  } else if (data.type === "check-recovery" || (DESKTOP_FIXTURE_ALLOWED && data.type === "check-native-recovery")) {
    void checkRecovery(data).then(send);
  } else if (data.type === "compact-history") {
    void compactRecorded(data).then(send);
  } else if (data.type === "cancel-recovery") {
    if (recovery?.requestId === data.requestId) recovery.abort.abort();
  } else if (data.type === "undo-change" && data.project.remote) {
    void undoRemoteRecorded(data).then(send);
  } else if (data.type === "undo-change") {
    send(undoRecordedChange(data));
  } else if (data.type === "plan-rewind") {
    send(planRecordedRewind(data));
  } else if (data.type === "rewind-history") {
    send(rewindRecorded(data));
  } else if (data.type === "fork-history") {
    send(forkRecorded(data));
  } else if (data.type === "review-turn-diff") {
    send(reviewWorker.turnDiff(data));
  } else if (data.type === "review-revert-hunk") {
    send(reviewWorker.revertHunk(data));
  } else if (data.type === "review-run") {
    void reviewWorker.run(data).then(send);
  } else if (data.type === "git-draft") {
    void gitDraftWorker.run(data).then(send);
  } else if (data.type === "delete-history") {
    send(deleteRecordedHistory(data));
  } else if (data.type === "discard-transient") {
    if (transient?.journal.state.id === data.sessionId) transient = undefined;
  } else if (data.type === "desktop-session") {
    codeSessionTokens.set(data.identity, data.token);
  } else if (data.type === "catalog") {
    void gatewayFor(data.connection).models().then((catalog) => {
      send({ type: "catalog", requestId: data.requestId, models: catalog.filter(supportsCodeApi).map(({ id, name, provider, reasoningEfforts, creditsPerRequest, vision, reasoning, contextWindowTokens, providerModelId }) => ({
        id, name, provider, efforts: reasoningEfforts ?? [], credits: creditsPerRequest, vision, reasoning, contextWindowTokens,
        ...(providerModelId ? { providerModelId } : {}),
      })) });
    }).catch((error) => send({ type: "catalog-failed", requestId: data.requestId,
      // The server's own refusal of the account's plan (lib/externalApiAccess.ts): Code is Pro and above, with a key or a session.
      ...(error instanceof GatewayError && error.extra.status === 403 && error.extra.code === "plan_not_eligible" ? { reason: "plan" as const } : {}) }));
  } else if (data.type === "start" || data.type === "resume") {
    void execute(data);
  } else if (data.type === "start-provider-cli") {
    void executeProviderCli(data);
  } else if (DESKTOP_FIXTURE_ALLOWED && data.type === "start-codex-fixture") {
    void executeCodexFixture(data);
  } else if (DESKTOP_FIXTURE_ALLOWED && (data.type === "start-claude-fixture" || data.type === "start-structured-cli-fixture")) {
    void executeStructuredFixture(data);
  } else if (data.type === "follow-up") {
    void followUp(data);
  } else if (data.type === "queue") {
    let ok = false;
    try { ok = active?.runId === data.runId && active.queueOperation?.(data.operation) === true; }
    catch { /* A changed root or unwritable checkpoint cannot accept the change. */ }
    send({ type: "queue-result", runId: data.runId, requestId: data.requestId, ok });
  } else if (data.type === "stop-background" && active?.runId === data.runId) {
    const runner = active.runner;
    if (runner && /^bg-[0-9a-f]{6}$/.test(data.handle)) void runner.background.stop(data.handle).then(() => active?.refresh?.(), () => undefined);
  } else if (data.type === "stop-subagent" && active?.runId === data.runId) {
    // One subtask, or all of them; a question one of them is waiting on is answered "no" so the card does not stay up for a stopped subtask.
    const runner = active.runner;
    if (runner && (data.subtask === undefined || /^st-[0-9a-f]{6}$/.test(data.subtask))) {
      runner.stopSubagents(data.subtask);
      const asking = active.approval?.origin;
      if (asking && (data.subtask === undefined || asking === data.subtask)) active.approval?.settle("deny");
      active.refresh?.();
    }
  } else if (data.type === "revoke-ssh-delegation") {
    revokeSshDelegation(data);
  } else if (data.type === "stop" && active?.runId === data.runId) {
    active.cancelled = true;
    active.abort.abort();
    active.runner?.cancel();
    active.approval?.settle("deny");
  } else if (data.type === "code-plugin-result" && active?.runId === data.runId) {
    if (active.pluginRequest?.requestId === data.requestId) active.pluginRequest.settle(data.result);
  } else if (data.type === "git-action-result" && active?.runId === data.runId) {
    if (active.gitRequest?.requestId === data.requestId) active.gitRequest.settle(data.result);
  } else if (data.type === "browser-snapshot-result" && active?.runId === data.runId) {
    if (active.browserSnapshot?.requestId === data.requestId) active.browserSnapshot.settle(data.text);
  } else if (data.type === "browser-agent-result" && active?.runId === data.runId) {
    active.browserAgent?.get(data.requestId)?.(data.reply);
  } else if (data.type === "computer-agent-result" && active?.runId === data.runId) {
    active.computerAgent?.get(data.requestId)?.(data.reply);
  } else if (data.type === "terminal-read-result" && active?.runId === data.runId) {
    if (active.terminalRead?.requestId === data.requestId) active.terminalRead.settle(data.reply);
  } else if (data.type === "answer" && active?.runId === data.runId) {
    const approval = active.approval;
    if (!approval || approval.id !== data.decision.id || (data.decision.action === "run" && !approval.canRemember)) return;
    approval.settle(data.decision.action, data.decision.note, data.envValues);
  }
});
