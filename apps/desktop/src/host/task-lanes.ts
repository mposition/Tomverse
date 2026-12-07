import { same } from "../../../tomverse-cli/src/runtime.js";
import type { ProjectRoot } from "./project-root";
import type { IndependentReviewCandidate } from "../independent-review-contract";
import type { ApprovalRequest, CodeWorktree, Decision, RunStatus, Task } from "../contract";
import type { AgentGitAction, AgentGitResult, AgentReviewRequest } from "../git-actions-contract";
import type { LaneKind, LaneOutcome, LaneRow } from "../parallel-contract";
import { approvalWaitExpired } from "../schedule-policy";
import { desktopCodeNotice } from "./desktop-notice";
import type { WorkerCommand, WorkerEvent } from "./messages";
import { readGrantedValues } from "./env-grant";

/**
 * Tasks that run next to the open one. Each lane is one task in one runtime process of its own (the runtime keeps one run per process),
 * so a lane that fails, hangs or crashes cannot touch another lane or the open task. This file holds the rules and no Electron:
 * how many run at once (the rest wait), that two tasks never write the same folder, that every approval belongs to the lane that asked
 * for it, and that a scheduled run never answers a request on a person's behalf. Processes come in through `spawn`, the clock through `now`.
 */

export interface LaneProcess {
  postMessage(message: WorkerCommand): void;
  onMessage(listener: (event: WorkerEvent) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
}

type ApiStart = Extract<WorkerCommand, { type: "start" }>;
type CliStart = Extract<WorkerCommand, { type: "start-provider-cli" }>;
type StartCommand = ApiStart | CliStart;
export type LaneWorkspace = Pick<ApiStart, "type" | "project" | "sourceProject" | "scope" | "projectTrustKey"> |
  Pick<CliStart, "type" | "project" | "sourceProject" | "projectTrustKey">;
type PermissionMessage = Extract<WorkerCommand, { type: "permissions" }>;
type BrowserReply = Extract<WorkerCommand, { type: "browser-agent-result" }>["reply"];
type ComputerReply = Extract<WorkerCommand, { type: "computer-agent-result" }>["reply"];

/**
 * The source project mode covers its managed checkout. OS-account script trust belongs only to the exact selected folder.
 * `kept` is what a running CLI task last received. Opening another project changes `base` to that project's mode, which says
 * nothing about this task's own project: the task keeps its own grant (never more than it was given) instead of dropping to
 * read only mid-run, which refused its commit with no card. Another account, or a task that never had a grant, stays read only.
 */
export function permissionForLane(start: LaneWorkspace, base: PermissionMessage, selected: ProjectRoot | null, sameAccount: boolean,
  activeGrant: () => PermissionMessage, kept?: PermissionMessage): PermissionMessage {
  const source = start.sourceProject ?? start.project;
  const matches = selected && same(selected.path, source.path) && selected.identity === source.identity;
  if (!matches || !sameAccount) {
    if (start.type === "start-provider-cli") return sameAccount && kept ? kept : { ...base, mode: "read_only" };
    return base.mode === "allow_all" || base.mode === "auto_review" ? { ...base, mode: "ask" } : base;
  }
  if (base.mode === "allow_all" && !start.sourceProject && !start.project.remote && start.projectTrustKey) {
    const grant = activeGrant();
    if (grant.projectTrustKey === start.projectTrustKey) return grant;
  }
  return base;
}

export type LaneSpec = {
  kind: Exclude<LaneKind, "foreground">;
  title: string;
  /** The folder the task writes (its worktree, or the project folder); two tasks never run in the same one. */
  folder: string;
  isolated: boolean;
  /** The managed worktree the task runs in, shown on its task (the runtime does not know it). */
  worktree?: CodeWorktree;
  /** `start.runId` is the lane's key: events and answers that carry another run id never reach this lane. */
  start: StartCommand;
  initialTask?: Task;
  /** Interactive CLI runs belong to the account session that started them. */
  owner?: AbortSignal;
  /** A mode that belongs to this lane (a scheduled run). Without one the lane follows the mode the person chose in the app. */
  permission?: PermissionMessage;
  scheduleId?: string;
  /** Unattended: an approval waits this long, then the run fails. */
  approvalWaitMs?: number;
};

/** A lane no person is watching: a scheduled run, or any run whose approvals wait only so long. */
export const unattended = (spec: Pick<LaneSpec, "kind" | "scheduleId" | "approvalWaitMs">) =>
  spec.kind === "scheduled" || spec.scheduleId !== undefined || spec.approvalWaitMs !== undefined;

export type LaneResult = {
  key: string; outcome: LaneOutcome; task: Task | null; startedAt?: number; finishedAt: number; reason?: "approval-timeout";
  independentReview?: { candidate: IndependentReviewCandidate; keyIdentity?: string };
};

type Approval = {
  id: string; key: string; request: ApprovalRequest; since: number; order: number;
  settle: (action: Decision["action"], note?: string) => void;
};

type Lane = {
  key: string; spec: Omit<LaneSpec, "start" | "initialTask">; start?: StartCommand; workspace: LaneWorkspace; state: "queued" | "running" | "done"; process?: LaneProcess; task: Task | null;
  interactiveGit?: boolean;
  /** The last permission message this task's runtime received. */
  permission?: PermissionMessage;
  approvals: Approval[]; startedAt?: number; finishedAt?: number; outcome?: LaneOutcome;
  stopRequestedAt?: number; expired?: boolean; waitingSince?: number; order: number;
};

export type LaneDeps = {
  spawn(): LaneProcess;
  now(): number;
  limit(): number;
  /** Runs the open task (not a lane) holds: they count toward the limit and hold their folder. */
  external(): Array<{ folder: string }>;
  /** The permission message for lanes that follow the person's mode, or undefined when the runtime has none yet. */
  /** `kept` is the message the task last received; a task whose project is not the open one keeps it. */
  permissionMessage(workspace: LaneWorkspace, kept?: PermissionMessage): PermissionMessage | undefined;
  changed(): void;
  settled?(result: LaneResult): void;
  /** An agent's commit or push from a lane: `ask` puts the approval card in the shared queue under this lane's name. */
  gitAction?(lane: { key: string; folder: string; title: string; isolated: boolean; project: StartCommand["project"]; canUseCliGit?: () => boolean;
    /** The lane runs with Allow all, as the main process holds it: an agent's commit, push and draft pull request need no card. */
    allowAll?: () => boolean;
    /** The lane is still running and was not asked to stop: checked right before the commit, the push and the pull request. */
    active?: () => boolean }, action: AgentGitAction,
    ask: (request: ApprovalRequest) => Promise<Decision["action"]>, review?: AgentReviewRequest): Promise<AgentGitResult>;
  /**
   * A browser tool request of a provider CLI lane (its Desktop browser server). Answers with the reply, or null when it was dropped (the
   * lane is not the open task, or its run ended); the main process holds every check. Other lanes are refused here.
   */
  browserAgent?(lane: { key: string }, event: Extract<WorkerEvent, { type: "browser-agent" }>): Promise<BrowserReply | null>;
  /** A screen tool request of a provider CLI lane, the same way: the open task's only, every check in the main process. */
  computerAgent?(lane: { key: string }, event: Extract<WorkerEvent, { type: "computer-agent" }>): Promise<ComputerReply | null>;
};

/** How long a stopped task gets to end by itself before its process is killed. */
export const STOP_GRACE_MS = 10_000;
const KEEP_FINISHED = 30;
const MAX_QUEUED = 20;

const isInlineRequest = (request: ApprovalRequest) => !!(request.remote || request.projectWrite || request.inlineCodeApproval);

const folderKey = (path: string) => {
  const trimmed = path.replace(/[\\/]+$/, "");
  return process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
};

function outcomeOf(status: RunStatus): LaneOutcome {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  if (status === "stopped") return "stopped";
  return "unknown";
}

function lastSaid(task: Task | null) {
  for (const entry of [...(task?.entries ?? [])].reverse()) if (entry.role !== "user" && entry.role !== "plan" && entry.text.trim()) return entry.text;
  return "";
}

export class TaskLanes {
  private readonly lanes = new Map<string, Lane>();
  private sequence = 0;
  private pumping = false;
  private closed = false;
  private observed = new Set<string>();
  private readonly revealed = new Set<string>();

