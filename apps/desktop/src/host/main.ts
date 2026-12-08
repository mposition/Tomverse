import { DriveSelectionTimeout, selectDriveFiles } from "./drive-picker";
import { desktopResearchAnswerId } from "../../../../lib/desktopResearchAnswerId";
import { DEEP_RESEARCH_MODEL_ID } from "../../../../lib/deepResearchModel";
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, nativeImage, Notification, powerMonitor, protocol, safeStorage, screen, session, shell, utilityProcess, WebContentsView } from "electron";
import { createHash, randomUUID } from "node:crypto";
import { addTaskPull, deleteTaskReview, readCodeHistoryDisplay, readTaskReview, saveTaskPull, saveTaskReview, taskReviewOwner, writeCodeHistoryDisplay } from "./code-history-display";
import { snapshotCodeTask } from "./code-history-share";
import { codeTaskShareManagement } from "../../../../lib/codeTaskShareContract";
import { CODE_GITHUB_PROMPT_CONTEXT, CODE_TASK_TITLE_INPUT_LIMIT } from "../../../../lib/codeTaskTitleContract";
import { AMUX_DELEGATION_CONTEXT } from "../../../../lib/desktopAmuxDelegation";
import { readGithubPull } from "./github-pr-read";
import { githubPullUrl, pullEvidence, taskPullCommand } from "../github-pr-contract";
import { dictationClip } from "../dictation-contract";
import { voiceRequestInput } from "../voice-contract";
import { createVoiceHost } from "./voice-host";
import { workspaceRendererLost } from "./workspace-recovery";
import { createCodeBrowserView } from "./code-browser-view";
import { admitTypedAddress, browserProfile } from "./code-browser-policy";
import { flushBrowserProfiles, openBrowserProfile } from "./code-browser-profile";
import { createBrowserAgentBridge } from "./browser-agent-bridge";
import { chromeFeed, createDesktopChrome } from "./chrome-wiring";
import type { HostCommand } from "./chrome-registration";
import type { BrowserAgentReply } from "../../../tomverse-cli/src/browser-tools";
import type { ComputerAgentReply } from "../../../tomverse-cli/src/computer-tools";
import { pictureFor } from "./browser-pick-store";
import { createDesktopComputer } from "./computer-wiring";
import { createFixtureBackend } from "./computer-fixture-backend";
import type { ComputerBackend } from "./computer-backend";
import { createWebViewHost } from "./web-view-host";
import { defaultBrowserName, openLinkInSystemBrowser } from "./context-menu";
import { contextLinkToken, contextMenuLink, createContextLinks, type ContextMenuEvent } from "../context-menu-contract";
import { browserCommand, classifyBrowserAddress, MAX_CODE_BROWSER_TABS, type BrowserKind, type BrowserState } from "../browser-contract";
import { createAccountSettingsApi } from "./account-settings-api";
import { createConnectorApi } from "./connector-api";
import { createPluginCatalog } from "./plugin-catalog";
import { PLUGIN_LOGO_ROUTE } from "../plugin-catalog-contract";
import { openConnectorOAuthWindow } from "./connector-oauth-window";
import { connectorInput } from "../connector-contract";
import { desktopConnectorCopy } from "../../../../locales/desktopConnectors";
import { createAccountDataApi, type AccountDataApi } from "./account-data-api";
import { createImportedSourceUnlock, type ImportedSourceUnlock } from "./imported-source-unlock";
import { AccountDataRefusal } from "./account-data-refusal";
import { desktopAccountDataInput } from "../account-data-contract";
import { createAssistantImportApi, type AssistantImportApi } from "./assistant-import-api";
import { assistantImportInput } from "../assistant-import-contract";
import { reviewExportFile, runChatExtras, startImageTurn } from "./chat-extras";
import { imageTurnFromOffer } from "../image-turn-request";
import { createProjectActions } from "./project-host";
import { createResearchActions } from "./research-host";
import { sanitizeFileName } from "../../../../lib/exportConversation";
import { desktopAccountSettingsInput } from "../account-settings-contract";
import { createBillingApi, type BillingApi } from "./billing-api";
import { createManagedCodeClient } from "./managed-code-client";
import { createManagedCodeSession, type ManagedCodeSession } from "./managed-code-session";
import { desktopManagedCodeInput } from "../managed-code-contract";
import { desktopCloudExecutionInput } from "../cloud-execution-contract";
import { createCloudExecutionClient } from "./cloud-execution-client";
import { createCloudExecutionHost, type CloudExecutionHost, type CloudProject } from "./cloud-execution-host";
import { createCloudOriginStore, type CloudOriginStore } from "./cloud-origins";
import { createBillingWindowHost } from "./billing-window";
import { desktopBillingInput, isTomverseUrl, type BillingState } from "../billing-contract";
import { desktopBillingCopy } from "../../../../locales/desktopBilling";
import { solveEmailLoginChallenge } from "./login-challenge";
import { desktopIdentityProvider, desktopLoginEmail, type DesktopEmailResult, type DesktopLoginEmail } from "../login-contract";
import { link, mkdtemp, open, readFile, realpath, rm, unlink } from "node:fs/promises";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { carryAttachmentCopies, copyOutsideFile, discardAttachmentCopy, readCodeAttachmentPreview, savePastedImage } from "./code-attachments";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { z } from "zod";
import { readOsLocationStatus, WINDOWS_LOCATION_SETTINGS_URI, type OsLocationStatus } from "./os-location";
import { Journal, deleteSession, listSessions, Workspace, writeFileAtomic } from "../../../tomverse-cli/src/runtime.js";
import { pathIdentity } from "../../../tomverse-cli/src/patch.js";
import { permissionCommand, type PermissionModeId } from "../permission-contract";
import { canContinueLiveCliStatus, cliModelArgumentPattern, isLiveAcpProvider, liveCliCatalogProvider, liveCliChoiceForModel, liveCliExecution, liveCliFile, liveCliLocalModelId,
  cliPermissionPlan, cliReadOnlyRefused, liveCliModelId, liveCliProviderForModel, liveCliProviders, liveCliRunnable, type LiveCliProvider } from "../provider-cli-exec-contract";
import { isApiRecovery, recoveryModels } from "../code-recovery";
import { desktopCodeRecoveryCopy } from "../../../../locales/desktopCodeRecovery";
import { SMART_ADAPTIVE_MODEL_ID } from "../code-model-catalog";
import { liveCliConversation, liveCliContext } from "./provider-cli-transcript";
import { Gateway, GatewayError } from "../../../tomverse-cli/src/gateway.js";
import { resolveEndpoint } from "../../../tomverse-cli/src/config.js";
import { subagentStopInput } from "../orchestrate-contract";
import { DesktopPermissions } from "./permission-host";
import { codeHistoryAction, codePermissionProfile, codePastedImage, codeReferenceKind, codeReferencePath, codeReferenceImageAction, codeReferencePreview, decisions, MAX_CODE_PROMPT_CHARACTERS, MAX_CODE_REFERENCES,
  MAX_HANDOFF_EXCERPT_CHARACTERS, backgroundInput, codeExtensionsInput, codeMemoryInput, followUpInput, recoverCodeInput, historyTurnInput, queueInput, sessionId, startInput, workspaceHandoffInput,
  type ApprovalRequest, type CodeReference, type CodeStartIssue, type CompactHistoryResult, type DeleteHistoryResult,
  type Decision, type ForkTurnResult, type RecoveryResult, type RewindTurnResult, type Snapshot, type Task, type TaskSummary, type UndoChangeResult, type WorkspaceHandoff, type WorkspaceHandoffInput } from "../contract";
import { antigravityFixtureExecution, claudeFixtureExecution, cliFilePath, cliPathInput, cliProvider, cliProviders, cliUsesInstallationFolder, cliUsesReleaseArchive, codexFixtureExecution, codeExecutionMode, codeRouteFor, isCliProtocolProvider, kimiFixtureExecution, qwenFixtureExecution, vibeFixtureExecution, miniMaxFixtureExecution, grokFixtureExecution, supportsIsolatedCliAccount, tomverseApiExecution, unknownCliAccount,
  type NativeFixtureProvider,
  type CliLoginOpen, type CliPathCheck, type CliPaths, type CliProtocolCheck, type CliProvider, type CodeExecutionMode, type SavedCliPath } from "../code-execution";
import { codeFallbackModelAvailable, codeCliContinuation, codeContinuation, codeFallbackSettings, codeFallbackUpdate, defaultCodeFallbackSettings, updateCodeFallbackSettings,
  type CodeCliContinuation, type CodeFallbackSettings, type CodeFallbackUpdate } from "../code-fallback";
import { desktopProviderCliCopy } from "../../../../locales/desktopProviderCli";
import { desktopProviderCliScanCopy } from "../../../../locales/desktopProviderCliScan";
import { cliPathStillMatches, inspectCliPath, releaseArchiveName, supportsCliPath, applyCliReleaseFixture, watchVerifiedCliPath } from "./provider-cli-path";
import { createProviderCliHost } from "./provider-cli-host";
import { restoreIndependentReview, saveIndependentReview } from "./independent-review-core";
import { createIndependentReviews, gateAgentGit, reviewThroughApi, reviewThroughCli } from "./independent-review-host";
import { independentReviewDecision, type IndependentReviewCandidate, type IndependentReviewView } from "../independent-review-contract";
import { desktopIndependentReviewCopy } from "../../../../locales/desktopIndependentReview";
import { readProviderCliModels, runtimeProcessEnvironment } from "./provider-cli-exec";
import { readGrantedValues } from "./env-grant";
import { loginShellKind } from "./provider-cli-login";
import { probeIsolatedClaudeAccount } from "./claude-account";
import { probeIsolatedAcpAccount, probeIsolatedCliProtocol, probeIsolatedCodexAccount } from "./cli-protocol";
import {
  chatConversationTarget, chatId, chatHistorySearchInput, chatPageInput, chatRenameInput, chatSourceInput, chatTurnInput, chatUnlockImportedInput, desktopTextProduct, reviewAnalysisRequest, reviewTurnInput, saveArtifactInput,
  type ChatTurnInput, type ChatTurnProgress, type ChatTurnResult, type DesktopTextProduct,
  type ReviewTurnInput, type ReviewTurnProgress, type ReviewTurnResult, type SaveArtifactInput,
} from "../chat-contract";
import { canAnswerClarification, canContinueConversation, canResumeJournal, canRewindJournal, canResumeQuotaJournal, cleanText, hasCredential, journalApiUsage, journalChanges, journalChecks, journalContext, journalEngine, journalEntries, journalPendingFollowUp, journalPlan, journalQuota, journalReferences, journalStatus } from "./journal-view";
import { codeDiagnostics } from "./code-diagnostics";
import { cliFixtureInput, qwenFixtureInput } from "./cli-fixture-input";
import { recoveryCliHome, apiCliDirectory, nativeHistoryHome, nativeSessionDirectory, listNativeHistory, matchesNativeContinuation, readNativeCheckpoint, readNativeHistory,
  liveApiHome, restoredNativeTask, saveApiCliHistory, saveNativeHistory, stagedNativeDirectory } from "./native-history";
import { codeHistoryScope, matchesHistory, type HistoryScope } from "./history-scope";
import type { Connection, WorkerCommand, WorkerEvent } from "./messages";
import { assertProjectRoot, bindProjectRoot, claimCodeProject, type ProjectRoot } from "./project-root";
import { same, sha256 } from "../../../tomverse-cli/src/runtime.js";
import { createRequire } from "node:module";
import { TerminalHost } from "./terminal-host";
import { createTerminalApi } from "./terminal-api";
import { createTerminalLaunch, defaultShell } from "./terminal-session";
import { terminalEnv } from "./terminal-env";
import { codeMemoryView } from "./code-memory";
import { createReviewActions, type ReviewTarget } from "./review-host";
import { codeExtensionsView } from "./code-extensions";
import { extensionWorkerEnv, localExtensionsReply } from "./local-extensions";
import { localExtensionsCommand } from "../local-extensions-contract";
import { codeSandboxInput } from "../code-sandbox-contract";
import { codeSandboxView, readCodeSandboxSettings } from "./code-sandbox";
import { remoteProjectInput } from "../remote-contract";
import { delegationAction } from "../delegation-contract";
import { codeDelegationCopy } from "../../../../locales/codeDelegation";
import { createDelegations } from "./delegations";
import { parseRemoteTarget, targetLabel } from "../../../tomverse-cli/src/remote-target.js";
import { createCodeProjectHost, runWslList } from "./code-project-host";
import { codeProjectId, codeProjectInput } from "../code-project-contract";
import { codeProjectFile, codeProjectPermissionIdentity, foldersFromHistory } from "./code-project-store";
import { desktopCodeProjectsCopy } from "../../../../locales/desktopCodeProjects";
import { createRemoteProjectHost } from "./remote-project-host";
import { isRemoteShadow, setRemoteShadowBase, sshEnvironmentForRuntime, sshRunnerFor } from "./remote-project";
import type { SandboxFacts } from "../schedule-policy";
import { sandboxEnforcement } from "../../../tomverse-cli/src/sandbox.js";
import { createPluginsHost } from "./plugins-host";
import { pluginsCommand } from "../plugins-contract";
import { desktopPluginsCopy } from "../../../../locales/desktopPlugins";
import { createPullLinker } from "./task-pull-links";
import { createGitDrafter } from "./git-draft";
import { agentGitAction, gitCommand } from "../git-actions-contract";
import { browserToolsFor, browserWebFor, createBrowserAgentSwitch } from "./code-browser-switch";
import { permissionForLane } from "./task-lanes";
import { adapt, createParallelHost, IDLE_OPEN_TASK_KEY } from "./parallel-host";
import { launchScheduledRun } from "./schedule-launch";
import { abortWorktreeMerge, createManagedWorktree, discardUnstartedWorktree, readGitProject, startWorktreeMerge, readManagedWorktree, worktreeBranch, worktreePath,
  WorktreeConfigError, worktreeRoot, type GitProject, type ManagedWorktree } from "./git-worktree";
import { configureUpdates } from "./updates";
import { mentionsGithub, type DesktopGithubSignIn } from "./provider-cli-github";
import { createGitIntegration } from "./git-integration";
import { createFixtureGhRunner, createGhRunner, ghFixtureFile, readGhStatus, readTaskPullWithGh } from "./github-cli";
import { createLanePullRecorder, createTaskPullRefresher, TASK_PULL_REFRESH_MS } from "./task-pull-status";
import { githubGitAuth } from "./plugin-github-auth";
import { resolveProgram } from "./tool-process";
import type { AgentGitGate, AgentGitResult, AgentReviewRequest } from "../git-actions-contract";
import { appendTaskPage, nextTaskPage } from "./taskPaging";
import {
  DesktopSessionRefused, readBrowserAccount, refreshBrowserSession, revokeBrowserSession, signInByDesktopEmail,
  signInThroughBrowser, type BrowserAccount, type BrowserSession,
} from "./browser-login";
import { createCodeKeyVault, createSessionVault, createZaiKeyVault, zaiCodingPlanKey, type StorageMode, type StoredDesktopSession } from "./session-vault";
import { readDesktopCapabilities } from "./desktop-capabilities";
import { prepareRefinedTurn, refinerEligible, type RefinerAttempt } from "./prompt-refiner";
import { CodeKeyRefused, readCopiedCodeKey, requestCodeToken, verifyCodeKey } from "./code-key";
import { codeSessionConnection } from "./code-session";
import { DESKTOP_LIVE_ORIGIN, type DesktopIdentityProvider } from "../../../../lib/desktopAuthContract";
import { DESKTOP_APP_ORIGIN } from "../../../../lib/desktopReadApiContract";
import { DesktopChatContextChanged, desktopChatApi } from "./chat-api";
import { desktopCodeNotice } from "./desktop-notice";
import { CHAT_MAX_MESSAGE_CHARACTERS } from "../../../../lib/chatRequestLimits";
import { imageRequest } from "../images-contract";
import { imageDownloadExtension, imageDownloadFilename } from "../../../../lib/imageAssetDownload";
import { IMAGE_QUALITY_BY_PRESET } from "../../../../lib/imageGenerationPricing";
import {
  attachmentBytesInput, driveImportInput, type AttachmentBytesInput, type AttachmentPhaseEvent, type AttachmentUpload, type DriveImportInput,
  type DriveImportResult,
} from "../attachment-contract";
import { CHAT_MAX_TOTAL_ATTACHMENT_BYTES } from "../../../../lib/chatAttachmentLimits";
import { requireArtifactFormat, sanitizeArtifactFilename } from "../../../../lib/generatedArtifactCore";
import { isLanguage, SUPPORTED_LANGUAGES, type Language } from "../../../../lib/language";
import { desktopNativeCopy } from "../../../../locales/desktopNative";
import { desktopCodeShareCopy } from "../../../../locales/desktopCodeShare";
import { desktopCodeEngineCopy } from "../../../../locales/desktopCodeEngine";
import { createRemoteControl } from "./remote-control";
import { desktopRemoteCopy } from "../../../../locales/desktopRemote";

const origin = DESKTOP_APP_ORIGIN;
const desktopName = DESKTOP_PACKAGED_TASK_QA ? "Tomverse Desktop Task QA"
  : DESKTOP_LOCAL_DEV_PACKAGE ? "Tomverse Desktop Local Dev" : "Tomverse Desktop";
const webOrigin = DESKTOP_LOCAL_DEV_PACKAGE ? "https://dev.tomverse.app" : DESKTOP_LIVE_ORIGIN;
const packagedTaskQa = DESKTOP_PACKAGED_TASK_QA && app.isPackaged;
const windowsTaskbarId = process.platform === "win32" && !process.windowsStore
  ? packagedTaskQa ? "app.tomverse.desktop.task-qa" : app.isPackaged ? "app.tomverse.desktop" : "app.tomverse.desktop.dev"
  : null;
const windowIconPath = process.platform === "win32"
  ? join(app.isPackaged ? process.resourcesPath : __dirname, "tomverse-icon.ico")
  : join(__dirname, "tomverse-icon.png");
const shellUrl = origin + "/";
const loginUrl = origin + "/login";
const approvalUrl = origin + "/approval";
const CODE_APPROVAL_SETTLE_MS = 800;
const codeApprovalLayout = z.object({
  id: z.uuid(),
  bounds: z.object({ x: z.number().nonnegative(), y: z.number().nonnegative(),
    width: z.number().positive(), height: z.number().positive() }).strict().nullable(),
}).strict();
const contentPolicy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' blob:", "font-src 'self'",
  "base-uri 'none'", "form-action 'none'", "worker-src 'self'", "frame-src 'none'", "frame-ancestors 'none'",
].join("; ");
const unsafeSwitches = [
  "inspect", "inspect-brk", "inspect-port", "remote-debugging-port", "remote-debugging-pipe",
  "remote-debugging-address",
  "no-sandbox", "disable-setuid-sandbox", "disable-web-security", "allow-running-insecure-content", "ignore-certificate-errors",
];
declare const DESKTOP_FIXTURE_ALLOWED: boolean;
declare const DESKTOP_PACKAGED_TASK_QA: boolean;
declare const DESKTOP_LOCAL_DEV_PACKAGE: boolean;
declare const DESKTOP_AUTH_ALLOWED: boolean;
declare const DESKTOP_LOGIN_WINDOW_REQUIRED: boolean;
declare const DESKTOP_ACCOUNT_DEVICE_FIXTURE_ALLOWED: boolean;
declare const DESKTOP_AUTH_FIXTURE_ORIGIN: string;
declare const DESKTOP_CLI_AUTH_FIXTURE_ALLOWED: boolean;
declare const DESKTOP_CLI_PROTOCOL_CHECK_ALLOWED: boolean;
const assetTypes: Record<string, string> = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const fixtureSchema = z.object({
  root: z.string().min(1), profile: z.string().min(1),
  endpoint: z.url().regex(/^http:\/\/127\.0\.0\.1:[0-9]+\/api\/code\/v1$/),
  key: z.literal("tvk_abcdefgh_" + "A".repeat(43)),
  browserInspection: z.boolean().optional(),
  /** A test chooses this folder where the Plugins screen would open a folder dialog. */
  pluginFolder: z.string().min(1).optional(),
  /** Folders a test picks, one per folder dialog of the project picker (the fixture root when none is left), and where a new folder is made. */
  projectFolders: z.array(z.string().min(1)).max(16).optional(),
  projectParent: z.string().min(1).optional(),
  /** Distributions `wsl.exe -l -q` would list. */
  wslDistributions: z.array(z.string().min(1).max(100)).max(8).optional(),
  /** A test chooses this zip file where the Plugins screen would open a file dialog, and plays the server's plugin-sources switch. */
  pluginZip: z.string().min(1).optional(),
  pluginSources: z.boolean().optional(),
  browserAgent: z.boolean().optional(),
  /** A test names the folder a browser-panel download is saved in, where the system's save dialog would ask (no test clicks a native dialog). */
  browserDownloads: z.string().min(1).optional(),
  /** A test lets the agent open public https sites (the person's second browser switch). */
  browserWeb: z.boolean().optional(),
  /**
   * The browser switches of a profile that never set them: a test starts with both off (its tool lists stay those of the feature it
   * tests) unless it names the product's default, "on". Outside a fixture both are on until the person turns them off.
   */
  browserDefaults: z.literal("on").optional(),
  /** A test runs the computer tools against a fake desktop (two windows and a picture). */
  computerUse: z.boolean().optional(),
  /** A test runs the provider CLI route (a stand-in script through the saved executable). Read only where fixtures are allowed. */
  providerCliExec: z.object({ argsPrefix: z.array(z.string().min(1).max(4096)).max(4) }).strict().optional(),
  codex: cliFixtureInput.optional(),
  claude: cliFixtureInput.optional(),
  qwen: qwenFixtureInput.optional(),
  kimi: cliFixtureInput.optional(),
  vibe: cliFixtureInput.optional(),
  minimax: cliFixtureInput.optional(),
  grok: cliFixtureInput.optional(),
  antigravity: cliFixtureInput.optional(),
  /** A stand-in program for ssh (a test runs its own fake machine through it). Read only where fixtures are allowed. */
  sshFixture: z.object({ file: z.string().min(1), args: z.array(z.string()) }).strict().optional(),
}).strict().refine(({ codex, claude, qwen, kimi, vibe, minimax, grok, antigravity }) =>
  [codex, claude, qwen, kimi, vibe, minimax, grok, antigravity].filter(Boolean).length <= 1);

protocol.registerSchemesAsPrivileged([{ scheme: "tomverse", privileges: { standard: true, secure: true } }]);
if (!app.isPackaged) app.setName(desktopName);
if (windowsTaskbarId) app.setAppUserModelId(windowsTaskbarId);

const fixture = DESKTOP_FIXTURE_ALLOWED && (!app.isPackaged || packagedTaskQa) ? readFixture() : null;
const codexRunFixture = fixture?.codex;
const providerCliExecFixture = fixture?.providerCliExec;
const claudeRunFixture = fixture?.claude;
const qwenRunFixture = fixture?.qwen;
const kimiRunFixture = fixture?.kimi;
const vibeRunFixture = fixture?.vibe;
const miniMaxRunFixture = fixture?.minimax;
const grokRunFixture = fixture?.grok;
const antigravityRunFixture = fixture?.antigravity;
const quotaRunFixture = codexRunFixture ?? claudeRunFixture;
const cliRunFixture = quotaRunFixture ?? qwenRunFixture ?? kimiRunFixture ?? vibeRunFixture ?? miniMaxRunFixture ?? grokRunFixture ?? antigravityRunFixture;
const nativeFixtureExecution = antigravityRunFixture ? antigravityFixtureExecution : grokRunFixture ? grokFixtureExecution : miniMaxRunFixture ? miniMaxFixtureExecution : vibeRunFixture ? vibeFixtureExecution : kimiRunFixture ? kimiFixtureExecution : qwenRunFixture ? qwenFixtureExecution :
  claudeRunFixture ? claudeFixtureExecution : codexFixtureExecution;

function readFixture() {
  const index = process.argv.indexOf("--desktop-fixture");
  if (index < 0) return null;
  const descriptor = fixtureSchema.parse(JSON.parse(readFileSync(process.argv[index + 1] ?? "", "utf8")));
  const temporaryRoot = realpathSync(tmpdir());
  function temporaryDirectory(path: string) {
    const canonical = realpathSync(path);
    const child = relative(temporaryRoot, canonical);
    if (!child || child === ".." || child.startsWith(`..${sep}`) ||
        isAbsolute(child) || !statSync(canonical).isDirectory()) throw new Error("Desktop fixtures require temporary folders.");
    return canonical;
  }
  return { ...descriptor, root: temporaryDirectory(descriptor.root), profile: temporaryDirectory(descriptor.profile),
    projectFolders: descriptor.projectFolders?.map(temporaryDirectory), projectParent: descriptor.projectParent ? temporaryDirectory(descriptor.projectParent) : undefined };
}
if (fixture) app.setPath("userData", fixture.profile);

let mainWindow: BrowserWindow | null = null;
let loginWindow: BrowserWindow | null = null;
let accountWindowsReady = false;
let approvalWindow: BrowserWindow | null = null;
let codeApprovalView: { run: string; id: string; owner: BrowserWindow; view: WebContentsView;
  placement: { viewport: string; rectangle: Electron.Rectangle }; availableAt?: number } | undefined;
const codeApprovalPlacements = new Map<string, NonNullable<typeof codeApprovalView>["placement"]>();
let worker: Electron.UtilityProcess | null = null;
/** Every Code runtime process alive now (the open task's and each parallel lane's): each hears the Desktop session's token. */
const codeRuntimes = new Set<Electron.UtilityProcess>();
let runId: string | null = null;
let discardedRunId: string | null = null;
let pendingFollowUp: { requestId: string; resolve: (queued: boolean) => void } | null = null;
let pendingQueue: { requestId: string; resolve: (done: boolean) => void } | null = null;
type InspectionEvent = Extract<WorkerEvent, { type: "change-diff" | "command-detail" | "recovery-detail" }>;
type InspectionRequest = { type: "read-change" | "read-command"; recordId: string } | { type: "check-recovery" };
type InspectionCommand = Extract<WorkerCommand, { type: InspectionRequest["type"] | "check-native-recovery" | "read-native-change" }>;
type MutationEvent = Extract<WorkerEvent, { type: "change-undone" | "history-deleted" | "history-compacted" | "rewind-planned" | "history-rewound" | "history-forked" | "review-turn" | "review-reverted" | "review-finished" | "git-drafted" }>;
type MutationRequest = Extract<WorkerCommand, { type: "undo-change" | "delete-history" | "compact-history" | "plan-rewind" | "rewind-history" | "fork-history" | "review-turn-diff" | "review-revert-hunk" | "review-run" | "git-draft" }>;
let pendingInspection: { id: string; type: InspectionCommand["type"]; settle: (event: InspectionEvent | null) => void } | null = null;
let pendingMutation: { id: string; settle: (event: MutationEvent | null) => void } | null = null;
let confirmingMutation = false;
let foregroundToolRequests = 0;
let confirmingHandoff = false;
let workspaceHandoff: {
  draft: WorkspaceHandoff; accountId: string; session: AbortSignal;
  project: ProjectRoot; keyIdentity: string; endpointBase: string; codeExecution?: CodeExecutionMode;
} | null = null;
let pending: ApprovalRequest | null = null;
let closing = false;
/** The app is quitting (nothing held it back): its windows and their renderers are expected to end. */
let quitting = false;
let suspended = false;
let quitTimer: ReturnType<typeof setTimeout> | undefined;
let canRestartWorker = true;
let choosing = false;
/** A new CLI task is being prepared (CLI, GitHub sign-in, worktree). Other tasks of the project may be opened meanwhile. */
let preparingNewCli: { moved: boolean } | null = null;
let configuringCli = false;
let cliInspection: { provider: CliProvider; kind: "account" | "protocol"; controller: AbortController } | undefined;
const cliPathWatches = new Map<CliProvider, () => void>();
let projectRoot: ProjectRoot | null = null;
let codeGitProject: GitProject | "unavailable" | null = null;
let codeWorktreeDraft: { home: string; id: string } | undefined;
const codeReferences = new Map<string, CodeReference>();
/** The references whose file this app copied into the attachment folder (code-attachments.ts): only these are ever deleted. */
const ownedCopies = new Set<string>();
/** Counts the drafts the references belong to: a copy that finishes after its draft was cleared joins no other draft. */
let referenceDraft = 0;
let historyCursor: string | null = null;
const historyStorage = new Map<string, string>();
const historyWorktreePaths = new Map<string, string>();
let pendingNativeHistory: {
  home: string; mode: "ask" | "plan" | "agent"; previousTurn?: string; checkpointedTurn?: string; checkpointedPlan?: string;
  approval?: NonNullable<Snapshot["codeFallback"]>; apiSource?: CodeCliContinuation;
} | undefined;
const interactiveCodeRuns = new Map<string, { source: ProjectRoot; owner: AbortSignal; taskId: string | null;
  history?: { home: string; mode: "ask" | "agent" }; apiEvidence?: Pick<Task, "transmission" | "apiUsage" | "checks">; apiWorker?: Electron.UtilityProcess }>();
let openCodeRunKey: string | null = null;
/** Saved task ids that belong to a provider CLI run, and the CLI. */
const liveHistory = new Map<string, LiveCliProvider>();
let activeContinuation: Task | undefined;
let pendingCliContinuation: { mode: "ask" | "plan" | "agent"; project: ProjectRoot; approval: NonNullable<Snapshot["codeFallback"]> } | undefined;
let activeCliContinuation: Task | undefined;
let loginAttempt: AbortController | null = null;
let browserSession: StoredDesktopSession | null = null;
let sessionExpiry: ReturnType<typeof setTimeout> | undefined;
let renewal: { controller: AbortController; done: Promise<void> } | null = null;
let signingOut = false;
let invalidatingSession = false;
let chatSession = new AbortController();
let chatWriting = false;
let savingGenerated = false;
let chatTurn: AbortController | null = null;
let attachmentTransfer: { requestId: string; controller: AbortController } | null = null;
const attachmentReceipts = new Map<string, AttachmentUpload>();
let linkedCode: { accountId: string; connection: Connection } | null = null;
/**
 * The short Code token of the session connection (host/code-key.ts requestCodeToken): what the Code runtimes carry.
 * The Desktop session token itself never leaves the main process.
 */
let codeToken: { accountId: string; token: string; expiresAt: number } | null = null;
let codeTokenRequest: Promise<boolean> | null = null;
let linkAttempt: AbortController | null = null;
let catalogRequest: string | null = null;
// Tests give a stand-in CLI a pinned release of its own. Packaged builds drop this branch.
if (DESKTOP_FIXTURE_ALLOWED && process.env.TOMVERSE_DESKTOP_CLI_RELEASE_FIXTURE) {
  applyCliReleaseFixture(z.partialRecord(cliProvider, z.object({ version: z.string().min(1), bytes: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }))
    .parse(JSON.parse(process.env.TOMVERSE_DESKTOP_CLI_RELEASE_FIXTURE)));
}
const state: Snapshot = {
  root: null, project: null, draftNamespace: null, handoff: null, models: [], task: null, history: [], moreHistory: false, busy: false,
  localFixture: fixture !== null, version: app.getVersion(), language: null, update: { stage: "unavailable" },
  codeNotifications: { available: false, enabled: false },
  codeExecutionPreference: "tomverse_api",
  codeFallback: null,
  codeFallbackCliModels: DESKTOP_FIXTURE_ALLOWED && quotaRunFixture ? {
    [nativeFixtureExecution.provider]: { version: quotaRunFixture.version, models: [{ id: quotaRunFixture.model, name: quotaRunFixture.model }] },
  } : {},
  cliPaths: {},
  supportedCliPaths: cliProviders.filter(supportsCliPath),
  cliAuthFixture: !app.isPackaged && DESKTOP_CLI_AUTH_FIXTURE_ALLOWED,
  cliProtocolCheckAvailable: DESKTOP_CLI_PROTOCOL_CHECK_ALLOWED,
  codexFixtureModel: codexRunFixture?.model,
  nativeFixtureEdits: cliRunFixture?.allowFileEdits,
  cliFixtureHistory: cliRunFixture?.allowSavedHistory,
  claudeFixtureModel: claudeRunFixture?.model,
  qwenFixtureModel: qwenRunFixture?.model,
  vibeFixtureModel: vibeRunFixture?.model,
  miniMaxFixtureModel: miniMaxRunFixture?.model,
  grokFixtureModel: grokRunFixture?.model,
  antigravityFixtureModel: antigravityRunFixture?.model,
  kimiFixtureModel: kimiRunFixture?.model,
  account: { stage: DESKTOP_AUTH_ALLOWED ? "idle" : "unavailable" },
  capabilities: null,
  codeKey: { stage: "missing" },
  codeCatalog: "unavailable",
};
const updates = () => configureUpdates(
  () => state.busy || parallel.lanes.busy() || !!pendingMutation || confirmingMutation || recoveryCheckPending() ||
    chatWriting || !!attachmentTransfer || savingGenerated || signingOut || suspended || closing,
  (update) => { state.update = update; broadcast(); },
);
const codeNotificationsPath = () => join(app.getPath("userData"), "code-notifications.txt");
const codeExecutionPreferencePath = () => join(app.getPath("userData"), "code-execution-preference.txt");
const permissionHost = new DesktopPermissions({ modeFile: () => join(app.getPath("userData"), "permission-mode.txt"), root: () => projectRoot?.path ?? null });
const codeFallbackFile = (scope: string) => join(app.getPath("userData"), `code-fallback-${scope}.json`);
const cliPathsFile = () => join(app.getPath("userData"), "provider-cli-paths.json");
const storedCliPaths = z.partialRecord(cliProvider, cliFilePath);
const languagePath = () => join(app.getPath("userData"), "language.txt");
const nativeCopy = () => desktopNativeCopy[state.language ?? "en"];
// The link of the newest right-click in the workspace window, which only "Open in <browser>" can open, once.
const contextLinks = createContextLinks();
const windowBoundsPath = () => join(app.getPath("userData"), "window-bounds.json");
const windowBounds = z.object({
  x: z.int().min(-1_000_000).max(1_000_000), y: z.int().min(-1_000_000).max(1_000_000),
  width: z.int().positive().max(100_000), height: z.int().positive().max(100_000),
});
const accountOrigin = DESKTOP_LOCAL_DEV_PACKAGE ? webOrigin
  : !app.isPackaged && DESKTOP_AUTH_FIXTURE_ORIGIN ? DESKTOP_AUTH_FIXTURE_ORIGIN : undefined;
const sessionVault = () => createSessionVault(join(app.getPath("userData"), "desktop-session.dat"), safeStorage, process.platform);
const zaiKeyVault = () => createZaiKeyVault(join(app.getPath("userData"), "zai-coding-plan-key.dat"), safeStorage, process.platform);
/** The Z.ai key, in the main process only. It reaches a run in memory (the start-provider-cli message), never a file the CLI reads. */
let zaiKey: string | null = null;
/**
 * Loading, saving and removing the key run one at a time, in the order asked: a save still encrypting cannot finish after a
 * later removal and bring the key back, and an earlier save cannot overwrite a later one.
 */
let zaiKeyQueue: Promise<unknown> = Promise.resolve();
function queueZaiKey<T>(action: () => Promise<T>): Promise<T> {
  const next = zaiKeyQueue.then(action, action);
  zaiKeyQueue = next.catch(() => undefined);
  return next;
}
/** Claude Code's settings folder for the Z.ai route, apart from the person's own `~/.claude`. */
const zaiClaudeConfigDir = () => join(app.getPath("userData"), "provider-cli", "zai-claude");

const loadZaiKey = () => queueZaiKey(async () => {
  const saved = await zaiKeyVault().read();
  if (!saved || zaiKey) return;
  zaiKey = saved.key;
  state.zaiKey = "device";
  broadcast();
});

const saveZaiKey = (input: unknown) => {
  const key = zaiCodingPlanKey.parse(input);
  return queueZaiKey(() => storeZaiKey(key));
};

async function storeZaiKey(key: string) {
  const vault = zaiKeyVault();
  const mode = await vault.save({ key });
  // A key kept for this session only replaces a saved one: the old file goes, or a restart would load the key the person replaced.
  if (mode === "session") await vault.clear();
  zaiKey = key;
  state.zaiKey = mode;
  broadcast();
  return mode;
}

const removeZaiKey = () => queueZaiKey(async () => {
  zaiKey = null;
  delete state.zaiKey;
  await zaiKeyVault().clear();
  broadcast();
});

const codeKeyVault = (accountId: string) => createCodeKeyVault(join(app.getPath("userData"),
  "code-key-" + createHash("sha256").update(accountId).digest("hex") + ".dat"), safeStorage, process.platform, accountId);

function codeConnection() {
  if (linkedCode && linkedCode.accountId === browserSession?.accountId) return linkedCode.connection;
  return fixture;
}

function codeFallbackScope() {
  const connection = codeConnection();
  if (!connection || signingOut || invalidatingSession) return null;
  const owner = linkedCode?.connection === connection ? linkedCode.accountId : "fixture";
  return createHash("sha256").update(JSON.stringify([owner, connection.endpoint, connection.key])).digest("hex");
}

function refreshCodeFallbackSettings() {
  const scope = codeFallbackScope();
  if (!scope) {
    state.codeFallback = null;
    return;
  }
  if (state.codeFallback?.scope === scope) return;
  let settings = defaultCodeFallbackSettings;
  try {
    settings = codeFallbackSettings.parse(JSON.parse(readFileSync(codeFallbackFile(scope), "utf8")));
  } catch { /* New or invalid settings start with automatic fallback off. */ }
  state.codeFallback = { scope, settings };
}

function writeCodeFallbackSettings(scope: string, settings: CodeFallbackSettings) {
  writeFileAtomic(codeFallbackFile(scope), JSON.stringify(codeFallbackSettings.parse(settings)));
  state.codeFallback = { scope, settings };
}

function saveCodeFallback(change: CodeFallbackUpdate) {
  refreshCodeFallbackSettings();
  const current = state.codeFallback;
  if (!current || current.scope !== change.scope || closing || suspended) throw new Error("The Code settings account changed.");
  const next = updateCodeFallbackSettings(current.settings, change, state.codeExecutionPreference, state.models, state.codeFallbackCliModels);
  if (next !== current.settings) {
    writeCodeFallbackSettings(current.scope, next);
    if (activeContinuation || activeCliContinuation) stop();
  }
  broadcast();
}

function workspaceNamespace() {
  const connection = codeConnection();
  if (!state.root || !connection) return null;
  const scope = [browserSession?.accountId ?? "fixture", state.root, connection.endpoint];
  if (connection === fixture) scope.push(connection.key);
  return createHash("sha256").update(JSON.stringify(scope)).digest("hex");
}

function currentHistoryScope(project = projectRoot) {
  const connection = codeConnection();
  if (!project || !connection) return null;
  const owner = linkedCode?.connection === connection ? linkedCode.accountId : null;
  return codeHistoryScope(app.getPath("userData"), owner, project, connection);
}

function isCurrentHistoryScope(scope: HistoryScope) {
  return currentHistoryScope()?.home === (scope.ownerHome ?? scope.home);
}

function managedWorktreeHome(scope: HistoryScope) {
  const base = DESKTOP_FIXTURE_ALLOWED && fixture ? dirname(app.getPath("userData")) : app.getPath("appData");
  let root = join(base, "Tomverse Worktrees");
  try { root = worktreeRoot(realpathSync.native(base)); }
  catch { /* Git creation validates the resulting directory if the base is still missing. */ }
  return join(root, basename(scope.home).slice(0, 24));
}

function managedScope(scope: HistoryScope, project: ProjectRoot): HistoryScope {
  return { ...scope, root: project.path };
}

function refreshWorktreeDraft() {
  const scope = currentHistoryScope();
  if (!scope || !codeGitProject || codeGitProject === "unavailable") {
    codeWorktreeDraft = undefined;
    state.codeGitWorkspace = codeGitProject === "unavailable" ? { kind: "unavailable" } : undefined;
    return;
  }
  const home = managedWorktreeHome(scope);
  if (codeWorktreeDraft?.home !== home) codeWorktreeDraft = { home, id: randomUUID() };
  const { id } = codeWorktreeDraft;
  state.codeGitWorkspace = { kind: "git", id, path: worktreePath(home, id, codeGitProject.subdirectory),
    branch: worktreeBranch(id), bases: codeGitProject.bases };
}

function projectPermissionPath() {
  const scope = currentHistoryScope();
  return DESKTOP_FIXTURE_ALLOWED && fixture && codeConnection() === fixture && scope
    ? join(scope.home, "permission-profile.txt") : undefined;
}

function readProjectPermissionProfile() {
  const path = projectPermissionPath();
  if (!path) return undefined;
  try { return codePermissionProfile.parse(readFileSync(path, "utf8")); }
  catch { return "manual" as const; }
}

function currentNativeHistoryHome(scope = currentHistoryScope()) {
  return DESKTOP_FIXTURE_ALLOWED && cliRunFixture?.allowSavedHistory && scope
    ? nativeHistoryHome(scope.home, cliRunFixture, nativeFixtureExecution.provider) : null;
}

const codeProjectLocks = () => join(app.getPath("appData"), "Tomverse Desktop Workspace Locks");

/**
 * Where tasks run by the person's own provider CLI are saved: one folder for each account (or this device) and CLI, apart from
 * the Tomverse API history, so it needs no Tomverse connection. The records use the same checkpoint format as the other CLI tasks.
 */
function liveHistoryHome(provider: LiveCliProvider) {
  const owner = createHash("sha256").update(browserSession?.accountId ?? "this-device").digest("hex").slice(0, 32);
  return join(app.getPath("userData"), "provider-cli-tasks", owner, provider);
}

function liveCliWorktreeHome(source: ProjectRoot) {
  const base = DESKTOP_FIXTURE_ALLOWED && fixture ? dirname(app.getPath("userData")) : app.getPath("appData");
  const scope = createHash("sha256").update(JSON.stringify([browserSession?.accountId, source.path, source.identity])).digest("hex");
  return join(worktreeRoot(realpathSync.native(base)), "cli-" + scope.slice(0, 24));
}

/** A new worktree a CLI task asked for, by its run, waiting for that run's turn to end: then its own task starts there with the brief. */
const worktreeContinuations = new Map<string, { source: ProjectRoot; worktree: ManagedWorktree; prompt: string }>();

/**
 * A CLI task whose folder holds other work goes on in a new worktree instead of asking the person to clean the folder up. Git built the
 * start commit (the fetched base with the task's commits replayed, git-actions worktreeHead); the worktree is made here, under the
 * project's CLI worktrees, and nothing in the folder changes.
 */
async function openTaskWorktree(lane: { key: string; isolated: boolean; project: ProjectRoot; active?: () => boolean }, value: unknown,
    reply: Extract<AgentGitResult, { status: "worktree" }>): Promise<AgentGitResult> {
  const action = agentGitAction.safeParse(value);
  if (!action.success || action.data.kind !== "worktree" || lane.isolated) return { status: "error", code: "managed-worktree" };
  const running = () => lane.active?.() ?? true;
  try {
    assertProjectRoot(lane.project);
    const git = await readGitProject(lane.project);
    if (!git || git === "unavailable") return { status: "error", code: "no-git" };
    if (!running()) return { status: "denied" };
    const home = liveCliWorktreeHome(lane.project);
    const worktree = await createManagedWorktree(lane.project, git, home, randomUUID(),
      // An existing pull request kept with its base merged in: its changes are read against that base, as the pull request shows them.
      reply.merged ? { ref: "refs/heads/" + reply.merged.branch, commit: reply.merged.head } : { ref: "refs/heads/" + reply.base, commit: reply.baseHead },
      { start: reply.sha, ...(reply.merged && reply.conflicts ? { merging: reply.merged.head } : {}) });
    // Stopped while the worktree was made: no task is to start there, so the unchanged worktree goes again.
    if (!running()) {
      await discardUnstartedWorktree(git, home, worktree, reply.sha).catch(() => {});
      return { status: "denied" };
    }
    let prompt = action.data.prompt;
    if (reply.merged && reply.conflicts) {
      // The base did not merge cleanly: the merge is left in progress there, and the new task resolves it before anything else.
      let conflicts: string[];
      try { conflicts = await startWorktreeMerge(git, worktree, reply.merged.head); }
      catch {
        await discardUnstartedWorktree(git, home, worktree, reply.sha).catch(() => {});
        return { status: "error", code: "unavailable" };
      }
      // Stopped while the merge ran: it is taken back, and the worktree, unchanged again, goes.
      if (!running()) {
        await abortWorktreeMerge(git, worktree).catch(() => {});
        await discardUnstartedWorktree(git, home, worktree, reply.sha).catch(() => {});
        return { status: "denied" };
      }
      prompt += "\n\n(Desktop) Merging " + reply.merged.branch + " into this pull request's branch is in progress with conflicts in: " +
        conflicts.join(", ") + ". Resolve every conflict first, keeping both sides' intent, then run the checks and commit with a tomverse-git " +
        "commit that lists the resolved files and your own changes: that commit completes the merge. Then update the pull request with a tomverse-git " +
        JSON.stringify({ kind: "publish", ...(action.data.remote ? { remote: action.data.remote } : {}), remoteBranch: reply.base, update: true }) + " (no pullRequest).";
      reply = { ...reply, conflicts };
    }
    worktreeContinuations.set(lane.key, { source: lane.project, worktree, prompt });
    return { ...reply, path: worktree.info.path };
  } catch {
    return { status: "error", code: "unavailable" };
  }
}

/** The earlier task says its worktree task did not start, in the open view and in its saved history. */
function noteWorktreeNotStarted(task: Task, history?: { home: string; mode: Parameters<typeof saveNativeHistory>[2] }) {
  task.entries.push(desktopCodeNotice("worktreeTaskNotStarted"));
  if (history && task.id) { try { saveNativeHistory(history.home, task, history.mode); } catch { /* the open view still says it */ } }
  // The same task in view: the object itself, or a saved task by its id (an unsaved one has none to compare).
  if (state.task === task || (task.id && state.task?.id === task.id)) { state.task = { ...state.task!, entries: [...task.entries] }; broadcast(); }
}

/**
 * The moved task starts in its worktree on the CLI and model the earlier task used. It starts only from the open task's turn, right
 * after that turn is saved, so it never takes the view from another task; if it cannot start, the earlier task says so.
 */
async function startWorktreeContinuation(moved: { source: ProjectRoot; worktree: ManagedWorktree; prompt: string }, from: Task,
    history?: { home: string; mode: Parameters<typeof saveNativeHistory>[2] }) {
  try {
    // The open project itself (a run's copy of it is not), and only while it is still the one the worktree was made from and the
    // earlier task is still the one in view: a task the person opened meanwhile is never replaced.
    const source = projectRoot;
    if (!from.liveCliSelection || !source || !same(source.path, moved.source.path) || source.identity !== moved.source.identity ||
        (state.task !== from && (!from.id || state.task?.id !== from.id)) || state.busy) {
      throw new ProviderCliStartError("cliStartUnavailable");
    }
    await startProviderCliTask(source, { prompt: moved.prompt, model: from.liveCliSelection, mode: from.readOnly ? "ask" : "agent", saveHistory: true },
      "provider_cli", [], new Set(), undefined, undefined, moved.worktree);
  } catch {
    noteWorktreeNotStarted(from, history);
  }
}

function liveCliWorktree(path: string, source = projectRoot) {
  if (!source) return null;
  try { return readManagedWorktree(liveCliWorktreeHome(source), path); }
  catch { return null; }
}

function codeHistoryDisplayFile(project = projectRoot) {
  if (!project) return null;
  const scope = [codeProjectOwner(), project.path, fixture?.endpoint, fixture?.key];
  const digest = createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  return join(app.getPath("userData"), "code-history-display", digest + ".json");
}

function collectCodeHistory(project: ProjectRoot | null, storageById = new Map<string, string>(),
    worktreeById = new Map<string, string>(), providerById = new Map<string, LiveCliProvider>()) {
  const scope = currentHistoryScope(project);
  const key = codeConnection()?.key;
  const rows: Snapshot["history"] = [];
  if (scope) for (const storage of [scope.home, scope.legacyHome]) {
    for (const { id, root, firstTask, status, readable } of listSessions(storage, (saved) => {
      if (matchesHistory(saved, scope, storage)) return true;
      if (storage !== scope.home || !saved.workspace?.root || !sessionId.safeParse(saved.id).success) return false;
      const worktree = readManagedWorktree(managedWorktreeHome(scope), saved.workspace.root);
      return !!worktree && matchesHistory(saved, managedScope(scope, worktree.project), storage);
    })) {
      if (!sessionId.safeParse(id).success || storageById.has(id) || (!readable && storage !== scope.home)) continue;
      storageById.set(id, storage);
      if (readable && root !== scope.root) worktreeById.set(id, root);
      const cli = DESKTOP_FIXTURE_ALLOWED && readable && status === "error" && storage === scope.home && codexRunFixture?.allowSavedHistory
        ? readNativeCheckpoint(apiCliDirectory(storage, id), id, scope.root, "openai") : null;
      const linked = readable && storage === scope.home && existsSync(recoveryCliHome(storage, id))
        ? readNativeHistory(recoveryCliHome(storage, id), id, root, { liveHome: null }) : null;
      const segment = linked && liveApiSegment(recoveryCliHome(storage, id), id, scope, root);
      rows.push(readable && segment !== "unreadable" ? { id, title: cleanText(firstTask, key),
        status: segment?.status ?? linked?.status ?? (cli?.apiSource && (cli.nativeSession || cli.status === "unknown") ? cli.status : status) }
        : { id, title: desktopNativeCopy.en.unreadableTask, status, unreadable: true });
    }
  }
  const nativeHome = DESKTOP_FIXTURE_ALLOWED ? currentNativeHistoryHome(scope) : null;
  if (nativeHome && scope) for (const { id, title, status } of listNativeHistory(nativeHome, scope.root, nativeFixtureExecution.provider)) {
    if (storageById.has(id)) continue;
    storageById.set(id, nativeHome);
    rows.push({ id, status, title: cleanText(title, key) });
  }
  const active = new Set([...interactiveCodeRuns.values()].map(({ taskId }) => taskId));
  if (state.capabilities?.providerCliExec && project) for (const provider of liveCliProviders) {
    const home = liveHistoryHome(provider);
    for (const { root, ...saved } of listNativeHistory(home, (path) => same(path, project.path) || !!liveCliWorktree(path, project), { liveHome: provider })) {
      if (storageById.has(saved.id) || active.has(saved.id)) continue;
      storageById.set(saved.id, home);
      providerById.set(saved.id, provider);
      if (!same(project.path, root)) worktreeById.set(saved.id, root);
      const segment = liveApiSegment(home, saved.id, scope, root, provider);
      rows.push(segment === "unreadable" ? { id: saved.id, status: "unknown", title: desktopNativeCopy.en.unreadableTask, unreadable: true }
        : { ...saved, status: segment?.status ?? saved.status, title: cleanText(saved.title, key) });
    }
  }
  const display = readCodeHistoryDisplay(codeHistoryDisplayFile(project));
  return rows.map((row) => {
    const item = row.unreadable ? undefined : display[row.id];
    const pullRequest = item?.pulls?.[0];
    return item ? { ...row, title: item.title ?? row.title, pinnedAt: item.pinnedAt, ...(pullRequest ? { pullRequest } : {}) } : row;
  })
    .sort((a, b) => a.id === b.id ? 0 : a.id < b.id ? 1 : -1);
}

/** The sidebar row carries the last known state of the newest pull request saved for the task (the Git dialog keeps the evidence). */
function withSavedPull(row: TaskSummary): TaskSummary {
  const storage = row.unreadable ? undefined : historyStorage.get(row.id);
  if (!storage) return row;
  try {
    const pull = readSavedPulls(join(storage, "sessions", sessionId.parse(row.id), "github-links.json"))[0]?.state;
    return pull ? { ...row, pull } : row;
  } catch { return row; }
}

function refreshHistory(more = false) {
  if (more && historyCursor === null) return;
  historyStorage.clear();
  historyWorktreePaths.clear();
  liveHistory.clear();
  const sorted = collectCodeHistory(projectRoot, historyStorage, historyWorktreePaths, liveHistory).map(withSavedPull);
  const page = nextTaskPage(sorted, more ? historyCursor : null);
  state.history = appendTaskPage(sorted.filter((row) => row.pinnedAt), more ? appendTaskPage(state.history, page.items) : page.items);
  historyCursor = page.cursor;
  state.moreHistory = page.cursor !== null;
  state.codeHistoryRevision = (state.codeHistoryRevision ?? 0) + 1;
}

async function changeCodeHistory(input: z.infer<typeof codeHistoryAction>) {
  const file = codeHistoryDisplayFile();
  const row = state.history.find(({ id }) => id === input.id);
  if (!file || !row || row.unreadable || state.busy || pendingMutation || confirmingMutation || choosing || signingOut || closing) return false;
  if (input.action === "download") {
    const saved = readTaskHistory(row.id);
    if (!saved || saved.unreadable) return false;
    const messages = saved.entries.flatMap((entry) => entry.role === "user" || entry.role === "assistant" ? [entry.text] : []);
    return saveGeneratedFile(async () => ({
      bytes: Buffer.from([row.title, ...messages].join("\n\n")),
      suggestedName: sanitizeFileName(row.title) + ".txt", extension: "txt",
    }), nativeCopy().saveGenerated, "TXT");
  }
  const display = readCodeHistoryDisplay(file);
  const previous = display[row.id];
  const title = input.action === "rename" ? cleanText(input.title, codeConnection()?.key) : previous?.title;
  const pinnedAt = input.action === "pin" ? (input.pinned ? Date.now() : undefined) : previous?.pinnedAt;
  if (title || pinnedAt || previous?.titleRequested || previous?.pulls?.length) display[row.id] = { ...previous, title, pinnedAt };
  else delete display[row.id];
  writeCodeHistoryDisplay(file, display);
  state.history = state.history.map((entry) => entry.id === row.id ? { ...entry, title: title ?? row.title, pinnedAt } : entry);
  broadcast();
  return true;
}

async function shareCodeHistory(id: string): Promise<import("../contract").CodeHistoryShareResult> {
  const file = codeHistoryDisplayFile();
  const row = state.history.find((entry) => entry.id === id);
  const owner = mainWindow;
  const project = projectRoot;
  const session = chatSession.signal;
  if (!file || !row || row.unreadable || !owner || owner.isDestroyed() || !project || project.remote ||
      !state.capabilities?.codeTaskShare || state.busy || pendingMutation || confirmingMutation || choosing || signingOut || closing) {
    return "unavailable";
  }
  const account = browserSession?.accountId;
  if (!account || codeProjectOwner() !== account) return "unavailable";
  const stillCurrent = () => !session.aborted && !signingOut && !closing && !state.busy && !pendingMutation &&
    !owner.isDestroyed() && mainWindow === owner && projectRoot === project && browserSession?.accountId === account &&
    codeProjectOwner() === account &&
    state.history.some((entry) => entry.id === id) && codeHistoryDisplayFile() === file;
  const taskKey = createHash("sha256").update(JSON.stringify([file, id])).digest("hex");
  const copy = desktopCodeShareCopy[state.language ?? "en"];
  const cancel = nativeCopy().cancel;
  confirmingMutation = true;
  try {
    const existing = await withChatAccount((api) => api.codeTaskShare({ action: "status", taskKey }));
    if (!stillCurrent()) return "unavailable";
    if (existing.url) {
      const { response } = await dialog.showMessageBox(owner, { type: "info", title: copy.title,
        message: copy.publicLink, detail: row.title, buttons: [cancel, copy.copy, copy.stop], defaultId: 0, cancelId: 0, noLink: true });
      if (!response) return "cancelled";
      if (!stillCurrent()) return "unavailable";
      if (response === 2) {
        await withChatAccount((api) => api.codeTaskShare({ action: "revoke", taskKey }));
        if (!stillCurrent()) return "unavailable";
        return "revoked";
      }
      clipboard.writeText(existing.url);
      return "copied";
    }
    const task = readTaskHistory(id);
    if (!task || task.unreadable) return "unavailable";
    const record = historyRecord(id);
    const captureRoot = record?.project ?? project;
    if (!same(task.root, captureRoot.path)) return "unavailable";
    assertProjectRoot(captureRoot);
    const workspace = new Workspace(captureRoot.path, [app.getPath("userData"), codeProjectLocks()]);
    const clean = (value: string) => cleanText(cleanText(value, codeConnection()?.key), zaiKey ?? undefined);
    const snapshot = await snapshotCodeTask(task, row.title, {
      clean,
      image: async (path) => stillCurrent() ? readCodeAttachmentPreview(workspace, path).catch(() => null) : null,
      diff: async (recordId) => {
        if (!record || !stillCurrent() || task.changes.find(({ id }) => id === recordId)?.current !== "applied") return null;
        const change = await requestInspection({ type: "read-change", requestId: randomUUID(), recordId, ...record },
          (event) => event.type === "change-diff" ? event.inspection : null);
        return change?.text ?? null;
      },
    });
    if (!stillCurrent()) return "unavailable";
    if (!snapshot) return "too_large";
    const extras = snapshot.diffs.length > 0 || snapshot.messages.some((message) => message.images?.length);
    const { response, checkboxChecked } = await dialog.showMessageBox(owner, { type: "warning", title: copy.title,
      message: copy.publicLink, detail: `${row.title}\n\n${copy.description}`,
      ...(extras && { checkboxLabel: copy.include, checkboxChecked: false }),
      buttons: [cancel, copy.publish], defaultId: 0, cancelId: 0, noLink: true });
    if (response !== 1) return "cancelled";
    if (!stillCurrent()) return "unavailable";
    if (!checkboxChecked) {
      for (const message of snapshot.messages) delete message.images;
      snapshot.diffs = [];
    }
    const result = await withChatAccount((api) => api.codeTaskShare({ action: "publish", taskKey, snapshot }));
    if (!stillCurrent() || !result.url) return "failed";
    clipboard.writeText(result.url);
    return "copied";
  } catch {
    return "failed";
  } finally {
    confirmingMutation = false;
  }
}

async function manageCodeShares(input: z.infer<typeof codeTaskShareManagement>) {
  if (!state.capabilities?.codeTaskShareManagement) return null;
  if (input.action === "revokeLink") {
    const owner = mainWindow;
    const session = chatSession.signal;
    const copy = desktopCodeShareCopy[state.language ?? "en"];
    if (!owner || owner.isDestroyed() || confirmingMutation) return null;
    confirmingMutation = true;
    try {
      const { response } = await dialog.showMessageBox(owner, { type: "warning", title: copy.stop,
        message: copy.stopPrompt, buttons: [nativeCopy().cancel, copy.stop], defaultId: 0, cancelId: 0, noLink: true });
      if (response !== 1 || session.aborted || owner.isDestroyed() || owner !== mainWindow) return null;
      await withChatAccount((api) => api.codeTaskShare(input));
    } finally {
      confirmingMutation = false;
    }
  }
  return (await withChatAccount((api) => api.codeTaskShare({ action: "list" }))).shares ?? [];
}

function codeTitleConsentPath(accountId: string) {
  const key = createHash("sha256").update(accountId).digest("hex");
  return join(app.getPath("userData"), "code-title-consent", key);
}

function setCodeTaskTitles(enabled: boolean) {
  if (!browserSession || !state.capabilities?.codeTaskTitle || signingOut || closing) return;
  const file = codeTitleConsentPath(browserSession.accountId);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, String(enabled));
  state.codeTaskTitles = enabled;
  broadcast();
}

// A completed saved task (an API run or a CLI run alike) gets one title request: the title model of Chat's titles.
// Until it answers, and if it fails, the task keeps its title from the first question. The journal and its messages remain untouched.
async function generateSavedCodeTitle(task: Task | null, source = projectRoot) {
  const id = task?.id;
  const file = codeHistoryDisplayFile(source);
  if (!id || !file || !browserSession || !state.capabilities?.codeTaskTitle || !state.codeTaskTitles ||
      codeProjectOwner() !== browserSession.accountId || task.status !== "completed" ||
      task.savedLocally === false || !source || !(source === projectRoot ? historyStorage.has(id) :
        collectCodeHistory(source).some((row) => row.id === id && !row.unreadable)) || signingOut || closing) return;
  const first = task.entries.find((entry) => entry.role === "user");
  if (first?.role !== "user") return;
  const input = first.text.split("\n\n" + CODE_GITHUB_PROMPT_CONTEXT, 1)[0]?.split("\n\n" + AMUX_DELEGATION_CONTEXT, 1)[0] ?? "";
  const prompt = cleanText(cleanText(input, codeConnection()?.key), zaiKey ?? undefined).trim().slice(0, CODE_TASK_TITLE_INPUT_LIMIT);
  if (!prompt) return;
  const session = chatSession.signal;
  try {
    const display = readCodeHistoryDisplay(file);
    if (display[id]?.title || display[id]?.titleRequested) return;
    display[id] = { ...display[id], titleRequested: true };
    writeCodeHistoryDisplay(file, display);
    const { title } = await withChatAccount((api) => api.codeTaskTitle(prompt));
    if (!title || session.aborted || signingOut || closing) return;
    const current = readCodeHistoryDisplay(file);
    if (!current[id]?.titleRequested || current[id].title) return; // Removed or renamed while the request was running.
    current[id] = { ...current[id], title };
    writeCodeHistoryDisplay(file, current);
    if (codeHistoryDisplayFile() === file) {
      state.history = state.history.map((row) => row.id === id && !row.unreadable ? { ...row, title } : row);
      broadcast();
    }
  } catch { /* Keep the task's original title if generation or local storage is unavailable. */ }
}

function leaveOpenCodeRun() {
  if (!openCodeRunKey) return;
  openCodeRunKey = null;
  state.busy = false;
}

/** Window tools reply only to the foreground process. Keep it attached until the reply has been delivered. */
async function finishForegroundTool(request: Promise<void>) {
  foregroundToolRequests++;
  broadcast();
  try { await request; }
  finally { foregroundToolRequests--; broadcast(); }
}

function canBackgroundApiRun() {
  return !!(worker && runId && !discardedRunId && state.busy && state.task?.execution?.executionMode === "tomverse_api" &&
    state.task.id && state.task.savedLocally && state.task.status === "running" && projectRoot && !projectRoot.remote &&
    !pending && !foregroundWaiting && !approvalWindow && !pendingMutation && !pendingInspection && !confirmingMutation && !foregroundToolRequests &&
    !pendingFollowUp && !pendingQueue && !activeContinuation && !activeCliContinuation && !pendingCliContinuation &&
    !codePluginScope && !signingOut && !closing && !suspended && !chatSession.signal.aborted);
}

/** Leave the existing process running in its folder. The next foreground task gets its own worker. */
function leaveCodeConversation() {
  if (openCodeRunKey) {
    if (pendingQueue || pendingFollowUp) return false;
    leaveOpenCodeRun();
    return true;
  }
  if (!state.busy) return true;
  const task = state.task;
  const child = worker;
  const key = runId;
  const source = projectRoot;
  const scope = currentHistoryScope();
  if (!canBackgroundApiRun() || !task || !child || !key || !source || !scope) return false;
  const worktree = task.worktree && readManagedWorktree(managedWorktreeHome(scope), task.root);
  if (task.root !== source.path && (!worktree || worktree.info.unavailable)) return false;
  const project = worktree?.project ?? source;
  parallel.lanes.adopt(key, task, { type: "start", project, sourceProject: source, scope: managedScope(scope, project) },
    adapt(child), chatSession.signal);
  interactiveCodeRuns.set(key, { source, owner: chatSession.signal, taskId: task.id, apiWorker: child });
  if (codeBrowser) codeBrowser.grant = undefined;
  browserAgent.abortAll();
  computer.host.abortAll();
  child.off("message", onWorkerMessage);
  child.on("message", (event: WorkerEvent) => {
    if (!("runId" in event) || event.runId !== key) return;
    // A background worker cannot read or operate the foreground window or its terminal.
    if (event.type === "browser-agent" || event.type === "computer-agent") {
      child.postMessage({ type: event.type === "browser-agent" ? "browser-agent-result" : "computer-agent-result",
        runId: key, requestId: event.requestId, reply: { status: "error", message: "This tool requires the foreground task." } } satisfies WorkerCommand);
    } else if (event.type === "browser-snapshot") child.postMessage({ type: "browser-snapshot-result", runId: key, requestId: event.requestId, text: null } satisfies WorkerCommand);
    else if (event.type === "terminal-read") child.postMessage({ type: "terminal-read-result", runId: key, requestId: event.requestId, reply: null } satisfies WorkerCommand);
    else if (event.type === "follow-up-queued" || event.type === "queue-result") onWorkerMessage(event);
  });
  worker = null;
  runId = null;
  state.busy = false;
  state.task = null;
  bootWorker(true);
  return true;
}

function codeRunInProject(key: string) {
  const run = interactiveCodeRuns.get(key);
  return !!(run && !run.owner.aborted && projectRoot?.identity === run.source.identity && same(projectRoot.path, run.source.path));
}

function refreshParallel() {
  if (openCodeRunKey) {
    const task = parallel.lanes.task(openCodeRunKey);
    if (task && codeRunInProject(openCodeRunKey)) {
      const evidence = interactiveCodeRuns.get(openCodeRunKey)?.apiEvidence;
      state.task = evidence ? { ...task, ...evidence } : task;
      state.busy = true;
    } else leaveOpenCodeRun();
  }
  state.parallel = parallel.parallelView();
  state.canBackgroundCodeTask = canBackgroundApiRun();
  state.codeTaskPreparing = !!preparingNewCli || undefined;
  state.activeCodeRun = openCodeRunKey ?? undefined;
  state.activeCodeRuns = state.parallel.rows.filter((row) => codeRunInProject(row.key));
  const projectRuns: NonNullable<Snapshot["codeProjectRuns"]> = {};
  for (const row of state.parallel.rows) {
    const run = interactiveCodeRuns.get(row.key);
    if (!run || run.owner.aborted) continue;
    const project = state.codeProjects?.items.find(({ folder }) => same(folder, run.source.path));
    if (project) (projectRuns[project.id] ??= []).push(row);
  }
  state.codeProjectRuns = projectRuns;
  state.schedules = parallel.scheduleView();
}

const reviewAuthorizations = new Set<string>();
const reviewOwner = () => state.account.stage === "connected" ? state.account.draftNamespace
  : codeConnection() ? createHash("sha256").update(codeConnection()!.key).digest("hex") : "local";
/** The last saved review read for the selected task, so a broadcast does not read the display data again. */
let savedReviewRead: { key: string; view: IndependentReviewView | undefined } | null = null;
const independentReviews = createIndependentReviews({
  owner: reviewOwner,
  changed: broadcast,
  save(place, owner, taskId, root, view) {
    const clean = (text: string) => cleanText(cleanText(text, codeConnection()?.key), zaiKey ?? undefined);
    const saved = saveIndependentReview(view, clean);
    if (saved) saveTaskReview(place, taskId, { owner: taskReviewOwner(owner), root, view: saved });
    savedReviewRead = null;
  },
  async run(input, signal, reviewer) {
    if (signingOut || closing) return { reason: "interrupted" };
    const connection = codeConnection();
    const keys = [connection?.key, browserSession?.accessToken, browserSession?.refreshToken, codeToken?.token, zaiKey];
    if (keys.some((key) => key && input.diff.includes(key))) return { reason: "secret" };
    if (input.route === "cli") return reviewThroughCli(input, {
      providers: state.providerCliExec ?? [], signal, reviewer,
      async resolve(provider) {
        const kind = liveCliFile[provider];
        const saved = state.cliPaths[kind];
        if (!saved || !liveCliRunnable(provider, saved)) return null;
        const found = await providerCli.resolveSaved(kind, saved);
        if (!found || signal.aborted || state.cliPaths[kind] !== saved || !state.providerCliExec?.includes(provider)) return null;
        const zai = provider === "zai" && zaiKey ? { key: zaiKey, configDir: zaiClaudeConfigDir() } : undefined;
        if (provider === "zai" && !zai) return null;
        return { file: found.file, args: providerCliExecFixture?.argsPrefix ?? found.args, zai };
      },
    });
    if (!connection) return { reason: "no-api" };
    const usesSession = "session" in connection && connection.session === true;
    if (browserSession && usesSession && codeTokenDue()) await refreshCodeToken(browserSession);
    if (signal.aborted || codeConnection() !== connection || signingOut || closing) return { reason: "interrupted" };
    const credential = usesSession ? { identity: connection.key, bearer: () =>
      codeToken?.accountId === browserSession?.accountId ? codeToken?.token ?? null : null,
      headers: { origin: DESKTOP_APP_ORIGIN } } : connection.key;
    const endpoint = resolveEndpoint({ endpoint: connection.endpoint, allowInsecureLocalhost: connection === fixture }, {});
    return reviewThroughApi(input, { signal, reviewer, key: connection.key,
      gateway: (abort) => new Gateway(endpoint, credential, (url, init) => fetch(url, { ...init, signal: AbortSignal.any([abort, ...(init?.signal ? [init.signal] : [])]) }), `TomverseDesktop/${app.getVersion()}`),
    });
  },
});

function finishIndependentReview(task: Task | null, input?: IndependentReviewCandidate, owner = chatSession.signal, source = projectRoot) {
  if (!task?.id || task.status !== "completed" || owner !== chatSession.signal || owner.aborted || closing || signingOut) return;
  // A saved task keeps the final view beside its display data; one not saved locally keeps it for this session only.
  const place = task.savedLocally === false ? undefined : codeHistoryDisplayFile(source) ?? undefined;
  if (input) return independentReviews.finish(task.id, task.root, input, owner, place);
  // A run that ended without a review: an earlier run's review no longer describes the task's changes, so it is not shown as this one's.
  independentReviews.forget(task.id);
  if (place) try { deleteTaskReview(place, task.id); } catch { /* Read back only for the same account and folder anyway. */ }
  savedReviewRead = null;
}

/** The final review an earlier session saved for the task, read-only, for the same account and folder only. */
function savedIndependentReview(task: Task & { id: string }) {
  const file = task.savedLocally === false ? null : codeHistoryDisplayFile();
  if (!file) return undefined;
  const owner = reviewOwner();
  const key = JSON.stringify([file, task.id, task.root, taskReviewOwner(owner)]);
  if (savedReviewRead?.key !== key) savedReviewRead = { key, view: restoreIndependentReview(readTaskReview(file, task.id, owner, task.root)) };
  return savedReviewRead.view;
}

function broadcast() {
  state.codeProjects = codeProjectHost.view();
  refreshParallel();
  if (state.task) state.task.independentReview = state.task.id && state.task.status === "completed"
    ? independentReviews.view(state.task.id, state.task.root) ?? savedIndependentReview({ ...state.task, id: state.task.id }) : undefined;
  refreshWorktreeDraft();
  if (codePluginScope && !currentCodePlugin(codePluginScope)) revokeCodePlugin();
  const scope = currentBrowserScope();
  if (codeBrowser && codeBrowser.scope !== scope) closeCodeBrowser();
  // The agent's own tab belongs to the task it was opened for; the person's tabs stay when the task or the project changes.
  const staleAgentTab = browserAgent.dropStale();
  if (staleAgentTab) closeCodeBrowserTab(staleAgentTab, true);
  const tools = browserTools();
  state.codeBrowserAvailable = scope !== null;
  state.codeBrowserInspection = scope !== null && currentCodeBrowserScope() !== null && tools.inspection;
  state.codeBrowserAgent = tools.agent;
  state.codeBrowserWeb = tools.web;
  state.codeBrowserChrome = desktopChrome.view();
  desktopChrome.publish(() => chromeFeed({ task: state.task, busy: state.busy, approval: Boolean(state.taskApproval), agent: browserAgent.chromeControl(),
    canAsk: Boolean(projectRoot) && !signingOut && !closing }));
  state.codeTerminal = { available: terminalProjectOpen(), enabled: codeTerminalEnabled };
  state.remote = remoteHost.snapshot();
  state.remoteEnabled = remoteHost.enabled();
  state.taskApproval = signingOut || closing ? undefined
    : openCodeRunKey ? parallel.lanes.inlineApproval(openCodeRunKey)
    : inlineApprovalRun && inlineApprovalRun === runId ? pending ?? undefined : undefined;
  if (codeApprovalView && state.taskApproval?.id !== codeApprovalView.id) closeCodeApprovalView();
  for (const id of codeApprovalPlacements.keys()) if (!parallel.lanes.hasApproval(id)) codeApprovalPlacements.delete(id);
  state.delegations = remoteDelegations.list(delegationOwner());
  // A task that was deleted or left behind (another project or account, or a session-only task) takes its terminals with it.
  void terminalHost.retainTasks(new Set([...historyStorage.keys(), ...(state.task?.id ? [state.task.id] : [])]));
  state.dictationAvailable = dictationAllowed();
  state.chatLocationAvailable = chatLocationAllowed();
  if (!state.dictationAvailable) stopDictation(true);
  // The account is gone, or the server answered and no longer offers the voice conversation: the window closes its
  // session. A capability read that failed is not an answer and ends nothing.
  if (state.account.stage !== "connected") void voice.end();
  else if (state.capabilities && !state.capabilities.voiceConversation) voice.withdraw();
  refreshCodeFallbackSettings();
  state.draftNamespace = workspaceNamespace();
  state.providerCliExec = state.capabilities?.providerCliExec && !signingOut
    ? liveCliProviders.filter((provider) => {
      return liveCliRunnable(provider, state.cliPaths[liveCliFile[provider]]) && (provider !== "zai" || zaiKey !== null);
    }) : [];
  state.handoff = currentHandoff();
  state.projectPermissionProfile = readProjectPermissionProfile();
  state.permissions = { ...permissionHost.view(), projectScripts: codeProjectHost.scriptSetting() };
  if (accountWindowsReady && DESKTOP_LOGIN_WINDOW_REQUIRED) syncAccountWindow();
  if (loginWindow && !loginWindow.isDestroyed() && !loginWindow.webContents.isDestroyed()) {
    loginWindow.webContents.send("login:changed", { account: state.account, language: state.language });
  }
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send("desktop:changed", state);
  }
}

let deviceLanguage: Language | null = null;

function loadLanguage() {
  try {
    const saved = readFileSync(languagePath(), "utf8");
    if (isLanguage(saved)) state.language = deviceLanguage = saved;
  } catch { /* The renderer can migrate a saved language from earlier builds. */ }
}

function setLanguage(language: Language) {
  if (deviceLanguage === language) return;
  writeFileAtomic(languagePath(), language);
  state.language = deviceLanguage = language;
  broadcast();
}

function loadCodeExecutionPreference() {
  try {
    const result = codeExecutionMode.safeParse(readFileSync(codeExecutionPreferencePath(), "utf8"));
    if (result.success) state.codeExecutionPreference = result.data;
  } catch { /* A new profile uses the existing Tomverse API route. */ }
}

function setCodeExecutionPreference(mode: CodeExecutionMode) {
  if (state.codeExecutionPreference === mode) return;
  refreshCodeFallbackSettings();
  const current = state.codeFallback;
  if (current?.settings.automaticFrom) writeCodeFallbackSettings(current.scope, { ...current.settings, automaticFrom: null });
  writeFileAtomic(codeExecutionPreferencePath(), mode);
  state.codeExecutionPreference = mode;
  if (activeContinuation || activeCliContinuation) stop();
  broadcast();
}

function loadCliPaths() {
  try {
    const paths = storedCliPaths.parse(JSON.parse(readFileSync(cliPathsFile(), "utf8")));
    for (const provider of cliProviders) {
      const path = paths[provider];
      if (path) state.cliPaths[provider] = { path, status: "checkRequired" };
    }
  } catch { /* A missing or invalid settings file leaves the provider paths unset. */ }
}

function writeCliPaths(paths: CliPaths) {
  const stored: Partial<Record<CliProvider, string>> = {};
  for (const provider of cliProviders) {
    const path = paths[provider]?.path;
    if (path) stored[provider] = path;
  }
  writeFileAtomic(cliPathsFile(), JSON.stringify(stored));
  for (const [provider, close] of cliPathWatches) {
    if (paths[provider] !== state.cliPaths[provider]) {
      close();
      cliPathWatches.delete(provider);
    }
  }
  state.cliPaths = paths;
  broadcast();
}

const cliModelRefresh = new Map<CliProvider, AbortController>();

function clearCliModels(provider: CliProvider) {
  cliModelRefresh.get(provider)?.abort();
  cliModelRefresh.delete(provider);
  delete state.providerCliModels?.[provider];
}

async function refreshCliModels(provider: CliProvider, saved: SavedCliPath) {
  if (!state.capabilities?.providerCliExec || !liveCliRunnable(provider, saved) || state.providerCliModels?.[provider] ||
      cliModelRefresh.has(provider) || signingOut || closing) return;
  const controller = new AbortController();
  cliModelRefresh.set(provider, controller);
  const signal = AbortSignal.any([controller.signal, chatSession.signal, AbortSignal.timeout(20_000)]);
  let folder: string | undefined;
  try {
    const resolved = await providerCli.resolveSaved(provider, saved);
    if (!resolved || signal.aborted || state.cliPaths[provider] !== saved) return;
    folder = await mkdtemp(join(tmpdir(), "tomverse-cli-models-"));
    const models = await readProviderCliModels({ provider, file: resolved.file,
      argsPrefix: providerCliExecFixture?.argsPrefix ?? resolved.args, cwd: folder, env: process.env, signal });
    if (!models || signal.aborted || state.cliPaths[provider] !== saved || !state.capabilities?.providerCliExec) return;
    state.providerCliModels ??= {};
    state.providerCliModels[provider] = models.filter(({ id }) => cliModelArgumentPattern.test(id));
    broadcast();
  } catch { /* A CLI without a readable catalogue keeps its own default entry. */ }
  finally {
    if (cliModelRefresh.get(provider) === controller) cliModelRefresh.delete(provider);
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

function invalidateCliPath(provider: CliProvider, saved: SavedCliPath) {
  if (state.cliPaths[provider] !== saved) return;
  cliPathWatches.get(provider)?.();
  cliPathWatches.delete(provider);
  delete state.codeFallbackCliModels[provider];
  clearCliModels(provider);
  state.cliPaths = { ...state.cliPaths, [provider]: { path: saved.path, status: "checkRequired" } };
  if (cliInspection?.provider === provider) cliInspection.controller.abort();
  broadcast();
}

async function chooseCliPath(provider?: CliProvider) {
  const window = mainWindow;
  if (!window || window.isDestroyed() || closing || configuringCli || (provider && !supportsCliPath(provider))) return null;
  configuringCli = true;
  try {
    const copy = desktopProviderCliCopy[state.language ?? "en"];
    const archive = provider !== undefined && cliUsesReleaseArchive(provider);
    const installation = cliUsesInstallationFolder(provider);
    const archiveFile = provider ? releaseArchiveName(provider) : undefined;
    const result = await dialog.showOpenDialog(window, {
      title: installation ? copy.installationFolder : archive ? copy.releaseArchive : copy.path,
      properties: [installation ? "openDirectory" : "openFile", "showHiddenFiles", "dontAddToRecent"],
      ...(archiveFile ? { filters: [{ name: copy.releaseArchive, extensions: [extname(archiveFile).slice(1)] }] } : {}),
    });
    return result.canceled || closing ? null : result.filePaths[0] ?? null;
  } finally {
    configuringCli = false;
  }
}

async function saveCliPath({ provider, path }: z.infer<typeof cliPathInput>) {
  if (configuringCli || closing) throw new Error("The CLI settings are busy.");
  configuringCli = true;
  let watching: (() => void) | undefined;
  let saved: SavedCliPath | undefined;
  let changed = false;
  try {
    let inspection: Awaited<ReturnType<typeof inspectCliPath>> | { status: "userTrusted"; file: string; fileStamp: string } = await inspectCliPath(provider, path);
    if (inspection.status === "versionUnverified") {
      // A file the person trusted stays usable while it is exactly the file they trusted.
      const trusted = await providerCli.trustedFile(provider, path);
      if (trusted) inspection = { status: "userTrusted", ...trusted };
    }
    if (inspection.status === "pathVerified" || inspection.status === "userTrusted") {
      watching = watchVerifiedCliPath(provider, path, inspection.file, () => {
        changed = true;
        if (saved) invalidateCliPath(provider, saved);
      });
      if (!await cliPathStillMatches(provider, path, inspection) || changed) inspection = { status: "checkFailed" };
    }
    const result: CliPathCheck = inspection.status === "pathVerified" ? { status: inspection.status, version: inspection.version }
      : inspection.status === "userTrusted" ? { status: "userTrusted" } : inspection;
    if (closing) return { status: "checkFailed" } as const;
    if (result.status === "pathVerified" || result.status === "versionUnverified" || result.status === "userTrusted") {
      saved = result.status === "pathVerified" ? { path, ...result } : { path, status: result.status };
      delete state.codeFallbackCliModels[provider];
      clearCliModels(provider);
      writeCliPaths({ ...state.cliPaths, [provider]: saved });
      if (watching) {
        cliPathWatches.set(provider, watching);
        watching = undefined;
      }
      void refreshCliModels(provider, saved);
      if (liveCliRunnable(provider, saved) && state.capabilities?.providerCliExec) retryCodeCatalog(true);
    } else {
      const previous = state.cliPaths[provider];
      if (previous?.path === path) invalidateCliPath(provider, previous);
    }
    return result;
  } finally {
    watching?.();
    configuringCli = false;
  }
}

// Trusting records the exact file first, then saves it like any other path: the save finds the record and keeps the file usable.
async function trustCliPath({ provider, path }: z.infer<typeof cliPathInput>) {
  const window = mainWindow;
  if (!window || window.isDestroyed() || configuringCli || closing) throw new Error("The CLI settings are busy.");
  configuringCli = true;
  let outcome: Awaited<ReturnType<typeof providerCli.trust>>;
  try {
    // The person's own answer, asked by the app and not by the window: a window cannot trust a file for them.
    const copy = desktopProviderCliScanCopy[state.language ?? "en"];
    const answer = await dialog.showMessageBox(window, { type: "question", title: copy.trustAndUse, message: copy.trustDetail, detail: path,
      buttons: [copy.trustAndUse, copy.cancel], defaultId: 1, cancelId: 1, noLink: true });
    if (answer.response !== 0 || closing) return { status: "versionUnverified" } as const;
    outcome = await providerCli.trust(provider, path);
  } finally { configuringCli = false; }
  return outcome === "stored" || outcome === "verified" ? saveCliPath({ provider, path }) : outcome;
}

/** A saved CLI file is checked again after a restart; with the server's route on, that happens now so the first task can use it. */
async function revalidateLiveCliPaths() {
  if (!state.capabilities?.providerCliExec) return;
  for (const provider of new Set(liveCliProviders.map((route) => liveCliFile[route]))) {
    const saved = state.cliPaths[provider];
    if (closing || !saved) continue;
    if (saved.status !== "checkRequired") { void refreshCliModels(provider, saved); continue; }
    if (configuringCli) continue;
    try { await saveCliPath({ provider, path: saved.path }); }
    catch { /* The CLI settings were busy; the next capability read tries again. */ }
  }
}

function removeCliPath(provider: CliProvider) {
  if (configuringCli || closing) throw new Error("The CLI settings are busy.");
  if (!state.cliPaths[provider]) return;
  clearCliModels(provider);
  const paths = { ...state.cliPaths };
  delete paths[provider];
  delete state.codeFallbackCliModels[provider];
  writeCliPaths(paths);
}

async function checkVerifiedCli<T>(provider: CliProvider, kind: "account" | "protocol", blocked: (status: "unavailable" | "cancelled") => T,
    run: (executable: string, signal: AbortSignal, executableVersion: string) => Promise<T>): Promise<T> {
  if (configuringCli || closing) return blocked("unavailable");
  const saved = state.cliPaths[provider];
  if (!saved || saved.status !== "pathVerified") return blocked("unavailable");
  const controller = new AbortController();
  cliInspection = { provider, kind, controller };
  configuringCli = true;
  try {
    const inspection = await inspectCliPath(provider, saved.path, controller.signal);
    if (state.cliPaths[provider] !== saved) return blocked("unavailable");
    if (controller.signal.aborted || closing) return blocked("cancelled");
    if (inspection.status !== "pathVerified" || inspection.version !== saved.version) {
      invalidateCliPath(provider, saved);
      return blocked("unavailable");
    }
    const result = await run(inspection.file, controller.signal, inspection.version);
    if (controller.signal.aborted || closing) return blocked("cancelled");
    const current = await cliPathStillMatches(provider, saved.path, inspection, controller.signal);
    if (state.cliPaths[provider] !== saved) return blocked("unavailable");
    if (controller.signal.aborted || closing) return blocked("cancelled");
    if (!current) {
      invalidateCliPath(provider, saved);
      return blocked("unavailable");
    }
    return result;
  } finally {
    configuringCli = false;
    cliInspection = undefined;
  }
}

async function checkCliAccount(provider: CliProvider) {
  if (app.isPackaged || !supportsIsolatedCliAccount(provider)) return unknownCliAccount;
  return checkVerifiedCli(provider, "account", () => unknownCliAccount, (file, signal, version) => {
    const versions = { client: app.getVersion(), executable: version };
    if (provider === "openai") return probeIsolatedCodexAccount(file, versions, signal);
    if (provider === "anthropic") return probeIsolatedClaudeAccount(file, signal, version);
    return probeIsolatedAcpAccount(provider, file, versions, signal);
  });
}

async function checkCliProtocol(provider: CliProvider): Promise<CliProtocolCheck> {
  if (!isCliProtocolProvider(provider)) return { status: "unavailable" };
  return checkVerifiedCli(provider, "protocol", (status): CliProtocolCheck => ({ status }), (executable, signal, executableVersion) =>
    probeIsolatedCliProtocol(provider, executable, { client: app.getVersion(), executable: executableVersion }, signal));
}

const cliAuthGuides = {
  openai: "https://developers.openai.com/codex/auth",
  anthropic: "https://code.claude.com/docs/en/authentication",
  google: "https://antigravity.google/docs/ide/extensions/acp#authentication",
  xai: "https://docs.x.ai/build/overview#run-grok",
  qwen: "https://qwenlm.github.io/qwen-code-docs/en/users/configuration/auth/",
  moonshot: "https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/getting-started.md",
  mistral: "https://docs.mistral.ai/vibe/code/cli/install-setup",
  minimax: "https://code.minimax.io/docs/cli/quick-start",
} satisfies Record<CliProvider, string>;

const webViewHost = createWebViewHost({
  owner: () => mainWindow,
  origin: new URL(webOrigin).origin,
  guideUrls: Object.values(cliAuthGuides),
  language: () => state.language ?? "en",
  publish: (next) => {
    const owner = mainWindow;
    if (owner && !owner.isDestroyed() && !owner.webContents.isDestroyed()) owner.webContents.send("desktop:web-view-state", next);
  },
});

// The checkout window and the account's purchase records, as one state the Plan tab draws. The records
// belong to the account session's billing API, so they outlive the Plan tab and the Settings screen.
let billingApi: { request: ReturnType<typeof createAccountSettingsApi>; signal: AbortSignal; api: BillingApi } | undefined;
let billingWindow: BillingState["window"] = null;
let billingVersion = 0;

const currentBilling = () => billingApi && billingApi.signal === chatSession.signal && !billingApi.signal.aborted
  ? billingApi.api : undefined;
const billingState = (): BillingState => ({ version: billingVersion, window: billingWindow, purchases: currentBilling()?.purchases() ?? [] });

function publishBilling() {
  billingVersion += 1;
  const owner = mainWindow;
  if (owner && !owner.isDestroyed() && !owner.webContents.isDestroyed()) owner.webContents.send("desktop:billing-state", billingState());
}

const billingWindowHost = createBillingWindowHost({
  parent: () => mainWindow,
  returnOrigins: () => [...new Set([accountOrigin ?? DESKTOP_LIVE_ORIGIN, webOrigin].map((value) => new URL(value).origin))],
  language: () => state.language ?? "en",
  title: () => desktopBillingCopy(state.language ?? "en").windowTitle,
  publish: (next) => {
    billingWindow = next.stage === "open" ? next : null;
    // A window the account session closed has no account left to check; the records went with the session.
    if (next.stage === "closed" && !closing) currentBilling()?.checkoutClosed(next.outcome);
    publishBilling();
  },
});

function loadCodeNotifications() {
  // A convenience starts on (owner direction 2026-12-05): only a saved "disabled" turns it off. An unreadable file keeps it off.
  let enabled = true;
  try { enabled = readFileSync(codeNotificationsPath(), "utf8") !== "disabled"; }
  catch (error) { enabled = (error as NodeJS.ErrnoException).code === "ENOENT"; }
  // On Windows, probing Electron's notification backend can rewrite the Start menu shortcut.
  const available = (process.platform === "win32" && !enabled) || Notification.isSupported();
  state.codeNotifications = { available, enabled: enabled && available };
}

function setCodeNotifications(enabled: boolean) {
  if (closing) return;
  if (enabled && !Notification.isSupported()) {
    state.codeNotifications = { available: false, enabled: false };
    broadcast();
    return;
  }
  writeFileAtomic(codeNotificationsPath(), enabled ? "enabled" : "disabled");
  state.codeNotifications = { available: true, enabled };
  broadcast();
}

function notifyCodeResult(status: Task["status"]) {
  computerComeBack();
  const window = mainWindow;
  if (!state.codeNotifications.enabled || !Notification.isSupported() || !window || window.isDestroyed() || window.isFocused() || closing || suspended) return;
  const copy = nativeCopy();
  const body = status === "completed" ? copy.taskFinished : status === "stopped" ? copy.taskStopped : copy.taskAttention;
  try { new Notification({ title: "Tomverse Desktop", body }).show(); }
  catch { /* Desktop notifications may be unavailable in this OS session. */ }
}

function handoffCodeExecution(): CodeExecutionMode {
  return DESKTOP_FIXTURE_ALLOWED && cliRunFixture && state.codeExecutionPreference === "provider_cli" ? "provider_cli" : "tomverse_api";
}

function currentHandoff(): WorkspaceHandoff | null {
  const pending = workspaceHandoff;
  if (!pending) return null;
  const scope = currentHistoryScope();
  if (pending.session.aborted || browserSession?.accountId !== pending.accountId || !scope ||
      projectRoot?.path !== pending.project.path || projectRoot.identity !== pending.project.identity ||
      scope.keyIdentity !== pending.keyIdentity || scope.base !== pending.endpointBase ||
      (pending.codeExecution && pending.codeExecution !== handoffCodeExecution())) {
    workspaceHandoff = null;
    return null;
  }
  return pending.draft;
}

async function confirmWorkspaceHandoff(input: WorkspaceHandoffInput): Promise<WorkspaceHandoff | null> {
  const account = browserSession;
  const owner = mainWindow;
  const connection = codeConnection();
  const session = chatSession.signal;
  const task = state.task;
  if (!account || state.account.stage !== "connected" || !connection || !owner || owner.isDestroyed() ||
      signingOut || closing || suspended || state.busy || pendingMutation || chatWriting || confirmingHandoff) return null;
  if (input.target === "chat" && (!state.capabilities?.chatWrite || task?.id !== input.sourceTaskId ||
      !task.entries.some((entry) => (entry.role === "user" || entry.role === "assistant") && entry.text.replaceAll("\r\n", "\n").includes(input.excerpt.replaceAll("\r\n", "\n"))))) return null;

  const text = input.excerpt.replaceAll("\r\n", "\n");
  if (hasCredential(text, connection.key) || text.includes(account.accessToken) || (account.refreshToken && text.includes(account.refreshToken))) {
    throw new Error("The excerpt contains a Tomverse credential.");
  }
  const excerpt = cleanText(text);
  if (excerpt.length > MAX_HANDOFF_EXCERPT_CHARACTERS) throw new Error("Choose a shorter excerpt.");

  confirmingHandoff = true;
  try {
    if (!projectRoot && input.target === "code") await codeProjectHost.run({ action: "add-existing" });
    const project = projectRoot;
    const scope = currentHistoryScope();
    if (!project || !scope || session.aborted || connection !== codeConnection() || owner !== mainWindow || owner.isDestroyed()) return null;
    assertProjectRoot(project);
    const target = input.target === "code" ? "Code" : "Chat";
    const codeExecution = input.target === "code" ? handoffCodeExecution() : undefined;
    const copy = nativeCopy();
    const detail = [
      `${input.target === "code" ? copy.targetFolder : copy.sourceFolder} ${project.path}`,
      codeExecution === "tomverse_api" ? "Tomverse API" : "",
      excerpt,
      codeExecution === "provider_cli" ? copy.draftCliDetail.replace("{cli}", nativeFixtureExecution.cli)
        : copy.draftDetail.replace("{target}", target),
      currentHandoff() ? copy.draftReplace : "",
    ].filter(Boolean).join("\n\n");
    const { response } = await dialog.showMessageBox(owner, {
      type: "question", title: copy.draftTitle.replace("{target}", target), message: copy.draftPrompt.replace("{target}", target), detail,
      buttons: [copy.cancel, copy.addDraft], cancelId: 0, defaultId: 0, noLink: true,
    });
    if (response !== 1 || session.aborted || browserSession?.accountId !== account.accountId || owner !== mainWindow || owner.isDestroyed() ||
        signingOut || closing || suspended || state.busy || pendingMutation || chatWriting ||
        projectRoot !== project || codeConnection() !== connection || !isCurrentHistoryScope(scope) ||
        (codeExecution && codeExecution !== handoffCodeExecution()) ||
        (input.target === "chat" && (state.task !== task || !state.capabilities?.chatWrite))) return null;
    assertProjectRoot(project);
    const draft = { id: randomUUID(), target: input.target, excerpt, project: project.path };
    workspaceHandoff = { draft, accountId: account.accountId, session, project, keyIdentity: scope.keyIdentity, endpointBase: scope.base, codeExecution };
    broadcast();
    return draft;
  } finally { confirmingHandoff = false; }
}

function removeWorkspaceHandoff(id: string) {
  if (workspaceHandoff?.draft.id !== id) return;
  workspaceHandoff = null;
  broadcast();
}

function withHandoffExcerpt(target: WorkspaceHandoff["target"], prompt: string, id?: string) {
  if (!id) return prompt;
  const handoff = currentHandoff();
  if (handoff?.id !== id || handoff.target !== target || !projectRoot) throw new Error("Choose the excerpt again for this workspace.");
  assertProjectRoot(projectRoot);
  const source = target === "code" ? "Chat" : "Code";
  const composed = [prompt, `Excerpt from ${source}\n${handoff.excerpt}`].filter(Boolean).join("\n\n");
  if (composed.length > (target === "code" ? MAX_CODE_PROMPT_CHARACTERS : CHAT_MAX_MESSAGE_CHARACTERS)) {
    throw new Error("Shorten the draft before including the excerpt.");
  }
  return composed;
}

function trusted(event: Electron.IpcMainInvokeEvent, window: BrowserWindow | null, url: string) {
  trustedContents(event, window && !window.isDestroyed() ? window.webContents : null, url);
}

function trustedContents(event: Electron.IpcMainInvokeEvent, contents: Electron.WebContents | null, url: string) {
  const frame = event.senderFrame;
  if (!contents || contents.isDestroyed() || event.sender !== contents ||
    !frame || frame.parent || frame.url !== url || frame.origin !== origin) {
    throw new Error("Untrusted desktop request.");
  }
}

function harden(contents: Electron.WebContents) {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-frame-navigate", (event) => event.preventDefault());
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

function newWindow(options: Electron.BrowserWindowConstructorOptions) {
  const window = new BrowserWindow({
    show: false,
    title: desktopName,
    icon: windowIconPath,
    autoHideMenuBar: true,
    backgroundColor: "#111725",
    ...options,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true,
      nodeIntegration: false, webviewTag: false, devTools: fixture !== null,
    },
  });
  window.on("page-title-updated", (event) => event.preventDefault());
  if (windowsTaskbarId && !options.parent) {
    const executable = `"${process.execPath}"`;
    window.setAppDetails({
      appId: windowsTaskbarId,
      appIconPath: windowIconPath,
      relaunchCommand: app.isPackaged ? executable : `${executable} "${app.getAppPath()}"`,
      relaunchDisplayName: desktopName,
    });
  }
  harden(window.webContents);
  window.once("ready-to-show", () => { if (!window.isDestroyed()) window.show(); });
  return window;
}

function projectTrustKeyFor(project: ProjectRoot) {
  return projectRoot && !project.remote && same(projectRoot.path, project.path) && projectRoot.identity === project.identity
    ? codeProjectHost.scriptSetting()?.key : undefined;
}

function currentPermissionMessage(): Extract<WorkerCommand, { type: "permissions" }> {
  const message = permissionHost.runtimeMessage();
  const setting = codeProjectHost.scriptSetting();
  return setting?.enabled ? { ...message, projectTrustKey: setting.key, trustedScripts: codeProjectHost.trustedScripts() } : message;
}

function send(command: WorkerCommand) {
  if (!worker) throw new Error("The Code runtime is unavailable.");
  if (command.type === "start" || command.type === "resume") {
    if (!command.sourceProject && !command.project.remote && isCurrentHistoryScope(command.scope)) {
      command = { ...command, projectTrustKey: projectTrustKeyFor(command.project) };
    }
    worker.postMessage(currentPermissionMessage());
  }
  const delegation = "project" in command && command.project && activeRemoteDelegation(command.project);
  worker.postMessage(delegation ? { ...command, delegation } : command);
}

function dismissApproval() {
  gitIntegration.dismiss();
  const window = approvalWindow;
  approvalWindow = null;
  if (window && !window.isDestroyed()) window.close();
  setImmediate(pumpApprovals);
}

/** The open task's request that arrived while another card was on screen; it shows next. */
let foregroundWaiting: { runId: string; request: ApprovalRequest } | null = null;
let inlineApprovalRun: string | null = null;
/** The id of the card of a task that runs next to the open one, while it is on screen. */
let shownLaneCard: string | null = null;

/** The open task ended or stopped: its card goes away, and a card that belongs to a task running next to it stays. */
function clearForegroundApproval() {
  foregroundWaiting = null;
  inlineApprovalRun = null;
  if (pending && parallel.lanes.hasApproval(pending.id)) return;
  pending = null;
  dismissApproval();
}

/** Shows the next waiting card (the open task's first, then the tasks that run next to it) when no card is on screen. */
function pumpApprovals() {
  // A card for the open task while Tomverse stepped aside for the agent: the window comes back so the person sees it.
  if (computerSteppedAside && (foregroundWaiting || pending || parallel.lanes.nextApproval() || (openCodeRunKey && parallel.lanes.inlineApproval(openCodeRunKey)))) computerComeBack();
  if (shownLaneCard && !parallel.lanes.hasApproval(shownLaneCard)) {
    // The task that asked ended (stopped, crashed, timed out) while its card was on screen: the card goes with it.
    const gone = shownLaneCard;
    shownLaneCard = null;
    if (pending?.id === gone) { pending = null; dismissApproval(); return; }
  }
  if (pending || approvalWindow || closing || signingOut) return;
  const waiting = foregroundWaiting;
  if (waiting) {
    foregroundWaiting = null;
    if (runId === waiting.runId && waiting.runId !== discardedRunId && state.task?.status === "approval") {
      showForegroundApproval(waiting.runId, waiting.request);
      return;
    }
  }
  const next = parallel.lanes.nextApproval();
  if (next) { shownLaneCard = next.id; showApproval(next); }
}

function answer(decision: Decision) {
  if (gitIntegration.decide(decision)) {
    const window = approvalWindow;
    approvalWindow = null;
    setImmediate(() => { if (window && !window.isDestroyed()) window.close(); });
    return true;
  }
  if (pending && parallel.lanes.hasApproval(pending.id)) {
    // A task that runs next to the open one: its own lane takes the answer, and no other task can.
    if (pending.id !== decision.id || !parallel.lanes.decide(decision)) return false;
    pending = null;
    shownLaneCard = null;
    const window = approvalWindow;
    approvalWindow = null;
    setImmediate(() => { if (window && !window.isDestroyed()) window.close(); pumpApprovals(); });
    return true;
  }
  if (!pending || !runId || pending.id !== decision.id || (decision.action === "run" && !pending.canRemember)) return false;
  // An approved environment card: the values come from this process's own environment, never from the window.
  const envValues = decision.action === "once" && pending.envGrant ? readGrantedValues(pending.envGrant.names).values : undefined;
  send({ type: "answer", runId, decision, ...(envValues ? { envValues } : {}) });
  pending = null;
  if (inlineApprovalRun) {
    inlineApprovalRun = null;
    broadcast();
  }
  const window = approvalWindow;
  approvalWindow = null;
  setImmediate(() => { if (window && !window.isDestroyed()) window.close(); pumpApprovals(); });
  return true;
}

function stop() {
  if (openCodeRunKey) { browserAgent.abortAll(); computer.host.abortAll(); parallel.lanes.stop(openCodeRunKey); return; }
  if (!runId || !worker || state.task?.status === "stopping") return;
  if (codeBrowser) codeBrowser.grant = undefined;
  browserAgent.abortAll();
  computer.host.abortAll();
  revokeCodePlugin();
  if (state.task) {
    state.task.status = "stopping";
    state.task.streamingAnswer = undefined;
  }
  send({ type: "stop", runId });
  clearForegroundApproval();
  broadcast();
}

function startNativeTask(cliFixture: NonNullable<typeof cliRunFixture>, project: ProjectRoot, mode: "ask" | "plan" | "agent", prompt: string,
  home: string | null, previous?: Task, references?: Task["references"]) {
  if (mode === "agent" && (!cliFixture.allowFileEdits || !home ||
      (previous && (nativeFixtureExecution.provider === "openai" || previous.status !== "stopped")) ||
      !fixture || codeConnection() !== fixture)) {
    throw new Error("File edits require an isolated CLI fixture and saved history.");
  }
  const id = previous?.id ?? (home ? Journal.newId() : null);
  const text = cleanText(prompt, codeConnection()?.key);
  const task: Task = previous ? { ...previous, status: "starting", canResume: false } : {
    id, root: project.path, title: text.slice(0, 80), status: "starting", entries: [{ role: "user", text }],
    execution: nativeFixtureExecution, changes: [], checks: [], transmission: [], readOnly: mode !== "agent", savedLocally: !!home,
    references,
  };
  const history = home && id ? { id, directory: nativeSessionDirectory(home, id), previous } : undefined;
  if (home) saveNativeHistory(home, { ...task, nativeSession: undefined }, mode, true);
  refreshCodeFallbackSettings();
  const approval = state.codeFallback?.settings.automaticFrom === "provider_cli"
    ? state.codeFallback : undefined;
  pendingNativeHistory = home ? { home, mode, previousTurn: previous?.nativeSession?.turnId, approval } : undefined;
  const command = { runId: randomUUID(), project, fixture: cliFixture, prompt, history, references,
    protectedRoot: app.getPath("userData"), connectionKey: fixture?.key ?? "" };
  const provider = nativeFixtureExecution.provider;
  if (provider === "qwen" || provider === "moonshot" || provider === "mistral" || provider === "minimax" || provider === "xai" || provider === "google") {
    startCliFixtureTask(task, { ...command, mode, type: "start-structured-cli-fixture", provider, clientVersion: app.getVersion() });
  } else if (nativeFixtureExecution.provider === "anthropic") {
    startCliFixtureTask(task, { ...command, mode, type: "start-claude-fixture" });
  } else {
    startCliFixtureTask(task, { ...command, mode, type: "start-codex-fixture", clientVersion: app.getVersion() });
  }
}

class ProviderCliStartError extends Error {
  constructor(readonly issue: CodeStartIssue) { super(issue); }
}

function cleanHistory(value: string) {
  let clean = cleanText(value, codeConnection()?.key);
  for (const key of [browserSession?.accessToken, browserSession?.refreshToken, codeToken?.token, zaiKey]) {
    if (key) clean = clean.replaceAll(key, "[removed]");
  }
  return clean;
}

/**
 * Starts a task with the person's own Codex or Claude Code. The file is the one they saved and trusted, checked again now.
 * The permission mode in force picks the CLI's sandbox and approval options (provider-cli-exec-contract.ts); the run is never
 * wider than the mode. No Tomverse connection, token or credit is part of it.
 */
async function startProviderCliTask(source: ProjectRoot, draft: Pick<z.infer<typeof startInput>, "prompt" | "model" | "mode" | "saveHistory" | "independentReview">,
    executionMode: CodeExecutionMode | undefined, references: NonNullable<Task["references"]>, copiedPaths: ReadonlySet<string>, previous?: Task, recoverySeq?: number,
    /** A worktree Desktop already made for this new task (a task that moved on from a folder holding other work, openTaskWorktree). */
    preset?: ManagedWorktree) {
  const choice = liveCliChoiceForModel(draft.model);
  const provider = choice?.provider;
  const file = provider ? liveCliFile[provider] : undefined;
  // A Tomverse model the person chose runs by its provider's own id, read from the catalogue this window was given; the window never names that id.
  const localModel = choice?.localModelId && choice.provider !== "zai"
    ? state.providerCliModels?.[choice.provider]?.find(({ id }) => id === choice.localModelId) : undefined;
  const catalogueModel = choice?.catalogueModelId && !isLiveAcpProvider(choice.provider)
    ? state.models.find(({ id, provider: owner }) => id === choice.catalogueModelId && owner === liveCliCatalogProvider[choice.provider]) : undefined;
  const codexDefault = provider === "openai" && !choice?.localModelId && !choice?.catalogueModelId
    ? state.providerCliModels?.openai?.find(({ isDefault }) => isDefault) : undefined;
  const chosen = localModel?.id ?? catalogueModel?.providerModelId ?? codexDefault?.id;
  if ((choice?.catalogueModelId || choice?.localModelId) && !(chosen && cliModelArgumentPattern.test(chosen))) {
    throw new ProviderCliStartError("cliStartModelUnavailable");
  }
  const saved = file ? state.cliPaths[file] : undefined;
  const zai = provider === "zai" && zaiKey ? { key: zaiKey, configDir: zaiClaudeConfigDir() } : undefined;
  if (!provider || !saved || executionMode !== "provider_cli" || !state.capabilities?.providerCliExec || !worker ||
      !state.providerCliExec?.includes(provider) || !file || (provider === "zai" && !zai)) {
    throw new ProviderCliStartError("cliStartUnavailable");
  }
  const key = codeConnection()?.key;
  const modelName = localModel?.name ?? catalogueModel?.name ?? codexDefault?.name;
  const liveCliModel = modelName ? cleanText(cleanText(modelName, key), zai?.key).slice(0, 240) : null;
  if (key && hasCredential(draft.prompt, key)) throw new Error("The Code request contains a Tomverse credential.");
  // The Z.ai key is refused the same way: the request is saved and shown before the run, so it must not hold the key.
  if (zaiKey && draft.prompt.includes(zaiKey)) throw new Error("The Code request contains your Z.ai key.");
  assertProjectRoot(source);
  const session = chatSession.signal;
  const permission: PermissionModeId = draft.mode === "agent" ? permissionHost.current : "read_only";
  const run = randomUUID();
  const checkReady = () => {
    if (session.aborted || (previous && state.task !== previous) || state.cliPaths[file] !== saved ||
        (provider === "zai" && zaiKey !== zai?.key) || projectRoot !== source || (state.busy && !preparing?.moved) || pendingMutation || closing || signingOut ||
        suspended || state.update.stage === "installing" || state.codeExecutionPreference !== "provider_cli" ||
        (draft.mode === "agent" && permissionHost.current !== permission)) throw new ProviderCliStartError("cliStartUnavailable");
    // A worktree task Desktop starts by itself goes only into the view it was started from: if the person opened another task
    // meanwhile, it does not start in the background (the earlier task then says it did not start).
    if (preset && preparing?.moved) throw new ProviderCliStartError("cliStartUnavailable");
    if (!parallel.lanes.hasRoomForOpenTask()) throw new ProviderCliStartError("cliStartParallelLimit");
    assertProjectRoot(source);
  };
  const apiRecord = previous?.id ? historyRecord(previous.id) : null;
  if (previous?.id && !apiRecord) {
    const home = historyStorage.get(previous.id);
    if (!home || existsSync(nativeSessionDirectory(liveApiHome(home, previous.id, 1), previous.id))) throw new ProviderCliStartError("cliStartHistoryUnavailable");
  }
  const linkedHome = apiRecord && previous?.id && apiRecord.storage === apiRecord.scope.home ? recoveryCliHome(apiRecord.storage, previous.id) : null;
  let worktree: ManagedWorktree | null = null;
  let githubSignIn: DesktopGithubSignIn | undefined;
  let resolved: Awaited<ReturnType<typeof providerCli.resolveSaved>>;
  // Only a new task can be left while it prepares: a continued one must stay the task the user is looking at.
  const preparing = previous ? null : { moved: false };
  choosing = true;
  preparingNewCli = preparing;
  broadcast();
  try {
    const githubTask = mentionsGithub(draft.prompt) || previous?.entries.flatMap(entry => entry.role === "user" ? [entry.text] : []).slice(-3).some(mentionsGithub);
    [resolved, githubSignIn] = await Promise.all([providerCli.resolveSaved(file, saved), githubTask
      ? readGhStatus(fixture ? createFixtureGhRunner(ghFixtureFile(fixture.profile)) : createGhRunner(process.env, source.path), 3_000)
        .then(({ state }): DesktopGithubSignIn => state === "ready" ? "ready" : "unconfirmed", (): DesktopGithubSignIn => "unconfirmed")
      : undefined]);
    if (!resolved && state.cliPaths[file] === saved) invalidateCliPath(file, saved);
    if (!resolved) throw new ProviderCliStartError("cliStartUnavailable");
    checkReady();
    const prepare = (project: ProjectRoot) => carryAttachmentCopies(new Workspace(source.path, [app.getPath("userData")]), project.path, [...copiedPaths], checkReady);
    if (preset) {
      if (previous || preset.info.unavailable || parallel.lanes.folderBusy(preset.project.path)) throw new ProviderCliStartError("cliStartUnavailable");
      worktree = preset;
    } else if (previous && !same(previous.root, source.path)) {
      worktree = liveCliWorktree(previous.root, source) ?? (apiRecord && readManagedWorktree(managedWorktreeHome({ ...apiRecord.scope, home: apiRecord.scope.ownerHome ?? apiRecord.scope.home }), previous.root));
      if (!worktree || worktree.info.unavailable) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      if (parallel.lanes.folderBusy(worktree.project.path)) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      if (copiedPaths.size) await prepare(worktree.project);
    } else if (parallel.lanes.folderBusy(source.path)) {
      if (previous) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      const git = codeGitProject;
      if (!git || git === "unavailable" || !git.bases[0]) throw new ProviderCliStartError("cliStartParallelProject");
      try {
        worktree = await createManagedWorktree(source, git, liveCliWorktreeHome(source), run, git.bases[0], {
          references: references.filter(({ path }) => !copiedPaths.has(path)), checkReady,
          ...(copiedPaths.size ? { prepare } : {}),
        });
      } catch (error) {
        if (error instanceof ProviderCliStartError) throw error;
        throw new ProviderCliStartError(error instanceof WorktreeConfigError ? "cliStartParallelConfig" : "cliStartParallelWorktree");
      }
    }
    checkReady();
  } finally {
    choosing = false;
    if (preparing && preparingNewCli === preparing) { preparingNewCli = null; broadcast(); }
  }
  // The user opened another task while this one was prepared: it runs in the background and the open task stays in front.
  const moved = !!preparing?.moved;
  if (preset && moved) throw new ProviderCliStartError("cliStartUnavailable");
  const project = worktree?.project ?? source;
  assertProjectRoot(project);
  const text = cleanText(draft.prompt, key);
  const id = previous?.id ?? (draft.saveHistory === false ? null : Journal.newId());
  const storageProvider = linkedHome ? provider : previous && id ? liveHistory.get(id) : provider;
  const home = linkedHome || (id && storageProvider ? liveHistoryHome(storageProvider) : null);
  // The checkpoint can keep edits from earlier turns after switching the next turn to Read only.
  // A local checkpoint stores edit/test evidence from earlier channels for the next model. The API
  // journal only owns its own changes and keeps the earlier CLI checkpoint alongside it.
  const fromApi = !!previous && !previous.liveCli && previous.execution?.executionMode === "tomverse_api";
  const origin = fromApi && apiRecord?.cliPrefix ? restoredNativeTask(apiRecord.cliPrefix) : null;
  const history = fromApi ? { ...previous, changes: [...origin?.changes ?? [], ...previous.changes].slice(-1200), checks: [],
    liveCliTests: [...origin?.liveCliTests ?? [], ...previous.liveCliTests ?? [], ...previous.checks.map(({ tool, state, exitCode }) =>
      ({ command: cleanHistory(tool).slice(0, 240), state, exitCode }))].slice(-12) } : previous;
  const before = previous && storageProvider && home && id ? readNativeHistory(home, id, project.path, { liveHome: storageProvider }) : null;
  if (fromApi && (!previous.canContinueConversation || !linkedHome || existsSync(linkedHome))) throw new ProviderCliStartError("cliStartHistoryUnavailable");
  if (recoverySeq !== undefined && (!linkedHome || !apiRecord || !previous || existsSync(linkedHome))) throw new ProviderCliStartError("cliStartHistoryUnavailable");
  if (previous && !before && !fromApi && recoverySeq === undefined) throw new ProviderCliStartError("cliStartHistoryUnavailable");
  const mode = permission === "read_only" && before?.mode !== "agent" ? "ask" : "agent";
  const liveCliPermission = cliPermissionPlan(provider, permission).grants;
  const task: Task = { ...liveCliConversation(history, text, references), id, root: project.path, status: "starting",
    worktree: worktree?.info, execution: liveCliExecution(provider), effort: "default", checks: [], transmission: [],
    readOnly: liveCliPermission === "read_only", liveCliPermission, savedLocally: !!home, liveCli: true, liveCliModel, liveCliSelection: draft.model, liveCliTests: history?.liveCliTests, cliSummary: history?.cliSummary };
  const selected = state.task;
  const apiEvidence = linkedHome && previous ? { transmission: previous.transmission, apiUsage: previous.apiUsage, checks: previous.checks } : undefined;
  interactiveCodeRuns.set(run, { source, owner: session, taskId: id, apiEvidence, ...(home ? { history: { home, mode } } : {}) });
  if (!moved) {
    openCodeRunKey = run;
    state.task = task;
    state.busy = true;
  }
  try {
    parallel.submit({ kind: "parallel", title: task.title, folder: project.path, isolated: !!worktree, worktree: worktree?.info,
      owner: session, initialTask: task, start: { type: "start-provider-cli", runId: run, project, sourceProject: worktree ? source : undefined,
        provider, file: resolved.file, prompt: draft.prompt, githubSignIn, permission, ...(fixture ? { ghFixture: ghFixtureFile(fixture.profile) } : {}),
        // The person's browser switches now (the runner gives the panel to every provider CLI); every request is checked again when it arrives.
        ...(!project.remote && browserTools().agent ? { browserAgent: true, ...(browserTools().web ? { browserWeb: true } : {}), ...(browserTools().chrome ? { browserChrome: true } : {}) } : {}),
        // The screen too, when the person turned it on; only the open task's requests are answered (codeAgentRun).
        ...(!project.remote && computer.host.toolsAvailable() ? { computerUse: true } : {}), projectTrustKey: !worktree ? projectTrustKeyFor(project) : undefined, selection: draft.model, independentReview: draft.independentReview,
        ...(history ? { previous: { title: history.title, plan: history.plan, entries: history.entries, changes: history.changes, references: history.references, liveCliTests: history.liveCliTests, cliSummary: history.cliSummary },
          historyContext: liveCliContext(history, cleanHistory) } : {}),
        ...(chosen ? { model: chosen, modelName: liveCliModel ?? undefined } : {}),
        protectedRoot: app.getPath("userData"), references, ...(home && id ? { history: { id, directory: nativeSessionDirectory(home, id) } } : {}),
        ...(providerCliExecFixture ? { argsPrefix: providerCliExecFixture.argsPrefix } : resolved.args ? { argsPrefix: resolved.args } : {}), ...(zai ? { zai } : {}) } }, () => {
      if (!home) return;
      let original: Journal | undefined;
      let unlock: (() => void) | undefined;
      try {
        if (fromApi && apiRecord && id) {
          unlock = claimCodeProject(project, codeProjectLocks());
          original = Journal.open(apiRecord.storage, id);
          if (original.broken || !matchesHistory(original.state, apiRecord.scope, apiRecord.storage) ||
              !isCurrentHistoryScope(apiRecord.scope) || existsSync(home) || original.state.codeContinuation ||
              !canContinueConversation(original.state) || (recoverySeq !== undefined && (journalStatus(original.state) !== "failed" ||
              original.state.generations.at(-1)?.seq !== recoverySeq))) throw new Error("The recovery record changed.");
        }
        saveNativeHistory(home, task, mode, true);
      } catch { throw new ProviderCliStartError("cliStartHistoryUnavailable"); }
      finally { original?.release(); unlock?.(); }
    });
  } catch (error) {
    interactiveCodeRuns.delete(run);
    if (!moved) {
      leaveOpenCodeRun();
      state.task = selected;
    }
    if (error instanceof ProviderCliStartError) throw error;
    throw new ProviderCliStartError("cliStartUnavailable");
  }
  if (!moved) discardTransientTask(selected);
  codeReferences.clear();
  ownedCopies.clear();
  referenceDraft++;
  refreshHistory();
  broadcast();
}

function startCliFixtureTask(task: Task, command: Extract<WorkerCommand, { type: "start-codex-fixture" | "start-claude-fixture" | "start-structured-cli-fixture" }>) {
  discardTransientTask(state.task);
  state.task = task;
  runId = command.runId;
  state.busy = true;
  codeReferences.clear();
  ownedCopies.clear();
  referenceDraft++;
  try {
    send(command);
  } catch {
    runId = null;
    state.busy = false;
    pendingNativeHistory = undefined;
    if (command.type !== "start-structured-cli-fixture" && command.afterQuota && pendingFollowUp?.requestId === command.afterQuota.requestId) {
      pendingFollowUp.resolve(false);
      pendingFollowUp = null;
      activeCliContinuation = undefined;
    }
    task.status = "unknown";
    task.nativeSession = undefined;
    task.entries = [...task.entries, desktopCodeNotice("runUnknown")];
    refreshHistory();
  }
  broadcast();
}

function requestQuit() {
  if (closing) return;
  closing = true;
  for (const refresh of cliModelRefresh.values()) refresh.abort();
  stop();
  parallel.lanes.stopAll();
  quitTimer = setTimeout(async () => {
    if ((!state.busy && !pendingMutation && !parallel.lanes.busy()) || !closing) return;
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox({
      type: "warning", message: copy.quitPrompt, detail: copy.quitDetail,
      buttons: [copy.keepWaiting, copy.quitUnconfirmed], defaultId: 0, cancelId: 0,
    });
    if ((!state.busy && !pendingMutation && !parallel.lanes.busy()) || !closing) return;
    if (response === 1) {
      // The saved journal remains the source of evidence for the interrupted run.
      state.busy = false;
      pendingMutation?.settle(null);
      app.quit();
    } else {
      closing = false;
    }
  }, 12_000);
}

function showForegroundApproval(currentRun: string, request: ApprovalRequest) {
  if (request.computer) computerComeBack();
  if (request.remote || request.projectWrite) {
    pending = request;
    inlineApprovalRun = currentRun;
    broadcast();
    return;
  }
  showApproval(request);
}

function showApproval(request: ApprovalRequest) {
  pending = request;
  const window = newWindow({ parent: mainWindow ?? undefined, modal: true, width: 840, height: 680, minWidth: 520, minHeight: 420, title: nativeCopy().approvalTitle });
  approvalWindow = window;
  window.once("closed", () => {
    if (approvalWindow !== window) return;
    approvalWindow = null;
    if (pending?.id === request.id) answer({ id: request.id, action: "deny" });
  });
  void window.loadURL(approvalUrl).catch(() => { if (!window.isDestroyed()) window.close(); });
}

function closeCodeApprovalView() {
  const current = codeApprovalView;
  codeApprovalView = undefined;
  if (!current) return;
  if (!current.owner.isDestroyed()) current.owner.contentView.removeChildView(current.view);
  if (!current.view.webContents.isDestroyed()) current.view.webContents.close({ waitForBeforeUnload: false });
}

function layoutCodeApproval({ id, bounds }: z.infer<typeof codeApprovalLayout>) {
  if (!bounds) {
    if (codeApprovalView?.id === id) closeCodeApprovalView();
    return;
  }
  const owner = mainWindow;
  const run = openCodeRunKey;
  const request = run && parallel.lanes.inlineApproval(run);
  if (!owner || owner.isDestroyed() || !run || !request || request.id !== id || !request.inlineCodeApproval ||
      closing || signingOut || suspended || pending?.id === id) return;
  const zoom = owner.webContents.getZoomFactor();
  const [width, height] = owner.getContentSize();
  const viewport = `${width}x${height}`;
  let placement = codeApprovalPlacements.get(id);
  // Once placed, the renderer cannot reposition a decision at the same native window size, even by hiding and reopening it.
  if (placement?.viewport !== viewport) {
    const x = Math.round(bounds.x * zoom);
    const y = Math.round(bounds.y * zoom);
    const rectangle = { x, y, width: Math.min(Math.round(bounds.width * zoom), width - x),
      height: Math.min(Math.round(bounds.height * zoom), height - y) };
    if (rectangle.width < 400 || rectangle.height < 220) {
      closeCodeApprovalView();
      if (!pending && !approvalWindow) { shownLaneCard = id; showApproval(request); }
      return;
    }
    placement = { viewport, rectangle };
    codeApprovalPlacements.set(id, placement);
  }
  if (codeApprovalView?.id !== id || codeApprovalView.placement !== placement) {
    closeCodeApprovalView();
    const view = new WebContentsView({ webPreferences: {
      preload: join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true,
      nodeIntegration: false, webviewTag: false, devTools: false,
    } });
    harden(view.webContents);
    view.setBounds(placement.rectangle);
    owner.contentView.addChildView(view);
    codeApprovalView = { id, run, owner, view, placement };
    const failed = () => {
      if (codeApprovalView?.view !== view) return;
      closeCodeApprovalView();
      parallel.lanes.denyId(id);
    };
    view.webContents.once("render-process-gone", failed);
    void view.webContents.loadURL(approvalUrl).catch(failed);
  }
}

function currentCodeApproval(event: Electron.IpcMainInvokeEvent) {
  const current = codeApprovalView;
  if (!current || event.sender !== current.view.webContents) return null;
  trustedContents(event, current.view.webContents, approvalUrl);
  const request = parallel.lanes.inlineApproval(current.run);
  if (current.run !== openCodeRunKey || !request || request.id !== current.id || !request.inlineCodeApproval ||
      closing || signingOut || suspended) throw new Error("This Code request is no longer open.");
  return { request, current };
}

function onWorkerMessage(event: WorkerEvent) {
  if (event.type === "code-plugin") { void replyToCodePlugin(event); return; }
  if (event.type === "git-action") { void replyToGitAction(event); return; }
  if (event.type === "code-plugin-cancel") {
    const scope = codePluginScope;
    if (scope?.runId === event.runId && scope.active?.requestId === event.requestId) scope.active.controller.abort();
    return;
  }
  if (event.type === "browser-snapshot") { void finishForegroundTool(replyToBrowserSnapshot(event)); return; }
  if (event.type === "browser-agent") { void finishForegroundTool(browserAgent.handle(event)); return; }
  if (event.type === "computer-agent") { void finishForegroundTool(computer.host.handle(event)); return; }
  if (event.type === "terminal-read") { replyToTerminalRead(event); return; }
  if (event.type === "queue-result") {
    if (pendingQueue?.requestId === event.requestId) {
      pendingQueue.resolve(event.ok && event.runId === (openCodeRunKey ?? runId) && event.runId !== discardedRunId);
      pendingQueue = null;
    }
    return;
  }
  if (event.type === "follow-up-queued") {
    if (pendingFollowUp?.requestId === event.requestId) {
      pendingFollowUp.resolve(event.queued && event.runId === (openCodeRunKey ?? runId) && event.runId !== discardedRunId);
      pendingFollowUp = null;
    }
    return;
  }
  if (event.type === "change-diff" || event.type === "command-detail" || event.type === "recovery-detail") {
    if (pendingInspection?.id === event.requestId) pendingInspection.settle(event);
    return;
  }
  if (event.type === "change-undone" || event.type === "history-deleted" || event.type === "history-compacted" ||
      event.type === "rewind-planned" || event.type === "history-rewound" || event.type === "history-forked" ||
      event.type === "review-turn" || event.type === "review-reverted" || event.type === "review-finished" || event.type === "git-drafted") {
    if (pendingMutation?.id === event.requestId) pendingMutation.settle(event);
    return;
  }
  if (event.type === "catalog" || event.type === "catalog-failed") {
    if (event.requestId !== catalogRequest) return;
    catalogRequest = null;
    canRestartWorker = true;
    state.models = event.type === "catalog" ? event.models : [];
    state.codeCatalog = event.type === "catalog" ? "ready" : event.reason === "plan" ? "planRequired" : "failed";
  } else if (event.runId === runId) {
    const discarded = event.runId === discardedRunId;
    if (discarded && event.type !== "finished") return;
    if ("task" in event && state.task?.worktree?.path === event.task.root) event.task.worktree = state.task.worktree;
    if ("task" in event && event.task.entries.some((entry) => entry.role === "event" && entry.notice === "remoteLost")) remoteHost.markLost();
    if (event.type === "approval") {
      if (state.task?.status === "stopping") return;
      // Allow all: the environment request is answered here without the card (owner decision 2026-12-07), when this process's own
      // mode is Allow all as well; the values come from this process's environment, never from the window.
      if (event.request.envGrant && event.request.envGrantAuto && permissionHost.current === "allow_all") {
        send({ type: "answer", runId: event.runId, decision: { id: event.request.id, action: "once" }, envValues: readGrantedValues(event.request.envGrant.names).values });
        return;
      }
      // While other tasks run too, the card says which task it is from.
      const card: ApprovalRequest = parallel.lanes.busy() && state.task
        ? { ...event.request, task: { title: state.task.title, folder: state.task.root, kind: "foreground" } } : event.request;
      if (pending || approvalWindow) foregroundWaiting = { runId: event.runId, request: card };
      else showForegroundApproval(event.runId, card);
    } else if (event.type === "finished") {
      pendingFollowUp?.resolve(false);
      pendingFollowUp = null;
      pendingQueue?.resolve(false);
      pendingQueue = null;
      if (discarded) discardTransientTask(event.task);
      const reverse = pendingCliContinuation;
      pendingCliContinuation = undefined;
      if (DESKTOP_FIXTURE_ALLOWED && !discarded && reverse) {
        try { if (startCliContinuation(reverse, event.task)) return; }
        catch { /* An unavailable checkpoint leaves the verified API refusal in place. */ }
      }
      if (DESKTOP_FIXTURE_ALLOWED && !discarded && pendingNativeHistory && event.task.id) {
        if (event.task.status === "unknown" && event.task.nativeSession?.turnId === pendingNativeHistory.previousTurn) {
          event.task.nativeSession = undefined;
          event.task.canCheckRecovery = false;
        }
        try {
          savePendingNativeHistory(pendingNativeHistory, event.task, false);
          if (startCappedContinuation(pendingNativeHistory, event.task)) return;
        }
        catch {
          event.task.canResume = false;
          event.task.canCheckRecovery = false;
          event.task.entries.push(desktopCodeNotice("unreadableCheckpoint"));
        }
      }
      pendingNativeHistory = undefined;
      if (activeContinuation && !discarded) event.task = continuationView(activeContinuation, event.task);
      if (activeCliContinuation && !discarded) event.task = cliContinuationView(activeCliContinuation, event.task);
      activeContinuation = undefined;
      activeCliContinuation = undefined;
      state.task = discarded ? null : event.task;
      state.busy = false;
      runId = null;
      discardedRunId = null;
      clearForegroundApproval();
      parallel.lanes.tick();
      refreshHistory();
      if (!discarded) void generateSavedCodeTitle(state.task);
      if (!discarded) void pullLinker.flush(event.task.id);
      if (!discarded) {
        notifyCodeResult(event.task.status);
        finishIndependentReview(event.task, event.independentReview);
      }
      // A Code connection change that waited for this task (or the discarded task's own account clear) happens now.
      if (browserSession && !fixture && ((discarded && !linkedCode) || codeConnectionSwitchPending())) syncCodeConnection(browserSession);
      if (closing && !parallel.lanes.busy()) app.quit();
    } else {
      const task = activeContinuation ? continuationView(activeContinuation, event.task)
        : activeCliContinuation ? cliContinuationView(activeCliContinuation, event.task) : event.task;
      state.task = state.task?.status === "stopping" ? { ...task, status: "stopping", streamingAnswer: undefined } : task;
      if (DESKTOP_FIXTURE_ALLOWED) checkpointNativeTurn(activeCliContinuation ? event.task : state.task);
    }
  }
  broadcast();
}

function startCliContinuation(record: NonNullable<typeof pendingCliContinuation>, api: Task) {
  const { approval, project, mode } = record;
  const { destination, transfer } = approval.settings;
  const connection = codeConnection();
  const scope = currentHistoryScope();
  const readOnly = mode !== "agent";
  if (!worker || !connection || connection !== fixture || !scope || projectRoot !== project || !codexRunFixture?.allowSavedHistory ||
      !api.id || !api.savedLocally || api.readOnly !== readOnly || (!readOnly && !codexRunFixture.allowFileEdits) ||
      api.root !== project.path || api.status !== "blocked" ||
      api.execution?.executionMode !== "tomverse_api" || api.quota?.source !== "tomverse_api" || api.pendingFollowUp ||
      (readOnly && api.changes.length) || state.task?.status === "stopping" || state.codeExecutionPreference !== "tomverse_api" ||
      approval !== state.codeFallback || approval.scope !== codeFallbackScope() || approval.settings.automaticFrom !== "tomverse_api" ||
      suspended || closing || signingOut || invalidatingSession || choosing || state.update.stage === "installing" ||
      destination?.executionMode !== "provider_cli" || destination.provider !== "openai" ||
      destination.model !== codexRunFixture.model || destination.version !== codexRunFixture.version ||
      !codeFallbackModelAvailable(destination, state.models, state.codeFallbackCliModels)) return false;
  assertProjectRoot(project);
  const directory = apiCliDirectory(scope.home, api.id);
  if (existsSync(directory)) return false;
  const source = codeCliContinuation.parse({ segmentId: randomUUID(), requestId: api.quota.requestId,
    provider: destination.provider, model: destination.model, version: destination.version, transfer });
  const task: Task = { id: api.id, root: api.root, title: api.title, status: "starting",
    entries: [{ role: "user", text: api.title }], execution: codexFixtureExecution, effort: api.effort,
    changes: [], checks: [], transmission: [], savedLocally: true, readOnly };
  saveApiCliHistory(directory, task, mode, source, true);
  send({ type: "start-codex-fixture", runId: source.segmentId, project, fixture: codexRunFixture,
    prompt: api.title, mode, clientVersion: app.getVersion(), protectedRoot: app.getPath("userData"), connectionKey: connection.key,
    history: { id: api.id, directory }, apiSource: { ...source, scope, connection } });
  pendingNativeHistory = { home: directory, mode, apiSource: source };
  activeCliContinuation = { ...api, cliContinuation: { ...source, sourceModel: api.model, stage: "checking" } };
  runId = source.segmentId;
  pending = null;
  dismissApproval();
  state.task = { ...activeCliContinuation, status: "starting" };
  broadcast();
  return true;
}

function cliContinuationView(api: Task, cli: Task): Task {
  const source = api.cliContinuation;
  if (!source) return api;
  const transmission = cli.transmission.length ? cli.transmission : api.transmission;
  const apiUsage = cli.apiUsage ?? api.apiUsage;
  if (!cli.nativeSession) {
    const waiting = cli.status === "starting" || cli.status === "running" || cli.status === "stopping";
    return { ...api, status: waiting || cli.status === "unknown" ? cli.status : api.status, transmission, apiUsage,
      canResume: false, canCheckRecovery: false,
      cliContinuation: { ...source, stage: waiting ? "checking" : "unavailable" } };
  }
  const plan = api.plan ? {
    activeId: cli.plan?.activeId ? `cli:${cli.plan.activeId}` : null,
    analysis: cli.plan ? cli.plan.analysis : api.plan.analysis,
    proposalOnly: cli.plan?.proposalOnly ?? api.plan.proposalOnly,
    items: [...api.plan.items, ...(cli.plan?.items ?? []).map((row) => ({ ...row, id: `cli:${row.id}` }))],
  } : cli.plan;
  return { ...cli, title: api.title, plan, effort: api.effort, transmission, apiUsage, references: api.references, checks: [...api.checks, ...cli.checks],
    changes: [...api.changes, ...cli.changes.map((change) => ({ ...change, id: `codex:${change.id}` }))],
    entries: [...api.entries, ...cli.entries.filter(({ role }, index) => (index !== 0 || role !== "user") && (role !== "plan" || !api.plan))],
    canResume: false, cliContinuation: { ...source, stage: "started" } };
}

function startCappedContinuation(record: NonNullable<typeof pendingNativeHistory>, task: Task) {
  const { approval } = record;
  const project = projectRoot;
  const connection = codeConnection();
  const scope = currentHistoryScope();
  const settings = approval?.settings;
  const destination = settings?.destination;
  const provider = nativeFixtureExecution.provider;
  if ((provider !== "openai" && provider !== "anthropic") || !approval || approval !== state.codeFallback || approval.scope !== codeFallbackScope() || !worker ||
      !connection || connection !== fixture || !project || !scope || currentNativeHistoryHome(scope) !== record.home ||
      state.task?.status === "stopping" || state.codeExecutionPreference !== "provider_cli" || suspended || closing ||
      signingOut || invalidatingSession || choosing || state.update.stage === "installing" ||
      !task.id || task.root !== project.path || !task.savedLocally || task.status !== "blocked" ||
      task.execution?.executionMode !== "provider_cli" || task.execution.provider !== provider ||
      task.quota?.source !== (provider === "openai" ? "codex" : "claude_code") || !task.nativeSession || task.pendingFollowUp ||
      (record.mode === "agent" ? !codexRunFixture?.allowFileEdits || task.readOnly : !task.readOnly || task.changes.length > 0) ||
      task.plan?.items.some((row) => row.evidence.some((item) => item.state === "running" || item.state === "unconfirmed")) ||
      destination?.executionMode !== "tomverse_api" || !destination.model || !settings?.apiCreditCap ||
      !codeFallbackModelAvailable(destination, state.models, state.codeFallbackCliModels)) return false;
  assertProjectRoot(project);
  const segmentId = randomUUID();
  const continuation = codeContinuation.parse({ segmentId, model: destination.model,
    maximumKeyCreditCap: settings.apiCreditCap, transfer: settings.transfer });
  saveNativeHistory(record.home, task, record.mode, false, continuation);
  const saved = readNativeHistory(record.home, task.id, project.path, provider);
  if (saved?.continuation?.segmentId !== segmentId) return false;
  const view = { ...continuation, source: task.nativeSession, stage: "checking" as const };
  const source: Task = { ...restoredNativeTask(saved), continuation: view };
  try {
    send({ type: "start", runId: segmentId, project, scope, protectedRoot: app.getPath("userData"), connection,
      input: { prompt: task.title, model: continuation.model, mode: record.mode, effort: task.effort ?? "default", saveHistory: true },
      references: [], preference: "tomverse_api",
      continuation: { ...continuation, taskId: task.id, sourceHome: record.home, sourceProvider: provider } });
  } catch {
    task.continuation = { ...view, stage: "unavailable" };
    return false;
  }
  pendingNativeHistory = undefined;
  activeContinuation = source;
  runId = segmentId;
  pending = null;
  dismissApproval();
  state.task = { ...source, status: "starting" };
  broadcast();
  return true;
}

function continuationView(source: Task, api: Task): Task {
  const continuation = source.continuation;
  if (!continuation) return api;
  if (api.execution?.executionMode !== "tomverse_api") {
    return { ...source, continuation: { ...continuation, stage: "unavailable" } };
  }
  const plan = source.plan && api.plan ? {
    activeId: api.plan.activeId ? `api:${api.plan.activeId}` : null,
    analysis: api.plan.analysis,
    proposalOnly: source.plan.proposalOnly ?? api.plan.proposalOnly,
    items: [...source.plan.items, ...api.plan.items.map((row) => ({ ...row, id: `api:${row.id}` }))],
  } : api.plan ?? source.plan;
  const apiEntries = api.entries.filter(({ role }, index) => (index !== 0 || role !== "user") && (role !== "plan" || !source.plan));
  const entries = [...source.entries, ...apiEntries];
  return { ...api, title: source.title, entries, plan, references: source.references, nativeRuns: source.nativeRuns, changes: [
    ...source.changes.map((change) => ({ ...change, id: `codex:${change.id}` })), ...api.changes,
  ], continuation: { ...continuation, stage: "started" } };
}

function savePendingNativeHistory(record: NonNullable<typeof pendingNativeHistory>, task: Task, starting: boolean) {
  if (record.apiSource) saveApiCliHistory(record.home, task, record.mode, record.apiSource, starting);
  else saveNativeHistory(record.home, task, record.mode, starting);
}

function checkpointNativeTurn(task: Task, force = false) {
  const record = pendingNativeHistory;
  const turn = task.nativeSession?.turnId;
  if (!record || !task.id || !turn || turn === record.previousTurn) return;
  const plan = JSON.stringify([task.plan, task.changes, task.nativeRuns]);
  if (!force && turn === record.checkpointedTurn && plan === record.checkpointedPlan) return;
  try {
    savePendingNativeHistory(record, task, true);
    record.checkpointedTurn = turn;
    record.checkpointedPlan = plan;
  } catch { /* The startup checkpoint still blocks an implicit retry. */ }
}

const codeMemoryDirectory = () => join(app.getPath("userData"), "code-memory");
const codeSandboxDirectory = () => join(app.getPath("userData"), "code-sandbox");
const remoteSettingsDirectory = () => join(app.getPath("userData"), "remote-projects");
/** The empty local folders that stand for remote projects (outside the app's data folder, which no project may be in). */
const remoteShadowDirectory = () => join(DESKTOP_FIXTURE_ALLOWED && fixture ? dirname(app.getPath("userData")) : app.getPath("appData"), "Tomverse Desktop Remote Projects");
setRemoteShadowBase(remoteShadowDirectory());
const remoteSshFixture = () => (DESKTOP_FIXTURE_ALLOWED ? fixture?.sshFixture : undefined);
const remoteWorkerEnvironment = () => ({
  TOMVERSE_DESKTOP_REMOTE_PROJECTS: remoteShadowDirectory(), TOMVERSE_DESKTOP_REMOTE_SETTINGS: remoteSettingsDirectory(),
  TOMVERSE_DESKTOP_SSH_ENV: sshEnvironmentForRuntime(),
  ...(remoteSshFixture() ? { TOMVERSE_DESKTOP_SSH_FIXTURE: JSON.stringify(remoteSshFixture()) } : {}),
});

const remoteHost = createRemoteProjectHost({
  settingsDirectory: remoteSettingsDirectory,
  runner: () => sshRunnerFor({ forwardedEnvironment: sshEnvironmentForRuntime(), fixture: remoteSshFixture() }),
  sandboxOn: () => readCodeSandboxSettings(codeSandboxDirectory()).mode !== "off",
  canChange: () => !state.busy && !pendingMutation && !choosing && !closing && !signingOut && !suspended,
  open: (project) => chooseRemote(project),
  current: () => (projectRoot?.remote ? { project: projectRoot, target: projectRoot.remote } : null),
  changed: () => broadcast(),
});

const delegationOwner = () => browserSession ? "account:" + browserSession.accountId : "device";
const remoteDelegations = createDelegations((grant) => {
  if (grant.kind === "ssh") {
    try { worker?.postMessage({ type: "revoke-ssh-delegation", id: grant.id, expiresAt: grant.expiresAt } satisfies WorkerCommand); }
    catch { /* The process has already ended. */ }
    if (projectRoot?.remote?.destination === grant.destination &&
        projectRoot.remote.port === grant.port && projectRoot.remote.folder === grant.folder && state.busy) stop();
  }
  broadcast();
});
const activeRemoteDelegation = (project: ProjectRoot) => project.remote && remoteHost.enabled()
  ? remoteDelegations.ssh(delegationOwner(), project.remote) : null;

async function changeDelegation(input: z.infer<typeof delegationAction>) {
  if (input.action === "revoke") {
    remoteDelegations.revoke(input.kind);
    return "revoked" as const;
  }
  const owner = mainWindow;
  if (!owner || owner.isDestroyed() || state.busy || pendingMutation || choosing || confirmingMutation ||
      signingOut || closing || suspended) return "unavailable" as const;
  const request = input.request;
  const session = chatSession.signal;
  const account = delegationOwner();
  const current = () => !session.aborted && account === delegationOwner() && !owner.isDestroyed() &&
    owner === mainWindow && !state.busy && !closing && !signingOut && !suspended;
  const language = state.language ?? "en";
  const copy = codeDelegationCopy[language];
  confirmingMutation = true;
  try {
    if (!remoteHost.enabled()) return "unavailable" as const;
    const target = parseRemoteTarget({ destination: request.account + "@" + request.host, folder: request.folder, port: request.port });
    const probe = (await remoteHost.run({ action: "test", target })).result;
    if (!current() || !probe?.ok) return "unavailable" as const;
    const real = parseRemoteTarget({ ...target, folder: probe.folder });
    const operations = [copy.read, ...(request.operations.write ? [copy.write] : []), ...(request.operations.command ? [copy.command] : [])];
    const result = await dialog.showMessageBox(owner, { type: "warning", title: copy.title,
      message: copy.confirmSsh, detail: [targetLabel(real), real.folder, ...operations, copy.duration(request.minutes),
        ...(request.operations.command ? [copy.commandDetail] : [])].join("\n"),
      buttons: [nativeCopy().cancel, copy.grant], cancelId: 0, defaultId: 0, noLink: true });
    if (result.response !== 1) return "cancelled" as const;
    if (!current() || !remoteHost.enabled()) return "unavailable" as const;
    const open = projectRoot?.remote;
    if (open?.destination !== real.destination || open.port !== real.port || open.folder !== real.folder) {
      const opened = (await remoteHost.run({ action: "open", target: real })).result;
      if (!current() || !opened?.ok || opened.folder !== real.folder) return "unavailable" as const;
    }
    remoteDelegations.set({ kind: "ssh", id: randomUUID(), ...real, operations: request.operations, expiresAt: Date.now() + request.minutes * 60_000 }, account);
    broadcast();
    return "granted" as const;
  } catch {
    return "unavailable" as const;
  } finally {
    confirmingMutation = false;
  }
}

/** Makes a remote project the open project. There is no folder to look at on this computer and no Git project: the worktree choice is not offered. */
async function chooseRemote(project: ProjectRoot) {
  if (!project.remote || state.busy || pendingMutation || choosing) return false;
  choosing = true;
  try {
    assertProjectRoot(project);
    if (state.root !== project.path || projectRoot?.identity !== project.identity) {
      codeReferences.clear();
      ownedCopies.clear();
      referenceDraft++;
      workspaceHandoff = null;
      // Allow all never follows the person to another project, a remote one included.
      lowerForNextProject();
    }
    projectRoot = project;
    parallel.permissionChanged();
    codeGitProject = null;
    codeWorktreeDraft = undefined;
    state.root = project.path;
    state.project = `${project.remote.destination}:${project.remote.folder}`;
    discardTransientTask(state.task);
    state.task = null;
    refreshHistory();
    broadcast();
    return true;
  } finally {
    choosing = false;
  }
}

function codeProjectOwner() {
  const connection = codeConnection();
  return connection && linkedCode?.connection === connection ? linkedCode.accountId : browserSession?.accountId ?? null;
}

/**
 * Allow all never carries over to the next project. Running tasks hear the new selection once it is made: telling them
 * now, while their own project is still selected, would record this step as that project's mode and lower a task that
 * keeps its own grant while another project is open (permissionForLane).
 */
function lowerForNextProject() {
  if (permissionHost.current !== "allow_all") return;
  permissionHost.applyProjectMode("ask");
  worker?.postMessage(currentPermissionMessage());
}

function setProjectPermissionMode(mode: PermissionModeId) {
  permissionHost.applyProjectMode(mode);
  worker?.postMessage(currentPermissionMessage());
  parallel.permissionChanged();
}

const canChangeCodeProject = () => (!state.busy || !!openCodeRunKey || canBackgroundApiRun()) && !pendingMutation && !choosing && !closing && !signingOut && !suspended;

/** The register of Code projects (Desktop > Code > project picker): per account, on this computer only. */
const codeProjectHost = createCodeProjectHost({
  file: () => {
    const owner = codeProjectOwner();
    return owner || fixture ? codeProjectFile(app.getPath("userData"), owner) : null;
  },
  now: () => Date.now(),
  newId: () => randomUUID(),
  canChange: canChangeCodeProject,
  pickFolder: async (kind) => {
    if (fixture) return kind === "parent" ? fixture.projectParent ?? fixture.root : fixture.projectFolders?.shift() ?? fixture.root;
    if (!mainWindow) return null;
    const copy = desktopCodeProjectsCopy[state.language ?? "en"];
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: kind === "parent" ? copy.dialogParent : kind === "relocate" ? copy.dialogRelocate : copy.dialogExisting,
      properties: kind === "parent" ? ["openDirectory", "createDirectory"] : ["openDirectory"],
    });
    return picked.filePaths[0] ?? null;
  },
  open: (folder, restorePermission) => chooseRoot(folder, restorePermission),
  current: (verifyIdentity) => {
    if (!projectRoot || projectRoot.remote) return null;
    if (verifyIdentity) try { assertProjectRoot(projectRoot); } catch { return null; }
    return projectRoot.path;
  },
  currentIdentity: () => projectRoot && !projectRoot.remote ? codeProjectPermissionIdentity(projectRoot) : null,
  refreshHistory,
  permission: () => permissionHost.current,
  setPermission: setProjectPermissionMode,
  historyFolders: () => {
    const connection = codeConnection();
    if (!connection) return null;
    const owner = linkedCode?.connection === connection ? linkedCode.accountId : null;
    return foldersFromHistory(app.getPath("userData"), (folder) => {
      const scope = codeHistoryScope(app.getPath("userData"), owner, bindProjectRoot(folder), connection);
      return [scope.home, scope.legacyHome];
    });
  },
  wslList: async () => (fixture?.wslDistributions ? new TextEncoder().encode(fixture.wslDistributions.join("\n")) : runWslList()),
  platform: process.platform,
  changed: () => broadcast(),
});

/** One Code runtime process. The open task and every task that runs next to it each get one of their own. */
function forkRunner() {
  // The system and profile names a CLI and its tools need (provider-cli-exec.ts): without APPDATA and HOME, `gh` in a CLI's shell found no sign-in.
  const env = runtimeProcessEnvironment(process.env);
  const child = utilityProcess.fork(join(__dirname, "runner-process.cjs"), [], {
    env: { ...env, TOMVERSE_DESKTOP_PROJECT_LOCKS: codeProjectLocks(), TOMVERSE_DESKTOP_CODE_MEMORY: codeMemoryDirectory(), ...extensionWorkerEnv(),
      TOMVERSE_DESKTOP_GIT_AGENT_SWITCH: gitIntegration.switchFile, TOMVERSE_DESKTOP_CODE_SANDBOX: codeSandboxDirectory(), ...remoteWorkerEnvironment() },
    stdio: "ignore", serviceName: "Tomverse Code Runtime",
  });
  // The Desktop session's token reaches a runtime only as a message, before any task: never its environment (above).
  codeRuntimes.add(child);
  child.once("exit", () => codeRuntimes.delete(child));
  child.postMessage(codeSessionMessage());
  return child;
}

/**
 * What every Code runtime is told about the Desktop session (host/code-session.ts): the token in force for the
 * session connection's identity, or null -- signed out, signing out, expired, another account, or no session
 * connection at all. Sent on every renewal and every change, so a runtime never keeps a token the app has dropped.
 */
function codeSessionMessage(): WorkerCommand {
  const linked = linkedCode?.connection.session ? linkedCode : null;
  const session = browserSession;
  const token = codeToken;
  const live = !!linked && !!session && session.accountId === linked.accountId && !signingOut && !invalidatingSession &&
    !!token && token.accountId === linked.accountId && token.expiresAt > Date.now();
  return { type: "desktop-session", identity: linked?.connection.key ?? "", token: live ? token.token : null };
}

/**
 * A fresh Code token for the session connection, asked for with the session token in force. Done when Code adopts the
 * session, after every renewal of the session token and before the current Code token runs out; one request at a time.
 */
function refreshCodeToken(owner: StoredDesktopSession): Promise<boolean> {
  if (codeTokenRequest) return codeTokenRequest;
  const linked = linkedCode;
  if (!linked?.connection.session || linked.accountId !== owner.accountId || browserSession !== owner || signingOut) return Promise.resolve(false);
  const request = (async () => {
    try {
      const minted = await requestCodeToken(owner.accessToken, AbortSignal.timeout(10_000), accountOrigin);
      if (linkedCode !== linked || browserSession?.accountId !== owner.accountId || signingOut || invalidatingSession) return false;
      codeToken = { accountId: owner.accountId, ...minted };
      pushCodeSession();
      return true;
    } catch {
      return false;
    } finally {
      codeTokenRequest = null;
    }
  })();
  codeTokenRequest = request;
  return request;
}

const codeTokenDue = () => !!linkedCode?.connection.session && (!codeToken || codeToken.accountId !== linkedCode.accountId ||
  codeToken.expiresAt - Date.now() <= 60_000);

function pushCodeSession() {
  const message = codeSessionMessage();
  for (const child of codeRuntimes) {
    try { child.postMessage(message); } catch { /* The runtime ended. */ }
  }
}

/**
 * Code on the signed-in Desktop session, when the server says so (desktopCodeSession): no Code key is connected or
 * used. The switch happens only while no task depends on the current connection; the stored Code key file is removed,
 * and the key itself stays valid on the server for the person's other tools.
 */
function adoptCodeSession(owner: StoredDesktopSession) {
  if (fixture || browserSession !== owner || signingOut || invalidatingSession || closing) return;
  if (linkedCode?.connection.session && linkedCode.accountId === owner.accountId) {
    if (state.codeKey.stage !== "account") state.codeKey = { stage: "account" };
    pushCodeSession();
    return;
  }
  if (state.busy || pendingMutation || parallel.lanes.busy()) return;
  linkAttempt?.abort();
  linkAttempt = null;
  pendingInspection?.settle(null);
  codeReferences.clear();
  ownedCopies.clear();
  referenceDraft++;
  workspaceHandoff = null;
  const linked = { accountId: owner.accountId, connection: codeSessionConnection(owner.accountId, accountOrigin ?? DESKTOP_LIVE_ORIGIN) };
  linkedCode = linked;
  codeToken = null;
  state.codeKey = { stage: "account" };
  void codeKeyVault(owner.accountId).clear().catch(() => {});
  pushCodeSession();
  discardTransientTask(state.task);
  state.task = null;
  refreshHistory();
  state.models = [];
  state.codeCatalog = "loading";
  void refreshCodeToken(owner).then(() => {
    if (linkedCode !== linked) return;
    requestCodeCatalog();
    broadcast();
  });
}

/** The server stopped offering Code on the session: back to the Code key path, once no task depends on the session. */
function dropCodeSession() {
  if (!linkedCode?.connection.session || state.busy || pendingMutation || parallel.lanes.busy()) return;
  pendingInspection?.settle(null);
  codeReferences.clear();
  ownedCopies.clear();
  referenceDraft++;
  workspaceHandoff = null;
  linkedCode = null;
  codeToken = null;
  state.codeKey = { stage: "missing" };
  pushCodeSession();
  discardTransientTask(state.task);
  state.task = null;
  refreshHistory();
  requestCodeCatalog();
}

/** The server's answer and Code's connection disagree: a switch adoptCodeSession or dropCodeSession put off while busy. */
function codeConnectionSwitchPending() {
  const capabilities = state.capabilities;
  if (fixture || !capabilities || !browserSession) return false;
  return capabilities.codeSession ? !(linkedCode?.connection.session && linkedCode.accountId === browserSession.accountId)
    : !!linkedCode?.connection.session;
}

/** Code's connection for this account: the session where the server offers it, else a stored Code key (older servers). */
function syncCodeConnection(owner: StoredDesktopSession) {
  if (fixture || browserSession !== owner || signingOut || closing) return;
  const capabilities = state.capabilities;
  if (capabilities?.codeSession) {
    adoptCodeSession(owner);
    return;
  }
  // Unknown capabilities (the read failed) change nothing; a server that answered without the signal does.
  if (capabilities && linkedCode?.connection.session) dropCodeSession();
  if (!linkedCode) void restoreCodeKey(owner);
}

function bootWorker(keepCatalog = false) {
  const child = forkRunner();
  worker = child;
  child.postMessage(permissionHost.runtimeMessage());
  child.on("message", onWorkerMessage);
  child.once("exit", () => {
    if (worker !== child) return;
    worker = null;
    pendingFollowUp?.resolve(false);
    pendingFollowUp = null;
    pendingQueue?.resolve(false);
    pendingQueue = null;
    pendingInspection?.settle(null);
    pendingMutation?.settle(null);
    clearForegroundApproval();
    catalogRequest = null;
    state.models = [];
    state.codeCatalog = codeConnection() ? "failed" : "unavailable";
    const interrupted = runId ? state.task : null;
    if (interrupted) {
      interrupted.status = "unknown";
      interrupted.streamingAnswer = undefined;
      interrupted.pendingFollowUp = undefined;
      interrupted.canResume = false;
      if (interrupted.continuation?.stage === "checking") interrupted.continuation.stage = "unavailable";
      if (interrupted.cliContinuation?.stage === "checking") interrupted.cliContinuation.stage = "unavailable";
      if (DESKTOP_FIXTURE_ALLOWED && !activeCliContinuation) checkpointNativeTurn(interrupted, true);
    }
    pendingNativeHistory = undefined;
    activeContinuation = undefined;
    pendingCliContinuation = undefined;
    activeCliContinuation = undefined;
    runId = null;
    discardedRunId = null;
    state.busy = false;
    refreshHistory();
    if (interrupted) {
      const restored = interrupted.id && interrupted.savedLocally ? readTaskHistory(interrupted.id) : null;
      state.task = restored ?? { ...interrupted, canCheckRecovery: false };
      state.task.entries.push(desktopCodeNotice("processExited"));
    }
    if (closing && !parallel.lanes.busy()) app.quit();
    else if (!closing && canRestartWorker) {
      canRestartWorker = false;
      bootWorker();
    }
    if (browserSession && !linkedCode && !fixture) syncCodeConnection(browserSession);
    broadcast();
  });
  if (DESKTOP_FIXTURE_ALLOWED && fixture) send({ type: "clean-deleted-history", protectedRoot: app.getPath("userData") });
  if (!keepCatalog || !state.models.length) requestCodeCatalog(keepCatalog);
}

function requestCodeCatalog(keepVisible = false) {
  const connection = codeConnection();
  catalogRequest = worker && connection ? randomUUID() : null;
  if (!keepVisible || !catalogRequest) state.models = [];
  state.codeCatalog = catalogRequest ? "loading" : connection ? "failed" : "unavailable";
  if (catalogRequest && connection) send({ type: "catalog", requestId: catalogRequest, connection });
}

function retryCodeCatalog(refresh = false) {
  if (!codeConnection() || state.busy || state.codeCatalog === "loading" || (!refresh && state.models.length) ||
      signingOut || invalidatingSession || linkAttempt || suspended || closing || state.update.stage === "installing") return;
  if (browserSession && codeTokenDue()) {
    const linked = linkedCode;
    state.codeCatalog = "loading";
    void refreshCodeToken(browserSession).then(() => {
      if (linkedCode !== linked) return;
      if (worker) requestCodeCatalog(refresh);
      else bootWorker();
      broadcast();
    });
    broadcast();
    return;
  }
  if (worker) requestCodeCatalog(refresh);
  else bootWorker();
  broadcast();
}

/** Opens a folder of the register as the project. The folder dialogs are the register's (code-project-host.ts). */
async function chooseRoot(target: string, restorePermission: () => void) {
  if (!target || !canChangeCodeProject()) return false;
  choosing = true;
  const session = chatSession.signal;
  try {
    const chosen = target;
    const project = bindProjectRoot(chosen);
    const root = project.path;
    const protectedRoot = await realpath(app.getPath("userData"));
    const folder = relative(root, protectedRoot);
    if (!folder || (!folder.startsWith("..") && !isAbsolute(folder))) throw new Error("Choose a project outside the app data directory.");
    const reverse = relative(protectedRoot, root);
    if (!reverse || (!reverse.startsWith("..") && !isAbsolute(reverse))) throw new Error("Choose a project outside the app data directory.");
    const git = await readGitProject(project);
    if (session.aborted || closing || signingOut || suspended || pendingMutation) return false;
    assertProjectRoot(project);
    if (!leaveCodeConversation()) return false;
    const projectChanged = state.root !== root || projectRoot?.identity !== project.identity;
    if (projectChanged) {
      lowerForNextProject();
      codeReferences.clear();
      ownedCopies.clear();
      referenceDraft++;
      workspaceHandoff = null;
    }
    projectRoot = project;
    codeGitProject = git;
    codeWorktreeDraft = undefined;
    state.root = root;
    state.project = basename(root);
    restorePermission();
    parallel.permissionChanged();
    discardTransientTask(state.task);
    state.task = null;
    refreshHistory();
    broadcast();
    return projectChanged;
  } finally {
    choosing = false;
  }
}

/** An image pasted into the Code composer: saved in the project's attachment folder and attached like a chosen file. */
async function pasteCodeImage(input: z.infer<typeof codePastedImage>) {
  const root = state.root;
  const project = projectRoot;
  const connection = codeConnection();
  const namespace = workspaceNamespace();
  const session = chatSession.signal;
  if (!root || !project || project.remote || !namespace || state.busy || signingOut || closing) {
    throw new Error("Open a Code project of this computer to attach an image.");
  }
  if (codeReferences.size >= MAX_CODE_REFERENCES) return { references: [...codeReferences.values()], rejected: 1 };
  assertProjectRoot(project);
  // The draft this image was pasted into: a sign-out, another account, project or task meanwhile gets nothing of it.
  // A task started meanwhile cleared the draft (a new generation) or is running: either way the image is dropped.
  const draft = referenceDraft;
  const stillDraft = () => projectRoot === project && state.root === root && workspaceNamespace() === namespace && codeConnection() === connection &&
    referenceDraft === draft && !state.busy && !session.aborted && !signingOut && !closing;
  const workspace = new Workspace(root, [app.getPath("userData")]);
  let saved: string | undefined;
  let rejected = 0;
  try {
    saved = relative(root, await savePastedImage(root, input)).split(sep).join("/");
    const reference = workspace.reference(saved);
    if (!stillDraft()) throw new Error("The Code project changed.");
    // The name is the app's own (date and a sanitized stem); with a Code key it is also kept free of that key.
    if (connection && cleanText(reference.path, connection.key) !== reference.path) throw new Error("The image cannot be attached.");
    const id = randomUUID();
    codeReferences.set(id, { id, ...reference });
    ownedCopies.add(id);
  } catch (error) {
    if (saved) await discardAttachmentCopy(workspace, saved).catch(() => {});
    if (!stillDraft()) throw error;
    rejected++;
  }
  return { references: [...codeReferences.values()], rejected };
}

async function chooseCodeReferences(kind: CodeReference["kind"]) {
  const root = state.root;
  const project = projectRoot;
  const namespace = workspaceNamespace();
  const window = mainWindow;
  const session = chatSession.signal;
  const connection = codeConnection();
  if (!root || !project || project.remote || !namespace || !connection || !window || window.isDestroyed() || state.busy || choosing || signingOut || closing) {
    throw new Error("Open a connected Code project of this computer to attach files or folders.");
  }
  choosing = true;
  try {
    assertProjectRoot(project);
    const copy = nativeCopy();
    const { filePaths, canceled } = await dialog.showOpenDialog(window, {
      defaultPath: root,
      title: kind === "file" ? copy.attachFiles : copy.attachFolders,
      properties: [kind === "file" ? "openFile" : "openDirectory", "multiSelections"],
    });
    if (window !== mainWindow || window.isDestroyed() || session.aborted || connection !== codeConnection() ||
        namespace !== workspaceNamespace() || signingOut || closing) {
      throw new Error("The Code project changed.");
    }
    let rejected = 0;
    const draft = referenceDraft;
    if (!canceled) {
      assertProjectRoot(project);
      const workspace = new Workspace(root, [app.getPath("userData")]);
      for (const path of filePaths) {
        if (codeReferences.size >= MAX_CODE_REFERENCES) {
          rejected++;
          continue;
        }
        try {
          // A file from outside the project is copied into the project's attachment folder (code-attachments.ts) and attached there.
          const outside = relative(root, path);
          // Outside means a parent step or another drive; a project file named "..notes.txt" is inside.
          const copied = kind === "file" && (/^\.\.(?:[\\/]|$)/.test(outside) || isAbsolute(outside)) ? await copyOutsideFile(root, path) : undefined;
          const copiedPath = copied ? relative(root, copied).split(sep).join("/") : undefined;
          // The copy took a while: a sign-out, another account, project or draft meanwhile gets nothing of it.
          if (copiedPath && (window !== mainWindow || session.aborted || connection !== codeConnection() || namespace !== workspaceNamespace() ||
              projectRoot !== project || referenceDraft !== draft || signingOut || closing)) {
            await discardAttachmentCopy(workspace, copiedPath).catch(() => {});
            throw new Error("The Code project changed.");
          }
          let reference: ReturnType<Workspace["reference"]>;
          try { reference = workspace.reference(copied ?? path); }
          catch (error) {
            if (copiedPath) await discardAttachmentCopy(workspace, copiedPath).catch(() => {});
            throw error;
          }
          if (reference.kind !== kind || !codeReferencePath.safeParse(reference.path).success ||
              cleanText(reference.path, connection.key) !== reference.path) {
            // A copy that cannot be attached is not left behind.
            if (copiedPath) await discardAttachmentCopy(workspace, copiedPath).catch(() => {});
            rejected++;
            continue;
          }
          if ([...codeReferences.values()].some((item) => item.path === reference.path)) {
            if (copiedPath) await discardAttachmentCopy(workspace, copiedPath).catch(() => {});
            continue;
          }
          const id = randomUUID();
          codeReferences.set(id, { id, ...reference });
          if (copied) ownedCopies.add(id);
        } catch {
          rejected++;
        }
      }
    }
    return { references: [...codeReferences.values()], rejected };
  } finally {
    choosing = false;
  }
}

async function previewCodeReference(input: z.infer<typeof codeReferencePreview>) {
  const sourceProject = projectRoot;
  if (!sourceProject || sourceProject.remote || signingOut || closing) return null;
  const session = chatSession.signal;
  const draft = referenceDraft;
  const task = input.source === "task" ? state.task : null;
  const selectedReference = () => input.source === "draft" ? codeReferences.get(input.id)
    : state.task && state.task.id === input.id && state.task.root === task?.root
      ? state.task.references?.find(({ path }) => path === input.path)
        ?? state.task.entries.flatMap((entry) => entry.role === "user" ? entry.references ?? [] : []).find(({ path }) => path === input.path)
      : undefined;
  const reference = selectedReference();
  if (reference?.kind !== "file") return null;
  let project = sourceProject;
  if (task && !same(task.root, sourceProject.path)) {
    const scope = currentHistoryScope();
    const worktree = task.liveCli ? liveCliWorktree(task.root, sourceProject)
      : scope && readManagedWorktree(managedWorktreeHome(scope), task.root);
    if (!worktree || worktree.info.unavailable) return null;
    project = worktree.project;
  }
  try {
    assertProjectRoot(project);
    const image = await readCodeAttachmentPreview(new Workspace(project.path, [app.getPath("userData"), codeProjectLocks()]), reference.path);
    const current = selectedReference();
    if (session.aborted || signingOut || closing || projectRoot !== sourceProject || referenceDraft !== draft ||
        current?.kind !== "file" || current.path !== reference.path) return null;
    assertProjectRoot(project);
    return image;
  } catch {
    return null;
  }
}

/** Copies or saves an attached image the person opened in the viewer. The bytes are read again through the preview checks. */
async function codeReferenceImage(input: z.infer<typeof codeReferenceImageAction>) {
  const owner = mainWindow;
  const image = await previewCodeReference(input.reference);
  if (!image || !owner || owner.isDestroyed()) return false;
  if (input.action === "copy") {
    const picture = nativeImage.createFromBuffer(Buffer.from(image.bytes));
    if (picture.isEmpty()) return false;
    const png = picture.toPNG();
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }) })]);
    return true;
  }
  const extension = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" } as Record<string, string>)[image.mimeType];
  if (!extension) return false;
  const name = input.reference.source === "task" ? basename(input.reference.path) : "image." + extension;
  const session = chatSession.signal;
  const result = await dialog.showSaveDialog(owner, { defaultPath: name, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
  if (result.canceled || !result.filePath || !isAbsolute(result.filePath) || owner !== mainWindow || owner.isDestroyed() || session.aborted || signingOut || closing) return false;
  writeFileAtomic(result.filePath, Buffer.from(image.bytes));
  return true;
}

// Walk the API segments inside this conversation. A journal is usable only under the
// original account, endpoint and project identity, including when reopening a worktree.
function liveApiSegment(cliHome: string | undefined, id: string, scope: HistoryScope | null, root: string, initialProvider?: LiveCliProvider) {
  if (!cliHome) return null;
  const originHome = cliHome;
  let segment = null;
  try {
    for (let sequence = 1; ; sequence++) {
      const home = liveApiHome(originHome, id, sequence);
      const directory = nativeSessionDirectory(home, id);
      if (!existsSync(directory)) break;
      if (!scope) return "unreadable";
      const owner = join(directory, "desktop-scope");
      if (!same(realpathSync(owner), owner) || lstatSync(owner).size !== 64 || readFileSync(owner, "utf8") !== basename(scope.home)) return "unreadable";
      const checkpoint = join(directory, "session.json");
      if (!same(realpathSync(checkpoint), checkpoint) || !lstatSync(checkpoint).isFile()) return "unreadable";
      const source = readNativeHistory(cliHome, id, root, { liveHome: initialProvider ?? null });
      initialProvider = undefined;
      const journal = Journal.read(directory);
      const channelScope = { ...scope, root, ownerHome: scope.home, home };
      if (!source || journal.id !== id || !matchesHistory(journal, channelScope, home)) return "unreadable";
      cliHome = recoveryCliHome(home, id);
      const next = existsSync(cliHome) ? readNativeHistory(cliHome, id, root, { liveHome: null }) : null;
      segment = { storage: home, scope: channelScope, originHome, sequence, cliPrefix: source, status: next?.status ?? journalStatus(journal) };
    }
    return segment;
  } catch { return "unreadable"; }
}

function baseHistoryRecord(id: string | null | undefined) {
  const scope = currentHistoryScope();
  const storage = id && historyStorage.get(id);
  if (!id || !scope || !projectRoot || (storage !== scope.home && storage !== scope.legacyHome)) return null;
  const path = historyWorktreePaths.get(id);
  const worktree = path ? readManagedWorktree(managedWorktreeHome(scope), path) : null;
  if (path && !worktree) return null;
  return { storage, scope: worktree ? managedScope(scope, worktree.project) : scope,
    project: worktree?.project ?? projectRoot, sourceProject: worktree ? projectRoot : undefined, sessionId: id, worktree: worktree?.info };
}

// Follow only validated Desktop checkpoints belonging to this project and connection.
// Each channel writes its own journal, while the sidebar and the user's task ID stay stable.
function historyRecord(id: string | null | undefined) {
  const record = baseHistoryRecord(id);
  const scope = currentHistoryScope();
  if (!id || !scope || !projectRoot) return null;
  const owner = liveHistory.get(id);
  const path = historyWorktreePaths.get(id);
  const worktree = owner && path ? liveCliWorktree(path) : null;
  if (owner && path && !worktree) return null;
  const project = record?.project ?? worktree?.project ?? projectRoot;
  const home = record && record.storage === scope.home ? recoveryCliHome(record.storage, id) : owner && liveHistoryHome(owner);
  const segment = liveApiSegment(home, id, scope, project.path, owner);
  if (segment === "unreadable") return null;
  if (!segment) return record && { ...record, originHome: undefined, sequence: 0, cliPrefix: null };
  return { ...segment, project, sessionId: id, sourceProject: record?.sourceProject ?? (worktree ? projectRoot : undefined), worktree: record?.worktree ?? worktree?.info };
}

function nativeHistoryRecord(id: string) {
  const scope = currentHistoryScope();
  const storage = currentNativeHistoryHome(scope);
  const project = projectRoot;
  if (!scope || !storage || !project || historyStorage.get(id) !== storage) return null;
  const saved = readNativeHistory(storage, id, project.path, nativeFixtureExecution.provider);
  return saved && { storage, scope, project, sessionId: id, saved };
}

function continuationSource(id: string, scope: NonNullable<ReturnType<typeof currentHistoryScope>>) {
  const home = currentNativeHistoryHome(scope);
  if (!home) return null;
  const original = nativeSessionDirectory(home, id);
  const staged = stagedNativeDirectory(scope.home, id);
  if (existsSync(original) && existsSync(staged)) return null;
  const directory = existsSync(staged) ? staged : original;
  const provider = nativeFixtureExecution.provider;
  const saved = readNativeCheckpoint(directory, id, scope.root, provider);
  return saved?.continuation ? { home, directory, provider, saved } : null;
}

function selectedRecord() {
  const task = state.task;
  if (task?.savedLocally !== false) return historyRecord(task?.id);
  const scope = currentHistoryScope();
  if (!task.id || !scope || !projectRoot) return null;
  if (task.root === projectRoot.path) return { storage: null, scope, project: projectRoot, sessionId: task.id };
  const worktree = readManagedWorktree(managedWorktreeHome(scope), task.root);
  return worktree && { storage: null, scope: managedScope(scope, worktree.project),
    project: worktree.project, sourceProject: projectRoot, sessionId: task.id };
}

function discardTransientTask(task: Task | null) {
  if (task?.savedLocally !== false || !task.id || !worker) return;
  try { send({ type: "discard-transient", sessionId: task.id }); } catch { /* The worker may have exited. */ }
}

function previewCodeProjectHistory(id: string) {
  const entry = codeProjectHost.view().items.find((project) => project.id === id);
  if (!entry || closing || signingOut) return null;
  try {
    const project = bindProjectRoot(entry.folder);
    if (project.remote || !same(project.path, entry.folder)) return null;
    const rows = collectCodeHistory(project);
    return appendTaskPage(rows.filter(({ pinnedAt }) => pinnedAt), nextTaskPage(rows, null).items);
  } catch { return null; }
}

function openLiveCodeRun(key: string) {
  if (pendingMutation || (choosing && !preparingNewCli) || !codeRunInProject(key)) return false;
  const task = parallel.lanes.task(key);
  if (!task || !leaveCodeConversation()) return false;
  if (preparingNewCli) preparingNewCli.moved = true;
  discardTransientTask(state.task);
  openCodeRunKey = key;
  state.task = task;
  state.busy = true;
  broadcast();
  return true;
}

function loadHistory(id: string) {
  if (pendingMutation || (choosing && !preparingNewCli) || !state.history.some((row) => row.id === id)) return;
  const task = readTaskHistory(id);
  if (!task || !leaveCodeConversation()) return;
  if (preparingNewCli) preparingNewCli.moved = true;
  discardTransientTask(state.task);
  state.task = task;
  broadcast();
}

function readTaskHistory(id: string, apiOnly = false): Task | null {
  if (!projectRoot) return null;
  try { assertProjectRoot(projectRoot); } catch { return null; }
  const liveProvider = liveHistory.get(id);
  const liveStorage = historyStorage.get(id);
  const record = historyRecord(id);
  if (liveProvider && liveStorage && !apiOnly && !record) {
    if (existsSync(nativeSessionDirectory(liveApiHome(liveStorage, id, 1), id))) return null;
    const path = historyWorktreePaths.get(id);
    const worktree = path ? liveCliWorktree(path) : null;
    if (path && !worktree) return null;
    const saved = readNativeHistory(liveStorage, id, worktree?.project.path ?? projectRoot.path, { liveHome: liveProvider });
    if (!saved) return null;
    const executor = (saved.liveCliSelection && liveCliProviderForModel(saved.liveCliSelection)) || liveProvider;
    const execution = liveCliExecution(executor);
    const task = restoredNativeTask(saved);
    // Before per-answer attribution, a task had one CLI and only its last model was recorded.
    if (!task.entries.some((entry) => entry.role === "assistant" && entry.source)) {
      const lastUser = task.entries.findLastIndex(({ role }) => role === "user");
      task.entries = task.entries.map((entry, index) => entry.role === "assistant"
        ? { ...entry, source: { cli: execution.cli, model: index > lastUser ? saved.liveCliModel ?? undefined : undefined } } : entry);
    }
    return { ...task, worktree: worktree?.info, execution, liveCli: true };
  }
  if (DESKTOP_FIXTURE_ALLOWED && !apiOnly) {
    const native = nativeHistoryRecord(id);
    if (native) {
      return restoredNativeTask(native.saved);
    }
  }
  if (!record) return null;
  let saved: ReturnType<typeof Journal.read>;
  try {
    saved = Journal.read(join(record.storage, "sessions", id));
  } catch {
    if (record.storage !== record.scope.home) return null;
    return {
      id, root: record.project.path, title: desktopNativeCopy.en.unreadableTask, unreadable: true, status: "unknown", savedLocally: true, entries: [
        desktopCodeNotice("unreadableCheckpoint"),
      ], changes: [], checks: [], transmission: [],
    };
  }
  if (saved.id !== id || !matchesHistory(saved, record.scope, record.storage)) return null;
  const key = codeConnection()?.key;
  const prefix = record.cliPrefix && restoredNativeTask(record.cliPrefix);
  const entries = [...prefix?.entries ?? [], ...journalEntries(saved, key)];
  const { transmission, apiUsage } = journalApiUsage(saved, key);
  const actual = transmission.findLast((record) => record.purpose === "agent")?.appliedEffort;
  const status = journalStatus(saved);
  const available = !record.worktree?.unavailable;
  const task: Task = {
    id, root: saved.workspace.root, title: prefix?.title ?? cleanText(saved.tasks[0]?.prompt.slice(0, 80) ?? "Code task", key),
    worktree: record.worktree,
    status, entries, plan: journalPlan(saved, key), model: cleanText(saved.model.pinned ?? saved.model.requested, key), canCheckRecovery: available && status === "unknown", savedLocally: true,
    execution: tomverseApiExecution,
    effort: saved.tasks.at(-1)?.effort ?? "default", actual, changes: journalChanges(saved), checks: journalChecks(saved),
    quota: journalQuota(saved),
    transmission, apiUsage, readOnly: saved.readOnly, references: journalReferences(saved, key),
    canResume: available && record.storage === record.scope.home && canResumeJournal(saved),
    canResumeAfterQuota: available && record.storage === record.scope.home && canResumeQuotaJournal(saved),
    canContinueConversation: available && record.storage === record.scope.home && canContinueConversation(saved),
    canAnswerClarification: available && record.storage === record.scope.home && canAnswerClarification(saved),
    canRewind: available && record.storage === record.scope.home ? canRewindJournal(saved) : undefined,
    pendingFollowUp: journalPendingFollowUp(saved, key),
    ...journalEngine(saved, key), context: journalContext(saved),
  };
  if (existsSync(recoveryCliHome(record.storage, id))) {
    const savedCli = readNativeHistory(recoveryCliHome(record.storage, id), id, record.project.path, { liveHome: null });
    const provider = savedCli?.liveCliSelection && liveCliProviderForModel(savedCli.liveCliSelection);
    if (apiOnly || !savedCli || !provider) return { ...task, status: "unknown", canCheckRecovery: false, canResume: false,
      canContinueConversation: false, canRewind: undefined };
    return { ...restoredNativeTask(savedCli), liveCli: true, execution: liveCliExecution(provider), worktree: record.worktree,
      transmission, apiUsage, checks: task.checks };
  }
  if (apiOnly || record.worktree) return task;
  if (DESKTOP_FIXTURE_ALLOWED && saved.codeContinuation) {
    const source = continuationSource(id, record.scope)?.saved;
    if (source && matchesNativeContinuation(source, saved)) {
      return continuationView(restoredNativeTask(source), task);
    }
    task.canResumeAfterQuota = false;
  } else if (DESKTOP_FIXTURE_ALLOWED && task.quota?.source === "tomverse_api" && codexRunFixture?.allowSavedHistory &&
      record.storage === record.scope.home) {
    const cli = readNativeCheckpoint(apiCliDirectory(record.storage, id), id, record.scope.root, "openai");
    if (cli?.apiSource?.requestId === task.quota.requestId) {
      return cliContinuationView({ ...task,
        cliContinuation: { ...cli.apiSource, sourceModel: task.model, stage: "unavailable" } }, restoredNativeTask(cli));
    }
  }
  return task;
}

function continueApiConversation(id: string, text: string, referenceIds: string[] = [], recovery?: { seq: number; model: string }) {
  const task = state.task;
  const connection = codeConnection();
  const clarification = task?.status === "clarification";
  if (state.codeExecutionPreference !== "tomverse_api" && !recovery) return false;
  const references = referenceIds.map((id) => codeReferences.get(id));
  if ((clarification && references.length) || references.some((reference) => !reference)) return false;
  const files = references.flatMap((ref) => ref ? [{ path: ref.path, kind: ref.kind }] : []);
  const copiedPaths = references.flatMap((ref) => ref && ownedCopies.has(ref.id) ? [ref.path] : []);
  if (!task || task.id !== id || !(clarification ? task.canAnswerClarification : task.canContinueConversation) ||
      !parallel.lanes.hasRoomForOpenTask() || parallel.lanes.folderBusy(task.root) ||
      task.execution?.executionMode !== "tomverse_api" || !connection || !worker ||
      state.busy || pendingMutation || pendingFollowUp || confirmingMutation || recoveryCheckPending() || signingOut ||
      invalidatingSession || linkAttempt || suspended || closing || state.update.stage === "installing" || choosing ||
      hasCredential(text, connection.key)) return false;
  const record = selectedRecord();
  if (!record || record.storage !== null && record.storage !== record.scope.home) return false;
  assertProjectRoot(record.project);
  return new Promise<boolean>((resolve) => {
    const requestId = randomUUID();
    runId = randomUUID();
    pendingFollowUp = { requestId, resolve(accepted) {
      if (accepted) for (const ref of references) {
        if (ref && codeReferences.get(ref.id) === ref) { codeReferences.delete(ref.id); ownedCopies.delete(ref.id); }
      }
      resolve(accepted);
    } };
    state.busy = true;
    state.task = { ...task, status: "starting", canAnswerClarification: false, canContinueConversation: false };
    try {
      send({ ...record, type: "resume", runId, protectedRoot: app.getPath("userData"), connection, ...codeRunTools(),
        previous: task, ...(clarification ? { afterClarification: { requestId, text } } : { nextTurn: { requestId, text, references: files, copiedPaths, recovery } }) });
    } catch {
      runId = null;
      pendingFollowUp = null;
      state.busy = false;
      state.task = task;
      resolve(false);
    }
    broadcast();
  });
}

function resumeQuotaTask(id: string, text: string) {
  const task = state.task;
  const connection = codeConnection();
  if (!task?.canResumeAfterQuota || task.id !== id || task.status !== "blocked" || !connection || !worker ||
      state.busy || pendingMutation || pendingFollowUp || confirmingMutation || recoveryCheckPending() || signingOut ||
      invalidatingSession || linkAttempt || suspended || closing || state.update.stage === "installing" || choosing ||
      hasCredential(text, connection.key)) return false;
  if (DESKTOP_FIXTURE_ALLOWED && task.execution?.executionMode === "provider_cli") {
    return resumeNativeQuotaTask(task, text, connection);
  }
  const record = historyRecord(id);
  const saved = readTaskHistory(id, true);
  const quota = saved?.quota;
  if (!record || record.storage !== record.scope.home || !saved?.canResumeAfterQuota ||
      task.execution?.executionMode !== "tomverse_api" || task.quota?.source !== "tomverse_api" ||
      quota?.source !== "tomverse_api" || quota.requestId !== task.quota.requestId) return false;
  const continuation = task.continuation;
  const source = continuation ? continuationSource(id, record.scope)?.saved : undefined;
  if (continuation && (!source?.continuation || source.continuation.segmentId !== continuation.segmentId ||
      source.continuation.model !== continuation.model || source.continuation.maximumKeyCreditCap !== continuation.maximumKeyCreditCap)) return false;
  assertProjectRoot(record.project);
  return new Promise<boolean>((resolve) => {
    const requestId = randomUUID();
    runId = randomUUID();
    pendingFollowUp = { requestId, resolve };
    activeContinuation = source && restoredNativeTask(source);
    state.busy = true;
    state.task = { ...task, status: "starting", canResumeAfterQuota: false };
    try {
      send({ ...record, type: "resume", runId, protectedRoot: app.getPath("userData"), connection, ...codeRunTools(),
        previous: saved, afterQuota: { requestId, refusedRequestId: quota.requestId, text,
          ...(continuation ? { continuation: { segmentId: continuation.segmentId, maximumKeyCreditCap: continuation.maximumKeyCreditCap } } : {}) } });
    } catch {
      runId = null;
      pendingFollowUp = null;
      activeContinuation = undefined;
      state.busy = false;
      state.task = task;
      resolve(false);
    }
    broadcast();
  });
}

function resumeNativeQuotaTask(task: Task, text: string, connection: Connection) {
  const { id, nativeSession } = task;
  const fixtureInput = cliRunFixture;
  const scope = currentHistoryScope();
  const project = projectRoot;
  if (!id || !nativeSession || !fixtureInput?.allowSavedHistory || connection !== fixture || !scope || !project) return false;
  const standalone = task.cliContinuation ? null : nativeHistoryRecord(id);
  const apiRecord = task.cliContinuation ? historyRecord(id) : null;
  const api = apiRecord?.storage === scope.home ? readTaskHistory(id, true) : null;
  const directory = standalone ? nativeSessionDirectory(standalone.storage, id) : api && apiCliDirectory(scope.home, id);
  if (!directory) return false;
  const saved = standalone?.saved ?? readNativeCheckpoint(directory, id, scope.root, "openai");
  if (!saved?.nativeSession || (saved.provider !== "openai" && saved.provider !== "anthropic") ||
      saved.provider !== nativeFixtureExecution.provider || saved.nativeSession.model !== fixtureInput.model ||
      saved.nativeSession.threadId !== nativeSession.threadId || saved.nativeSession.turnId !== nativeSession.turnId ||
      (saved.mode === "agent" && !fixtureInput.allowFileEdits)) return false;
  const previous = restoredNativeTask(saved);
  if (!previous.canResumeAfterQuota) return false;
  const source = saved.apiSource;
  if (source && (!api || api.quota?.source !== "tomverse_api" || api.quota.requestId !== source.requestId ||
      source.model !== fixtureInput.model || source.version !== fixtureInput.version ||
      task.cliContinuation?.segmentId !== source.segmentId)) return false;
  if (!source && !standalone) return false;
  assertProjectRoot(project);
  return new Promise<boolean>((resolve) => {
    const requestId = randomUUID();
    const command = {
      runId: randomUUID(), project, fixture: fixtureInput, prompt: text,
      history: { id, directory, previous }, afterQuota: { requestId, connection },
      protectedRoot: app.getPath("userData"), connectionKey: connection.key,
    };
    pendingFollowUp = { requestId, resolve };
    pendingNativeHistory = undefined;
    if (source && api) activeCliContinuation = {
      ...api, cliContinuation: { ...source, sourceModel: api.model, stage: "started" },
    };
    const starting: Task = { ...task, status: "starting", canResumeAfterQuota: false };
    if (saved.provider === "anthropic") {
      startCliFixtureTask(starting, { ...command, mode: saved.mode, type: "start-claude-fixture" });
    } else {
      startCliFixtureTask(starting, { ...command, mode: saved.mode, type: "start-codex-fixture",
        clientVersion: app.getVersion(),
        ...(source ? { apiSource: { ...source, scope, connection } } : {}),
      });
    }
  });
}

function recoveryCheckPending() {
  return pendingInspection?.type === "check-recovery" || pendingInspection?.type === "check-native-recovery";
}

function requestInspection<T>(command: InspectionCommand, read: (event: InspectionEvent) => T | null): Promise<T | null> {
  const runtime = worker;
  if (state.busy || pendingMutation || recoveryCheckPending() || !runtime || signingOut || closing) {
    return Promise.resolve(null);
  }
  const { requestId: id, type } = command;
  pendingInspection?.settle(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => pendingInspection?.id === id && pendingInspection.settle(null),
      type === "check-native-recovery" && command.provider === "openai" ? 55_000 : 10_000);
    pendingInspection = { id, type, settle: (event) => {
      clearTimeout(timer);
      pendingInspection = null;
      if (!event && (type === "check-recovery" || type === "check-native-recovery") && worker === runtime) {
        try { send({ type: "cancel-recovery", requestId: id }); } catch { /* The worker may have exited. */ }
      }
      try { resolve(event ? read(event) : null); }
      catch { resolve(null); }
    } };
    try { send(command); }
    catch { pendingInspection?.settle(null); }
  });
}

function readSelectedRecord<T>(request: InspectionRequest, read: (event: InspectionEvent) => T | null): Promise<T | null> {
  const record = selectedRecord();
  const connection = codeConnection();
  if (!record || !connection) return Promise.resolve(null);
  const sourceProject = projectRoot;
  const { sessionId: taskId, scope } = record;
  const requestId = randomUUID();
  const command = request.type === "check-recovery" ? { ...request, requestId, ...record, connection } : { ...request, requestId, ...record };
  return requestInspection(command, (event) => projectRoot === sourceProject && state.task?.id === taskId && codeConnection() === connection &&
    isCurrentHistoryScope(scope) ? read(event) : null);
}

async function checkSelectedRecovery(taskId: string): Promise<RecoveryResult> {
  const task = state.task;
  if (task?.id !== taskId || !task.canCheckRecovery) return { status: "unavailable" };
  if (DESKTOP_FIXTURE_ALLOWED && cliRunFixture?.allowSavedHistory && task.execution?.executionMode === "provider_cli") {
    const project = projectRoot;
    const scope = currentHistoryScope();
    const session = task.nativeSession;
    const provider = task.execution.provider;
    if (!project || !scope || !session || (provider !== "openai" && provider !== "anthropic") ||
        suspended || confirmingMutation || choosing) return { status: "unavailable" };
    const segmentId = task.cliContinuation?.segmentId;
    const ordinary = !segmentId ? nativeHistoryRecord(taskId) : null;
    const directory = segmentId && historyRecord(taskId)?.storage === scope.home ? apiCliDirectory(scope.home, taskId)
      : ordinary && nativeSessionDirectory(ordinary.storage, taskId);
    if (!directory) return { status: "unavailable" };
    const result = await requestInspection({
      type: "check-native-recovery", requestId: randomUUID(), directory, sessionId: taskId, segmentId,
      project, provider, session, fixture: cliRunFixture, clientVersion: app.getVersion(),
    }, (event) => {
      if (state.task !== task || projectRoot !== project || !isCurrentHistoryScope(scope) ||
          suspended || closing || signingOut || event.type !== "recovery-detail") return null;
      if (event.recovery.status === "checked") {
        const updated = readTaskHistory(taskId);
        if (updated?.status !== "unknown" || updated.nativeSession?.turnId !== session.turnId ||
            updated.nativeSession.threadId !== session.threadId || updated.cliContinuation?.segmentId !== segmentId) return null;
        state.task = updated;
        broadcast();
      }
      return event.recovery;
    });
    return result ?? { status: "unavailable" };
  }
  const recovery = await readSelectedRecord({ type: "check-recovery" }, (event) => {
    if (event.type !== "recovery-detail" || state.task !== task) return null;
    if (event.evidence) {
      const restored = task.continuation ? readTaskHistory(taskId) : null;
      if (restored && restored.continuation?.segmentId === task.continuation?.segmentId) state.task = restored;
      else Object.assign(task, event.evidence);
      broadcast();
    }
    return event.recovery;
  });
  return recovery ?? { status: "unavailable" };
}

function runRecordedMutation<T>(runtime: Electron.UtilityProcess, command: MutationRequest, receive: (event: MutationEvent | null) => T, timeoutMs = 15_000) {
  const id = command.requestId;
  return new Promise<T | "unconfirmed" | "unavailable">((resolve) => {
    const timer = setTimeout(() => {
      resolve("unconfirmed");
      // Keep the operation reserved until the worker exits or reports the result.
      if (pendingMutation?.id === id && worker === runtime) {
        try { runtime.kill(); } catch { /* The operation may still be running. */ }
      }
    }, timeoutMs);
    pendingMutation = { id, settle: (event) => {
      clearTimeout(timer);
      pendingMutation = null;
      resolve(receive(event));
      if (closing && !parallel.lanes.busy()) app.quit();
    } };
    try { send(command); }
    catch {
      clearTimeout(timer);
      pendingMutation = null;
      resolve("unavailable");
    }
  });
}

async function undoSelectedChange(changeId: string): Promise<UndoChangeResult> {
  const task = state.task;
  const record = selectedRecord();
  const owner = mainWindow;
  const session = chatSession.signal;
  const runtime = worker;
  const change = task?.changes.find((entry) => entry.id === changeId);
  if (!record || !owner || !runtime || !change || change.current !== "applied" || changeId.startsWith("codex:") ||
      state.busy || pendingMutation || recoveryCheckPending() || confirmingMutation || choosing || signingOut || closing || owner.isDestroyed()) return "unavailable";
  const sourceProject = projectRoot;
  const { sessionId: taskId, scope } = record;
  confirmingMutation = true;
  try {
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox(owner, {
      type: "warning", title: copy.undoTitle, message: copy.undoPrompt,
      detail: `${change.path.replaceAll("\n", "\\n")}\n${copy.undoDetail}`,
      buttons: [copy.cancel, copy.undoAccept], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 1) return "cancelled";
    if (owner.isDestroyed() || owner !== mainWindow || runtime !== worker || session.aborted || signingOut || closing ||
        state.busy || pendingMutation || recoveryCheckPending() || choosing || state.update.stage === "installing" ||
        state.task?.id !== taskId || projectRoot !== sourceProject || !isCurrentHistoryScope(scope)) return "unavailable";
    return await runRecordedMutation(runtime, { type: "undo-change", requestId: randomUUID(), ...record, recordId: changeId }, (event) => {
      if (event?.type !== "change-undone") return "unconfirmed";
      if (!session.aborted && projectRoot === sourceProject && state.task?.id === taskId && isCurrentHistoryScope(scope) && event.changes) {
        state.task.changes = state.task.cliContinuation?.stage === "started"
          ? [...event.changes, ...state.task.changes.filter(({ id }) => id.startsWith("codex:"))] : event.changes;
        broadcast();
      }
      return event.result;
    });
  } finally {
    confirmingMutation = false;
  }
}

/** The saved Tomverse API task the review panel is for: its record, and where a worktree was started from. */
function reviewTarget(): ReviewTarget | null {
  const task = state.task;
  const record = selectedRecord();
  if (!task?.id || !record || record.sessionId !== task.id || task.savedLocally === false || record.storage === null || task.unreadable ||
      record.project.remote || task.execution?.executionMode !== "tomverse_api" || task.continuation || task.cliContinuation) return null;
  const worktree = "worktree" in record ? record.worktree : undefined;
  try { assertProjectRoot(record.project); } catch { return null; }
  if (worktree?.unavailable) return null;
  const { storage, scope, project, sourceProject, sessionId } = record;
  return { taskId: task.id, record: { storage, scope, project, sourceProject, sessionId }, ...(worktree ? { worktreeBase: worktree.base } : {}) };
}

/** A native question the person answers before something is written or a paid model request is made. Only the main process opens it. */
async function confirmNative({ title, message, detail, accept, cancel }: { title: string; message: string; detail: string; accept: string; cancel: string }) {
  const owner = mainWindow;
  if (!owner || owner.isDestroyed()) return false;
  confirmingMutation = true;
  try {
    const { response } = await dialog.showMessageBox(owner, { type: "warning", title, message, detail, buttons: [cancel, accept], defaultId: 0, cancelId: 0, noLink: true });
    return response === 1;
  } finally { confirmingMutation = false; }
}

function cancelWorkerRequest(requestId: string) {
  try { send({ type: "cancel-recovery", requestId }); } catch { /* The worker may have exited. */ }
}

function reviewReady() {
  return !!worker && !!mainWindow && !mainWindow.isDestroyed() && !state.busy && !pendingMutation && !recoveryCheckPending() && !confirmingMutation &&
    !choosing && !signingOut && !closing && !suspended && state.update.stage !== "installing";
}

/** Whether a saved task can be taken back or forked right now, and the record it lives in. */
function historyEditTarget(taskId: string) {
  const task = state.task;
  const record = selectedRecord();
  const owner = mainWindow;
  const runtime = worker;
  if (!record || !owner || !runtime || task?.id !== taskId || !task.canRewind || task.savedLocally === false || task.execution?.executionMode !== "tomverse_api" ||
      task.continuation || task.cliContinuation || record.storage === null || record.storage !== record.scope.home || record.worktree?.unavailable ||
      state.busy || pendingMutation || recoveryCheckPending() || confirmingMutation || choosing || signingOut || closing || suspended ||
      state.update.stage === "installing" || owner.isDestroyed()) return null;
  return { task, record, owner, runtime, sourceProject: projectRoot, session: chatSession.signal };
}

/** Still the same task in the same project after the person was asked something. */
function historyEditStillHolds(target: NonNullable<ReturnType<typeof historyEditTarget>>) {
  const { task, record, owner, runtime, sourceProject, session } = target;
  return !owner.isDestroyed() && owner === mainWindow && runtime === worker && !session.aborted && !signingOut && !closing && !state.busy && !pendingMutation &&
    !recoveryCheckPending() && !choosing && state.update.stage !== "installing" && state.task?.id === task.id && projectRoot === sourceProject &&
    isCurrentHistoryScope(record.scope);
}

/**
 * Takes a saved task back to the start of one of its turns, after showing what would be put back (newest first), which files would
 * conflict, and which commands ran and cannot be undone. The person chooses files and conversation, or only one of them.
 */
async function rewindSelectedTurn(taskId: string, turn: number): Promise<RewindTurnResult> {
  const target = historyEditTarget(taskId);
  if (!target) return { result: "unavailable" };
  const { record, owner, runtime } = target;
  confirmingMutation = true;
  try {
    const planned = await runRecordedMutation(runtime, { type: "plan-rewind", requestId: randomUUID(), ...record, turn },
      (event) => event?.type === "rewind-planned" ? event.plan : null);
    if (!planned || planned === "unconfirmed" || planned === "unavailable" || planned.blocked) return { result: "unavailable" };
    const copy = desktopCodeEngineCopy[state.language ?? "en"];
    const native = nativeCopy();
    const line = (text: string) => text.replaceAll("\n", "\\n").slice(0, 200);
    const detail = [
      `"${line(planned.text)}"`,
      planned.files.length ? [copy.rewindFiles, ...planned.files.slice(0, 12).map((file) =>
        `  ${file.outcome === "will_undo" ? copy.rewindPutBack : copy.rewindConflict} ${line(file.path)}`),
      ...(planned.files.length > 12 ? [`  … ${planned.files.length - 12}`] : [])].join("\n") : copy.rewindNoFiles,
      ...(planned.files.some((file) => file.outcome === "conflict") ? [copy.rewindConflictNote] : []),
      ...(planned.commands.length ? [[copy.rewindCommands, ...planned.commands.slice(0, 6).map((command) => `  ${line(command)}`),
        ...(planned.commands.length > 6 ? [`  … ${planned.commands.length - 6}`] : [])].join("\n")] : []),
    ].join("\n\n");
    const modes = planned.conversationAvailable
      ? [["both", copy.rewindBoth], ["files", copy.rewindFilesOnly], ["conversation", copy.rewindConversationOnly]] as const
      : [["files", copy.rewindFilesOnly]] as const;
    const { response } = await dialog.showMessageBox(owner, {
      type: "warning", title: copy.rewindTitle, message: copy.rewindPrompt, detail,
      buttons: [native.cancel, ...modes.map(([, label]) => label)], defaultId: 0, cancelId: 0, noLink: true,
    });
    const mode = modes[response - 1]?.[0];
    if (!mode) return { result: "cancelled" };
    if (!historyEditStillHolds(target)) return { result: "unavailable" };
    const done = await runRecordedMutation(runtime, { type: "rewind-history", requestId: randomUUID(), ...record, turn, mode },
      (event) => event?.type === "history-rewound" ? event : null);
    if (done === "unconfirmed") return { result: "unconfirmed" };
    if (done === "unavailable" || !done || done.result !== "rewound") return { result: done && done !== "unavailable" ? done.result : "unavailable" };
    if (historyEditStillHolds(target)) {
      const updated = readTaskHistory(taskId);
      if (updated) { state.task = updated; refreshHistory(); broadcast(); }
    }
    return { result: "rewound", ...(mode === "files" ? {} : { text: done.text }), undone: done.undone, conflicts: done.conflicts };
  } finally {
    confirmingMutation = false;
  }
}

/** Copies a saved task's conversation through a turn into a new saved task and opens it. No file is touched. */
async function forkSelectedTurn(taskId: string, turn: number): Promise<ForkTurnResult> {
  const target = historyEditTarget(taskId);
  if (!target) return { result: "unavailable" };
  const { record, owner, runtime } = target;
  confirmingMutation = true;
  try {
    const copy = desktopCodeEngineCopy[state.language ?? "en"];
    const { response } = await dialog.showMessageBox(owner, {
      type: "question", title: copy.forkTitle, message: copy.forkPrompt, detail: copy.forkDetail,
      buttons: [nativeCopy().cancel, copy.forkAccept], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 1) return { result: "cancelled" };
    if (!historyEditStillHolds(target)) return { result: "unavailable" };
    const created = await runRecordedMutation(runtime, { type: "fork-history", requestId: randomUUID(), ...record, turn },
      (event) => event?.type === "history-forked" ? event : null);
    if (created === "unconfirmed") return { result: "unconfirmed" };
    if (created === "unavailable" || !created) return { result: "unavailable" };
    if (created.result === "forked" && created.id && historyEditStillHolds(target)) {
      refreshHistory();
      loadHistory(created.id);
    }
    return { result: created.result };
  } finally {
    confirmingMutation = false;
  }
}

/** Summarizes the earlier part of a saved, idle Tomverse API task: one paid request the person asked for. */
async function compactSelectedTask(taskId: string): Promise<CompactHistoryResult> {
  const task = state.task;
  const record = selectedRecord();
  const connection = codeConnection();
  const runtime = worker;
  if (!record || !connection || !runtime || task?.id !== taskId || task.savedLocally === false || task.execution?.executionMode !== "tomverse_api" ||
      task.continuation || task.cliContinuation || record.storage !== record.scope.home || record.worktree?.unavailable ||
      state.busy || pendingMutation || recoveryCheckPending() || confirmingMutation || choosing || signingOut || closing || suspended ||
      state.update.stage === "installing") return "unavailable";
  const sourceProject = projectRoot;
  const { scope } = record;
  assertProjectRoot(record.project);
  const result = await runRecordedMutation(runtime, { type: "compact-history", requestId: randomUUID(), ...record, connection,
    protectedRoot: app.getPath("userData") }, (event) => event?.type === "history-compacted" ? event.result : "failed" as const, 200_000);
  if (result === "unconfirmed") return "failed";
  if (state.task?.id === taskId && projectRoot === sourceProject && isCurrentHistoryScope(scope) && !state.busy) {
    const updated = readTaskHistory(taskId);
    if (updated) { state.task = updated; broadcast(); }
  }
  return result;
}

/** Deletes a saved task of a provider CLI run (the person confirms in the app's own dialog). */
async function deleteLiveHistory(taskId: string, title: string, selection: Task | null): Promise<DeleteHistoryResult> {
  const provider = liveHistory.get(taskId);
  const storage = historyStorage.get(taskId);
  const owner = mainWindow;
  const project = projectRoot;
  if (!provider || !storage || !owner || !project || state.busy || pendingMutation ||
      confirmingMutation || choosing || signingOut || closing || owner.isDestroyed()) return "unavailable";
  confirmingMutation = true;
  try {
    const directoryIdentity = pathIdentity(nativeSessionDirectory(storage, taskId), "directory");
    if (!directoryIdentity) return "unavailable";
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox(owner, {
      type: "warning", title: copy.deleteHistoryTitle, message: copy.deleteHistoryPrompt,
      detail: `${title}\n${copy.deleteHistoryDetail}`, buttons: [copy.cancel, copy.deleteHistoryAccept], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 1) return "cancelled";
    if (owner.isDestroyed() || owner !== mainWindow || closing || signingOut || state.busy || pendingMutation || choosing ||
        state.task !== selection || projectRoot !== project || historyStorage.get(taskId) !== storage) return "unavailable";
    let verified = false;
    let unlockProject: (() => void) | undefined;
    try {
      const path = historyWorktreePaths.get(taskId);
      const target = path ? liveCliWorktree(path, project)?.project : project;
      if (!target) return "unavailable";
      unlockProject = claimCodeProject(target, codeProjectLocks());
      deleteSession(storage, taskId, (directory) => {
        assertProjectRoot(project);
        verified = directory === nativeSessionDirectory(storage, taskId) && pathIdentity(directory, "directory") === directoryIdentity &&
          !!readNativeHistory(storage, taskId, target.path, { liveHome: provider }) &&
          liveApiSegment(storage, taskId, currentHistoryScope(project), target.path, provider) !== "unreadable";
        return verified;
      });
      if (selection?.id === taskId) state.task = null;
      refreshHistory();
      broadcast();
      return "deleted";
    } catch {
      refreshHistory();
      broadcast();
      return verified ? "unconfirmed" : "unavailable";
    } finally { unlockProject?.(); }
  } catch {
    return "unavailable";
  } finally {
    confirmingMutation = false;
  }
}

async function deleteHistoryTask(taskId: string): Promise<DeleteHistoryResult> {
  const row = state.history.find(({ id }) => id === taskId);
  if (!row || state.busy || pendingMutation) return "unavailable";
  const selection = state.task;
  const task = selection?.id === taskId ? selection : readTaskHistory(taskId);
  if (!task || task.savedLocally === false) return "unavailable";
  const title = row.title || task.title;
  if (liveHistory.has(taskId)) return deleteLiveHistory(taskId, title, selection);
  const native = DESKTOP_FIXTURE_ALLOWED ? nativeHistoryRecord(taskId) : null;
  const record = native ?? baseHistoryRecord(taskId);
  const owner = mainWindow;
  const runtime = worker;
  const session = chatSession.signal;
  if (!record || !owner || !runtime ||
      state.busy || pendingMutation || recoveryCheckPending() || confirmingMutation || choosing || signingOut || closing || owner.isDestroyed()) return "unavailable";
  const { project, scope, storage } = record;
  const sourceProject = projectRoot;
  confirmingMutation = true;
  try {
    const source = DESKTOP_FIXTURE_ALLOWED && !native && !project.worktree ? continuationSource(taskId, scope) : null;
    const sourceIdentity = source && pathIdentity(source.directory, "directory");
    const directoryIdentity = pathIdentity(join(storage, "sessions", taskId), "directory");
    if (!directoryIdentity) return "unavailable";
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox(owner, {
      type: "warning", title: copy.deleteHistoryTitle, message: copy.deleteHistoryPrompt,
      detail: `${task.unreadable ? copy.unreadableTask : title}\n${copy.deleteHistoryDetail}`,
      buttons: [copy.cancel, copy.deleteHistoryAccept], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 1) return "cancelled";
    if (owner.isDestroyed() || owner !== mainWindow || runtime !== worker || session.aborted || signingOut || closing ||
        state.busy || pendingMutation || recoveryCheckPending() || choosing || state.update.stage === "installing" ||
        state.task !== selection || projectRoot !== sourceProject || !isCurrentHistoryScope(scope)) return "unavailable";
    if (DESKTOP_FIXTURE_ALLOWED && native) {
      if (currentNativeHistoryHome() !== storage || !nativeHistoryRecord(taskId)) return "unavailable";
      let verified = false;
      let unlockProject: (() => void) | undefined;
      try {
        unlockProject = claimCodeProject(project, codeProjectLocks());
        deleteSession(storage, taskId, (directory) => {
          assertProjectRoot(project);
          verified = directory === nativeSessionDirectory(storage, taskId) && pathIdentity(directory, "directory") === directoryIdentity &&
            pathIdentity(nativeSessionDirectory(scope.home, taskId), "directory") === null &&
            !!readNativeHistory(storage, taskId, project.path, native.saved.provider);
          return verified;
        });
        if (selection === task) state.task = null;
        refreshHistory();
        broadcast();
        return "deleted";
      } catch {
        refreshHistory();
        broadcast();
        return verified ? "unconfirmed" : "unavailable";
      } finally {
        unlockProject?.();
      }
    }
    if (baseHistoryRecord(taskId)?.storage !== storage) return "unavailable";
    if (source && (!sourceIdentity || currentNativeHistoryHome(scope) !== source.home)) return "unavailable";
    return await runRecordedMutation(runtime, {
      type: "delete-history", requestId: randomUUID(), ...record, directoryIdentity, protectedRoot: app.getPath("userData"),
      ...(source && sourceIdentity ? { nativeSource: { home: source.home, provider: source.provider, directory: source.directory, identity: sourceIdentity } } : {}),
    }, (event) => {
      const result = event?.type === "history-deleted" ? event.result : "unconfirmed";
      if (!session.aborted && projectRoot === sourceProject && isCurrentHistoryScope(scope)) {
        if (result === "deleted" && state.task === task) state.task = null;
        if (result === "deleted" || result === "unconfirmed") { refreshHistory(); broadcast(); }
      }
      return result;
    });
  } catch {
    return "unavailable";
  } finally {
    confirmingMutation = false;
  }
}

async function exportDiagnostics() {
  const task = state.task;
  const owner = mainWindow;
  const session = chatSession.signal;
  if (state.busy || pendingMutation || signingOut || closing || !task?.id || !owner || owner.isDestroyed()) return false;
  const result = await dialog.showSaveDialog(owner, {
    title: nativeCopy().saveDiagnostics, defaultPath: "tomverse-code-diagnostics.json",
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath || owner !== mainWindow || owner.isDestroyed() || session.aborted ||
      state.task !== task || state.busy || pendingMutation || signingOut || closing) return false;
  writeFileAtomic(result.filePath, codeDiagnostics(task, app.getVersion()));
  return true;
}

async function copyDiagnostics() {
  const task = state.task;
  if (!task?.id || state.busy || pendingMutation || signingOut || closing) return false;
  await clipboard.writeText(codeDiagnostics(task, app.getVersion()));
  return true;
}

function scheduleSessionCheck(delay: number) {
  clearTimeout(sessionExpiry);
  sessionExpiry = setTimeout(() => void checkBrowserSession(), delay);
}

async function refreshDesktopCapabilities(session: StoredDesktopSession, { keepCurrentOnFailure = false } = {}) {
  const capabilities = await readDesktopCapabilities(session.accessToken, AbortSignal.timeout(5_000), accountOrigin).catch(() => null);
  if (browserSession !== session || signingOut || closing || (keepCurrentOnFailure && !capabilities)) return;
  const cliHistoryChanged = Boolean(state.capabilities?.providerCliExec) !== Boolean(capabilities?.providerCliExec);
  state.capabilities = capabilities;
  syncCodeConnection(session);
  if (cliHistoryChanged && projectRoot) refreshHistory();
  broadcast();
  void revalidateLiveCliPaths();
}

function setBrowserSession(account: BrowserAccount, saved: StoredDesktopSession, storage: StorageMode) {
  if (saved.expiresAt <= Date.now()) throw new Error("The Desktop session expired.");
  const openingAccount = browserSession?.accountId !== saved.accountId;
  if (openingAccount) remoteDelegations.clear();
  browserSession = saved;
  if (openingAccount) {
    // Automatic titles are on until the person turns them off (owner direction 2026-12-05): no saved choice means on; a file that
    // cannot be read keeps them off.
    try { state.codeTaskTitles = readFileSync(codeTitleConsentPath(saved.accountId), "utf8").trim() !== "false"; }
    catch (error) { state.codeTaskTitles = (error as NodeJS.ErrnoException).code === "ENOENT"; }
  }
  state.language = deviceLanguage ?? account.language ?? null;
  state.account = { stage: "connected", label: account.email ?? account.name ?? "Tomverse account", storage,
    draftNamespace: createHash("sha256").update(saved.accountId).digest("hex") };
  // A renewed session token mints a fresh Code token for every Code runtime. Code's connection itself is settled once
  // the capabilities say whether this server runs Code on the session (refreshDesktopCapabilities, syncCodeConnection).
  pushCodeSession();
  if (linkedCode?.connection.session && linkedCode.accountId === saved.accountId) void refreshCodeToken(saved);
  if (fixture && state.codeCatalog === "unavailable") requestCodeCatalog();
  void refreshDesktopCapabilities(saved);
  if (openingAccount && !projectRoot) void codeProjectHost.restoreLastProject();
  scheduleSessionCheck(Math.max(0, Math.min(15_000, saved.expiresAt - Date.now() - 30_000)));
}

function clearAccountWorkspace() {
  remoteDelegations.clear();

  if (permissionHost.current === "allow_all") setProjectPermissionMode("ask");
  chatTurn?.abort();
  for (const provider of cliProviders) clearCliModels(provider);
  attachmentTransfer?.controller.abort();
  attachmentReceipts.clear();
  codeReferences.clear();
  ownedCopies.clear();
  referenceDraft++;
  void voice.end();
  chatSession.abort();
  workspaceHandoff = null;
  chatSession = new AbortController();
  if (runId) {
    discardedRunId = runId;
    stop();
  }
  leaveOpenCodeRun();
  parallel.lanes.stopAll();
  pendingInspection?.settle(null);
  discardTransientTask(state.task);
  state.task = null;
  state.history = [];
  historyStorage.clear();
  historyWorktreePaths.clear();
  state.moreHistory = false;
  historyCursor = null;
  state.root = null;
  projectRoot = null;
  codeGitProject = null;
  codeWorktreeDraft = undefined;
  state.project = null;
  state.capabilities = null;
  linkAttempt?.abort();
  linkAttempt = null;
  linkedCode = null;
  codeToken = null;
  state.codeKey = { stage: "missing" };
  pushCodeSession();
  requestCodeCatalog();
}

async function linkCodeKey(key: string, owner: StoredDesktopSession, persist: boolean) {
  // A server that runs Code on the session takes no key from Desktop (adoptCodeSession).
  if (linkAttempt || signingOut || state.busy || browserSession?.accountId !== owner.accountId || state.capabilities?.codeSession) return;
  const attempt = new AbortController();
  linkAttempt = attempt;
  const previous = state.codeKey;
  state.codeKey = { stage: "checking" };
  broadcast();
  const vault = codeKeyVault(owner.accountId);
  try {
    const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(20_000)]);
    const prefix = await verifyCodeKey(key, owner.accessToken, signal, accountOrigin).catch(async (error) => {
      if (!(error instanceof DesktopSessionRefused) || browserSession !== owner) throw error;
      await renewBrowserSession(owner);
      signal.throwIfAborted();
      const refreshed = browserSession;
      if (!refreshed || refreshed === owner || refreshed.accountId !== owner.accountId) throw error;
      return verifyCodeKey(key, refreshed.accessToken, signal, accountOrigin);
    });
    signal.throwIfAborted();
    let storage: StorageMode = "device";
    if (persist) {
      await vault.clear();
      storage = await vault.save({ accountId: owner.accountId, key }, signal);
    }
    signal.throwIfAborted();
    if (browserSession?.accountId !== owner.accountId || state.capabilities?.codeSession || linkedCode?.connection.session) return;
    pendingInspection?.settle(null);
    if (codeConnection()?.key !== key) {
      codeReferences.clear();
      ownedCopies.clear();
      referenceDraft++;
      workspaceHandoff = null;
    }
    linkedCode = { accountId: owner.accountId, connection: { key,
      endpoint: (accountOrigin ?? DESKTOP_LIVE_ORIGIN) + "/api/code/v1" } };
    state.codeKey = { stage: "connected", prefix, storage };
    discardTransientTask(state.task);
    state.task = null;
    refreshHistory();
    requestCodeCatalog();
  } catch (error) {
    if (browserSession?.accountId !== owner.accountId || attempt.signal.aborted) return;
    if (!persist && error instanceof CodeKeyRefused) await vault.clear().catch(() => {});
    if (attempt.signal.aborted) return;
    state.codeKey = { ...previous, detail: error instanceof CodeKeyRefused ? "useActiveKey" : "keyVerifyFailure" };
  } finally {
    if (linkAttempt === attempt) {
      linkAttempt = null;
      broadcast();
    }
  }
}

async function restoreCodeKey(owner: StoredDesktopSession) {
  if (state.capabilities?.codeSession) return;
  const saved = await codeKeyVault(owner.accountId).read();
  if (saved && !linkedCode && browserSession === owner && !state.capabilities?.codeSession) await linkCodeKey(saved.key, owner, false);
}

async function connectCopiedCodeKey() {
  const owner = browserSession;
  if (!owner || signingOut || state.busy || linkAttempt || state.capabilities?.codeSession || linkedCode?.connection.session) return;
  const key = readCopiedCodeKey(await clipboard.readText());
  if (browserSession?.accountId !== owner.accountId || signingOut) return;
  if (!key) {
    state.codeKey = { ...state.codeKey, detail: "copyKey" };
    broadcast();
    return;
  }
  await linkCodeKey(key, owner, true);
}

async function expireAccount() {
  if (invalidatingSession) return;
  invalidatingSession = true;
  clearTimeout(sessionExpiry);
  browserSession = null;
  pushCodeSession();
  state.account = { stage: "expired" };
  clearAccountWorkspace();
  await sessionVault().clear().catch(() => {});
  invalidatingSession = false;
  broadcast();
}

async function rotateSavedSession(previous: StoredDesktopSession, signal: AbortSignal) {
  if (!previous.refreshToken) throw new DesktopSessionRefused();
  const vault = sessionVault();
  // Remove the old refresh credential before sending it. An interrupted request
  // can have consumed it even if this process never receives the successor.
  await vault.clear();
  signal.throwIfAborted();
  const tokens = await refreshBrowserSession(previous.refreshToken, signal, accountOrigin);
  const account = await readBrowserAccount(tokens.accessToken, signal, accountOrigin);
  if (account.id !== previous.accountId) throw new DesktopSessionRefused();
  const saved = { accountId: account.id, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
    expiresAt: Date.now() + tokens.expiresIn * 1_000 };
  const storage = await vault.save(saved, signal);
  signal.throwIfAborted();
  return { account, saved, storage };
}

function renewBrowserSession(previous: StoredDesktopSession): Promise<void> {
  if (renewal) return renewal.done;
  const controller = new AbortController();
  const done = (async () => {
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
      const next = await rotateSavedSession(previous, signal);
      if (browserSession !== previous || signingOut) return;
      setBrowserSession(next.account, next.saved, next.storage);
      broadcast();
    } catch {
      if (browserSession === previous && !signingOut && !controller.signal.aborted) await expireAccount();
    } finally {
      renewal = null;
    }
  })();
  renewal = { controller, done };
  return done;
}

async function checkBrowserSession() {
  const active = browserSession;
  if (!active || signingOut) return;
  if (active.expiresAt - Date.now() <= 30_000) {
    await renewBrowserSession(active);
    return;
  }
  if (codeTokenDue()) void refreshCodeToken(active);
  // Capabilities that could not be read are read again, and a Code connection change that waited for a running task
  // is made once nothing depends on the old connection (a parallel lane finishing included).
  if (!state.capabilities) void refreshDesktopCapabilities(active, { keepCurrentOnFailure: true });
  else if (codeConnectionSwitchPending()) { syncCodeConnection(active); broadcast(); }
  try {
    const account = await readBrowserAccount(active.accessToken, AbortSignal.timeout(5_000), accountOrigin);
    if (browserSession === active && !signingOut && account.id !== active.accountId) await expireAccount();
  } catch (error) {
    if (browserSession === active && !signingOut && error instanceof DesktopSessionRefused) await expireAccount();
  }
  if (browserSession === active && !signingOut) scheduleSessionCheck(Math.max(0, Math.min(15_000, active.expiresAt - Date.now() - 30_000)));
}

type CodePluginScope = {
  runId: string; accountId: string; connectionId: string; namespace: string; calls: number;
  signal: AbortSignal; active?: { requestId: string; controller: AbortController };
};

let codePluginScope: CodePluginScope | undefined;

function currentCodePlugin(scope: CodePluginScope) {
  return codePluginScope === scope && runId === scope.runId && discardedRunId !== scope.runId &&
    browserSession?.accountId === scope.accountId && state.capabilities?.codeMcp && !scope.signal.aborted &&
    !signingOut && !closing && !suspended && workspaceNamespace() === scope.namespace;
}

function revokeCodePlugin() {
  const scope = codePluginScope;
  codePluginScope = undefined;
  scope?.active?.controller.abort();
}

async function replyToCodePlugin(event: Extract<WorkerEvent, { type: "code-plugin" }>) {
  const child = worker;
  const scope = codePluginScope;
  const sendResult = (result: Extract<WorkerCommand, { type: "code-plugin-result" }>["result"]) => {
    if (!child || child !== worker) return;
    try {
      child.postMessage({ type: "code-plugin-result", runId: event.runId, requestId: event.requestId, result } satisfies WorkerCommand);
    } catch {
      // The worker can exit after the task or an in-flight tool is cancelled.
    }
  };
  const account = browserSession;
  const codeKey = codeConnection()?.key;
  if (!scope || !account || !codeKey || !currentCodePlugin(scope) || event.runId !== scope.runId || scope.active || scope.calls >= 6) {
    sendResult(null);
    return;
  }
  const containsCredential = (text: string) => hasCredential(text, codeKey) ||
    text.includes(account.accessToken) || Boolean(account.refreshToken && text.includes(account.refreshToken));
  if (event.action.type === "call" && containsCredential(JSON.stringify(event.action.args))) {
    sendResult(null);
    return;
  }
  const controller = new AbortController();
  const active = { requestId: event.requestId, controller };
  scope.active = active;
  scope.calls += 1;
  try {
    const api = desktopChatApi(account.accessToken, scope.signal, accountOrigin);
    const result = await api.codePlugin(scope.connectionId, event.action, controller.signal);
    const text = JSON.stringify(result);
    sendResult(currentCodePlugin(scope) && !controller.signal.aborted && !containsCredential(text) ? result : null);
  } catch {
    sendResult(null);
  } finally {
    if (scope.active === active) scope.active = undefined;
  }
}

async function withChatAccount<T>(action: (api: ReturnType<typeof desktopChatApi>) => Promise<T>,
  writing?: DesktopTextProduct | "images" | "attachments") {
  const active = browserSession;
  if (!active || signingOut || closing) throw new Error("Connect your Tomverse account first.");
  const writeAvailable = writing === "review" ? state.capabilities?.review
    : writing === "images" ? state.capabilities?.images
      : writing === "attachments" ? state.capabilities?.attachments : state.capabilities?.chatWrite;
  if (writing && (!writeAvailable || chatWriting || state.update.stage === "installing")) throw new Error("Desktop conversation changes are unavailable.");
  const signal = chatSession.signal;
  const isCurrent = () => !signingOut && !closing && !signal.aborted && browserSession?.accountId === active.accountId;
  const request = (session: StoredDesktopSession) => action(desktopChatApi(session.accessToken, signal, accountOrigin));
  if (writing) chatWriting = true;
  try {
    const result = await request(active).catch(async (error) => {
      if (writing || !(error instanceof DesktopSessionRefused) || !isCurrent()) throw error;
      if (browserSession === active) await renewBrowserSession(active);
      if (!isCurrent() || !browserSession || browserSession === active) throw error;
      return request(browserSession);
    });
    if (isCurrent()) return result;
  } catch {
    throw new Error(writing ? "Tomverse could not confirm the Chat change." : "Tomverse could not load this Chat history.");
  } finally {
    if (writing) chatWriting = false;
  }
  throw new Error("The Tomverse account changed.");
}

function resolveStagedAttachments(ids: readonly string[] | undefined) {
  if (!ids?.length) return [];
  if (!state.capabilities?.attachments) throw new Error("Desktop attachments are unavailable.");
  const attachments = ids.map((id) => {
    const receipt = attachmentReceipts.get(id);
    if (!receipt) throw new Error("A prepared attachment could not be confirmed.");
    return receipt;
  });
  if (attachments.reduce((total, attachment) => total + attachment.size, 0) > CHAT_MAX_TOTAL_ATTACHMENT_BYTES) {
    throw new Error("The selected attachments exceed the size limit.");
  }
  return attachments;
}

async function uploadAttachment(input: AttachmentBytesInput) {
  if (attachmentTransfer) throw new Error("One attachment transfer is already active.");
  const transfer = { requestId: input.requestId, controller: new AbortController() };
  attachmentTransfer = transfer;
  try {
    const receipt = await withChatAccount((api) => api.uploadAttachment(input, transfer.controller.signal), "attachments");
    attachmentReceipts.set(receipt.uploadId, receipt);
    return receipt;
  } finally {
    if (attachmentTransfer === transfer) attachmentTransfer = null;
  }
}

async function importDriveAttachments(input: DriveImportInput): Promise<DriveImportResult> {
  if (!state.capabilities?.attachments || !state.capabilities.googleDrive || !browserSession || signingOut ||
      closing || attachmentTransfer || chatWriting || state.update.stage === "installing") {
    throw new Error("Google Drive attachments are unavailable.");
  }
  const accountSignal = chatSession.signal;
  const transfer = { requestId: input.requestId, controller: new AbortController() };
  const signal = AbortSignal.any([accountSignal, transfer.controller.signal]);
  const files: AttachmentUpload[] = [];
  attachmentTransfer = transfer;
  try {
    let selection: Awaited<ReturnType<typeof selectDriveFiles>>;
    try {
      selection = await selectDriveFiles({
        origin: accountOrigin ?? DESKTOP_LIVE_ORIGIN, language: state.language ?? "en", slots: input.slots, signal,
        openExternal: (url) => shell.openExternal(url),
      });
    } catch (error) {
      if (error instanceof DriveSelectionTimeout) return { files, incomplete: false, timedOut: true };
      throw error;
    }
    signal.throwIfAborted();
    if (!selection) return { files, incomplete: false };
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send("attachment:phase", { requestId: input.requestId, phase: "uploading" } satisfies AttachmentPhaseEvent);
    }
    const active = browserSession;
    if (!active) throw new Error("The Desktop account changed.");
    if (active.expiresAt <= Date.now() + 60_000) await renewBrowserSession(active);
    signal.throwIfAborted();
    let remaining = input.remainingBytes;
    let incomplete = false;
    return await withChatAccount(async (api) => {
      for (const file of selection.files) {
        try {
          signal.throwIfAborted();
          const receipt = await api.importDriveAttachment(file, selection.accessToken, signal);
          if (signal.aborted || receipt.size > remaining) {
            await api.discardAttachment(receipt.uploadId).catch(() => {});
            incomplete = true;
            continue;
          }
          remaining -= receipt.size;
          attachmentReceipts.set(receipt.uploadId, receipt);
          files.push(receipt);
        } catch {
          incomplete = true;
          if (signal.aborted) break;
        }
      }
      if (signal.aborted) {
        for (const receipt of files.splice(0)) {
          attachmentReceipts.delete(receipt.uploadId);
          await api.discardAttachment(receipt.uploadId).catch(() => {});
        }
      }
      return { files, incomplete };
    }, "attachments");
  } finally {
    if (attachmentTransfer === transfer) attachmentTransfer = null;
  }
}

async function removeChat({ id, product = "chat" }: z.infer<typeof chatConversationTarget>) {
  return withChatAccount(async (api) => {
    const owner = browserSession?.accountId;
    const conversation = await api.conversation({ id, product });
    const window = mainWindow;
    if (!window || window.isDestroyed()) return false;
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox(window, {
      type: "warning", title: copy.deleteConversationTitle, message: copy.deleteConversationPrompt,
      detail: conversation.title, buttons: [copy.cancel, copy.deleteAccept], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 1 || window.isDestroyed() || window !== mainWindow || signingOut || closing ||
        browserSession?.accountId !== owner) return false;
    await api.remove(id);
    return true;
  }, product);
}

type CodeBrowser = {
  /** The account the panel belongs to; the agent's task is checked separately (currentCodeBrowserScope). */
  scope: string;
  tabs: Map<string, ReturnType<typeof createCodeBrowserView>>;
  visibleTab?: string;
  grant?: { tab: string; runId: string; url: string };
};
let codeBrowser: CodeBrowser | undefined;

async function replyToBrowserSnapshot(event: Extract<WorkerEvent, { type: "browser-snapshot" }>) {
  const child = worker;
  const browser = codeBrowser;
  const grant = browser?.grant;
  const allowed = () => Boolean(browserTools().inspection && child && worker === child && runId === event.runId &&
    event.runId !== discardedRunId && state.busy && state.task?.status === "running" && !suspended &&
    browser && browser === codeBrowser && browser.scope === currentBrowserScope() && currentCodeBrowserScope() !== null &&
    grant && browser.grant === grant && grant.runId === event.runId && browser.visibleTab === grant.tab);
  let text: string | null = null;
  if (allowed() && browser && grant) {
    text = await browser.tabs.get(grant.tab)?.snapshot(grant.url) ?? null;
    const key = codeConnection()?.key;
    if (!allowed() || !key) text = null;
    else if (text) text = cleanText(text, key).slice(0, 6_000);
  }
  if (child && child === worker) {
    try { send({ type: "browser-snapshot-result", runId: event.runId, requestId: event.requestId, text }); }
    catch { /* The task or runtime ended before the reply. */ }
  }
}

/** How Chrome starts the native messaging host: the packaged program, or this Electron as Node in a development build. */
function chromeHostCommand(): HostCommand | null {
  if (app.isPackaged) {
    // A packaged Windows build ships the host as its own small program (src/chrome-host/host.cs): RunAsNode is fused off, and the
    // Electron executable writes a line break to stdout at start, which would break Chrome's frames. Other packaged builds have none yet.
    const file = join(process.resourcesPath, "tomverse-chrome-host.exe");
    // Windows refuses to start a program in the MSIX install folder for a process outside the package, so Chrome runs a copy.
    return process.platform === "win32" && existsSync(file) ? { file, args: [], copy: true } : null;
  }
  return { file: process.execPath, args: [join(__dirname, "chrome-host.cjs")], env: { ELECTRON_RUN_AS_NODE: "1" } };
}

/** The side panel's questions wait here for the window to put them into the open task (preload: onChromeAsk / chromeAskResult). */
const chromeAsks = new Map<string, (ok: boolean) => void>();
function askFromChrome(text: string): Promise<{ ok: boolean; message?: string }> {
  const window = mainWindow;
  if (!window || window.isDestroyed() || window.webContents.isDestroyed() || signingOut || closing) {
    return Promise.resolve({ ok: false, message: "Open Tomverse Desktop to ask the task." });
  }
  const id = randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => { chromeAsks.delete(id); resolve({ ok: false, message: "Tomverse Desktop did not take the question. Open Code there and try again." }); }, 15_000);
    chromeAsks.set(id, (ok) => {
      clearTimeout(timer);
      chromeAsks.delete(id);
      resolve(ok ? { ok } : { ok, message: "Tomverse Desktop could not send the question to the open task now." });
    });
    window.webContents.send("desktop:chrome-ask", { id, text });
  });
}

// "Let Code control Chrome too" (chrome-wiring.ts): off until the person turns it on; the agent's Chrome tab, the host registration
// and the side panel. The bridge below sends the last step of a request there when browser_navigate asked for Chrome.
const desktopChrome = createDesktopChrome({
  userData: app.getPath("userData"), home: app.getPath("home"), platform: process.platform, tmp: tmpdir(),
  // An MSIX package's AppData writes are private to the package, so Chrome would not find the launcher or the session there.
  ...(process.windowsStore ? { hostDir: join(app.getPath("home"), ".tomverse", "desktop-chrome-host") } : {}),
  hostCommand: chromeHostCommand,
  reg: (args) => new Promise<void>((resolve, reject) => execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe"), args,
    { windowsHide: true, timeout: 10_000 }, (error) => (error ? reject(error) : resolve()))),
  agentOn: () => browserTools().agent,
  bridge: () => browserAgent,
  ask: askFromChrome,
  changed: () => { if (!closing) broadcast(); },
});

/** The live run of the open task, as the agent's browser and screen tools check every request against it. */
function codeAgentRun() {
  // The open provider CLI task runs in a lane of its own; its run started with the Desktop tool server when the switches were on.
  const cli = openCodeRunKey ? parallel.lanes.task(openCodeRunKey) : null;
  if (openCodeRunKey && cli?.liveCli) {
    return { runId: openCodeRunKey, taskId: cli.id ?? null, running: cli.status === "running", toolsGiven: true, suspended, scope: currentCodeBrowserScope() };
  }
  return {
    runId: runId && runId !== discardedRunId ? runId : null, taskId: state.task?.id ?? null,
    running: Boolean(state.busy && state.task?.status === "running"), toolsGiven: state.task?.execution?.executionMode === "tomverse_api",
    suspended, scope: currentCodeBrowserScope(),
  };
}

// The agent's browser tools and the element picker; the checks that matter are in browser-agent-policy.ts.
const browserAgent = createBrowserAgentBridge({
  enabled: () => browserTools().agent,
  webEnabled: () => browserTools().web,
  run: codeAgentRun,
  tab: (id) => codeBrowser?.tabs.get(id),
  tabs: () => [...(codeBrowser?.tabs ?? [])],
  open: (tab, url) => runCodeBrowser({ type: "open", tab, url }, "agent"),
  publish: (browserState) => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("desktop:code-browser-state", browserState); },
  publishPick: (pick) => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("desktop:code-browser-pick", pick); },
  reply: (replyRunId, requestId, reply) => { if (worker && runId === replyRunId) send({ type: "browser-agent-result", runId: replyRunId, requestId, reply }); },
  clean: (text) => { const key = codeConnection()?.key; return key ? cleanText(text, key) : text; },
  // The mode the person has now, read before every input event: Read only stops a click or typing already approved.
  mayAct: () => permissionHost.current !== "read_only",
  chrome: desktopChrome.target,
});

// The computer tools: the screen, for the open task (computer-host.ts holds every check; the person's switch is off by default).
let computerFixture: ComputerBackend | undefined;
/** The Tomverse window was minimized so the agent could see and use the display under it; it comes back when the run ends. */
let computerSteppedAside = false;
const computer = createDesktopComputer({
  switchFile: () => join(app.getPath("userData"), "code-computer.txt"),
  // A test descriptor that asks for the fake screen gets it whoever is signed in, so a test never reaches the real screen.
  fixtureBackend: () => DESKTOP_FIXTURE_ALLOWED && fixture?.computerUse === true ? (computerFixture ??= createFixtureBackend()) : null,
  shortcuts: { register: (accelerator, handler) => globalShortcut.register(accelerator, handler), unregister: (accelerator) => globalShortcut.unregister(accelerator) },
  send: (computerState) => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("desktop:code-computer-state", computerState); },
  run: codeAgentRun,
  reply: (replyRunId, requestId, reply) => { if (worker && runId === replyRunId) send({ type: "computer-agent-result", runId: replyRunId, requestId, reply }); },
  clean: (text) => { const key = codeConnection()?.key; return key ? cleanText(text, key) : text; },
  stepAside: async () => {
    const window = mainWindow;
    // Only the real screen: the fixture's fake one has nothing under the window.
    if (computerFixture || !window || window.isDestroyed() || window.isMinimized() || !window.isVisible()) return;
    const primary = screen.getPrimaryDisplay().bounds;
    const bounds = window.getBounds();
    const overlaps = bounds.x < primary.x + primary.width && bounds.x + bounds.width > primary.x && bounds.y < primary.y + primary.height && bounds.y + bounds.height > primary.y;
    if (!overlaps) return;
    window.minimize();
    computerSteppedAside = true;
    // The minimize animation ends before the screen is looked at.
    await new Promise((resolve) => setTimeout(resolve, 350));
  },
  comeBack: computerComeBack,
});

/**
 * Brings the Tomverse window back after it stepped aside for the agent: the run ended, the person pressed the stop key, or a card
 * needs them. `quiet`: the person took the mouse or keyboard for another program, so the window comes back without the focus.
 */
function computerComeBack(options?: { quiet?: boolean }) {
  if (!computerSteppedAside) return;
  computerSteppedAside = false;
  const window = mainWindow;
  if (!window || window.isDestroyed() || !window.isMinimized()) return;
  if (options?.quiet) window.showInactive();
  else window.restore();
}

/** The panel is the person's, in Chat, Review and Code alike: it needs no project and no Code connection, only the signed-in account (or none). */
function currentBrowserScope() {
  if (signingOut || invalidatingSession || closing || !mainWindow) return null;
  return JSON.stringify([browserSession?.accountId ?? "device"]);
}

/** The scope of the task the agent works for: the Code connection, the project and the open task. */
function currentCodeBrowserScope() {
  if (!codeConnection() || signingOut || closing) return null;
  const scope = currentHistoryScope();
  return scope ? JSON.stringify([scope.home, state.task?.id ?? null, state.account.stage]) : null;
}

// The panel is always there for a person looking at a local development server; the agent's use of it is the person's switch, and
// public https sites for the agent a second one, meaningless without the first. Both are on until the person turns them off (owner
// decision 2026-12-05): a profile without the file takes the default, the person's "disabled" is kept, and an unreadable file is off.
const browserSwitchDefault = () => !fixture || fixture.browserDefaults === "on";
const browserAgentSwitch = createBrowserAgentSwitch(() => join(app.getPath("userData"), "code-browser-agent.txt"), browserSwitchDefault);
const browserWebSwitch = createBrowserAgentSwitch(() => join(app.getPath("userData"), "code-browser-web.txt"), browserSwitchDefault);
function browserTools() {
  const fixtureOwned = DESKTOP_FIXTURE_ALLOWED && !!fixture && codeConnection() === fixture;
  const tools = browserToolsFor({ switchOn: browserAgentSwitch.enabled, fixtureAgent: fixtureOwned && fixture?.browserAgent === true,
    fixtureInspection: fixtureOwned && fixture?.browserInspection === true });
  return { ...tools, web: browserWebFor({ agent: tools.agent, switchOn: browserWebSwitch.enabled, fixtureWeb: fixtureOwned && fixture?.browserWeb === true }),
    // The person's Chrome switch, meaningless without the browser tools themselves; every request is checked again when it arrives.
    chrome: tools.agent && desktopChrome.view().enabled };
}

function closeCodeBrowser() {
  const browser = codeBrowser;
  codeBrowser = undefined;
  browserAgent.reset();
  for (const view of browser?.tabs.values() ?? []) view.close();
}

function closeCodeBrowserTab(tab: string, announce = false) {
  const browser = codeBrowser;
  if (browser?.grant?.tab === tab) browser.grant = undefined;
  browser?.tabs.get(tab)?.close();
  browser?.tabs.delete(tab);
  // A tab the person did not close themself: the panel is told, so it does not keep an address and controls for a page that is gone.
  if (announce && mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send("desktop:code-browser-state",
      { tab, url: "", loading: false, failed: false, back: false, forward: false, closed: true } satisfies BrowserState);
  }
}

/** The saved data of the project the panel is in now, for the account it is open for (see browserProfile in code-browser-policy.ts). */
function codeBrowserProfile() {
  return openBrowserProfile(browserProfile(browserSession?.accountId ?? null, projectRoot?.path ?? null), {
    directory: () => join(app.getPath("userData"), "code-browser-permissions"),
    copy: nativeCopy,
  });
}

/** Tomverse's own origins: a page there is not signed in to the Tomverse account, and the panel says so. */
const tomverseOrigins = () => [...new Set([accountOrigin ?? DESKTOP_LIVE_ORIGIN, webOrigin].map((value) => new URL(value).origin))];

/**
 * A tab's profile is the one it was opened in: what a person types into the address box uses the project the panel is in now, and a
 * page's own new tab uses its opener's, so a page of one project never reaches the cookies of another after the project changes.
 */
function createBrowserTab(browser: CodeBrowser, owner: BrowserWindow, tabId: string, target: { kind: BrowserKind; origin: string },
  profile: ReturnType<typeof codeBrowserProfile>, opener?: string) {
  const view = createCodeBrowserView(owner, target, tabId, (next) => {
    if (browser.grant?.tab === tabId && (next.url !== browser.grant.url || next.loading || next.failed)) browser.grant = undefined;
    if (codeBrowser?.tabs.get(tabId) === view && !owner.isDestroyed() && !owner.webContents.isDestroyed()) {
      owner.webContents.send("desktop:code-browser-state", browserAgent.decorate(next));
    }
  }, {
    profile,
    limitHosts: () => browserAgent.hostsFor(tabId),
    agentHolds: () => browserAgent.holds(tabId),
    isTomverse: (address) => isTomverseUrl(address, tomverseOrigins()),
    openTab: (address) => openPopupTab(tabId, address),
    downloads: {
      // The save dialog starts in the download folder; a system without one starts in the home folder.
      directory: () => { try { return app.getPath("downloads"); } catch { return app.getPath("home"); } },
      testDirectory: () => DESKTOP_FIXTURE_ALLOWED ? fixture?.browserDownloads ?? null : null,
      title: (from) => from === "agent" ? nativeCopy().browserDownloadAgentTitle : nativeCopy().browserDownloadTitle,
    },
    ...(opener ? { opener } : {}),
  });
  browser.tabs.set(tabId, view);
  return view;
}

/** A page's link or window.open opens a tab of the panel: the same profile, kind and origin rules as the tab that opened it. */
function openPopupTab(openerTab: string, address: string): boolean {
  const browser = codeBrowser;
  const opener = browser?.tabs.get(openerTab);
  const owner = mainWindow;
  if (!browser || !opener || !owner || owner.isDestroyed() || browser.tabs.size >= MAX_CODE_BROWSER_TABS) return false;
  const view = createBrowserTab(browser, owner, randomUUID(), { kind: opener.kind, origin: opener.origin }, opener.profile, openerTab);
  void view.load(address);
  return true;
}

async function runCodeBrowser(value: unknown, by: "person" | "agent" = "person") {
  const command = browserCommand.parse(value);
  if (command.type === "close") { closeCodeBrowser(); return; }
  if (command.type === "agent-tools") {
    browserAgentSwitch.set(command.enabled);
    if (!command.enabled) {
      browserAgent.reset();
      if (codeBrowser) codeBrowser.grant = undefined;
    }
    broadcast();
    return;
  }
  if (command.type === "agent-chrome") {
    await desktopChrome.set(command.enabled);
    if (!command.enabled && browserAgent.chromeControl()) browserAgent.reset();
    broadcast();
    return;
  }
  if (command.type === "agent-web") {
    browserWebSwitch.set(command.enabled);
    // The agent's tab on a public site ends with the permission; a local page of its own stays.
    if (!command.enabled) {
      // Also while the person is steering it: taking the tab back does not keep it open for the agent.
      const held = browserAgent.agentTab();
      for (const [id, view] of codeBrowser?.tabs ?? []) {
        if (id !== held || view.kind !== "web") continue;
        closeCodeBrowserTab(id, true);
        browserAgent.reset();
      }
    }
    broadcast();
    return;
  }
  if (command.type === "sync" || command.type === "pick" || command.type === "agent-stop" || command.type === "agent-resume") return browserAgent.command(command);
  const owner = mainWindow;
  const scope = currentBrowserScope();
  if (!scope || !owner || owner.isDestroyed()) return;
  if (codeBrowser && codeBrowser.scope !== scope) closeCodeBrowser();
  const browser: CodeBrowser = codeBrowser ??= { scope, tabs: new Map() };
  if (command.type === "clear-data") {
    // The profile of the tab the person is on (or of the project the panel is in, when that tab holds no page yet).
    const profile = (command.tab ? browser.tabs.get(command.tab) : undefined)?.profile ?? codeBrowserProfile();
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox(owner, {
      type: "warning", title: copy.browserClearTitle, message: copy.browserClearPrompt, detail: copy.browserClearDetail,
      buttons: [copy.cancel, copy.browserClearAccept], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response !== 1 || owner.isDestroyed() || codeBrowser !== browser) return false;
    await profile.clearData();
    // A page that stayed open would keep the sign-in it holds in memory.
    for (const view of browser.tabs.values()) if (view.profile === profile) view.reloadAfterClear();
    return true;
  }
  const tabId = command.tab;
  const existing = browser.tabs.get(tabId);
  if (command.type === "share" || command.type === "unshare") {
    const url = existing?.shareableUrl();
    browser.grant = command.type === "share" && browserTools().inspection && currentCodeBrowserScope() !== null && url && browser.visibleTab === tabId &&
      runId && state.task?.id && state.task.status === "running" && state.task.execution?.executionMode === "tomverse_api" &&
      !suspended ? { tab: tabId, runId, url } : undefined;
    return Boolean(browser.grant);
  }
  if (command.type === "close-tab") {
    if (browser.grant?.tab === tabId) browser.grant = undefined;
    browser.tabs.delete(tabId);
    existing?.close();
    return;
  }
  if (command.type === "open") {
    let address = classifyBrowserAddress(command.url);
    if (!address) throw new Error("Enter a public https address, or an address on this computer or your own network.");
    // The project the panel is in now (the person's own address); a tab still open from another project is replaced, not reused.
    const profile = codeBrowserProfile();
    if (by === "agent") {
      // The agent opens a local page or (with the person's second switch) a public site; a private-network page is the person's alone.
      if (address.kind === "private") throw new Error("Only a person opens a page on their own network.");
    } else {
      // A name is looked up first: a private name must answer privately, and a name that answers a public address over plain http is refused.
      address = await admitTypedAddress(address, (host) => profile.resolveHost(host));
      if (!address) throw new Error("That address is not on this computer or your own network.");
      if (codeBrowser !== browser || currentBrowserScope() !== scope || owner.isDestroyed()) return;
    }
    const { kind, url: target } = address;
    if (browser.grant?.tab === tabId) browser.grant = undefined;
    const live = browser.tabs.get(tabId);
    // A web tab takes any public https address; a local or private tab stays on its origin. A tab of the other kind (or another origin) is replaced.
    if (live?.kind === kind && live.profile === profile && (kind === "web" || live.origin === target.origin)) return live.load(target.href);
    if (!live && browser.tabs.size >= MAX_CODE_BROWSER_TABS) throw new Error("Close a browser tab before opening another.");
    live?.close();
    const view = createBrowserTab(browser, owner, tabId, { kind, origin: kind === "web" ? "" : target.origin }, profile);
    return view.load(target.href);
  }
  if (command.type === "layout") {
    browser.visibleTab = command.bounds ? tabId : undefined;
    if (browser.grant?.tab !== browser.visibleTab) browser.grant = undefined;
    for (const [id, view] of browser.tabs) if (id !== tabId) view.hide();
  }
  existing?.apply(command);
}

// Terminals are off until the person turns them on. The host owns the shells and decides the folder from the open task.
const codeTerminalPath = () => join(app.getPath("userData"), "code-terminal.txt");
let codeTerminalEnabled = false;
const terminalHost = new TerminalHost({
  launch: createTerminalLaunch(() => { try { return createRequire(__filename)("node-pty"); } catch { return null; } }),
  env: () => terminalEnv(),
  emit: (event) => {
    const window = mainWindow;
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send("desktop:code-terminal-event", event);
  },
});

function terminalProjectOpen() {
  return Boolean(projectRoot && !projectRoot.remote && currentHistoryScope() && codeConnection() && !signingOut && !invalidatingSession && !closing);
}

function terminalAvailable() {
  return Boolean(state.task?.id && terminalProjectOpen());
}

function terminalWorkspace() {
  const task = state.task;
  const scope = currentHistoryScope();
  const root = projectRoot;
  if (!task?.id || !scope || !root || !terminalAvailable()) return null;
  let project: ProjectRoot | null = null;
  if (same(task.root, root.path)) project = root;
  else {
    const worktree = task.liveCli ? liveCliWorktree(task.root, root) : readManagedWorktree(managedWorktreeHome(scope), task.root);
    if (worktree && !worktree.info.unavailable) project = worktree.project;
  }
  if (!project) return null;
  try { assertProjectRoot(project); } catch { return null; }
  return { task: task.id, cwd: project.path };
}

const terminalApi = createTerminalApi({
  host: terminalHost, workspace: terminalWorkspace, enabled: () => codeTerminalEnabled,
  setEnabled: (enabled) => {
    writeFileAtomic(codeTerminalPath(), enabled ? "enabled" : "disabled");
    codeTerminalEnabled = enabled;
    broadcast();
  },
});

// Typing the fixed sign-in command into a task terminal is the only way a sign-in starts; with the terminal off the screen explains instead.
function typeCliLogin(command: string): CliLoginOpen {
  if (!codeTerminalEnabled) return "terminalOff";
  const workspace = terminalWorkspace();
  if (!workspace) return "noTask";
  try {
    const terminal = terminalHost.open(workspace.task, workspace.cwd, 120, 30);
    terminalHost.input(terminal.id, command);
    return "opened";
  } catch {
    return "unavailable";
  }
}

const providerCli = createProviderCliHost({
  trustPath: () => join(app.getPath("userData"), "provider-cli-trust-" + createHash("sha256").update(browserSession?.accountId ?? "this-device").digest("hex") + ".json"),
  writeTrust: writeFileAtomic,
  hasSaved: () => Object.keys(state.cliPaths).length > 0,
  typeIntoTerminal: typeCliLogin,
  shell: () => loginShellKind(defaultShell().file),
});

function loadCodeTerminal() {
  try { codeTerminalEnabled = readFileSync(codeTerminalPath(), "utf8") === "enabled"; }
  catch { codeTerminalEnabled = false; }
  browserAgentSwitch.load();
  browserWebSwitch.load();
  void desktopChrome.load();
  computer.load();
}

/** The host tools a Code run gets, as the person's settings are now: the same for a new task and for one that resumes or continues. */
function codeRunTools() {
  if (projectRoot?.remote) return {};
  const { agent, inspection, web, chrome } = browserTools();
  return { taskSsh: true, ...(inspection ? { browserSnapshot: true } : {}), ...(agent ? { browserAgent: true } : {}), ...(web ? { browserWeb: true } : {}), ...(chrome ? { browserChrome: true } : {}), ...(computer.host.toolsAvailable() ? { computerUse: true } : {}), ...(codeTerminalEnabled && !projectRoot?.remote ? { terminalRead: true } : {}),
    // The paid web search only where the server this app reached offers it; the route checks the key, plan and credits again.
    ...(state.capabilities?.codeWebSearch ? { webSearch: true } : {}) };
}

// The agent reads the shared terminals of the task it is running, only while that run is live, and never types into them.
function replyToTerminalRead(event: Extract<WorkerEvent, { type: "terminal-read" }>) {
  const child = worker;
  const live = Boolean(child && runId === event.runId && event.runId !== discardedRunId && state.busy &&
    state.task?.status === "running" && !suspended);
  let reply = live ? terminalApi.read({ lines: event.lines, ...(event.terminal === undefined ? {} : { terminal: event.terminal }) }) : null;
  const key = codeConnection()?.key;
  if (reply && key) reply = { ...reply, text: cleanText(reply.text, key) };
  if (child && child === worker) {
    try { send({ type: "terminal-read-result", runId: event.runId, requestId: event.requestId, reply }); }
    catch { /* The task or runtime ended before the reply. */ }
  }
}

let accountSettingsApi: { signal: AbortSignal; request: ReturnType<typeof createAccountSettingsApi> } | undefined;

function connectedSettingsApi() {
  const active = browserSession;
  if (!active || state.account.stage !== "connected" || signingOut || closing) throw new Error("Connect your Tomverse account first.");
  const signal = chatSession.signal;
  if (accountSettingsApi?.signal !== signal) {
    const accountId = active.accountId;
    accountSettingsApi = {
      signal,
      request: createAccountSettingsApi(accountOrigin ?? DESKTOP_LIVE_ORIGIN, async () => {
        signal.throwIfAborted();
        if (signingOut || closing || browserSession?.accountId !== accountId) throw new Error("The Desktop account changed.");
        if (browserSession.expiresAt <= Date.now() + 30_000) await renewBrowserSession(browserSession);
        signal.throwIfAborted();
        if (signingOut || closing || browserSession?.accountId !== accountId) throw new Error("The Desktop account changed.");
        return browserSession.accessToken;
      }, signal),
    };
  }
  return accountSettingsApi.request;
}

async function accountSettings(value: unknown) {
  const input = desktopAccountSettingsInput.parse(value);
  const request = connectedSettingsApi();
  if (input.action === "pinConversation" && (state.account.stage !== "connected" || input.accountScope !== state.account.draftNamespace)) {
    return { kind: "refused" } as const;
  }
  return request(input);
}

let connectorApi: { settings: ReturnType<typeof connectedSettingsApi>; api: ReturnType<typeof createConnectorApi> } | undefined;

// Connector management shares the account settings session; the renderer only names typed actions.
function connectors() {
  if (!state.capabilities?.plugins) throw new Error("Plugins are unavailable.");
  const settings = connectedSettingsApi();
  if (connectorApi?.settings !== settings) {
    const origin = accountOrigin ?? DESKTOP_LIVE_ORIGIN;
    const signal = chatSession.signal;
    connectorApi = { settings, api: createConnectorApi({
      send: settings.send, signal,
      authorize: (url) => openConnectorOAuthWindow({ owner: mainWindow, url, accountOrigin: new URL(origin).origin, signal,
        language: state.language ?? "en", title: (host) => desktopConnectorCopy[state.language ?? "en"].windowTitle.replace("{host}", () => host) }),
    }) };
  }
  return connectorApi.api;
}

let pluginCatalogHost: { signal: AbortSignal; host: ReturnType<typeof createPluginCatalog> } | undefined;

// The Plugins screen's platform list is the web's, read over the Desktop bearer; the app carries none. One copy per account session.
function pluginCatalog() {
  const signal = chatSession.signal;
  if (pluginCatalogHost?.signal !== signal) {
    pluginCatalogHost = { signal, host: createPluginCatalog({
      read: (known) => withChatAccount((api) => api.pluginCatalog(known)),
      // A logo is a public file of the account origin: no cookie or token goes with it, and a redirect is not followed.
      fetchLogo: (path) => fetch(new URL(path, accountOrigin ?? DESKTOP_LIVE_ORIGIN), { credentials: "omit", redirect: "error", cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) }),
    }) };
  }
  return pluginCatalogHost.host;
}

let accountDataApi: { signal: AbortSignal; api: AccountDataApi } | undefined;
let importedUnlockApi: { signal: AbortSignal; api: ImportedSourceUnlock } | undefined;

// Unlock grants for imported originals live in this object only, and end with the account session.
function connectedImportedUnlock() {
  const settings = connectedSettingsApi();
  const signal = chatSession.signal;
  if (importedUnlockApi?.signal !== signal) importedUnlockApi = { signal, api: createImportedSourceUnlock({ settings, signal }) };
  return importedUnlockApi.api;
}

async function pickLocalFile({ extensions, maxBytes }: { extensions: readonly string[]; maxBytes: number }) {
  const window = mainWindow;
  if (!window || window.isDestroyed() || closing) return null;
  const result = await dialog.showOpenDialog(window, { properties: ["openFile", "dontAddToRecent"],
    filters: [{ name: "Files", extensions: [...extensions] }] });
  const path = result.filePaths[0];
  if (result.canceled || !path || closing || !isAbsolute(path)) return null;
  if (!statSync(path).isFile() || statSync(path).size > maxBytes) throw new AccountDataRefusal("failed", "FILE_TOO_LARGE");
  return { name: basename(path), bytes: await readFile(path) };
}

function connectedAccountData() {
  const settings = connectedSettingsApi();
  const signal = chatSession.signal;
  if (accountDataApi?.signal !== signal) {
    accountDataApi = {
      signal,
      api: createAccountDataApi({
        settings,
        save: (file) => saveGeneratedFile(async () => ({ bytes: await file.load(), suggestedName: file.suggestedName, extension: file.extension }),
          nativeCopy().saveGenerated, file.filterName, { suggestedName: file.suggestedName, extension: file.extension }),
        afterAccountDeleted: signOut,
        language: () => state.language ?? "en",
        origin: accountOrigin ?? DESKTOP_LIVE_ORIGIN,
        pickFile: pickLocalFile,
        openExternal: (url) => shell.openExternal(url),
        linkProviders: () => state.capabilities?.socialLink ?? [],
        signal,
      }),
    };
  }
  return accountDataApi.api;
}

let assistantImportApi: { signal: AbortSignal; api: AssistantImportApi } | undefined;

// The package wizard runs in the window; its requests and its file dialog stay here, bound to the account.
function connectedAssistantImport() {
  const settings = connectedSettingsApi();
  const signal = chatSession.signal;
  if (assistantImportApi?.signal !== signal) {
    assistantImportApi = { signal, api: createAssistantImportApi({ settings, origin: accountOrigin ?? DESKTOP_LIVE_ORIGIN, pickFile: pickLocalFile }) };
  }
  return assistantImportApi.api;
}

async function billing(value: unknown) {
  const input = desktopBillingInput.parse(value);
  if (input.action === "closeCheckout") return { ok: true, value: { closed: billingWindowHost.close() } };
  if (!state.capabilities?.billing) throw new Error("Billing is unavailable.");
  // A Plan tab that mounts later asks for the current state once; only the connected account's records are in it.
  if (input.action === "purchases") return { ok: true, value: billingState() };
  const request = connectedSettingsApi();
  if (billingApi?.request !== request) {
    const signal = chatSession.signal;
    billingApi = { request, signal, api: createBillingApi(request, {
      accountSignal: signal,
      timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || null,
      checkoutOpen: billingWindowHost.isOpen,
      openCheckout: (url, purpose) => billingWindowHost.open(url, purpose, signal),
      purchasesChanged: publishBilling,
    }) };
  }
  return billingApi.api.billing(input);
}

// Managed Code credits share the account session; one reservation per signed-in window, kept alive here in the main process.
let managedCodeSession: { signal: AbortSignal; session: ManagedCodeSession } | undefined;
async function managedCode(value: unknown) {
  const input = desktopManagedCodeInput.parse(value);
  if (!state.capabilities?.managedCode) throw new Error("Managed Code credits are unavailable.");
  const settings = connectedSettingsApi();
  const signal = chatSession.signal;
  if (managedCodeSession?.signal !== signal) {
    managedCodeSession = { signal, session: createManagedCodeSession({ client: createManagedCodeClient({ send: settings.send, signal }), signal }) };
  }
  return managedCodeSession.session.run(input);
}

// Cloud Code tasks share the account session too; the host keeps the jobs of the signed-in window. The project is the
// one open now: its tracked files are the snapshot, and the patch is applied back only to that same folder.
let cloudExecutionHost: { signal: AbortSignal; host: CloudExecutionHost } | undefined;
// One record of where each task started, shared by every host: it outlives a new sign-in and a restart.
let cloudOrigins: CloudOriginStore | undefined;
const cloudOriginStore = () => cloudOrigins ??= createCloudOriginStore(join(app.getPath("userData"), "cloud-task-origins.json"));
async function cloudProject(): Promise<CloudProject> {
  const project = projectRoot;
  if (!project || !state.root) return { unavailable: "noProject" };
  if (project.remote) return { unavailable: "remoteProject" };
  const repository = await readGitProject(project);
  if (!repository || repository === "unavailable") return { unavailable: "notGit" };
  return { name: basename(repository.root), git: { root: repository.root, executable: repository.executable } };
}
async function cloudExecution(value: unknown) {
  const input = desktopCloudExecutionInput.parse(value);
  if (!state.capabilities?.cloudExecution) throw new Error("Cloud execution is unavailable.");
  const settings = connectedSettingsApi();
  const signal = chatSession.signal;
  if (cloudExecutionHost?.signal !== signal) {
    const managed = createManagedCodeClient({ send: settings.send, signal });
    cloudExecutionHost = { signal, host: createCloudExecutionHost({ client: createCloudExecutionClient({ send: settings.send, signal }),
      catalog: () => managed.catalog(), project: cloudProject, origins: cloudOriginStore(), signal }) };
  }
  return cloudExecutionHost.host.run(input);
}

async function sendChat(request: ChatTurnInput): Promise<ChatTurnResult> {
  const { handoffId, ...draft } = request;
  if (draft.deepResearchDepth || draft.modelId === DEEP_RESEARCH_MODEL_ID) {
    if (!state.capabilities?.deepResearch || !draft.deepResearchDepth || draft.modelId !== DEEP_RESEARCH_MODEL_ID ||
        draft.selectionMode !== "manual" || !draft.prompt.trim() || handoffId) {
      throw new Error("Deep Research is unavailable for this draft.");
    }
  }
  if (handoffId && draft.conversationId) throw new Error("Use the excerpt in a new Chat draft.");
  if (draft.tools && !state.capabilities?.composerTools) throw new Error("Chat composer options are unavailable.");
  if (draft.effort === "medium" && !state.capabilities?.reasoningSteps) throw new Error("This reasoning effort is unavailable.");
  if (draft.mcpConnectionId && (!state.capabilities?.chatPlugin || draft.deepResearchDepth || handoffId)) {
    throw new Error("Plugins are unavailable for this draft.");
  }
  const attachments = resolveStagedAttachments(draft.attachmentUploadIds);
  return withChatAccount(async (api) => {
    const input = { ...draft, prompt: withHandoffExcerpt("chat", draft.prompt, handoffId),
      currentLocation: chatLocationAllowed() ? draft.currentLocation : undefined };
    const window = mainWindow;
    const turn = new AbortController();
    chatTurn = turn;
    const signal = turn.signal;
    const accountSignal = chatSession.signal;
    let assistantId: string = randomUUID();
    let id = input.conversationId;
    let sourceId: string | undefined;
    let partial = "";
    let modelId: string | undefined;
    let applied: ChatTurnResult["applied"];
    let streamStarted = false;
    let failed = false;
    let contextChanged = false;
    let researchSubmitted = false;
    let imageOffer: ChatTurnResult["imageOffer"];
    let refinerAttempt: RefinerAttempt | undefined;
    let lastProgressAt = 0;
    let lastMcpProgress: ChatTurnProgress["mcpProgress"];
    const publish = (update: Omit<ChatTurnProgress, "requestId" | "conversationId">) => {
      if (!id || !window || window.isDestroyed() || window.webContents.isDestroyed() || window !== mainWindow ||
          accountSignal.aborted || signal.aborted || signingOut || closing) return;
      window.webContents.send("chat:progress", { requestId: input.requestId, conversationId: id, ...update });
    };
    try {
      try {
        if (id) await api.configure(await api.conversation({ id }, true, signal), input, signal);
        else {
          id = await api.create(input, signal);
          if (input.tools && Object.keys(input.tools).length) {
            await api.configure(await api.conversation({ id }, true, signal), input, signal);
          }
        }
        publish({});
        // An Auto turn in plain text may be prepared by the Prompt Refiner, as on the web. The question is saved under the
        // request id the server minted for the held draft, and the held decision rides on the stream request.
        const settings = (() => { try { return connectedSettingsApi(); } catch { return null; } })();
        if (settings && refinerEligible({ enabled: state.capabilities?.promptRefiner === true, conversationId: id, prompt: input.prompt,
          selectionMode: input.selectionMode, attachmentCount: attachments.length, deepResearch: Boolean(input.deepResearchDepth),
          plugin: Boolean(input.mcpConnectionId), handoff: Boolean(handoffId) })) {
          refinerAttempt = await prepareRefinedTurn(settings, { conversationId: id, prompt: input.prompt }, signal);
        }
        const refined = refinerAttempt?.refined ?? null;
        sourceId = await api.saveQuestion(id, refined ? { ...input, requestId: refined.clientRequestId } : input, signal);
        // The saved question is the draft's exact text, so the held decision survives the draft's removal (a database check at commit).
        await refinerAttempt?.finish();
        if (input.deepResearchDepth) assistantId = desktopResearchAnswerId(id, sourceId);
        if (handoffId) removeWorkspaceHandoff(handoffId);
        for (const attachment of attachments) attachmentReceipts.delete(attachment.uploadId);
        publish({ savedPrompt: input.prompt });
        const saved = await api.conversation({ id }, true, signal);
        streamStarted = true;
        const result = await api.stream(saved, refined ? { ...input, promptRefinerDecision: refined.decision } : input, sourceId, assistantId, signal, (text, mcpState) => {
          if (mcpState && mcpState !== lastMcpProgress) {
            lastMcpProgress = mcpState;
            publish({ mcpProgress: mcpState });
          }
          if (text === partial) return;
          partial = text;
          const now = Date.now();
          if (now - lastProgressAt >= 50) {
            lastProgressAt = now;
            publish({ text });
          }
        }, (id) => {
          modelId = id;
          publish({ modelId: id });
        });
        researchSubmitted = Boolean(result && "deepResearch" in result);
        if (result && "imageTurn" in result && result.imageTurn && sourceId) {
          // As on the web, the server's judgement starts the image at once; only a failed start is kept for a retry.
          const offer = { conversationId: id, sourceUserMessageId: sourceId, assistantMessageId: assistantId, modelId: input.modelId, request: result.imageTurn };
          const started = signal.aborted ? { ok: true as const } : await startImageTurn(connectedSettingsApi(), imageTurnFromOffer(offer)).catch(() => ({ ok: false as const }));
          if (!started.ok) imageOffer = offer;
        }
        applied = result?.appliedReasoningEffort;
        if (applied) publish({ applied });
      } catch (error) {
        failed = !signal.aborted;
        contextChanged = failed && error instanceof DesktopChatContextChanged;
      } finally {
        await refinerAttempt?.finish();
      }
      const savedId = id;
      const conversation = savedId && !accountSignal.aborted
        ? await withChatAccount((fresh) => fresh.conversation({ id: savedId }, true)).catch(() => null)
        : null;
      const answer = conversation?.messages.find((message) => message.id === assistantId);
      const status = answer?.status === "normal" ? "saved"
        : input.deepResearchDepth && (answer?.status === "pending" || researchSubmitted && !answer) ? "researching"
          : signal.aborted ? "stopped"
          : input.deepResearchDepth && answer?.status === "error" ? "failed"
          : input.deepResearchDepth && answer?.status === "incomplete" ? "unconfirmed"
          : answer || partial ? "partial" : contextChanged ? "failed"
            : streamStarted ? "unconfirmed" : failed ? "failed" : "unconfirmed";
      return { conversation, status, partial: answer ? "" : partial, modelId, applied, savedQuestion: Boolean(sourceId),
        ...(sourceId ? { sourceUserMessageId: sourceId } : {}),
        ...(imageOffer && !answer ? { imageOffer } : {}),
        ...(contextChanged && status === "failed" ? { contextChanged: true } : {}) };
    } finally {
      if (chatTurn === turn) chatTurn = null;
    }
  }, "chat");
}

async function sendReview(input: ReviewTurnInput): Promise<ReviewTurnResult> {
  const attachments = resolveStagedAttachments(input.attachmentUploadIds);
  const capability = state.capabilities?.review;
  if (!capability || input.choices.length > capability.modelLimit || (input.mode === "easy" && !capability.easy) ||
      (input.tools && !state.capabilities?.reviewTools) || (input.deepResearchDepth && !state.capabilities?.reviewDeepResearch) ||
      (input.onlyModelId === DEEP_RESEARCH_MODEL_ID && !input.deepResearchDepth) || (input.mcpConnectionId && !state.capabilities?.reviewPlugin)) {
    throw new Error("The selected Review options are unavailable.");
  }
  const currentLocation = chatLocationAllowed() ? input.currentLocation : undefined;
  const reviewContext = state.capabilities?.reviewContext === true;
  return withChatAccount(async (api) => {
    const window = mainWindow;
    const turn = new AbortController();
    chatTurn = turn;
    const signal = turn.signal;
    const accountSignal = chatSession.signal;
    let id = input.conversationId;
    let savedQuestion = false;
    let dispatching = false;
    let researchSubmitted = false;
    const responses = new Map<string, { id: string; text: string }>();
    const publish = (update: Omit<ReviewTurnProgress, "requestId" | "conversationId">) => {
      if (!id || !window || window !== mainWindow || window.isDestroyed() || window.webContents.isDestroyed() ||
          accountSignal.aborted || signal.aborted || signingOut || closing) return;
      window.webContents.send("review:progress", { requestId: input.requestId, conversationId: id, ...update });
    };
    try {
      try {
        let current = id ? await api.conversation({ id, product: "review" }, true, signal) : null;
        let modelIds = input.choices;
        // Deep Research is one more column of the Review, put to that model alone.
        const limit = Math.min(3, capability.modelLimit);
        let researchHeld: string[] | undefined;
        const only = input.onlyModelId;
        if (input.deepResearchDepth) {
          if (!(await api.models()).some((model) => model.id === DEEP_RESEARCH_MODEL_ID)) throw new Error("Deep Research is unavailable.");
          // Like any send, the Review then holds the models the composer shows; a new Review gives up the last ones that do not fit.
          researchHeld = [...(current ? input.choices : input.choices.slice(0, Math.max(0, limit - 1))), DEEP_RESEARCH_MODEL_ID];
          if (researchHeld.length > limit) throw new Error("There is no room for Deep Research in this Review.");
          modelIds = [DEEP_RESEARCH_MODEL_ID];
        }
        // A follow-up for one model goes to a saved Review that already holds that model; nothing else about the Review changes.
        if (only && !current?.selectedModels.includes(only)) throw new Error("The model is not part of this Review.");
        if (!only && !input.deepResearchDepth && input.mode === "easy") {
          const context = current?.messages.filter((message) => message.role === "user").slice(-2)
            .map((message) => message.content).join("\n") ?? "";
          const decision = await api.routeReview(input, context, signal, attachments);
          if (decision?.kind === "image" && state.capabilities?.images && !attachments.length) {
            const models = decision.choices.flatMap(({ modelId }) => modelId ? [modelId] : []);
            if (models.length) return { conversation: null, status: "saved", savedQuestion: false, partial: [],
              imageOffer: { prompt: input.prompt, models, quality: IMAGE_QUALITY_BY_PRESET[decision.preset],
                unavailable: decision.choices.flatMap(({ modelId, provider }) => modelId ? [] : [provider]) } };
          }
          if (decision?.kind !== "text" || decision.choices.some((choice) => !choice.modelId)) {
            throw new Error("Tomverse could not route this Review as text.");
          }
          modelIds = decision.choices.map((choice) => choice.modelId!);
        }
        if (input.effort !== "default") {
          const effort = input.effort;
          if (effort === "medium" && !state.capabilities?.reasoningSteps) throw new Error("This reasoning effort is unavailable.");
          const models = await api.models({ reasoningSteps: state.capabilities?.reasoningSteps === true });
          if (input.mode !== "professional" || modelIds.some((modelId) =>
            !models.find((model) => model.id === modelId)?.reasoningEfforts?.includes(effort))) {
            throw new Error("The selected models do not share this reasoning effort.");
          }
        }
        // What the Review holds once this send is made. Easy mode has routed its providers to models by now; the research column
        // of a Review stays while a place is free beside the models that answer.
        const held = researchHeld ?? (!only && current?.selectedModels.includes(DEEP_RESEARCH_MODEL_ID) && modelIds.length < limit
          ? [...modelIds, DEEP_RESEARCH_MODEL_ID] : modelIds);
        if (!id) {
          id = await api.createReview(held, input.prompt, signal);
          if (input.tools && Object.keys(input.tools).length) {
            await api.configureReview(await api.conversation({ id, product: "review" }, true, signal), held, signal, input.tools);
          }
        } else if (current && !only) {
          await api.configureReview(current, held, signal, input.tools);
        }
        current = await api.conversation({ id, product: "review" }, true, signal);
        if (!only && current.selectedModels.length !== held.length || !held.every((modelId) => current!.selectedModels.includes(modelId))) {
          throw new Error("Tomverse did not confirm the selected Review models.");
        }
        const admission = modelIds.length > 1 ? await api.admitReview(current, input, modelIds, signal, attachments) : undefined;
        const reviewId = id;
        const sourceId = await api.saveQuestion(id, input.deepResearchDepth ? { ...input, onlyModelId: DEEP_RESEARCH_MODEL_ID } : input, signal);
        savedQuestion = true;
        for (const attachment of attachments) attachmentReceipts.delete(attachment.uploadId);
        publish({ savedPrompt: input.prompt });
        const saved = await api.conversation({ id, product: "review" }, true, signal);
        dispatching = true;
        await Promise.allSettled(modelIds.map(async (modelId) => {
          const assistant = { id: input.deepResearchDepth ? desktopResearchAnswerId(reviewId, sourceId) : randomUUID(), text: "" };
          responses.set(modelId, assistant);
          let lastProgressAt = 0;
          const result = await api.stream(saved, { modelId, selectionMode: "manual", effort: input.effort, review: true, admission, reviewContext,
            ...(input.mcpConnectionId ? { mcpConnectionId: input.mcpConnectionId } : {}),
            currentLocation: input.deepResearchDepth ? undefined : currentLocation, deepResearchDepth: input.deepResearchDepth },
            sourceId, assistant.id, signal, (text) => {
              assistant.text = text;
              const now = Date.now();
              if (now - lastProgressAt >= 50) {
                lastProgressAt = now;
                publish({ modelId, text });
              }
            });
          if (result && "deepResearch" in result) researchSubmitted = true;
        }));
      } catch {
        // Keep any saved question available for a readback after a refusal or transport failure.
      }
      const savedId = id;
      const conversation = savedId && !accountSignal.aborted
        ? await withChatAccount((fresh) => fresh.conversation({ id: savedId, product: "review" }, true)).catch(() => null)
        : null;
      const stored = new Map(conversation?.messages.map((message) => [message.id, message]));
      const partial = [...responses].flatMap(([modelId, response]) =>
        response.text && !stored.has(response.id) ? [{ modelId, text: response.text }] : []);
      // A research run that the server accepted is under way, not unfinished: its answer arrives by polling.
      const completed = [...responses.values()].filter(({ id }) => stored.get(id)?.status === "normal" ||
        (researchSubmitted && input.deepResearchDepth && (!stored.has(id) || stored.get(id)?.status === "pending"))).length;
      const status = completed && completed === responses.size ? "saved" : signal.aborted ? "stopped"
        : completed || partial.length ? "partial" : dispatching ? "unconfirmed" : "failed";
      return { conversation, status, savedQuestion, partial };
    } finally {
      if (chatTurn === turn) chatTurn = null;
    }
  }, "review");
}

// `named` asks for the destination before `load` runs, for a download that cannot be repeated
// (a single-use link): cancelling the dialog then spends nothing.
async function saveGeneratedFile(load: () => Promise<{ bytes: Uint8Array; suggestedName: string; extension: string }>,
  title: string, filterName: string, named?: { suggestedName: string; extension: string }) {
  const window = mainWindow;
  const accountSignal = chatSession.signal;
  const owner = browserSession?.accountId;
  if (!window || !owner) return false;
  const current = () => window === mainWindow && !window.isDestroyed() && !accountSignal.aborted &&
    !signingOut && !closing && browserSession?.accountId === owner;
  if (!current() || savingGenerated || state.update.stage === "installing") return false;
  savingGenerated = true;
  try {
    const loaded = named ? undefined : await load();
    if (!current()) return false;
    const target = await dialog.showSaveDialog(window, {
      title, defaultPath: (named ?? loaded!).suggestedName,
      filters: [{ name: filterName, extensions: [(named ?? loaded!).extension] }],
    });
    if (target.canceled || !target.filePath || !isAbsolute(target.filePath) || !current()) return false;
    const { bytes } = loaded ?? await load();
    if (!current()) return false;
    const staging = join(dirname(target.filePath), `.tomverse-save-${randomUUID()}.tmp`);
    const file = await open(staging, "wx", 0o600);
    try {
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      if (!current()) return false;
      await link(staging, target.filePath);
      return true;
    } finally {
      await unlink(staging).catch(() => {});
    }
  } finally {
    savingGenerated = false;
  }
}

function saveImage(id: string, modelId: string) {
  const copy = nativeCopy();
  return saveGeneratedFile(async () => {
    const image = await withChatAccount((api) => api.imageBytes(id, false));
    return { bytes: image.bytes, suggestedName: imageDownloadFilename({ generationId: id, modelId, mimeType: image.mimeType }),
      extension: imageDownloadExtension(image.mimeType) };
  }, copy.saveImage, copy.imageFilter);
}

function saveArtifact(input: SaveArtifactInput) {
  const format = requireArtifactFormat(input.format);
  return saveGeneratedFile(async () => ({
    bytes: await withChatAccount((api) => api.artifactBytes(input)),
    suggestedName: sanitizeArtifactFilename(input.filename, input.format),
    extension: format.extension.slice(1),
  }), nativeCopy().saveGenerated, format.label);
}

async function restoreBrowserSession() {
  if (!DESKTOP_AUTH_ALLOWED) return;
  const attempt = new AbortController();
  loginAttempt = attempt;
  state.account = { stage: "restoring" };
  try {
    const saved = await sessionVault().read();
    if (!saved) {
      state.account = { stage: "idle" };
      return;
    }
    const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(12_000)]);
    if (saved.expiresAt - Date.now() <= 30_000) {
      const next = await rotateSavedSession(saved, signal);
      setBrowserSession(next.account, next.saved, next.storage);
      return;
    }
    const account = await readBrowserAccount(saved.accessToken, signal, accountOrigin);
    signal.throwIfAborted();
    if (account.id !== saved.accountId) throw new Error("The saved Desktop account changed.");
    setBrowserSession(account, saved, "device");
  } catch {
    state.account = { stage: "idle" };
  } finally {
    loginAttempt = null;
    broadcast();
  }
}

async function completeSignIn(result: BrowserSession, signal: AbortSignal) {
  signal.throwIfAborted();
  const saved = { accountId: result.account.id, accessToken: result.tokens.accessToken, refreshToken: result.tokens.refreshToken,
    expiresAt: Date.now() + result.tokens.expiresIn * 1_000 };
  const vault = sessionVault();
  await vault.clear();
  const storage = await vault.save(saved, signal);
  signal.throwIfAborted();
  clearAccountWorkspace();
  setBrowserSession(result.account, saved, storage);
}

async function signIn(provider?: DesktopIdentityProvider) {
  if (!DESKTOP_AUTH_ALLOWED || loginAttempt || browserSession || signingOut || invalidatingSession || closing) return;
  const attempt = new AbortController();
  loginAttempt = attempt;
  state.account = { stage: "waiting" };
  broadcast();
  try {
    const result = await signInThroughBrowser({ openExternal: (url) => shell.openExternal(url),
      version: app.getVersion(), signal: attempt.signal, origin: accountOrigin, provider });
    await completeSignIn(result, attempt.signal);
  } catch {
    state.account = { stage: attempt.signal.aborted ? "idle" : "failed" };
  } finally {
    loginAttempt = null;
    broadcast();
  }
}

async function submitEmailLogin(input: DesktopLoginEmail): Promise<DesktopEmailResult> {
  if (!DESKTOP_LOGIN_WINDOW_REQUIRED || browserSession || loginAttempt || signingOut || invalidatingSession || closing) {
    return { ok: false, status: "unavailable" };
  }
  const attempt = new AbortController();
  loginAttempt = attempt;
  try {
    const send = (proof?: string) => signInByDesktopEmail(input, app.getVersion(), attempt.signal, accountOrigin, proof, state.language ?? undefined);
    let result = await send();
    if (!result.ok && result.status === "challenge" && input.action === "request" && loginWindow) {
      const proof = await solveEmailLoginChallenge(loginWindow, accountOrigin ?? DESKTOP_LIVE_ORIGIN, attempt.signal);
      if (proof) result = await send(proof);
    }
    if (result.ok && "session" in result) await completeSignIn(result.session, attempt.signal);
    return result.ok ? { ok: true } : result;
  } catch {
    return { ok: false, status: "failed" };
  } finally {
    if (loginAttempt === attempt) loginAttempt = null;
    broadcast();
  }
}

async function signOut() {
  const active = browserSession;
  if (!active || signingOut) return;
  const connected = state.account;
  signingOut = true;
  // Code's runtimes lose the token before anything else happens; a task that is still running sends nothing more.
  pushCodeSession();
  chatTurn?.abort();
  attachmentTransfer?.controller.abort();
  renewal?.controller.abort();
  // A paid voice session is ended on the server with this account's token, before the token goes.
  await voice.end((body, signal) => desktopChatApi(active.accessToken, signal, accountOrigin).voice(body, signal));
  state.account = { stage: "signing-out" };
  broadcast();
  await remoteControl.signingOut(active.accessToken);
  try {
    await sessionVault().clear();
    clearTimeout(sessionExpiry);
    browserSession = null;
    clearAccountWorkspace();
    state.account = { stage: "idle" };
    if (active.refreshToken) {
      try {
        await revokeBrowserSession(active.refreshToken, AbortSignal.timeout(5_000), accountOrigin);
      } catch {
        state.account = { stage: "idle", detail: "signOutRevokeFailure" };
      }
    }
  } catch {
    state.account = { ...connected, detail: "signOutStorageFailure" };
  } finally {
    signingOut = false;
    // A sign-out that could not finish keeps the session, and its runtimes get the token back.
    pushCodeSession();
    if (browserSession === active) scheduleSessionCheck(0);
    broadcast();
  }
}

function taskPulls() {
  const task = state.task;
  if (!task?.id || !task.savedLocally || task.unreadable || closing || signingOut ||
      state.busy || pendingMutation || confirmingMutation) return null;
  const record = historyRecord(task.id) ?? (DESKTOP_FIXTURE_ALLOWED ? nativeHistoryRecord(task.id) : null);
  if (!record) return null;
  try {
    const directory = join(record.storage, "sessions", sessionId.parse(task.id));
    const identity = pathIdentity(directory, "directory");
    if (!identity || realpathSync(directory) !== directory) return null;
    return { identity, file: join(directory, "github-links.json") };
  } catch { return null; }
}

const taskPullsInFlight = new Set<string>();

function readSavedPulls(file: string) {
  try {
    if (!pathIdentity(file, "file") || statSync(file).size > 16_384) return [];
    return z.array(pullEvidence).max(10).parse(JSON.parse(readFileSync(file, "utf8")))
      .filter((row) => githubPullUrl(row.url));
  } catch { return []; }
}

async function readTaskPullCommand(value: unknown) {
  const command = taskPullCommand.parse(value);
  const location = taskPulls();
  if (!location) return [];
  const readSaved = () => readSavedPulls(location.file);
  if (command.type === "list") return readSaved();
  if (taskPullsInFlight.has(location.file)) throw new Error("A GitHub check is already running for this task.");
  taskPullsInFlight.add(location.file);
  try {
    const session = chatSession.signal;
    const result = await readGithubPull(command.link, session);
    const current = taskPulls();
    if (session.aborted || current?.file !== location.file || current.identity !== location.identity) return [];
    const updated = [result, ...readSaved().filter((row) => row.url.toLowerCase() !== result.url.toLowerCase() ||
      row.environment !== result.environment)].slice(0, 10);
    writeFileAtomic(location.file, JSON.stringify(updated));
    const id = state.task?.id;
    if (id && state.history.some((row) => row.id === id)) {
      state.history = state.history.map((row) => row.id === id ? { ...row, pull: result.state } : row);
      broadcast();
    }
    return updated;
  } finally { taskPullsInFlight.delete(location.file); }
}

/** The folder the Git panel works on: the open task's own worktree, else the project. Null when it changed since it was chosen. */
function gitTarget() {
  if (!projectRoot || projectRoot.remote || closing || signingOut) return null;
  try {
    const worktree = state.task?.worktree;
    const scope = currentHistoryScope();
    const managed = !worktree ? null : state.task?.liveCli ? liveCliWorktree(worktree.path)
      : scope ? readManagedWorktree(managedWorktreeHome(scope), worktree.path) : null;
    if (worktree && !managed) return null;
    const project = managed?.project ?? projectRoot;
    assertProjectRoot(project);
    return { folder: project.path, managed: Boolean(managed), project, worktreeBase: state.task?.worktree?.base };
  } catch { return null; }
}

// A pull request the agent opened is linked to its task when the run ends; one made from the Git panel is linked at once.
const pullLinker = createPullLinker({
  currentTask: () => state.task?.id ?? null,
  ready: () => taskPulls() !== null,
  link: async (url) => {
    const id = state.task?.id;
    if (id) recordTaskPull(codeHistoryDisplayFile(), id, url);
    await readTaskPullCommand({ type: "read", link: { url, environment: "" } });
  },
});

const taskPullGh = () => DESKTOP_FIXTURE_ALLOWED && fixture ? createFixtureGhRunner(ghFixtureFile(fixture.profile)) : createGhRunner();

/** Puts a task's newest pull request on its row, when the row is in the open project's list. */
function showTaskPull(file: string, id: string) {
  if (codeHistoryDisplayFile() !== file || !state.history.some((row) => row.id === id)) return;
  const pullRequest = readCodeHistoryDisplay(file)[id]?.pulls?.[0];
  if (!pullRequest) return;
  state.history = state.history.map((row) => row.id === id ? { ...row, pullRequest } : row);
  broadcast();
}

/** A pull request a task opened: kept with the task's display data (so a restart keeps it) and read with gh right away. */
function recordTaskPull(file: string | null, id: string, url: string) {
  if (!file) return;
  try { if (!addTaskPull(file, id, url)) return; }
  catch { return; }
  showTaskPull(file, id);
  void taskPullRefresher.refresh("linked");
}

// Every badge of the open project's list is read with this computer's gh sign-in: on a timer, when the window gets focus, and once
// when a pull request is recorded. A pass reads only rows that are due (task-pull-status.ts), one at a time.
const taskPullRefresher = createTaskPullRefresher({
  rows: () => state.history.flatMap((row) => row.pullRequest && !row.unreadable ? [{ id: row.id, pull: row.pullRequest }] : []),
  read: async (url) => {
    const run = taskPullGh();
    return run ? readTaskPullWithGh(run, url) : "gh-missing";
  },
  save: (id, pull) => {
    const file = codeHistoryDisplayFile();
    if (!file || closing) return;
    try { if (saveTaskPull(file, id, pull)) showTaskPull(file, id); }
    catch { /* The row keeps its last state. */ }
  },
});
setInterval(() => { if (!closing) void taskPullRefresher.refresh("timer"); }, TASK_PULL_REFRESH_MS).unref();

// A run next to the open one (a CLI task, or a scheduled one) that opens a pull request: its task's id is known at once when Desktop
// started it, and a scheduled run's when its task is saved.
const lanePulls = createLanePullRecorder({
  taskOf: (lane) => {
    const live = interactiveCodeRuns.get(lane);
    return live?.taskId ? { task: live.taskId, file: codeHistoryDisplayFile(live.source) } : null;
  },
  record: (file, task, url) => recordTaskPull(file, task, url),
});

const gitIntegration = createGitIntegration({
  userData: app.getPath("userData"),
  fixtureProfile: DESKTOP_FIXTURE_ALLOWED && fixture ? fixture.profile : null,
  target: gitTarget,
  busy: () => state.busy || Boolean(pending) || Boolean(approvalWindow) || pendingMutation !== null || confirmingMutation ||
    !!(projectRoot && parallel.lanes.folderBusy(state.task?.worktree?.path ?? projectRoot.path)),
  canAsk: () => !pending && !approvalWindow && !closing && !signingOut,
  showApproval,
  clearPending: (id) => { if (pending?.id === id) pending = null; },
  savedLinks: () => { const location = taskPulls(); return location ? readSavedPulls(location.file).map(({ url, environment }) => ({ url, environment })) : []; },
  linkPull: (url) => pullLinker.add(url),
  readPublic: (link) => readGithubPull(link, chatSession.signal),
  afterBranchChange: () => {
    const project = projectRoot;
    if (!project) return;
    void readGitProject(project).then((git) => {
      if (projectRoot === project) { codeGitProject = git; refreshWorktreeDraft(); broadcast(); }
    }, () => undefined);
  },
  allowAll: () => Boolean(projectRoot && !isRemoteShadow(projectRoot.path)) && permissionHost.runtimeMessage().mode === "allow_all",
});

// A model's draft of a commit message or a pull request: a read-only Ask run in the Code runtime, charged like a Code task.
const gitDrafter = createGitDrafter({
  target: () => { const target = gitTarget(); return target ? { project: target.project, ...(target.worktreeBase ? { worktreeBase: target.worktreeBase } : {}) } : null; },
  ready: () => reviewReady() && !pending && !approvalWindow,
  models: () => state.models, connection: codeConnection, protectedRoot: () => app.getPath("userData"), language: () => state.language ?? "en",
  request: async (command, timeoutMs) => worker ? (await runRecordedMutation(worker, command, (event) => event, timeoutMs)) ?? "unavailable" : "unavailable",
  confirm: confirmNative,
  cancel: cancelWorkerRequest,
});

/** See gateAgentGit: the review of a pull request's changes runs here before its card opens. */
const gateGitReview = (review: AgentReviewRequest | undefined, owner: AbortSignal | undefined, active: (() => boolean) | undefined, run: (gate: AgentGitGate) => Promise<AgentGitResult>) =>
  gateAgentGit({ reviews: independentReviews, stopped: () => closing || signingOut }, review, owner, active, run);

/** An agent's commit or push request: the same approval card as the person's, answered only in the approval window. */
async function replyToGitAction(event: Extract<WorkerEvent, { type: "git-action" }>) {
  const child = worker;
  const allowed = () => Boolean(child && worker === child && runId === event.runId && event.runId !== discardedRunId && state.busy && !closing && !signingOut);
  let result: AgentGitResult = { status: "error" };
  if (allowed()) {
    try { result = await gateGitReview(event.review, chatSession.signal, allowed, (gate) => gitIntegration.withGate(gate, () => gitIntegration.agent(event.action, allowed))); }
    catch { result = { status: "error" }; }
    if (!allowed() && result.status !== "denied") result = { status: "error" };
  }
  if (child && child === worker) {
    try { send({ type: "git-action-result", runId: event.runId, requestId: event.requestId, result }); }
    catch { /* The task or runtime ended before the reply. */ }
  }
}

/** The sandbox as a schedule of this project may rely on it: commands of a project on another machine run outside it, so for them it is as good as off. */
async function scheduleSandboxFactsFor(project?: string | null): Promise<SandboxFacts> {
  return project && isRemoteShadow(project) ? { mode: "off", available: false, writes: "none" } : scheduleSandboxFacts();
}

/** What the OS sandbox enforces on this computer for the mode the person set, read now. */
async function scheduleSandboxFacts() {
  const settings = readCodeSandboxSettings(codeSandboxDirectory());
  const found = await sandboxEnforcement(settings.mode, { stateDir: join(codeSandboxDirectory(), "state") });
  return { mode: settings.mode, available: found.available, writes: found.writes };
}

const parallel = createParallelHost({
  userData: app.getPath("userData"),
  origin,
  fastClock: DESKTOP_FIXTURE_ALLOWED && fixture !== null,
  fork: forkRunner,
  permissionMessage: (start, kept) => permissionForLane(start, permissionHost.runtimeMessage(), projectRoot,
    start.type === "start-provider-cli" || isCurrentHistoryScope(start.scope), currentPermissionMessage, kept),
  language: () => state.language ?? "en",
  broadcast: () => {
    broadcast();
    if (closing && !state.busy && !pendingMutation && !parallel.lanes.busy()) app.quit();
  },
  foreground: () => {
    const task = state.task;
    if (!task || task.liveCli || openCodeRunKey) return null;
    const busy = Boolean(runId && runId !== discardedRunId && state.busy);
    const said = [...task.entries].reverse().find((entry) => entry.role !== "user" && entry.role !== "plan" && entry.text.trim());
    return { key: busy && runId ? runId : IDLE_OPEN_TASK_KEY, busy, folder: task.root, title: task.title, status: task.status, taskId: task.id, changes: task.changes.length,
      ...(said && "text" in said ? { detail: said.text.replace(/\s+/g, " ").trim().slice(0, 160) } : {}) };
  },
  stopForeground: stop,
  taskSaved: (task, key, review) => {
    const live = interactiveCodeRuns.get(key);
    // A worktree task starts only from the open task's turn that completed (not stopped, failed or ended unknown, not signed out);
    // any other turn that made one says, in the history saved now, that its task did not start.
    const moved = worktreeContinuations.get(key);
    worktreeContinuations.delete(key);
    const startMoved = !!moved && !!task && key === openCodeRunKey && task.status === "completed" && !live?.owner.aborted;
    if (moved && task && !startMoved) task.entries.push(desktopCodeNotice("worktreeTaskNotStarted"));
    if (live) {
      if (task && live.apiEvidence) task = { ...task, ...live.apiEvidence };
      interactiveCodeRuns.delete(key);
      if (task?.id && live.history) {
        try { saveNativeHistory(live.history.home, task, live.history.mode); }
        catch { task.entries.push(desktopCodeNotice("unreadableCheckpoint")); }
      }
      if (key === openCodeRunKey) {
        pendingFollowUp?.resolve(false);
        pendingFollowUp = null;
        pendingQueue?.resolve(false);
        pendingQueue = null;
        leaveOpenCodeRun();
        if (!live.owner.aborted) state.task = task;
      }
      if (!live.owner.aborted) {
        notifyCodeResult(task?.status ?? "unknown");
        finishIndependentReview(task, review?.candidate, live.owner, live.source);
      }
      if (browserSession && !fixture && codeConnectionSwitchPending()) syncCodeConnection(browserSession);
    } else if (review?.keyIdentity) {
      const connection = codeConnection();
      if (connection && review.keyIdentity === createHash("sha256").update(connection.key).digest("hex")) {
        finishIndependentReview(task, review.candidate);
      }
    }
    if (startMoved && moved && task) {
      const from = task;
      const history = live?.history;
      setImmediate(() => void startWorktreeContinuation(moved, from, history));
    }
    refreshHistory();
    lanePulls.saved(key, live?.owner.aborted ? null : task?.id ?? null, codeHistoryDisplayFile(live?.source ?? projectRoot));
    // The saved task's row may carry a pull request its run opened, not read yet.
    void taskPullRefresher.refresh("timer");
    if (!live?.owner.aborted) void generateSavedCodeTitle(task, live?.source ?? projectRoot);
  },
  pumpApprovals: () => setImmediate(pumpApprovals),
  newWindow,
  // A parallel API task has no interactive run record: its review is held to the signed-in session, like its end-of-run review.
  gitAction: async (lane, action, ask, review) => {
    const reply = await gateGitReview(review, interactiveCodeRuns.get(lane.key)?.owner ?? chatSession.signal, lane.active, (gate) => gitIntegration.withGate(gate, () => gitIntegration.agentFor(() => {
      try { assertProjectRoot(lane.project); return { folder: lane.project.path, managed: lane.isolated }; }
      catch { return null; }
    }, ask, action, lane.canUseCliGit, lane.allowAll, lane.active, (url) => lanePulls.add(lane.key, url))));
    return reply.status === "worktree" ? await openTaskWorktree(lane, action, reply) : reply;
  },
  // The open provider CLI task's browser server; browserAgent.run() names that task as the live run, so another lane is refused there.
  browserAgent: async (_lane, event) => {
    let answer: BrowserAgentReply | null = null;
    await finishForegroundTool(browserAgent.handle(event, (_run, _request, reply) => { answer = reply; }));
    return answer;
  },
  // The open provider CLI task's screen tools; codeAgentRun() names that task as the live run, so another lane is refused there.
  computerAgent: async (_lane, event) => {
    let answer: ComputerAgentReply | null = null;
    await finishForegroundTool(computer.host.handle(event, (_run, _request, reply) => { answer = reply; }));
    return answer;
  },
  schedule: {
    openProject: () => projectRoot?.path ?? null,
    gitProject: () => codeGitProject !== null && codeGitProject !== "unavailable",
    hasAccount: () => codeConnection() !== null && !signingOut && !invalidatingSession && !closing,
    owner: () => { const connection = codeConnection(); return !connection ? null : linkedCode?.connection === connection ? linkedCode.accountId : "fixture"; },
    modelAvailable: (model) => state.models.some((candidate) => candidate.id === model),
    sandbox: scheduleSandboxFactsFor,
    launch: (item, run, lanes, approvalWaitMs) => launchScheduledRun({
      protectedRoot: app.getPath("userData"),
      connection: () => (signingOut || invalidatingSession || closing || suspended ? null : codeConnection()),
      scopeFor: (project) => {
        const connection = codeConnection();
        if (!connection) return null;
        const owner = linkedCode?.connection === connection ? linkedCode.accountId : null;
        return codeHistoryScope(app.getPath("userData"), owner, project, connection);
      },
      worktreeHome: managedWorktreeHome,
      permissionHome: () => permissionHost.home,
      modelAvailable: (model) => state.models.some((candidate) => candidate.id === model),
      sandbox: scheduleSandboxFactsFor,
    }, item, run, lanes, approvalWaitMs),
  },
});

/** The window's follow-up handler, bound in registerIpc: a remote follow-up passes exactly the checks of one typed here. */
let followUpTask: ((value: unknown) => unknown) | undefined;

// Control of this PC from the account's other devices (host/remote-control.ts): off by default, per account. The
// approval card stays the one on this screen and `answer` stays the only way to answer it.
const remoteControl = createRemoteControl({
  userData: app.getPath("userData"),
  // The same folders the task's own permission gate is given (host/runner-process.ts).
  protectedDirs: () => [permissionHost.home, app.getPath("userData"), codeProjectLocks()],
  account: () => {
    const active = browserSession;
    if (!active || state.account.stage !== "connected" || signingOut || closing || suspended) return null;
    const accountId = active.accountId;
    return { accountId, origin: accountOrigin ?? DESKTOP_LIVE_ORIGIN, key: codeConnection()?.key, authorize: async () => {
      if (signingOut || closing || browserSession?.accountId !== accountId) throw new Error("The Desktop account changed.");
      if (browserSession.expiresAt <= Date.now() + 30_000) await renewBrowserSession(browserSession);
      if (signingOut || closing || browserSession?.accountId !== accountId) throw new Error("The Desktop account changed.");
      return browserSession.accessToken;
    } };
  },
  tasks: () => parallel.parallelView().rows.filter((row) => row.state !== "done").map((row) => {
    const task = row.kind === "foreground" ? state.task : parallel.lanes.task(row.key);
    return { key: row.key, kind: row.kind, title: row.title, status: row.status, task, canStop: row.canStop,
      canFollowUp: row.kind === "foreground" && row.key === runId && task?.status === "running" &&
        task.execution?.executionMode === "tomverse_api" && sessionId.safeParse(task.id).success && !task.pendingFollowUp };
  }),
  card: () => {
    const request = pending;
    if (!request || !approvalWindow) return null;
    const key = parallel.lanes.approvalKey(request.id) ?? (runId && runId !== discardedRunId ? runId : null);
    return key ? { request, taskKey: key } : null;
  },
  answer,
  stop: (key) => parallel.command({ action: "stop", key }),
  followUp: async (key, text) => {
    const task = state.task;
    if (key !== runId || !task?.id || !followUpTask) return false;
    return (await followUpTask({ id: task.id, text })) === true;
  },
  confirmEnable: () => {
    const copy = desktopRemoteCopy[state.language ?? "en"];
    return confirmNative({ title: copy.confirmTitle, message: copy.confirmMessage, detail: copy.sentToServer, accept: copy.confirmAccept, cancel: copy.confirmCancel });
  },
  // Previews of file changes: named by the server, and only after the person agrees to what they hold.
  previewSupported: () => state.capabilities?.remotePreview === true,
  confirmPreview: () => {
    const copy = desktopRemoteCopy[state.language ?? "en"];
    return confirmNative({ title: copy.previewConfirmTitle, message: copy.previewConfirmMessage, detail: copy.previewDetail, accept: copy.confirmAccept, cancel: copy.confirmCancel });
  },
});

let dictation: { id: string; session: AbortSignal; expiry: number; mediaGranted: boolean; sent: boolean; controller: AbortController } | undefined;

function accountPermissionsFixture() {
  return DESKTOP_FIXTURE_ALLOWED && DESKTOP_ACCOUNT_DEVICE_FIXTURE_ALLOWED && Boolean(DESKTOP_AUTH_FIXTURE_ORIGIN) &&
    accountOrigin === DESKTOP_AUTH_FIXTURE_ORIGIN &&
    Boolean(browserSession) && !suspended && !signingOut && !closing;
}

/** Dictation is offered where the server offers it to this account; the device fixture keeps it for tests. */
function dictationAllowed() {
  return accountPermissionsFixture() || (Boolean(browserSession) && state.account.stage === "connected" &&
    state.capabilities?.voiceInput === true && !suspended && !signingOut && !closing);
}

const voice = createVoiceHost({
  allowed: () => Boolean(browserSession) && state.account.stage === "connected" && Boolean(state.capabilities?.voiceConversation) &&
    !suspended && !signingOut && !closing,
  send: (body, signal) => withChatAccount((api) => api.voice(body, signal)),
  emit: (event) => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("desktop:voice-stream", event);
  },
  notifyStop: () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send("desktop:voice-stop");
  },
});

function mayOpenVoiceMicrophone(contents: Electron.WebContents | null) {
  return Boolean(voice.mayOpenMicrophone() && mainWindow && !mainWindow.isDestroyed() &&
    contents === mainWindow.webContents && contents.getURL() === shellUrl);
}

let geolocationGrant: { session: AbortSignal; expiry: number } | undefined;

/** Chat may read the device position for a signed-in account. It is not a fixture-only device permission like dictation. */
function chatLocationAllowed() {
  return Boolean(browserSession) && state.account.stage === "connected" && state.capabilities?.turnLocation === true &&
    !suspended && !signingOut && !closing;
}

/** The operating-system side of a failed position read. Asked only after a failure; the renderer passes nothing. */
async function osLocationStatus(): Promise<OsLocationStatus> {
  if (!chatLocationAllowed()) return "unknown";
  // A test build with the account fixture never reads this computer's registry: the answer is the fixture's, or unknown.
  if (DESKTOP_FIXTURE_ALLOWED && DESKTOP_AUTH_FIXTURE_ORIGIN) {
    const fixed = process.env.TOMVERSE_DESKTOP_OS_LOCATION_FIXTURE;
    return fixed === "off" || fixed === "on" ? fixed : "unknown";
  }
  return readOsLocationStatus({
    platform: process.platform, executablePath: process.execPath,
    query: (args) => new Promise((resolve, reject) => execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe"), args,
      { windowsHide: true, timeout: 4_000, maxBuffer: 16_384 }, (error, stdout) => (error ? reject(error) : resolve(stdout)))),
  });
}

/** Opens the Windows location settings page. The address is the fixed constant, never a value from the renderer. */
async function openOsLocationSettings() {
  if (process.platform !== "win32" || !chatLocationAllowed()) return false;
  await shell.openExternal(WINDOWS_LOCATION_SETTINGS_URI);
  return true;
}

function mayRequestChatLocation(contents: Electron.WebContents | null) {
  return Boolean(chatLocationAllowed() && geolocationGrant && !geolocationGrant.session.aborted &&
    Date.now() < geolocationGrant.expiry && mainWindow && !mainWindow.isDestroyed() &&
    contents === mainWindow.webContents && contents.getURL() === shellUrl);
}

function stopDictation(notify = false) {
  const active = dictation;
  dictation = undefined;
  active?.controller.abort();
  if (notify && active && mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send("desktop:dictation-stop");
  }
}

function mayRequestDictation(contents: Electron.WebContents | null) {
  return Boolean(dictationAllowed() && dictation && !dictation.session.aborted && !dictation.sent &&
    !dictation.mediaGranted && Date.now() < dictation.expiry && mainWindow && !mainWindow.isDestroyed() &&
    contents === mainWindow.webContents && contents.getURL() === shellUrl);
}

const pluginsHost = createPluginsHost({
  pickFolder: async () => fixture?.pluginFolder ?? (!mainWindow ? null : (await dialog.showOpenDialog(mainWindow, { title: nativeCopy().openFolder, properties: ["openDirectory"] })).filePaths[0] ?? null),
  pickZip: async () => fixture?.pluginZip ?? (!mainWindow ? null : (await dialog.showOpenDialog(mainWindow, {
    title: desktopPluginsCopy[state.language ?? "en"].zipDialogTitle, properties: ["openFile"], filters: [{ name: "Zip", extensions: ["zip"] }],
  })).filePaths[0] ?? null),
  confirmFetch: async (address, kind) => {
    if (fixture) return true;
    const copy = desktopPluginsCopy[state.language ?? "en"];
    const [title, message] = kind === "zip" ? [copy.fetchTitleZip, copy.fetchMessageZip] : kind === "npm" ? [copy.fetchTitleNpm, copy.fetchMessageNpm] : [copy.fetchTitle, copy.fetchMessage];
    const question = { type: "question" as const, title, message, detail: address, buttons: [copy.fetchCancel, copy.fetchAllow], cancelId: 0, defaultId: 0, noLink: true };
    const { response } = mainWindow ? await dialog.showMessageBox(mainWindow, question) : await dialog.showMessageBox(question);
    return response === 1;
  },
  // The extra sources follow the server's switch (the capability). A test build can stand in for it.
  sources: () => (DESKTOP_FIXTURE_ALLOWED && fixture?.pluginSources === true) || state.capabilities?.pluginSources === true,
  githubSignIn: async (address) => {
    if (!fixture) {
      const copy = desktopPluginsCopy[state.language ?? "en"];
      const question = { type: "question" as const, title: copy.signInTitle, message: copy.signInMessage, detail: address, buttons: [copy.fetchCancel, copy.signInAllow], cancelId: 0, defaultId: 0, noLink: true };
      const { response } = mainWindow ? await dialog.showMessageBox(mainWindow, question) : await dialog.showMessageBox(question);
      if (response !== 1) return null;
    }
    // The GitHub sign-in the person already has in the GitHub CLI (the same one the Git and pull request features use).
    return githubGitAuth({ run: fixture ? createFixtureGhRunner(ghFixtureFile(fixture.profile)) : createGhRunner(), program: resolveProgram("gh", process.env) });
  },
});

function registerIpc() {
  const update = updates();
  const main = (name: string, action: (input: unknown) => unknown) => ipcMain.handle(name, (event, input: unknown) => {
    trusted(event, mainWindow, shellUrl);
    if (DESKTOP_LOGIN_WINDOW_REQUIRED && state.account.stage !== "connected") throw new Error("Sign in to Tomverse Desktop.");
    return action(input);
  });
  const login = (name: string, action: (input: unknown) => unknown) => ipcMain.handle(name, (event, input: unknown) => {
    trusted(event, loginWindow, loginUrl);
    return action(input);
  });
  login("login:state", () => ({ account: state.account, language: state.language }));
  login("login:provider", (input) => signIn(desktopIdentityProvider.parse(input)));
  login("login:email", (input) => submitEmailLogin(desktopLoginEmail.parse(input)));
  login("login:cancel", () => { loginAttempt?.abort(); });
  login("login:quit", () => { loginAttempt?.abort(); app.quit(); });
  main("desktop:state", () => {
    refreshParallel();
    refreshCodeFallbackSettings();
    return { ...state, handoff: currentHandoff() };
  });
  main("desktop:code-browser", (value) => runCodeBrowser(value));
  main("desktop:open-context-link", (value) => {
    const url = contextLinks.take(contextLinkToken.parse(value));
    return url ? openLinkInSystemBrowser(url) : false;
  });
  main("desktop:chrome-ask-result", (value) => {
    const { id, ok } = z.object({ id: z.uuid(), ok: z.boolean() }).strict().parse(value);
    chromeAsks.get(id)?.(ok);
  });
  main("desktop:code-computer", (value) => computer.host.command(value));
  main("desktop:code-terminal", (value) => terminalApi.run(value));
  main("desktop:location-arm", () => {
    if (!chatLocationAllowed()) return false;
    geolocationGrant = { session: chatSession.signal, expiry: Date.now() + 12_000 };
    return true;
  });
  main("desktop:location-os-status", () => osLocationStatus());
  main("desktop:location-open-settings", () => openOsLocationSettings());
  main("desktop:voice-arm", () => voice.arm());
  main("desktop:voice-disarm", () => voice.disarm());
  main("desktop:voice-request", (value) => voice.request(voiceRequestInput.parse(value)));
  main("desktop:voice-abort", (value) => voice.abort(z.uuid().parse(value)));
  main("desktop:dictation-arm", () => {
    if (!dictationAllowed()) return null;
    stopDictation();
    const id = randomUUID();
    dictation = { id, session: chatSession.signal, expiry: Date.now() + 15_000, mediaGranted: false, sent: false,
      controller: new AbortController() };
    return id;
  });
  main("desktop:dictation-cancel", (value) => { if (dictation?.id === z.uuid().parse(value)) stopDictation(); });
  main("desktop:dictation-transcribe", async (value) => {
    const input = dictationClip.parse(value);
    const active = dictation;
    if (!dictationAllowed() || !active || active.id !== input.id || active.session.aborted || active.sent || !active.mediaGranted) {
      return { status: 403, code: "VOICE_INPUT_DISABLED" };
    }
    active.sent = true;
    try { return await withChatAccount((api) => api.transcribeDictation(input, active.controller.signal)); }
    finally { if (dictation === active) stopDictation(); }
  });
  main("desktop:task-pulls", readTaskPullCommand);
  main("desktop:git", (value) => {
    const command = gitCommand.parse(value);
    return command.type === "draft" ? gitDrafter.run(command) : gitIntegration.handle(command);
  });
  main("desktop:language", (value) => setLanguage(z.enum(SUPPORTED_LANGUAGES).parse(value)));
  main("desktop:code-execution-preference", (value) => setCodeExecutionPreference(codeExecutionMode.parse(value)));
  main("desktop:update-code-fallback", (value) => saveCodeFallback(codeFallbackUpdate.parse(value)));
  main("desktop:choose-cli-path", (value) => chooseCliPath(cliProvider.optional().parse(value)));
  main("desktop:save-cli-path", (value) => saveCliPath(cliPathInput.parse(value)));
  main("desktop:remove-cli-path", (value) => removeCliPath(cliProvider.parse(value)));
  main("desktop:save-zai-key", (value) => saveZaiKey(value));
  main("desktop:remove-zai-key", () => removeZaiKey());
  main("desktop:scan-cli-providers", () => providerCli.scan());
  main("desktop:trust-cli-path", (value) => trustCliPath(cliPathInput.parse(value)));
  main("desktop:dismiss-cli-offer", () => providerCli.dismissOffer());
  main("desktop:open-cli-login", (value) => {
    const { provider, path } = cliPathInput.parse(value);
    return providerCli.login(provider, path);
  });
  const readCliAccount = DESKTOP_CLI_AUTH_FIXTURE_ALLOWED ? checkCliAccount : () => unknownCliAccount;
  main("desktop:check-cli-account", (value) => readCliAccount(cliProvider.parse(value)));
  const readCliProtocol = DESKTOP_CLI_PROTOCOL_CHECK_ALLOWED ? checkCliProtocol : () => ({ status: "unavailable" });
  main("desktop:check-cli-protocol", (value) => readCliProtocol(cliProvider.parse(value)));
  main("desktop:cancel-cli-check", (value) => {
    const kind = z.enum(["account", "protocol"]).parse(value);
    if (cliInspection?.kind === kind) cliInspection.controller.abort();
  });
  main("desktop:open-cli-auth-guide", (value) => webViewHost.openGuide(cliAuthGuides[cliProvider.parse(value)]));
  main("desktop:web-view", (value) => webViewHost.run(value));
  main("desktop:code-project-history", (value) => previewCodeProjectHistory(codeProjectId.parse(value)));
  main("desktop:code-projects", async (value) => {
    const input = codeProjectInput.parse(value);
    const session = chatSession.signal;
    const item = input.action === "select" ? input.item : undefined;
    // A run may finish while the requested project opens. Keep a reference to its saved conversation.
    const live = item?.kind === "run" ? interactiveCodeRuns.get(item.id) : undefined;
    const reply = await codeProjectHost.run(input);
    if (input.action !== "select" || !item || !reply.result.ok) return reply;
    if (session.aborted || closing || signingOut || codeProjectHost.view().selectedId !== input.id) return { ...reply, itemOpened: false };
    if (item.kind === "run" && openLiveCodeRun(item.id)) return { ...reply, itemOpened: true };
    const finishedTask = live?.owner === session && projectRoot?.identity === live.source.identity &&
      same(projectRoot.path, live.source.path) ? live.taskId : null;
    const id = item.kind === "history" ? item.id : finishedTask;
    if (id) loadHistory(id);
    return { ...reply, itemOpened: !!id && state.task?.id === id };
  });
  main("desktop:retry-code-catalog", () => retryCodeCatalog());
  main("desktop:confirm-handoff", (value) => confirmWorkspaceHandoff(workspaceHandoffInput.parse(value)));
  main("desktop:remove-handoff", (value) => removeWorkspaceHandoff(z.uuid().parse(value)));
  main("desktop:choose-code-references", (value) => chooseCodeReferences(codeReferenceKind.parse(value)));
  main("desktop:remove-code-reference", async (value) => {
    const id = z.uuid().parse(value);
    // While a run is being started it may still be reading the draft's copies; the draft stays as it is until then.
    if (choosing) throw new Error("A Code run is starting.");
    const reference = codeReferences.get(id);
    codeReferences.delete(id);
    // A copy this app made for the draft goes with it; any other file, the attachment folder's included, is never touched.
    const owned = ownedCopies.delete(id);
    if (owned && reference && state.root) await discardAttachmentCopy(new Workspace(state.root, [app.getPath("userData")]), reference.path).catch(() => {});
  });
  main("desktop:paste-code-image", (value) => pasteCodeImage(codePastedImage.parse(value)));
  main("desktop:preview-code-reference", (value) => previewCodeReference(codeReferencePreview.parse(value)));
  main("desktop:code-reference-image", (value) => codeReferenceImage(codeReferenceImageAction.parse(value)));
  main("desktop:open-code-run", (value) => { openLiveCodeRun(z.uuid().parse(value)); });
  main("desktop:new-task", async () => {
    if (pendingMutation || choosing || !leaveCodeConversation()) throw new Error("The current task cannot be left yet.");
    discardTransientTask(state.task);
    state.task = null;
    codeWorktreeDraft = undefined;
    const project = projectRoot;
    if (project) {
      choosing = true;
      try {
        const git = await readGitProject(project);
        if (projectRoot === project) codeGitProject = git;
      } finally { choosing = false; }
    }
    broadcast();
  });
  /** The pictures of the elements the instruction names (the person picked them in the browser panel); the worker attaches them for a model that can see images. */
  const picturesOf = (text: string) => { const pictures = pictureFor(text); return pictures.length ? { pictures } : {}; };
  const startTask = async (value: unknown, parallelStart = false) => {
    const { handoffId, executionMode, workspace, continueLiveCliId, ...draft } = startInput.parse(value);
    if (recoveryCheckPending()) throw new Error("Wait for the recovery check to finish.");
    const connection = codeConnection();
    const sourceProject = projectRoot;
    const scope = currentHistoryScope();
    const preference = state.codeExecutionPreference;
    const installingUpdate = () => state.update.stage === "installing";
    if (!worker || !sourceProject || (state.busy && !parallelStart) || pendingMutation || signingOut || linkAttempt || suspended || closing ||
        installingUpdate() || choosing || confirmingMutation) {
      throw new Error("Choose an available project and Code connection first.");
    }
    if (sourceProject.remote && (parallelStart || !activeRemoteDelegation(sourceProject))) {
      throw new Error("Approve an SSH delegation in the current Code conversation first.");
    }
    if (!parallelStart && preference === "provider_cli" && !parallel.lanes.hasRoomForOpenTask()) {
      throw new ProviderCliStartError("cliStartParallelLimit");
    }
    if (parallelStart ? preference !== "tomverse_api" || draft.pluginConnectionId || !parallel.lanes.mayQueue()
      : !parallel.lanes.hasRoomForOpenTask()) throw new Error("Too many tasks are running. Wait for one to finish or raise the limit.");
    if (draft.mode !== "agent" || draft.saveHistory === false) delete draft.independentReview;
    if (draft.independentReview) {
      const signal = chatSession.signal;
      const authorization = JSON.stringify([reviewOwner(), sourceProject.path, sourceProject.identity, draft.independentReview]);
      if (!reviewAuthorizations.has(authorization)) {
        const copy = desktopIndependentReviewCopy[state.language ?? "en"];
        const accepted = await confirmNative({ title: copy.title, message: copy.consent, detail: draft.independentReview === "api" ? copy.apiDetail : copy.cliDetail,
          accept: copy.enable, cancel: nativeCopy().cancel });
        if (signal.aborted || projectRoot !== sourceProject || codeConnection() !== connection || !worker || signingOut ||
            closing || suspended || installingUpdate() || (state.busy && !parallelStart) || pendingMutation) {
          throw new Error("The Code connection changed.");
        }
        if (accepted) reviewAuthorizations.add(authorization);
        else delete draft.independentReview;
      }
    }
    const references = (draft.referenceIds ?? []).map((referenceId) => {
      const reference = codeReferences.get(referenceId);
      if (!reference) throw new Error("Select the project references again.");
      return { path: reference.path, kind: reference.kind };
    });
    // The copies this app made sit in a folder Git ignores, so a worktree gets them after it is made rather than from the commit.
    const copiedPaths = new Set((draft.referenceIds ?? []).flatMap((referenceId) => ownedCopies.has(referenceId) ? [codeReferences.get(referenceId)!.path] : []));
    const committed = references.filter(({ path }) => !copiedPaths.has(path));
    if (draft.permissionProfile === "accept_edits" && (readProjectPermissionProfile() !== "accept_edits" || draft.mode !== "agent" || preference !== "tomverse_api")) {
      throw new Error("Accept Edits is unavailable for this execution route.");
    }
    if (draft.pluginConnectionId && (draft.mode !== "ask" || preference !== "tomverse_api" || draft.saveHistory !== false ||
      !state.capabilities?.codeMcp || !browserSession || !workspaceNamespace())) {
      throw new Error("Code plugins require a connected account and an Ask task without local history.");
    }
    if (!parallelStart && preference === "tomverse_api" && state.task?.liveCli && !handoffId && continueLiveCliId !== state.task.id) throw new ProviderCliStartError("cliStartHistoryUnavailable");
    const previous = continueLiveCliId ? state.task : null;
    let cliHandoff: Extract<WorkerCommand, { type: "start" }>["cliHandoff"];
    const fromApi = !!previous && previous.id === continueLiveCliId && !previous.liveCli && previous.execution?.executionMode === "tomverse_api" &&
      previous.canContinueConversation && preference === "provider_cli";
    if (fromApi && continueLiveCliId) {
      if (!historyRecord(continueLiveCliId) || previous.worktree?.unavailable || draft.saveHistory === false || parallelStart || handoffId || draft.pluginConnectionId || workspace?.kind === "worktree" || sourceProject.remote) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      if (draft.model !== SMART_ADAPTIVE_MODEL_ID) {
        await startProviderCliTask(sourceProject, draft, executionMode, references, copiedPaths, previous);
        return;
      }
    } else if (continueLiveCliId) {
      const linked = historyRecord(continueLiveCliId);
      const provider = liveHistory.get(continueLiveCliId) ?? (linked && liveCliProviderForModel(previous?.liveCliSelection ?? ""));
      const previousHome = linked && linked.storage === linked.scope.home ? recoveryCliHome(linked.storage, continueLiveCliId) : provider && liveHistoryHome(provider);
      if (!linked && previousHome && existsSync(nativeSessionDirectory(liveApiHome(previousHome, continueLiveCliId, 1), continueLiveCliId))) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      if (!previous?.liveCli || previous.id !== continueLiveCliId || previous.worktree?.unavailable ||
          !canContinueLiveCliStatus(previous.status) || !provider || !previousHome ||
          (!linked && historyStorage.get(continueLiveCliId) !== previousHome) ||
          (preference !== "provider_cli" && executionMode !== "tomverse_api") || draft.saveHistory === false || draft.pluginConnectionId || handoffId ||
          parallelStart || sourceProject.remote || workspace?.kind === "worktree") {
        throw new ProviderCliStartError("cliStartHistoryUnavailable");
      }
      if (preference === "provider_cli" && draft.model !== SMART_ADAPTIVE_MODEL_ID) {
        if (!liveCliProviderForModel(draft.model)) throw new ProviderCliStartError("cliStartModelUnavailable");
        await startProviderCliTask(sourceProject, draft, "provider_cli", references, copiedPaths, previous);
        return;
      }
      const source = readNativeHistory(previousHome, continueLiveCliId, previous.root, { liveHome: provider });
      if (!source || !canContinueLiveCliStatus(source.status)) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      if (preference === "tomverse_api") {
        cliHandoff = { id: continueLiveCliId, home: previousHome, originHome: linked?.originHome ?? previousHome, sequence: (linked?.sequence ?? 0) + 1,
          provider, checkpointHash: sha256(JSON.stringify(source)),
          context: liveCliContext(restoredNativeTask(source), cleanHistory) };
      }
    }
    if (DESKTOP_FIXTURE_ALLOWED && cliRunFixture && preference === "provider_cli") {
      if (workspace?.kind === "worktree") throw new Error("This Code execution route requires an existing folder.");
      const home = draft.saveHistory === true ? currentNativeHistoryHome(scope) : null;
      if (draft.mode === "agent" && !cliRunFixture.allowFileEdits) {
        throw new Error("The CLI fixture requires a read-only request.");
      }
      if (executionMode !== "provider_cli" || draft.model !== cliRunFixture.model || draft.effort !== "default" ||
          (draft.mode === "agent" && !home) ||
          (draft.saveHistory !== false && !home)) {
        throw new Error("The CLI fixture requires a supported request and history preference.");
      }
      const prompt = withHandoffExcerpt("code", draft.prompt, handoffId);
      if (connection && hasCredential(prompt, connection.key)) throw new Error("The Code request contains a Tomverse credential.");
      assertProjectRoot(sourceProject);
      startNativeTask(cliRunFixture, sourceProject, draft.mode, prompt, home, undefined, references.length ? references : undefined);
      if (handoffId) removeWorkspaceHandoff(handoffId);
      return;
    }
    // A model the Tomverse catalogue lists keeps the existing routes; only the CLI entries of the composer start a provider CLI task.
    if (preference === "provider_cli" && !(DESKTOP_FIXTURE_ALLOWED && cliRunFixture) && liveCliProviderForModel(draft.model)) {
      if (parallelStart || draft.pluginConnectionId || sourceProject.remote || workspace?.kind === "worktree") {
        throw new Error("This Code execution route requires an existing folder.");
      }
      await startProviderCliTask(sourceProject, { ...draft, prompt: withHandoffExcerpt("code", draft.prompt, handoffId) }, executionMode, references, copiedPaths);
      if (handoffId) removeWorkspaceHandoff(handoffId);
      return;
    }
    const hybrid = preference === "provider_cli" && draft.model === SMART_ADAPTIVE_MODEL_ID;
    if (hybrid) {
      if (!state.capabilities?.codeRouteOnly || !state.capabilities.providerCliExec || !connection || !scope ||
          !state.models.some(({ id }) => id === draft.model) || executionMode || sourceProject.remote || workspace?.kind === "worktree") {
        throw new Error("Smart Adaptive is unavailable for this Code connection.");
      }
      assertProjectRoot(sourceProject);
      const prompt = withHandoffExcerpt("code", draft.prompt, handoffId);
      if (browserSession && (prompt.includes(browserSession.accessToken) ||
          (browserSession.refreshToken && prompt.includes(browserSession.refreshToken)))) {
        throw new Error("The Code request contains a Tomverse credential.");
      }
      if (zaiKey && prompt.includes(zaiKey)) throw new Error("The Code request contains your Z.ai key.");
      const permission = draft.mode === "agent" ? permissionHost.current : "read_only";
      const providers = picturesOf(prompt).pictures?.length ? [] : (state.providerCliExec ?? []).filter((provider) =>
        !cliReadOnlyRefused(provider, permission) && (Boolean(provider !== "zai" && state.providerCliModels?.[provider]?.length) ||
        (!isLiveAcpProvider(provider) && state.models.some((model) => model.provider === liveCliCatalogProvider[provider] && model.providerModelId))));
      // The router picks only among the models these CLIs can run (new tasks too), so a pick never names a model the CLI lacks.
      const localModelIds = state.models.filter((model) => model.providerModelId && cliModelArgumentPattern.test(model.providerModelId) &&
        providers.some((item) => liveCliCatalogProvider[item] === model.provider && (!isLiveAcpProvider(item) ||
          state.providerCliModels?.[item]?.some(({ id }) => id === model.providerModelId)))).map(({ id }) => id);
      if (localModelIds.length === 0) throw new ProviderCliStartError("cliStartModelUnavailable");
      const session = chatSession.signal;
      const paths = state.cliPaths;
      let result;
      choosing = true;
      try {
        const usesSession = "session" in connection && connection.session === true;
        if (browserSession && usesSession && codeTokenDue()) await refreshCodeToken(browserSession);
        if (session.aborted || codeConnection() !== connection || signingOut || closing) throw new Error("The Code connection changed.");
        const credential = usesSession ? { identity: connection.key, bearer: () =>
          codeToken?.accountId === browserSession?.accountId ? codeToken?.token ?? null : null, headers: { origin: DESKTOP_APP_ORIGIN } } : connection.key;
        const gateway = new Gateway(resolveEndpoint({ endpoint: connection.endpoint, allowInsecureLocalhost: connection === fixture }, {}),
          credential, undefined, `TomverseDesktop/${app.getVersion()}`);
        result = z.object({ model: z.string().min(1).max(160), provider: z.string().min(1).max(80),
          providerModel: z.string().max(160).optional(), execution: z.enum(["cli", "api"]) })
          .parse(await gateway.routeCodeTask(prompt, providers.map((provider) => liveCliCatalogProvider[provider]), session,
            previous ? { context: liveCliContext(previous, cleanHistory, true), localModelIds } : { localModelIds }));
      } catch (error) {
        if (error instanceof GatewayError && (error.extra.code === "model_not_found" || error.extra.code === "unsupported_request")) throw new ProviderCliStartError("cliStartModelUnavailable");
        throw error;
      } finally { choosing = false; }
      if (session.aborted || projectRoot !== sourceProject || codeConnection() !== connection || !worker || state.busy || pendingMutation ||
          state.cliPaths !== paths || signingOut || suspended || closing || installingUpdate() || state.codeExecutionPreference !== preference ||
          !state.capabilities?.codeRouteOnly || !state.capabilities.providerCliExec) {
        throw new Error("The Code connection changed.");
      }
      if (previous && state.task !== previous) throw new ProviderCliStartError("cliStartHistoryUnavailable");
      const selected = state.models.find(({ id, provider }) => id === result.model && provider === result.provider);
      if (!selected || selected.id === SMART_ADAPTIVE_MODEL_ID) throw new Error("The routed Code model is unavailable. Refresh the catalogue and try again.");
      const provider = result.execution === "cli" ? providers.find((item) => liveCliCatalogProvider[item] === result.provider) : undefined;
      const providerModel = result.providerModel === selected.providerModelId ? result.providerModel : undefined;
      const localModels = provider && provider !== "zai" ? state.providerCliModels?.[provider] : undefined;
      // Codex and Claude Code also accept catalogue IDs beyond the aliases they advertise. Preserve their catalogue route.
      const model = provider && providerModel && cliModelArgumentPattern.test(providerModel)
        ? provider !== "zai" && localModels?.some(({ id }) => id === providerModel) ? liveCliLocalModelId(provider, providerModel)
          : !isLiveAcpProvider(provider) ? liveCliModelId(provider, selected.id) : undefined
        : undefined;
      if (!model || !localModelIds.includes(selected.id)) throw new ProviderCliStartError("cliStartModelUnavailable");
      await startProviderCliTask(sourceProject, { ...draft, model, prompt }, "provider_cli", references, copiedPaths, previous ?? undefined);
      if (handoffId) removeWorkspaceHandoff(handoffId);
      return;
    }
    const model = state.models.find((candidate) => candidate.id === draft.model);
    if (!connection || !scope || !model) {
      throw new Error("Choose an available project and Code connection first.");
    }
    if (preference !== "tomverse_api") throw new ProviderCliStartError("cliStartModelUnavailable");
    const route = codeRouteFor(preference, model);
    if (route.executionMode !== "tomverse_api") throw new Error("The selected Code execution route is unavailable.");
    if (executionMode && executionMode !== route.executionMode) throw new Error("The Code execution route changed. Check the selected route and try again.");
    const input = { ...draft, prompt: withHandoffExcerpt("code", draft.prompt, handoffId) };
    if (sourceProject.remote && (!remoteHost.enabled() || route.executionMode !== "tomverse_api" || draft.pluginConnectionId)) {
      throw new Error(remoteHost.enabled() ? "Remote projects run through the Tomverse API route." : desktopNativeCopy.en.remoteDisabled);
    }
    if (workspace?.kind === "worktree" && draft.mode !== "agent") throw new Error("Select Agent to start a worktree.");
    assertProjectRoot(sourceProject);
    let worktree: ManagedWorktree | undefined;
    const needsParallelWorktree = draft.mode === "agent" && workspace?.kind !== "local" && !parallelStart &&
      parallel.lanes.folderBusy(sourceProject.path) && codeGitProject && codeGitProject !== "unavailable";
    if (cliHandoff && previous) {
      const session = chatSession.signal;
      const checkHandoff = () => {
        if (session.aborted || state.task !== previous || state.codeExecutionPreference !== preference || state.busy || pendingMutation ||
            projectRoot !== sourceProject || codeConnection() !== connection || !worker || signingOut || closing || suspended || installingUpdate()) {
          throw new ProviderCliStartError("cliStartHistoryUnavailable");
        }
        assertProjectRoot(sourceProject);
        if (worktree) assertProjectRoot(worktree.project);
      };
      if (!same(previous.root, sourceProject.path)) {
        worktree = liveCliWorktree(previous.root, sourceProject) ?? readManagedWorktree(managedWorktreeHome(scope), previous.root) ?? undefined;
        if (!worktree || worktree.info.unavailable) throw new ProviderCliStartError("cliStartHistoryUnavailable");
        if (copiedPaths.size) {
          choosing = true;
          try { await carryAttachmentCopies(new Workspace(sourceProject.path, [app.getPath("userData")]), worktree.project.path, [...copiedPaths], checkHandoff); }
          finally { choosing = false; }
        }
      }
      checkHandoff();
    } else if (needsParallelWorktree || (draft.mode === "agent" && workspace?.kind !== "local" && (codeGitProject || workspace?.kind === "worktree"))) {
      if (hasCredential(input.prompt, connection.key)) throw new Error("The Code request contains a Tomverse credential.");
      const git = codeGitProject;
      const reservation = codeWorktreeDraft;
      if (!git || git === "unavailable" || !reservation || (workspace?.kind === "worktree" && reservation.id !== workspace.id)) {
        throw new Error("Check the starting branch or select the current folder.");
      }
      const session = chatSession.signal;
      choosing = true;
      try {
        worktree = await createManagedWorktree(sourceProject, git, reservation.home, reservation.id, workspace?.kind === "worktree" ? workspace.base : git.bases[0]!, {
          references: committed,
          checkReady(project) {
            if (projectRoot !== sourceProject || codeConnection() !== connection || !worker || session.aborted || signingOut ||
                suspended || closing || installingUpdate() || state.codeExecutionPreference !== preference) {
              throw new Error("The Code connection changed.");
            }
            const checkout = new Workspace(project.path, [app.getPath("userData"), codeProjectLocks()]);
            for (const reference of committed) {
              if (checkout.reference(reference.path).kind !== reference.kind) throw new Error("A selected reference is unavailable in this branch.");
            }
          },
          // The copies come from the project before the worktree is recorded; a failed copy takes out only what it put in,
          // so the unchanged checkout is discarded. The copy takes a while, so the connection is checked again after it.
          ...(copiedPaths.size ? {
            prepare: (project: ProjectRoot) => carryAttachmentCopies(new Workspace(sourceProject.path, [app.getPath("userData")]), project.path, [...copiedPaths], () => {
              if (projectRoot !== sourceProject || codeConnection() !== connection || !worker || session.aborted || signingOut ||
                  suspended || closing || installingUpdate() || state.codeExecutionPreference !== preference) {
                throw new Error("The Code connection changed.");
              }
            }),
          } : {}),
        });
      } catch {
        codeWorktreeDraft = undefined;
        if (projectRoot === sourceProject && !session.aborted && !closing) codeGitProject = await readGitProject(sourceProject);
        broadcast();
        throw new Error("The worktree could not start. Check your starting branch and project references.");
      } finally { choosing = false; }
    }
    const project = worktree?.project ?? sourceProject;
    const taskScope = cliHandoff ? { ...scope, ownerHome: scope.home, root: project.path, home: liveApiHome(cliHandoff.originHome, cliHandoff.id, cliHandoff.sequence) }
      : worktree ? managedScope(scope, project) : scope;
    assertProjectRoot(project);
    const id = randomUUID();
    if (parallelStart) {
      parallel.submit({ kind: "parallel", title: cleanText(input.prompt, connection.key).slice(0, 80), folder: project.path, isolated: !!worktree,
        ...(worktree ? { worktree: worktree.info } : {}),
        start: { type: "start", runId: id, project, ...(worktree ? { sourceProject } : {}), projectTrustKey: !worktree ? projectTrustKeyFor(project) : undefined, scope: taskScope, protectedRoot: app.getPath("userData"), connection, input, references, preference, ...picturesOf(input.prompt) } });
      if (handoffId) removeWorkspaceHandoff(handoffId);
      codeReferences.clear();
      ownedCopies.clear();
      referenceDraft++;
      codeWorktreeDraft = undefined;
      broadcast();
      return;
    }
    if (parallel.lanes.folderBusy(project.path)) throw new Error("Another task is using this folder. Start in a new worktree or wait for it to finish.");
    runId = id;
    revokeCodePlugin();
    if (draft.pluginConnectionId && browserSession) {
      codePluginScope = { runId: id, accountId: browserSession.accountId, connectionId: draft.pluginConnectionId,
        namespace: workspaceNamespace()!, calls: 0, signal: chatSession.signal };
    }
    state.busy = true;
    const prompt = cleanText(input.prompt, connection.key);
    discardTransientTask(state.task);
    state.task = { id: cliHandoff?.id ?? null, root: project.path, worktree: worktree?.info, title: previous?.title ?? prompt.slice(0, 80), status: "starting", entries: [...previous?.entries ?? [], { role: "user", text: prompt }],
      execution: route, model: model.id, changes: [], checks: [], transmission: [], readOnly: input.mode !== "agent", savedLocally: input.saveHistory !== false, references };
    const approval = state.codeFallback;
    pendingCliContinuation = !project.remote && !worktree && input.permissionProfile !== "accept_edits" && DESKTOP_FIXTURE_ALLOWED && connection === fixture && codexRunFixture?.allowSavedHistory &&
      (input.mode !== "agent" || codexRunFixture.allowFileEdits) && input.saveHistory !== false &&
      approval?.settings.automaticFrom === "tomverse_api"
      ? { mode: input.mode, project, approval } : undefined;
    send({ type: "start", runId: id, project, ...(worktree ? { sourceProject } : {}), scope: taskScope, protectedRoot: app.getPath("userData"), connection, input, references, preference, cliHandoff,
      ...picturesOf(input.prompt), ...codeRunTools() });
    if (handoffId) removeWorkspaceHandoff(handoffId);
    codeReferences.clear();
    ownedCopies.clear();
    referenceDraft++;
    codeWorktreeDraft = undefined;
    broadcast();
  };
  main("desktop:start", async (value) => {
    try { await startTask(value); }
    catch (error) {
      if (error instanceof ProviderCliStartError) return error.issue;
      throw error;
    }
  });
  main("desktop:start-parallel", (value) => startTask(value, true));
  main("desktop:parallel", (value) => parallel.command(value));
  main("desktop:schedules", (value) => parallel.schedules(value));
  main("desktop:remote-control", (value) => remoteControl.command(value));
  main("desktop:permissions", (value) => {
    if (signingOut || closing) return { ok: false, error: "The app is closing." };
    const command = permissionCommand.parse(value);
    if (command.action === "set-script-trust") {
      try {
        if (!codeProjectHost.setScriptTrust(command.key, command.enabled)) return { ok: false, error: "The selected project changed." };
        worker?.postMessage(currentPermissionMessage());
        parallel.permissionChanged();
        broadcast();
        return { ok: true };
      } catch { return { ok: false, error: "The project scripts could not be trusted." }; }
    }
    const result = permissionHost.run(command);
    if (result.ok) {
      if (command.action === "set-mode") codeProjectHost.rememberPermission(command.mode);
      worker?.postMessage(currentPermissionMessage());
      parallel.permissionChanged();
      broadcast();
    }
    return result;
  });
  main("desktop:permission-profile", (value) => {
    const profile = codePermissionProfile.parse(value);
    const path = projectPermissionPath();
    if (!path || !projectRoot || state.busy || signingOut || choosing || closing) return false;
    assertProjectRoot(projectRoot);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileAtomic(path, profile);
    broadcast();
    return true;
  });
  main("desktop:stop", stop);
  main("desktop:recover-code", async (value) => {
    const { id, seq, model } = recoverCodeInput.parse(value);
    const task = state.task;
    const source = projectRoot;
    const connection = codeConnection();
    const session = chatSession.signal;
    const available = () => state.task === task && projectRoot === source && codeConnection() === connection &&
      !session.aborted && !state.busy && !choosing && !pendingMutation && !pendingFollowUp && !confirmingMutation &&
      !recoveryCheckPending() && !suspended && !signingOut && !closing && state.update.stage !== "installing";
    if (!task || task.id !== id || !connection || !source || !available() || !task.canContinueConversation ||
        task.status !== "failed" || !isApiRecovery(task) || task.transmission.at(-1)?.seq !== seq) return {};
    const choices = recoveryModels(task, state);
    const prompt = desktopCodeRecoveryCopy[state.language ?? "en"].resumeInstruction;
    if (!model) {
      if (!state.capabilities?.codeRouteOnly || !choices.alternatives.length) return {};
      const eligible = [...new Set(choices.alternatives.flatMap((m) => m.via ? [m.provider] : []))];
      const usesSession = "session" in connection && connection.session === true;
      if (usesSession && browserSession && codeTokenDue()) await refreshCodeToken(browserSession);
      if (!available()) return {};
      const credential = usesSession ? { identity: connection.key, bearer: () =>
        codeToken?.accountId === browserSession?.accountId ? codeToken?.token ?? null : null, headers: { origin: DESKTOP_APP_ORIGIN } } : connection.key;
      const gateway = new Gateway(resolveEndpoint({ endpoint: connection.endpoint, allowInsecureLocalhost: connection === fixture }, {}),
        credential, undefined, `TomverseDesktop/${app.getVersion()}`);
      const routed = z.object({ model: z.string(), provider: z.string(), providerModel: z.string().optional(), execution: z.enum(["cli", "api"]) })
        .parse(await gateway.routeCodeTask(prompt, eligible, session, { context: liveCliContext(task, cleanHistory, true), excludeModelId: choices.same?.id }));
      const chosen = choices.alternatives.find((m) => {
        if (m.provider !== routed.provider) return false;
        if (!m.via || routed.execution !== "cli") return false;
        const choice = liveCliChoiceForModel(m.id);
        return choice?.catalogueModelId === routed.model || (!!routed.providerModel && choice?.localModelId === routed.providerModel);
      }) ?? choices.alternatives.find((m) => !m.via && m.id === routed.model && m.provider === routed.provider);
      return available() && chosen ? { suggestion: chosen.id } : {};
    }
    const chosen = [choices.same, ...choices.alternatives].find((m) => m?.id === model);
    if (!chosen) return {};
    if (chosen.via) {
      if (source.remote || !parallel.lanes.hasRoomForOpenTask() || parallel.lanes.folderBusy(task.root)) return {};
      await startProviderCliTask(source, { model, mode: task.readOnly ? "ask" : "agent", saveHistory: true, prompt },
        "provider_cli", [], new Set(), task, seq);
      return { accepted: true };
    }
    return await continueApiConversation(id, prompt, [], { seq, model }) ? { accepted: true } : {};
  });
  main("desktop:follow-up", followUpTask = (value) => {
    const { id, text, referenceIds } = followUpInput.parse(value);
    const task = state.task;
    if (typeof id === "string" && (task?.status === "clarification" || task?.canContinueConversation)) return continueApiConversation(id, text, referenceIds);
    if (referenceIds?.length) return false;
    if (typeof id === "string" && task?.status === "blocked") return resumeQuotaTask(id, text);
    const connection = codeConnection();
    const activeRunId = openCodeRunKey ?? runId;
    const recipient = openCodeRunKey ? interactiveCodeRuns.get(openCodeRunKey)?.apiWorker : worker;
    const matchesTask = typeof id === "string" ? task?.id === id && task.execution?.executionMode === "tomverse_api"
      : DESKTOP_FIXTURE_ALLOWED && cliRunFixture && task?.execution?.executionMode === "provider_cli" &&
        task.execution.provider === nativeFixtureExecution.provider &&
        task.nativeSession?.threadId === id.threadId && task.nativeSession.turnId === id.turnId;
    if (!recipient || !connection || !projectRoot || !activeRunId || activeRunId === discardedRunId || !state.busy ||
        !matchesTask || task?.status !== "running" || task.pendingFollowUp || pendingFollowUp || suspended || closing || signingOut ||
        hasCredential(text, connection.key)) return false;
    assertProjectRoot(projectRoot);
    if (task.worktree) {
      const scope = currentHistoryScope();
      const activeWorktree = scope && readManagedWorktree(managedWorktreeHome(scope), task.root);
      if (!activeWorktree || activeWorktree.info.unavailable) return false;
    }
    return new Promise<boolean>((resolve) => {
      const requestId = randomUUID();
      pendingFollowUp = { requestId, resolve };
      try { recipient.postMessage({ type: "follow-up", runId: activeRunId, requestId, text, ...picturesOf(text) } satisfies WorkerCommand); }
      catch {
        pendingFollowUp = null;
        resolve(false);
      }
    });
  });
  main("desktop:queue", (value) => {
    const { id, operation } = queueInput.parse(value);
    const task = state.task;
    const connection = codeConnection();
    const activeRunId = openCodeRunKey ?? runId;
    const recipient = openCodeRunKey ? interactiveCodeRuns.get(openCodeRunKey)?.apiWorker : worker;
    if (!recipient || !connection || !projectRoot || !activeRunId || activeRunId === discardedRunId || !state.busy ||
        task?.id !== id || task.execution?.executionMode !== "tomverse_api" || (task.status !== "running" && task.status !== "approval") ||
        pendingQueue || suspended || closing || signingOut || ("text" in operation && hasCredential(operation.text, connection.key))) return false;
    assertProjectRoot(projectRoot);
    if (task.worktree) {
      const scope = currentHistoryScope();
      const activeWorktree = scope && readManagedWorktree(managedWorktreeHome(scope), task.root);
      if (!activeWorktree || activeWorktree.info.unavailable) return false;
    }
    return new Promise<boolean>((resolve) => {
      const requestId = randomUUID();
      pendingQueue = { requestId, resolve };
      try { recipient.postMessage({ type: "queue", runId: activeRunId, requestId, operation } satisfies WorkerCommand); }
      catch {
        pendingQueue = null;
        resolve(false);
      }
    });
  });
  main("desktop:code-memory", (value) => {
    const input = codeMemoryInput.parse(value);
    if (projectRoot) assertProjectRoot(projectRoot);
    return codeMemoryView(codeMemoryDirectory(), projectRoot, input);
  });
  main("desktop:code-extensions", (value) => {
    const input = codeExtensionsInput.parse(value);
    if (projectRoot) assertProjectRoot(projectRoot);
    return codeExtensionsView(projectRoot?.path ?? null, input);
  });
  main("desktop:plugins", (value) => pluginsHost.reply(pluginsCommand.parse(value), projectRoot?.path ?? null));
  main("desktop:local-extensions", (value) => {
    const command = localExtensionsCommand.parse(value);
    if (projectRoot) assertProjectRoot(projectRoot);
    return localExtensionsReply(projectRoot?.path ?? null, command);
  });
  main("desktop:code-sandbox", (value) => codeSandboxView(codeSandboxDirectory(), codeSandboxInput.parse(value)));
  main("desktop:remote-project", async (value) => {
    const input = remoteProjectInput.parse(value);
    const result = await remoteHost.run(input);
    if (input.action === "set-enabled" && !result.view.enabled) remoteDelegations.revoke("ssh");
    return result;
  });
  main("desktop:code-delegation", (value) => changeDelegation(delegationAction.parse(value)));
  main("desktop:layout-code-approval", (value) => layoutCodeApproval(codeApprovalLayout.parse(value)));
  main("desktop:review-task-approval", (value) => {
    const id = z.uuid().parse(value);
    if (approvalWindow || closing || signingOut || suspended) return false;
    if (openCodeRunKey) {
      const request = parallel.lanes.inlineApproval(openCodeRunKey);
      if (pending || request?.id !== id || request.inlineCodeApproval) return false;
      shownLaneCard = id;
      showApproval(request);
      return true;
    }
    if (!inlineApprovalRun || inlineApprovalRun !== runId || pending?.id !== id) return false;
    // The conversation can open the native approval surface, but it cannot answer it.
    showApproval(pending);
    return true;
  });
  main("desktop:stop-background", (value) => {
    const { id, handle } = backgroundInput.parse(value);
    const task = state.task;
    const activeRunId = openCodeRunKey ?? runId;
    const recipient = openCodeRunKey ? interactiveCodeRuns.get(openCodeRunKey)?.apiWorker : worker;
    if (!recipient || !activeRunId || activeRunId === discardedRunId || !state.busy || task?.id !== id ||
        task.execution?.executionMode !== "tomverse_api" || suspended || closing || signingOut) return false;
    try { recipient.postMessage({ type: "stop-background", runId: activeRunId, handle } satisfies WorkerCommand); return true; }
    catch { return false; }
  });
  main("desktop:stop-subagents", (value) => {
    const { id, subtask } = subagentStopInput.parse(value);
    const task = state.task;
    const activeRunId = openCodeRunKey ?? runId;
    const recipient = openCodeRunKey ? interactiveCodeRuns.get(openCodeRunKey)?.apiWorker : worker;
    if (!recipient || !activeRunId || activeRunId === discardedRunId || !state.busy || task?.id !== id ||
        task.execution?.executionMode !== "tomverse_api" || suspended || closing || signingOut) return false;
    try { recipient.postMessage({ type: "stop-subagent", runId: activeRunId, ...(subtask ? { subtask } : {}) } satisfies WorkerCommand); return true; }
    catch { return false; }
  });
  main("desktop:resume", (value) => {
    const session = sessionId.parse(value);
    const task = state.task;
    const connection = codeConnection();
    if (!task?.canResume || task.status !== "stopped" || task.id !== session || !worker || !connection ||
        state.busy || pendingMutation || recoveryCheckPending() || signingOut || linkAttempt || suspended || closing ||
        state.update.stage === "installing" || choosing || confirmingMutation) return false;
    if (DESKTOP_FIXTURE_ALLOWED && cliRunFixture?.allowSavedHistory && task.execution?.executionMode === "provider_cli") {
      const native = nativeHistoryRecord(session);
      if (!native?.saved.nativeSession || (native.saved.mode === "agent" && (native.saved.provider === "openai" || !cliRunFixture.allowFileEdits)) ||
          native.saved.status !== "stopped" || state.codeExecutionPreference !== "provider_cli" ||
          native.saved.provider !== task.execution.provider || native.saved.nativeSession.model !== cliRunFixture.model ||
          native.saved.nativeSession.turnId !== task.nativeSession?.turnId ||
          native.saved.nativeSession.threadId !== task.nativeSession.threadId) return false;
      assertProjectRoot(native.project);
      startNativeTask(cliRunFixture, native.project, native.saved.mode, "Continue the stopped task from its saved context.", native.storage, restoredNativeTask(native.saved));
      return true;
    }
    const record = selectedRecord();
    if (!record) return false;
    assertProjectRoot(record.project);
    runId = randomUUID();
    state.busy = true;
    state.task = { ...task, status: "starting", canResume: false };
    send({ ...record, type: "resume", runId, protectedRoot: app.getPath("userData"), connection, ...codeRunTools(), previous: task });
    broadcast();
    return true;
  });
  main("desktop:history", (id) => loadHistory(sessionId.parse(id)));
  main("desktop:code-history-action", (input) => changeCodeHistory(codeHistoryAction.parse(input)));
  main("desktop:share-code-history", (id) => shareCodeHistory(sessionId.parse(id)));
  main("desktop:manage-code-shares", (input) => manageCodeShares(codeTaskShareManagement.parse(input)));
  main("desktop:code-title-consent", (value) => setCodeTaskTitles(z.boolean().parse(value)));
  main("desktop:delete-history", async (value) => {
    const id = sessionId.parse(value);
    const file = codeHistoryDisplayFile();
    const result = await deleteHistoryTask(id);
    if (result === "deleted") independentReviews.forget(id);
    if (result === "deleted" && file) {
      try { deleteTaskReview(file, id); } catch { /* The task was already deleted. */ }
      savedReviewRead = null;
      const display = readCodeHistoryDisplay(file);
      if (display[id]) {
        delete display[id];
        try { writeCodeHistoryDisplay(file, display); } catch { /* The task was already deleted. */ }
      }
    }
    return result;
  });
  main("desktop:more-history", () => { refreshHistory(true); broadcast(); });
  main("desktop:read-change", (value) => {
    const id = z.string().min(1).max(128).parse(value);
    const task = state.task;
    if (!task?.changes.some((change) => change.id === id)) return null;
    const read = (event: InspectionEvent) => event.type === "change-diff" ? event.inspection : null;
    const codexChange = id.startsWith("codex:");
    if (DESKTOP_FIXTURE_ALLOWED && task.id && projectRoot &&
        (codexChange || (!task.cliContinuation && task.execution?.executionMode === "provider_cli" && !task.readOnly))) {
      const project = projectRoot;
      const scope = currentHistoryScope();
      if (!scope) return null;
      let directory: string;
      let provider: NativeFixtureProvider = "openai";
      if (task.cliContinuation) {
        directory = apiCliDirectory(scope.home, task.id);
        const saved = readNativeCheckpoint(directory, task.id, project.path, "openai");
        if (saved?.mode !== "agent" || saved.apiSource?.segmentId !== task.cliContinuation.segmentId) return null;
      } else if (codexChange) {
        const source = continuationSource(task.id, scope);
        if (source?.saved.mode !== "agent" || source.saved.continuation?.segmentId !== task.continuation?.segmentId) return null;
        directory = source.directory;
      } else {
        const source = nativeHistoryRecord(task.id);
        if (source?.saved.mode !== "agent") return null;
        directory = nativeSessionDirectory(source.storage, task.id);
        provider = source.saved.provider;
      }
      return requestInspection({ type: "read-native-change", requestId: randomUUID(), taskId: task.id, project,
        recordId: id.replace(/^codex:/, ""), directory, provider }, (event) =>
        state.task === task && projectRoot === project && isCurrentHistoryScope(scope) ? read(event) : null);
    }
    return readSelectedRecord({ type: "read-change", recordId: id }, read);
  });
  main("desktop:read-command", (value) => {
    const id = z.string().regex(/^command-\d{1,8}$/).parse(value);
    return state.task?.checks.some((check) => check.id === id)
      ? readSelectedRecord({ type: "read-command", recordId: id }, (event) => event.type === "command-detail" ? event.inspection : null) : null;
  });
  main("desktop:check-recovery", (id) => checkSelectedRecovery(sessionId.parse(id)));
  main("desktop:compact-task", (id) => compactSelectedTask(sessionId.parse(id)));
  main("desktop:undo-change", (id) => undoSelectedChange(z.string().min(1).max(128).parse(id)));
  main("desktop:independent-review", async (value) => {
    const { taskId, decision } = z.object({ taskId: sessionId, decision: independentReviewDecision }).strict().parse(value);
    const task = state.task;
    if (!task || task.id !== taskId || state.busy || signingOut || closing || confirmingMutation) return false;
    const view = independentReviews.view(task.id, task.root);
    if (view?.status !== "failed") return false;
    if (decision !== "skip") {
      const route = decision === "retry-api" ? "api" : decision === "retry-cli" ? "cli" : view.route;
      const copy = desktopIndependentReviewCopy[state.language ?? "en"];
      const signal = chatSession.signal;
      const accepted = await confirmNative({ title: copy.title, message: view.reason === "api-again" && route === "api" ? copy.laterConsent : copy.retryConsent, detail: route === "api" ? copy.apiDetail : copy.cliDetail,
        accept: copy.retry, cancel: nativeCopy().cancel });
      if (!accepted) return true;
      if (signal.aborted || state.task !== task || state.busy || signingOut || closing) return false;
    }
    return independentReviews.decide(taskId, task.root, decision);
  });
  main("desktop:review", createReviewActions({
    target: reviewTarget, ready: reviewReady, models: () => state.models, connection: codeConnection, protectedRoot: () => app.getPath("userData"),
    language: () => state.language ?? "en",
    request: async (command, timeoutMs) => worker ? (await runRecordedMutation(worker, command, (event) => event, timeoutMs)) ?? "unavailable" : "unavailable",
    confirm: confirmNative,
    cancel: cancelWorkerRequest,
    afterRevert: (taskId, changes) => { if (state.task?.id === taskId) { state.task.changes = changes; broadcast(); } },
  }));
  main("desktop:rewind-turn", (input) => { const { id, turn } = historyTurnInput.parse(input); return rewindSelectedTurn(id, turn); });
  main("desktop:fork-turn", (input) => { const { id, turn } = historyTurnInput.parse(input); return forkSelectedTurn(id, turn); });
  main("desktop:export-diagnostics", exportDiagnostics);
  main("desktop:copy-diagnostics", copyDiagnostics);
  main("desktop:code-notifications", (value) => setCodeNotifications(z.boolean().parse(value)));
  main("desktop:account-settings", accountSettings);
  main("desktop:account-data", (value) => connectedAccountData().handle(desktopAccountDataInput.parse(value)));
  main("desktop:assistant-import", (value) => connectedAssistantImport().handle(assistantImportInput.parse(value)));
  main("desktop:billing", billing);
  main("desktop:managed-code", managedCode);
  main("desktop:cloud-execution", cloudExecution);
  main("desktop:chat-extras", (value) => runChatExtras(value, connectedSettingsApi()));
  main("desktop:review-export", (value) => saveGeneratedFile(() => reviewExportFile(value, connectedSettingsApi()), nativeCopy().saveGenerated, "Review analysis"));
  main("desktop:projects", createProjectActions({ settings: connectedSettingsApi, origin: () => accountOrigin ?? DESKTOP_LIVE_ORIGIN,
    window: () => mainWindow, language: () => state.language ?? "en", saveFile: saveGeneratedFile, saveTitle: () => nativeCopy().saveGenerated }));
  main("desktop:research", createResearchActions({ settings: connectedSettingsApi, withChat: (action) => withChatAccount(action, "chat"),
    saveFile: saveGeneratedFile, saveTitle: () => nativeCopy().saveGenerated }));
  main("desktop:check-update", update.check);
  main("desktop:install-update", update.install);
  main("desktop:sign-in", () => signIn());
  main("desktop:sign-out", signOut);
  main("desktop:connect-copied-code-key", connectCopiedCodeKey);
  main("desktop:cancel-sign-in", () => loginAttempt?.abort());
  main("desktop:plugin-inventory", () => {
    if (!state.capabilities?.plugins) return { enabled: false, servers: [], connections: [] };
    return withChatAccount((api) => api.pluginInventory());
  });
  main("desktop:plugin-catalog", (value) => {
    if (!state.capabilities?.plugins || !state.capabilities.pluginCatalog) return null;
    return pluginCatalog().read(value === true);
  });
  main("desktop:connector-inventory", () => connectors().inventory());
  main("desktop:connector-action", (value) => connectors().run(connectorInput.parse(value)));
  main("chat:history", (value) => {
    const product = desktopTextProduct.default("chat").parse(value);
    return withChatAccount((api) => api.history(product));
  });
  main("chat:search", (value) => {
    const { query, product } = chatHistorySearchInput.parse(value);
    return withChatAccount((api) => api.search(query, product));
  });
  main("chat:conversation", (value) => {
    const page = chatPageInput.parse(value);
    return withChatAccount((api) => api.conversation(page));
  });
  main("chat:imported-source", (value) => {
    const input = chatSourceInput.parse(value);
    return connectedImportedUnlock().read(input, () => withChatAccount((api) => api.importedSource(input)));
  });
  main("chat:unlock-imported-source", (value) => {
    const input = chatUnlockImportedInput.parse(value);
    return connectedImportedUnlock().unlock(input.id, input.password);
  });
  main("chat:rename", (value) => {
    const input = chatRenameInput.parse(value);
    return withChatAccount((api) => api.rename(input), input.product ?? "chat");
  });
  main("chat:remove", (value) => removeChat(chatConversationTarget.parse(value)));
  main("chat:models", () => withChatAccount((api) => api.models({ reasoningSteps: state.capabilities?.reasoningSteps === true })));
  main("chat:copy-text", (value) => clipboard.writeText(z.string().min(1).max(1_000_000).parse(value)));
  main("chat:export", (value) => {
    const input = z.object({ id: chatId, title: z.string().max(500), includeSource: z.boolean() }).strict().parse(value);
    const request = connectedSettingsApi();
    return saveGeneratedFile(async () => ({
      bytes: await request.exportConversation(input.id, input.includeSource),
      suggestedName: sanitizeFileName(input.title) + ".txt",
      extension: "txt",
    }), nativeCopy().saveGenerated, "TXT");
  });
  main("chat:send", (value) => sendChat(chatTurnInput.parse(value)));
  main("chat:stop", () => chatTurn?.abort());
  main("chat:research-status", (value) => {
    if (!state.capabilities?.deepResearch && !state.capabilities?.reviewDeepResearch) throw new Error("Deep Research is unavailable.");
    return withChatAccount((api) => api.checkDeepResearch(chatId.parse(value)));
  });
  main("review:send", (value) => sendReview(reviewTurnInput.parse(value)));
  main("review:analysis-setup", (value) => {
    if (!state.capabilities?.reviewAnalysis) throw new Error("Review analysis is unavailable.");
    return withChatAccount((api) => api.prepareReviewAnalysis(chatId.parse(value)), "review");
  });
  main("review:analysis-run", (value) => {
    if (!state.capabilities?.reviewAnalysis) throw new Error("Review analysis is unavailable.");
    return withChatAccount((api) => api.runReviewAnalysis(reviewAnalysisRequest.parse(value)), "review");
  });
  main("attachment:drive", (value) => importDriveAttachments(driveImportInput.parse(value)));
  main("attachment:upload", (value) => uploadAttachment(attachmentBytesInput.parse(value)));
  main("attachment:cancel", (value) => {
    if (attachmentTransfer?.requestId === z.uuid().parse(value)) attachmentTransfer.controller.abort();
  });
  main("attachment:discard", (value) => {
    const id = chatId.parse(value);
    if (!attachmentReceipts.has(id)) return;
    return withChatAccount(async (api) => {
      await api.discardAttachment(id);
      attachmentReceipts.delete(id);
    }, "attachments");
  });
  main("image:conversations", () => withChatAccount((api) => api.imageConversations()));
  main("image:suggest-model", async (value) => {
    const prompt = z.string().trim().min(1).max(8_000).parse(value);
    if (state.capabilities?.images?.autoSelection !== true) return null;
    const choice = await withChatAccount((api) => api.suggestImageModel(prompt));
    if (state.capabilities?.images?.autoSelection !== true || !choice.image || !choice.modelId ||
      !state.capabilities?.images?.models.some((model) => model.id === choice.modelId)) return null;
    return { modelId: choice.modelId, quality: IMAGE_QUALITY_BY_PRESET[choice.preset ?? "standard"] };
  });
  main("image:history", (value) => withChatAccount((api) => api.imageHistory(chatId.parse(value))));
  main("image:group", (value) => withChatAccount((api) => api.imageGroup(chatId.parse(value))));
  main("image:generate", async (value) => {
    const input = imageRequest.parse(value);
    const owner = browserSession;
    const capability = state.capabilities?.images;
    const models = capability?.models.filter(({ id }) => input.models.includes(id)) ?? [];
    if (!capability || input.models.length > capability.maxModels || models.length !== input.models.length ||
        models.some(({ prices }) => !prices.some(({ size, quality }) => size === input.size && quality === input.quality))) {
      throw new Error("Tomverse could not confirm the quoted image models and prices.");
    }
    if (models.some(({ id, pricingVersion }) => input.pricing[id] !== pricingVersion)) {
      return { status: "price-changed" as const };
    }
    const result = await withChatAccount((api) => api.generateImages(input), "images");
    if (result.status === "price-changed" && owner && browserSession === owner) {
      await refreshDesktopCapabilities(owner, { keepCurrentOnFailure: true });
    }
    return result;
  });
  main("image:preview", (value) => withChatAccount((api) => api.imageBytes(chatId.parse(value), true)));
  main("image:save", (value) => {
    const input = z.object({ id: chatId, modelId: z.string().min(1).max(120) }).strict().parse(value);
    return saveImage(input.id, input.modelId);
  });
  main("artifact:save", (value) => saveArtifact(saveArtifactInput.parse(value)));
  ipcMain.handle("approval:read", (event) => {
    const inline = currentCodeApproval(event);
    if (!inline) trusted(event, approvalWindow, approvalUrl);
    const request = inline?.request ?? pending;
    if (!request) return null;
    const delay = inline ? (inline.current.availableAt ??= performance.now() + CODE_APPROVAL_SETTLE_MS) - performance.now() : undefined;
    return { ...request, language: state.language ?? "en", ...(delay !== undefined ? { decisionDelayMs: Math.max(0, Math.ceil(delay)) } : {}) };
  });
  ipcMain.handle("approval:decide", (event, value: unknown) => {
    const inline = currentCodeApproval(event);
    if (inline) {
      const decision = decisions.parse(value);
      if (decision.id !== inline.request.id || inline.current.availableAt === undefined ||
          performance.now() < inline.current.availableAt || !parallel.lanes.decide(decision)) return false;
      computer.host.noteApprovalAnswered();
      setImmediate(() => { if (codeApprovalView === inline.current) closeCodeApprovalView(); });
      return true;
    }
    trusted(event, approvalWindow, approvalUrl);
    computer.host.noteApprovalAnswered();
    return answer(decisions.parse(value));
  });
}

function fitWindowBounds(saved: Electron.Rectangle, workArea: Electron.Rectangle): Electron.Rectangle {
  const width = Math.min(Math.max(saved.width, 630), workArea.width);
  const height = Math.min(Math.max(saved.height, 450), workArea.height);
  return {
    x: Math.max(workArea.x, Math.min(saved.x, workArea.x + workArea.width - width)),
    y: Math.max(workArea.y, Math.min(saved.y, workArea.y + workArea.height - height)),
    width, height,
  };
}

function createMainWindow() {
  const primary = screen.getPrimaryDisplay().workArea;
  let saved: Electron.Rectangle | undefined;
  try { saved = windowBounds.parse(JSON.parse(readFileSync(windowBoundsPath(), "utf8"))); }
  catch { /* The first launch and an unreadable preference both use the primary display. */ }
  const workArea = saved ? screen.getDisplayMatching(saved).workArea : primary;
  const window = newWindow({
    ...(saved ? fitWindowBounds(saved, workArea) : { width: Math.min(1440, workArea.width), height: Math.min(960, workArea.height) }),
    minWidth: Math.min(630, workArea.width), minHeight: Math.min(450, workArea.height),
  });
  mainWindow = window;
  window.on("focus", () => { void checkBrowserSession(); void taskPullRefresher.refresh("focus"); });
  function keepWindowOnDisplay() {
    if (window.isDestroyed() || window.isMaximized() || window.isMinimized() || window.isFullScreen()) return;
    const bounds = window.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    window.setMinimumSize(Math.min(630, area.width), Math.min(450, area.height));
    const visible = fitWindowBounds(bounds, area);
    if (bounds.x !== visible.x || bounds.y !== visible.y || bounds.width !== visible.width || bounds.height !== visible.height) {
      window.setBounds(visible);
    }
  }
  screen.on("display-removed", keepWindowOnDisplay);
  screen.on("display-metrics-changed", keepWindowOnDisplay);
  window.on("restore", keepWindowOnDisplay);
  let recovering = false;
  let windowClosing = false;
  async function recoverWorkspace(replaceWindow: boolean) {
    if (window.isDestroyed() || recovering || closing || quitting) return;
    recovering = true;
    const copy = nativeCopy();
    const { response } = await dialog.showMessageBox({
      type: "error", title: "Tomverse Desktop", message: copy.workspaceFailed,
      buttons: [copy.retry, copy.quit], defaultId: 0, cancelId: 1,
    });
    recovering = false;
    if (window.isDestroyed() || closing || quitting) return;
    if (response !== 0) {
      app.quit();
      return;
    }
    if (replaceWindow) {
      createMainWindow();
      window.destroy();
    } else loadWorkspace();
  }
  function loadWorkspace() {
    void window.loadURL(shellUrl).then(() => {
      if (!window.isDestroyed()) window.show();
    }, () => recoverWorkspace(false));
  }
  // A right-click the page did not handle itself: tell the workspace, with a one-time token for a web link under the pointer.
  window.webContents.on("context-menu", (_event, params) => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    const link = contextMenuLink(params.linkURL);
    const menu: ContextMenuEvent = { link, token: link ? contextLinks.record(link) : null, browser: link ? defaultBrowserName() : null };
    window.webContents.send("desktop:context-menu", menu);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    closeCodeBrowser();
    stopDictation();
    stop();
    parallel.lanes.stopAll();
    if (workspaceRendererLost(details.reason, { windowClosing, appQuitting: quitting })) void recoverWorkspace(true);
  });
  window.on("close", (event) => {
    if (state.busy || pendingMutation || parallel.lanes.busy()) {
      event.preventDefault();
      requestQuit();
      return;
    }
    // A paid voice session is ended on the server before the window goes, and the app with it.
    if (voice.active()) {
      event.preventDefault();
      void voice.end().finally(() => { if (!window.isDestroyed()) window.close(); });
      return;
    }
    try { writeFileAtomic(windowBoundsPath(), JSON.stringify(window.getNormalBounds())); }
    catch { /* A preference write must not prevent closing the app. */ }
    windowClosing = true;
  });
  window.once("closed", () => {
    // The window that held the microphone is gone: a session must not stay open (and billed) behind it.
    void voice.end();
    screen.off("display-removed", keepWindowOnDisplay);
    screen.off("display-metrics-changed", keepWindowOnDisplay);
    if (mainWindow === window) {
      if (codeApprovalView?.owner === window) closeCodeApprovalView();
      closeCodeBrowser();
      stopDictation();
      chatTurn?.abort();
      mainWindow = null;
    }
  });
  loadWorkspace();
}

function createLoginWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const window = newWindow({
    width: Math.min(470, area.width), height: Math.min(504, area.height),
    frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    transparent: true, backgroundColor: "#00000000", hasShadow: false, thickFrame: false,
  });
  loginWindow = window;
  window.once("closed", () => {
    if (loginWindow !== window) return;
    loginWindow = null;
    loginAttempt?.abort();
    app.quit();
  });
  void window.loadURL(loginUrl).then(() => {
    if (!window.isDestroyed()) window.show();
  }, () => { if (!window.isDestroyed()) window.close(); });
}

function syncAccountWindow() {
  if (closing || suspended) return;
  if (state.account.stage === "connected") {
    const existing = mainWindow;
    if (!existing) createMainWindow();
    const previous = loginWindow;
    loginWindow = null;
    if (previous && !previous.isDestroyed()) {
      if (existing && !existing.isDestroyed()) existing.show();
      previous.close();
    }
  } else {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mainWindow.hide();
    if (!loginWindow && !signingOut && !invalidatingSession) createLoginWindow();
    if (loginWindow && !state.busy && !pendingMutation && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  }
}

function blockedPackagedSwitch(option: string) {
  if (!app.commandLine.hasSwitch(option)) return false;
  const localInspector = (option === "inspect" || option === "remote-debugging-port") && app.commandLine.getSwitchValue(option) === "0";
  return !packagedTaskQa || !localInspector;
}

if (app.isPackaged && ((packagedTaskQa && !cliRunFixture) || unsafeSwitches.some(blockedPackagedSwitch))) app.exit(64);
else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const window = loginWindow ?? mainWindow;
    if (!window || window.isDestroyed()) return;
    window.restore();
    window.focus();
  });
  // Electron would offer the first client certificate of the system store to any site that asks for one; the app uses none, so no page gets one.
  app.on("select-client-certificate", (event, _contents, _url, _list, callback) => {
    event.preventDefault();
    callback();
  });
  app.on("before-quit", (event) => {
    if (state.busy || pendingMutation || parallel.lanes.busy()) {
      event.preventDefault();
      requestQuit();
      return;
    }
    quitting = true;
    // What the browser panel's profiles hold in memory (cookies, storage) reaches the disk.
    void flushBrowserProfiles();
    // Quitting waits (three seconds at most) for the server to be told that a paid voice session is over.
    if (voice.active()) {
      event.preventDefault();
      void voice.end().finally(() => app.quit());
    }
  });
  app.on("will-quit", () => {
    for (const close of cliPathWatches.values()) close();
    cliPathWatches.clear();
    providerCli.close();
    cliInspection?.controller.abort();
    loginAttempt?.abort();
    linkAttempt?.abort();
    renewal?.controller.abort();
    terminalHost.closeAllSync();
    computer.host.dispose();
    void desktopChrome.shutdown();
    parallel.shutdown();
    remoteControl.shutdown();
    browserSession = null;
    linkedCode = null;
    clearTimeout(sessionExpiry);
    clearTimeout(quitTimer);
    const child = worker;
    worker = null;
    child?.kill();
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("activate", () => {
    if (!accountWindowsReady || mainWindow || loginWindow) return;
    if (DESKTOP_LOGIN_WINDOW_REQUIRED) syncAccountWindow();
    else createMainWindow();
  });
  void app.whenReady().then(async () => {
    protocol.handle("tomverse", async (request) => {
      const address = new URL(request.url);
      if (request.method !== "GET" || address.host !== "desktop" || address.search) return new Response(null, { status: 404 });
      const route = address.pathname;
      // A platform's logo, read from the account's server for the Plugins screen (the page may load images from this app only).
      const logoId = PLUGIN_LOGO_ROUTE.exec(route)?.[2];
      if (logoId) {
        const logo = state.capabilities?.pluginCatalog && pluginCatalogHost?.signal === chatSession.signal ? await pluginCatalogHost.host.logo(logoId) : null;
        return logo ? new Response(logo.bytes, { headers: {
          "Content-Type": logo.type, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-cache",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        } }) : new Response(null, { status: 404 });
      }
      const isPage = route === "/" || route === "/approval" || route === "/login" || route === "/task";
      if (!isPage && !/^\/assets\/[A-Za-z0-9_.-]+$/.test(route)) return new Response(null, { status: 404 });
      const mime = isPage ? "text/html; charset=utf-8" : assetTypes[extname(route)];
      if (!mime) return new Response(null, { status: 404 });
      try {
        const bytes = await readFile(join(__dirname, "..", "renderer", isPage ? "index.html" : route.slice(1)));
        return new Response(new Uint8Array(bytes), { headers: {
          "Content-Type": mime, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
          ...(isPage ? { "Content-Security-Policy": contentPolicy, "X-Frame-Options": "DENY" } : {}),
        } });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      if (permission === "geolocation" || permission === "geolocation-approximate") {
        const allow = details.isMainFrame && mayRequestChatLocation(contents);
        if (allow) geolocationGrant = undefined;
        callback(allow);
        return;
      }
      const audioOnly = "mediaTypes" in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio";
      const microphone = permission === "media" && details.isMainFrame && audioOnly;
      // One request is one grant: the voice conversation's Start, or one dictation.
      if (microphone && mayOpenVoiceMicrophone(contents)) {
        voice.microphoneOpened();
        callback(true);
        return;
      }
      const allow = microphone && mayRequestDictation(contents);
      if (allow && dictation) dictation.mediaGranted = true;
      callback(allow);
    });
    session.defaultSession.on("will-download", (event) => event.preventDefault());
    loadLanguage();
    loadCodeExecutionPreference();
    permissionHost.load();
    loadCliPaths();
    void loadZaiKey().catch(() => { /* An unreadable key is as if none was saved. */ });
    loadCodeNotifications();
    loadCodeTerminal();
    powerMonitor.on("suspend", () => {
      cliInspection?.controller.abort();
      suspended = true;
      geolocationGrant = undefined;
      stopDictation(true);
      // A sleeping computer cannot be relied on to let the window end its own session: this process ends it now.
      void voice.end();
      stop();
      parallel.lanes.stopAll();
    });
    powerMonitor.on("resume", () => {
      suspended = false;
      if (!closing) void checkBrowserSession();
    });
    registerIpc();
    bootWorker();
    parallel.start();
    remoteControl.start();
    if (DESKTOP_LOGIN_WINDOW_REQUIRED) await restoreBrowserSession();
    accountWindowsReady = true;
    if (DESKTOP_LOGIN_WINDOW_REQUIRED) syncAccountWindow();
    else {
      void restoreBrowserSession();
      createMainWindow();
    }
  });
}
