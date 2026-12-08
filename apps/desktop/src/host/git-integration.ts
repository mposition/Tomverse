import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { join, relative } from "node:path";
import type { ApprovalRequest, Decision } from "../contract";
import { type AgentGitGate, agentGitAction, type AgentGitResult, type GitApprovalView } from "../git-actions-contract";
import type { PullEvidence, PullLink } from "../github-pr-contract";
import { ApprovalLedger } from "./git-approval-ledger";
import { readAgentGitSwitch, writeAgentGitSwitch } from "./git-agent-switch";
import type { UnseenCheck } from "./git-actions";
import { createGitHost } from "./git-host";
import { createFixtureGhRunner, createGhRunner, ghFixtureFile, type GhRunner } from "./github-cli";

export type GitIntegrationEnvironment = {
  userData: string;
  /** A test or QA build with a fixture profile: `gh` answers from `gh-fixture.json` there and never starts a program. */
  fixtureProfile: string | null;
  target(): { folder: string; managed: boolean } | null;
  /** An agent run, a confirmation or another approval card is active. */
  busy(): boolean;
  /** No approval card is open or pending, so a new one may open. */
  canAsk(): boolean;
  showApproval(request: ApprovalRequest): void;
  clearPending(id: string): void;
  savedLinks(): PullLink[];
  linkPull(url: string): Promise<void>;
  readPublic(link: PullLink): Promise<PullEvidence | null>;
  afterBranchChange(): void;
  /** The open task runs with Allow all, as the main process itself holds it: an agent's commit, push and draft pull request need no card. */
  allowAll?(): boolean;
};

/**
 * What Allow all approves without a card (owner decision 2026-12-04): an agent's commit, its branch for a pull request (local only), and its
 * push with no pull request or a draft one.
 * Every check before and after the card still runs (no default branch, one remote address, no secrets, the digest the plan was bound to).
 */
const gitCardTool = (view: GitApprovalView) => view.kind === "publish" ? "git push" : view.kind === "branch" ? "git branch" : "git commit";

export function approvesWithoutCard(view: GitApprovalView) {
  return view.origin === "agent" && (view.kind === "commit" || view.kind === "branch" || (view.kind === "publish" && view.publish?.pullRequest?.draft !== false));
}

/**
 * The Electron side of the Git panel and the agent's commit and push tools: opens the approval window, and treats its answer as the only
 * way a ticket is granted, except an agent's action Allow all approves (approvesWithoutCard). Nothing the renderer sends can grant one.
 */