  constructor(private readonly deps: LaneDeps) {}

  /** Adds a task. It starts at once when there is room and its folder is free, and waits in the queue otherwise. */
  submit(spec: LaneSpec, prepare?: () => void): string {
    const { start, initialTask, ...metadata } = spec;
    const key = start.runId;
    if (this.closed || this.lanes.has(key) || spec.owner?.aborted) throw new Error("This task cannot start.");
    // Interactive CLI jobs start immediately. The resolved executable or credential must not sit in a queue.
    if (start.type === "start-provider-cli" && (this.full() || this.folderBusy(spec.folder))) throw new Error("The CLI workspace is busy.");
    prepare?.();
    const { project, sourceProject } = start;
    const workspace: LaneWorkspace = { project, sourceProject,
      ...(start.projectTrustKey && { projectTrustKey: start.projectTrustKey }),
      ...(start.type === "start" ? { type: start.type, scope: start.scope } : { type: start.type }) };
    const interactiveGit = start.type === "start-provider-cli" && !!start.githubSignIn && start.permission !== "read_only" && !start.project.remote;
    const lane: Lane = { key, spec: metadata, start, workspace, interactiveGit, state: "queued", task: initialTask ?? null, approvals: [], order: this.sequence++ };
    this.lanes.set(key, lane);
    if (start.type === "start-provider-cli") this.launch(lane);
    else this.pump();
    this.deps.changed();
    return key;
  }

