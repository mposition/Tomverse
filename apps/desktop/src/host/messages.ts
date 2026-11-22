import type { ApprovalRequest, Decision, Model, StartInput, Task } from "../contract";
import type { WorkspaceReference } from "../../../tomverse-cli/src/runtime";
import type { ProjectRoot } from "./project-root";

export type Connection = { endpoint: string; key: string };
export type WorkerCommand =
  | { type: "catalog"; requestId: string; connection: Connection }
  | { type: "start"; runId: string; project: ProjectRoot; storage: string; protectedRoot: string; connection: Connection; input: StartInput; references: WorkspaceReference[] }
  | { type: "answer"; runId: string; decision: Decision }
  | { type: "stop"; runId: string }
  | { type: "read-change"; requestId: string; storage: string; sessionId: string; project: ProjectRoot; changeId: string };

export type WorkerEvent =
  | { type: "catalog"; requestId: string; models: Model[] }
  | { type: "catalog-failed"; requestId: string }
  | { type: "task"; runId: string; task: Task }
  | { type: "approval"; runId: string; request: ApprovalRequest }
  | { type: "finished"; runId: string; task: Task }
  | { type: "change-diff"; requestId: string; text: string | null };