export function createGitIntegration(environment: GitIntegrationEnvironment) {
  /** The review gate of the agent action now running (see AgentGitGate), read by both approval paths; other tasks' actions are not affected. */
  const gate = new AsyncLocalStorage<AgentGitGate>();
  const gateAllowsAll = (view: GitApprovalView) => {
    const current = gate.getStore();
    return !current || (!current.cardOnly && (!current.head || (view.kind === "publish" && view.publish?.head === current.head)));
  };
  const ledger = new ApprovalLedger();
  const switchFile = join(environment.userData, "git-agent-actions.json");
  let waiting: { id: string; ticket: string; settle: (approved: boolean) => void } | null = null;

  async function request(view: GitApprovalView, ticket: string, unseen?: UnseenCheck) {
    if (gateAllowsAll(view) && approvesWithoutCard(view) && environment.allowAll?.() === true && unseen && await unseen.safe().catch(() => false) &&
      environment.allowAll() === true) {
      unseen.holds = () => environment.allowAll?.() === true;
      return (unseen.granted = ledger.grant(ticket));
    }
    if (waiting || !environment.canAsk()) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const approval: ApprovalRequest = { id: randomUUID(), root: view.repository, tool: gitCardTool(view), canRemember: false, git: view };
      const settle = (approved: boolean) => {
        if (waiting?.id !== approval.id) return;
        waiting = null;
        environment.clearPending(approval.id);
        if (approved) ledger.grant(ticket);
        resolve(approved);
      };
      waiting = { id: approval.id, ticket, settle };
      environment.showApproval(approval);
    });
  }

  const host = createGitHost({
    target: environment.target, busy: environment.busy, ledger, requestApproval: request,
    hooksOff: join(environment.userData, "disabled-git-hooks"),
    gh: (): GhRunner | null => environment.fixtureProfile ? createFixtureGhRunner(ghFixtureFile(environment.fixtureProfile)) : createGhRunner(),
    savedLinks: environment.savedLinks, linkPull: environment.linkPull, readPublic: environment.readPublic,
    agentSwitch: { read: () => readAgentGitSwitch(switchFile), write: (enabled) => writeAgentGitSwitch(switchFile, enabled) },
    afterBranchChange: environment.afterBranchChange,
  });

  /**
   * An agent's commit or push from a task that runs next to the open one: the same host and the same ticket ledger, but on that task's own
   * folder, and its approval card goes to the shared queue (`ask`) under that task's name. A ticket is granted only by that card's answer, or by Allow all as approvesWithoutCard says.
   */
  async function agentFor(target: () => { folder: string; managed: boolean } | null, ask: (request: ApprovalRequest) => Promise<Decision["action"]>, value: unknown, canUseCliGit?: () => boolean,
    allowAll?: () => boolean, active?: () => boolean, linkPull?: (url: string) => void): Promise<AgentGitResult> {
    const selected = target();
    if (!selected) return { status: "error", code: "no-project" };
    const boundTarget = () => {
      const current = target();
      return current && current.managed === selected.managed && relative(selected.folder, current.folder) === "" ? current : null;
    };
    if (canUseCliGit) {
      const parsed = agentGitAction.safeParse(value);
      // A CLI push goes with its draft pull request, or is an update of an existing pull request's branch (the host checks that one is open).
      const push = parsed.success && parsed.data.kind === "publish" ? parsed.data : null;
      if (!canUseCliGit() || !parsed.success || (push && !(push.update ? !push.pullRequest : push.pullRequest?.draft))) return { status: "denied" };
      if (!readAgentGitSwitch(switchFile)) {
        const answer = await ask({ id: randomUUID(), root: selected.folder, tool: "Git", gitEnable: true,
          canRemember: false, atPcOnly: true, inlineCodeApproval: true });
        if (answer !== "once" || !canUseCliGit() || !boundTarget()) return { status: "disabled" };
        writeAgentGitSwitch(switchFile, true);
      }
    }
    const laneHost = createGitHost({
      target: boundTarget, busy: () => false, ledger, canAct: canUseCliGit,
      requestApproval: async (view, ticket, unseen) => {
        if (canUseCliGit && !canUseCliGit()) return false;
        if (gateAllowsAll(view) && approvesWithoutCard(view) && allowAll?.() === true && unseen && await unseen.safe().catch(() => false) && allowAll() === true &&
          readAgentGitSwitch(switchFile) && boundTarget() && (!canUseCliGit || canUseCliGit())) {
          unseen.holds = () => allowAll() === true && readAgentGitSwitch(switchFile) && !!boundTarget() && (!canUseCliGit || canUseCliGit());
          return (unseen.granted = ledger.grant(ticket));
        }
        const answer = await ask({ id: randomUUID(), root: view.repository, tool: gitCardTool(view),
          canRemember: false, git: view, ...(canUseCliGit && { atPcOnly: true, inlineCodeApproval: true }) });
        if (answer !== "once" || !readAgentGitSwitch(switchFile) || !boundTarget() || (canUseCliGit && !canUseCliGit())) return false;
        return ledger.grant(ticket);
      },
      hooksOff: join(environment.userData, "disabled-git-hooks"),
      gh: (): GhRunner | null => environment.fixtureProfile ? createFixtureGhRunner(ghFixtureFile(environment.fixtureProfile)) : createGhRunner(),
      // A pull request this run opened is recorded on the run's own task (its sidebar row), not on the open one.
      savedLinks: () => [], linkPull: async (url) => linkPull?.(url), readPublic: async () => null,
      agentSwitch: { read: () => readAgentGitSwitch(switchFile), write: () => undefined },
    });
    return laneHost.agent(value, active);
  }

  return {
    handle: (value: unknown) => host.handle(value),
    agent: (value: unknown, active?: () => boolean) => host.agent(value, active),
    /** Runs an agent's Git action under the review gate before it (cardOnly, reviewed head). */
    withGate: <T>(value: AgentGitGate, run: () => Promise<T>) => gate.run(value, run),
    agentFor,
    switchFile,
    /** The approval window's answer. Only "once" approves: a git card cannot be remembered. True when the answer was for a Git card. */
    decide(decision: Decision): boolean {
      if (!waiting || waiting.id !== decision.id) return false;
      waiting.settle(decision.action === "once");
      return true;
    },
    /** Whatever closes the approval window without an answer is a denial. */
    dismiss() { waiting?.settle(false); },
    readSwitch: () => readAgentGitSwitch(switchFile),
  };
}