  /** Transfer ownership of an already running API worker when the user leaves its conversation. */
  adopt(key: string, task: Task, workspace: Extract<LaneWorkspace, { type: "start" }>, child: LaneProcess, owner: AbortSignal) {
    if (this.closed || this.lanes.has(key) || owner.aborted) throw new Error("The running task cannot be moved.");
    const lane: Lane = { key, workspace, process: child, state: "running", task, approvals: [], order: this.sequence++,
      spec: { kind: "parallel", title: task.title, folder: task.root, isolated: !!task.worktree, worktree: task.worktree, owner } };
    this.lanes.set(key, lane);
    child.onMessage((event) => this.onEvent(lane, event));
    child.onExit(() => this.onExit(lane));
    this.deps.changed();
  }

  private running() {
    return [...this.lanes.values()].filter((lane) => lane.state === "running");
  }

  private occupied() {
    return [...this.running().map((lane) => lane.spec.folder), ...this.deps.external().map((entry) => entry.folder)].map(folderKey);
  }

  private full() {
    return this.running().length + this.deps.external().length >= this.deps.limit();
  }

  private pump() {
    if (this.pumping || this.closed) return;
    this.pumping = true;
    try {
      for (;;) {
        if (this.full()) break;
        const busy = new Set(this.occupied());
        const next = [...this.lanes.values()].filter((lane) => lane.state === "queued").sort((a, b) => a.order - b.order)
          .find((lane) => !busy.has(folderKey(lane.spec.folder)));
        if (!next) break;
        this.launch(next);
      }
    } finally { this.pumping = false; }
  }

  private launch(lane: Lane) {
    lane.state = "running";
    lane.startedAt = this.deps.now();
    try {
      const child = this.deps.spawn();
      lane.process = child;
      child.onMessage((event) => this.onEvent(lane, event));
      child.onExit(() => this.onExit(lane));
      const start = lane.start!;
      lane.start = undefined;
      const permission = lane.spec.permission ?? this.deps.permissionMessage(lane.workspace);
      lane.permission = permission;
      if (permission) child.postMessage(permission);
      child.postMessage(start);
    } catch {
      const task = lane.task && { ...lane.task, status: "unknown" as const,
        entries: [...lane.task.entries, desktopCodeNotice("runUnknown")] };
      this.finish(lane, task, "launch-failed");
    }
  }

  private onEvent(lane: Lane, event: WorkerEvent) {
    if (lane.state !== "running" || !("runId" in event) || event.runId !== lane.key) return;
    if (event.type === "task") {
      const task = this.shaped(lane, event.task);
      lane.task = lane.stopRequestedAt === undefined ? task : { ...task, status: "stopping", streamingAnswer: undefined };
    } else if (event.type === "approval") {
      if (lane.stopRequestedAt !== undefined || lane.spec.owner?.aborted) return;
      const request = event.request;
      // An unattended run (a schedule) answers a request naming a credential no, without a card: no one is there to read it, and it
      // must not wait to be revealed later (owner decision 2026-12-07). The runtime records it as declined, like a person's no.
      if (request.credentialNamed && unattended(lane.spec)) {
        try { lane.process?.postMessage({ type: "answer", runId: lane.key, decision: { id: request.id, action: "deny" } }); }
        catch { /* The runtime ended; the exit handler finishes the lane. */ }
        return;
      }
      // Allow all: the environment request is answered without the card when the lane's own mode is Allow all (owner decision 2026-12-07).
      if (request.envGrant && request.envGrantAuto && lane.permission?.mode === "allow_all") {
        try { lane.process?.postMessage({ type: "answer", runId: lane.key, decision: { id: request.id, action: "once" }, envValues: readGrantedValues(request.envGrant.names).values }); }
        catch { /* The runtime ended; the exit handler finishes the lane. */ }
        return;
      }
      this.addApproval(lane, request, (action, note) => {
        const envValues = action === "once" && request.envGrant ? readGrantedValues(request.envGrant.names).values : undefined;
        try { lane.process?.postMessage({ type: "answer", runId: lane.key, decision: { id: request.id, action, ...(note ? { note } : {}) }, ...(envValues ? { envValues } : {}) }); }
        catch { /* The runtime ended; the exit handler finishes the lane. */ }
      });
    } else if (event.type === "finished") {
      this.finish(lane, this.shaped(lane, event.task), undefined, event.independentReview);
    } else if (event.type === "git-action") {
      void this.runGit(lane, event);
    } else if (event.type === "browser-agent") {
      void this.runBrowser(lane, event);
    } else if (event.type === "computer-agent") {
      void this.runComputer(lane, event);
    }
    this.deps.changed();
  }

  private shaped(lane: Lane, task: Task): Task {
    const worktree = lane.spec.worktree;
    return worktree && worktree.path === task.root ? { ...task, worktree } : task;
  }

  private async runBrowser(lane: Lane, event: Extract<WorkerEvent, { type: "browser-agent" }>) {
    let reply: BrowserReply | null = null;
    if (this.deps.browserAgent && lane.workspace.type === "start-provider-cli" && lane.stopRequestedAt === undefined && !lane.spec.owner?.aborted) {
      try { reply = await this.deps.browserAgent({ key: lane.key }, event); } catch { reply = null; }
    }
    if (lane.state !== "running") return;
    try { lane.process?.postMessage({ type: "browser-agent-result", runId: lane.key, requestId: event.requestId,
      reply: reply ?? { status: "error", message: "The browser is available to the open task only." } }); }
    catch { /* The runtime ended before the reply. */ }
  }

  private async runComputer(lane: Lane, event: Extract<WorkerEvent, { type: "computer-agent" }>) {
    let reply: ComputerReply | null = null;
    if (this.deps.computerAgent && lane.workspace.type === "start-provider-cli" && lane.stopRequestedAt === undefined && !lane.spec.owner?.aborted) {
      try { reply = await this.deps.computerAgent({ key: lane.key }, event); } catch { reply = null; }
    }
    if (lane.state !== "running") return;
    try { lane.process?.postMessage({ type: "computer-agent-result", runId: lane.key, requestId: event.requestId,
      reply: reply ?? { status: "error", message: "The screen is available to the open task only." } }); }
    catch { /* The runtime ended before the reply. */ }
  }

  private async runGit(lane: Lane, event: Extract<WorkerEvent, { type: "git-action" }>) {
    let result: AgentGitResult = { status: "error" };
    const cli = lane.workspace.type === "start-provider-cli";
    const canUseCliGit = () => {
      const permission = this.deps.permissionMessage(lane.workspace, lane.permission);
      return !!lane.interactiveGit && lane.state === "running" && lane.stopRequestedAt === undefined && !lane.spec.owner?.aborted &&
        !!permission && permission.mode !== "read_only";
    };
    if (this.deps.gitAction && (!cli || canUseCliGit())) {
      try { result = await this.deps.gitAction({ key: lane.key, folder: lane.spec.folder, title: lane.spec.title, isolated: lane.spec.isolated,
        project: lane.workspace.project, ...(cli ? { canUseCliGit } : {}),
        // A lane with its own fixed mode (a schedule) runs unattended: its pushes keep the card.
        allowAll: () => !lane.spec.permission && !lane.workspace.project.remote && this.deps.permissionMessage(lane.workspace)?.mode === "allow_all",
        active: () => lane.state === "running" && lane.stopRequestedAt === undefined && !lane.spec.owner?.aborted }, event.action, (request) => this.ask(lane, request), event.review); }
      catch { result = { status: "error" }; }
    }
    if (lane.state !== "running") return;
    try { lane.process?.postMessage({ type: "git-action-result", runId: lane.key, requestId: event.requestId, result }); }
    catch { /* The runtime ended before the reply. */ }
  }

  private onExit(lane: Lane) {
    if (lane.state !== "running") return;
    const task: Task = lane.task ? { ...lane.task, entries: [...lane.task.entries] } : {
      id: null, root: lane.spec.folder, title: lane.spec.title, status: "unknown", entries: [], changes: [], checks: [], transmission: [],
    };
    task.status = "unknown";
    task.streamingAnswer = undefined;
    task.entries.push(desktopCodeNotice("processExited"));
    this.finish(lane, task, "crashed");
  }

  private addApproval(lane: Lane, request: ApprovalRequest, settle: (action: Decision["action"], note?: string) => void) {
    const labelled: ApprovalRequest = { ...request, task: { title: lane.spec.title, folder: lane.spec.folder, kind: lane.spec.kind } };
    const now = this.deps.now();
    lane.approvals.push({ id: request.id, key: lane.key, request: labelled, since: now, order: this.sequence++, settle });
    lane.waitingSince ??= now;
    return labelled;
  }

  private ask(lane: Lane, request: ApprovalRequest) {
    return new Promise<Decision["action"]>((resolve) => {
      if (lane.state !== "running" || lane.stopRequestedAt !== undefined) { resolve("deny"); return; }
      this.addApproval(lane, request, resolve);
      this.deps.changed();
    });
  }

  private denyAll(lane: Lane) {
    const pending = lane.approvals;
    lane.approvals = [];
    lane.waitingSince = undefined;
    for (const approval of pending) approval.settle("deny");
  }

  private finish(lane: Lane, task: Task | null, outcome?: LaneOutcome, independentReview?: IndependentReviewCandidate) {
    if (lane.state === "done") return;
    const wasQueued = lane.state === "queued";
    const timedOut = lane.expired === true;
    this.denyAll(lane);
    this.revealed.delete(lane.key);
    lane.state = "done";
    lane.start = undefined;
    lane.finishedAt = this.deps.now();
    if (task) lane.task = task;
    lane.outcome = timedOut ? "approval-timeout" : outcome ?? (task ? outcomeOf(task.status) : "cancelled");
    const child = lane.process;
    lane.process = undefined;
    if (child && !wasQueued) { try { child.kill(); } catch { /* Already gone. */ } }
    const finished = [...this.lanes.values()].filter((entry) => entry.state === "done").sort((a, b) => a.order - b.order);
    for (const old of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) this.lanes.delete(old.key);
    this.pump();
    this.deps.changed();
    const review = lane.outcome === "completed" && lane.stopRequestedAt === undefined && !lane.spec.owner?.aborted && independentReview;
    this.deps.settled?.({ key: lane.key, outcome: lane.outcome, task: lane.task, startedAt: lane.startedAt, finishedAt: lane.finishedAt,
      ...(timedOut ? { reason: "approval-timeout" as const } : {}),
      ...(review && { independentReview: { candidate: review,
        ...(lane.workspace.type === "start" && { keyIdentity: lane.workspace.scope.keyIdentity }) } }) });
  }

  /** Stops a running task (it ends through its own runtime) or drops a queued one. */
  stop(key: string) {
    const lane = this.lanes.get(key);
    if (!lane || lane.state === "done") return false;
    if (lane.state === "queued") { this.finish(lane, null, "cancelled"); return true; }
    if (lane.stopRequestedAt !== undefined) return true;
    lane.stopRequestedAt = this.deps.now();
    this.denyAll(lane);
    if (lane.task) lane.task = { ...lane.task, status: "stopping", streamingAnswer: undefined };
    try { lane.process?.postMessage({ type: "stop", runId: lane.key }); }
    catch { this.finish(lane, lane.task, "stopped"); }
    this.deps.changed();
    return true;
  }

  stopAll() {
    for (const lane of [...this.lanes.values()]) this.stop(lane.key);
  }

  /** Quit: ends every lane process now. A task that was running is left as the saved history says (stopped or unknown). */
  shutdown() {
    this.closed = true;
    for (const lane of this.lanes.values()) {
      const child = lane.process;
      lane.process = undefined;
      if (lane.state !== "done") lane.state = "done";
      for (const approval of lane.approvals) approval.settle("deny");
      lane.approvals = [];
      try { child?.kill(); } catch { /* Already gone. */ }
    }
  }

  /** The person's permission mode changed: every lane that follows it hears the new one. */
  permissionChanged() {
    for (const lane of this.running()) {
      if (lane.spec.permission) continue;
      const message = this.deps.permissionMessage(lane.workspace, lane.permission);
      if (!message) continue;
      lane.permission = message;
      try { lane.process?.postMessage(message); } catch { /* The runtime ended. */ }
    }
  }

  /**
   * An answer from the approval window. It reaches only the lane that asked: the request id is the key, and the lane posts it under its own run id.
   * "Allow for this run" is refused for a request that cannot be remembered.
   */
  decide(decision: Decision) {
    for (const lane of this.lanes.values()) {
      const approval = lane.approvals.find((entry) => entry.id === decision.id);
      if (!approval) continue;
      if (lane.state !== "running" || lane.spec.owner?.aborted || (decision.action === "run" && !approval.request.canRemember) ||
          (decision.note && !approval.request.codeReply)) return false;
      lane.approvals = lane.approvals.filter((entry) => entry !== approval);
      if (!lane.approvals.length) lane.waitingSince = undefined;
      approval.settle(decision.action, decision.note);
      this.deps.changed();
      return true;
    }
    return false;
  }

  /** The next card for the window: the oldest request whose card may open (a scheduled run's waits until the person asks for it). */
  nextApproval(): ApprovalRequest | null {
    return this.openApprovals().find(({ key, request }) => {
      const lane = this.lanes.get(key);
      return lane?.workspace.type !== "start-provider-cli" || !isInlineRequest(request);
    })?.request ?? null;
  }

  inlineApproval(key: string) {
    return this.openApprovals().find((entry) => entry.key === key && isInlineRequest(entry.request))?.request;
  }

  private openApprovals() {
    return [...this.lanes.values()].filter((lane) => !lane.spec.owner?.aborted && (lane.spec.kind !== "scheduled" || this.revealed.has(lane.key)))
      .flatMap((lane) => lane.approvals).sort((a, b) => a.order - b.order);
  }

  /** The person asked to see the waiting request of a task. */
  reveal(key: string) {
    const lane = this.lanes.get(key);
    if (!lane || lane.state !== "running" || !lane.approvals.length) return false;
    this.revealed.add(key);
    this.deps.changed();
    return true;
  }

  /** The window closed without an answer: the request it showed is denied. */
  denyId(id: string) {
    return this.decide({ id, action: "deny" });
  }

  hasApproval(id: string) {
    return [...this.lanes.values()].some((lane) => lane.approvals.some((approval) => approval.id === id));
  }

  /** The lane a waiting request belongs to (remote control reports the card with its task). */
  approvalKey(id: string): string | null {
    return [...this.lanes.values()].find((lane) => lane.approvals.some((approval) => approval.id === id))?.key ?? null;
  }

  /** Called about once a second: fails scheduled runs whose request waited too long, and kills a stopped task that did not end. */
  tick() {
    this.pump();
    const now = this.deps.now();
    for (const lane of [...this.lanes.values()]) {
      if (lane.state !== "running") continue;
      if (lane.stopRequestedAt !== undefined) {
        if (now - lane.stopRequestedAt >= STOP_GRACE_MS) this.finish(lane, lane.task ? { ...lane.task, status: "stopped" } : null, "stopped");
        continue;
      }
      const limit = lane.spec.approvalWaitMs;
      if (limit !== undefined && lane.waitingSince !== undefined && approvalWaitExpired(lane.waitingSince, now, limit)) {
        lane.expired = true;
        this.stop(lane.key);
      }
    }
  }

  observe(keys: string[]) {
    this.observed = new Set(keys.filter((key) => this.lanes.has(key)));
  }

  dismiss(key: string) {
    const lane = this.lanes.get(key);
    if (!lane || lane.state !== "done") return false;
    this.lanes.delete(key);
    this.observed.delete(key);
    this.revealed.delete(key);
    this.deps.changed();
    return true;
  }

  /** Whether a task (a lane, or the open one) may start in a folder now. */
  folderBusy(folder: string) {
    return this.occupied().includes(folderKey(folder));
  }

  /** The open task may start only when a slot is free: lanes and the open task share the limit. */
  hasRoomForOpenTask() {
    return this.running().length + 1 <= this.deps.limit();
  }

  /** A new task may join the queue: it is bounded so a runaway caller cannot pile up work. */
  mayQueue() {
    return [...this.lanes.values()].filter((lane) => lane.state === "queued").length < MAX_QUEUED;
  }

  runningCount() {
    return this.running().length;
  }

  /** Lanes still queued or running: the app waits for them before it quits. */
  busy() {
    return [...this.lanes.values()].some((lane) => lane.state !== "done");
  }

  activeFor(scheduleId: string) {
    return [...this.lanes.values()].filter((lane) => lane.spec.scheduleId === scheduleId && lane.state !== "done").length;
  }

  info(key: string) {
    const lane = this.lanes.get(key);
    return lane && !lane.spec.owner?.aborted ? { state: lane.state, outcome: lane.outcome, task: lane.task, hasApproval: lane.approvals.length > 0 } : undefined;
  }

  task(key: string) {
    const lane = this.lanes.get(key);
    return lane && !lane.spec.owner?.aborted ? lane.task : null;
  }

  rows(): LaneRow[] {
    return [...this.lanes.values()].filter((lane) => !lane.spec.owner?.aborted).sort((a, b) => a.order - b.order).map((lane): LaneRow => {
      const approvals = lane.approvals.length;
      const state = lane.state === "done" ? "done" : lane.state === "queued" ? "queued" : approvals ? "approval" : "running";
      const first = lane.approvals[0]?.request;
      const text = first ? `${first.tool}${first.command ? `: ${first.command.display}` : ""}`
        : lastSaid(lane.task);
      const busy = new Set(this.occupied());
      return {
        key: lane.key, kind: lane.spec.kind, title: lane.spec.title, folder: lane.spec.folder, isolated: lane.spec.isolated, state,
        status: lane.state === "queued" ? "queued" : lane.task?.status ?? "starting",
        ...(lane.state === "queued" ? { waiting: this.full() ? "limit" as const : busy.has(folderKey(lane.spec.folder)) ? "folder" as const : "limit" as const } : {}),
        ...(text ? { detail: text.replace(/\s+/g, " ").trim().slice(0, 160) } : {}),
        ...(lane.startedAt !== undefined ? { startedAt: lane.startedAt } : {}),
        ...(lane.finishedAt !== undefined ? { finishedAt: lane.finishedAt } : {}),
        taskId: lane.task?.id ?? null,
        ...(lane.spec.scheduleId ? { scheduleId: lane.spec.scheduleId } : {}),
        changes: lane.task?.changes.length ?? 0, approvals,
        unattendedApproval: lane.spec.kind === "scheduled" && approvals > 0 && !this.revealed.has(lane.key),
        ...(lane.outcome ? { outcome: lane.outcome } : {}),
        canStop: lane.state !== "done" && lane.stopRequestedAt === undefined,
      };
    });
  }

  observedTasks(): Record<string, Task> {
    const tasks: Record<string, Task> = {};
    for (const key of this.observed) {
      const task = this.task(key);
      if (task) tasks[key] = task;
    }
    return tasks;
  }
}
