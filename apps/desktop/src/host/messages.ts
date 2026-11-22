import type { ApprovalRequest, Change, ChangeInspection, Decision, Model, StartInput, Task, UndoChangeResult } from "../contract";
import type { WorkspaceReference } from "../../../tomverse-cli/src/runtime";
import type { ProjectRoot } from "./project-root";

export type Connection = { endpoint: string; key: string };
type RecordedChange = { requestId: string; storage: string; sessionId: string; project: ProjectRoot; changeId: string };
export type WorkerCommand =
  | { type: "catalog"; requestId: string; connection: Connection }
  | { type: "start"; runId: string; project: ProjectRoot; storage: string; protectedRoot: string; connection: Connection; input: StartInput; references: WorkspaceReference[] }
  | { type: "answer"; runId: string; decision: Decision }
  | { type: "stop"; runId: string }
  | (RecordedChange & { type: "read-change" })
  | (RecordedChange & { type: "undo-change" });

export type WorkerEvent =
  | { type: "catalog"; requestId: string; models: Model[] }
  | { type: "catalog-failed"; requestId: string }
  | { type: "task"; runId: string; task: Task }
  | { type: "approval"; runId: string; request: ApprovalRequest }
  | { type: "finished"; runId: string; task: Task }
  | { type: "change-diff"; requestId: string; inspection: ChangeInspection | null }
  | { type: "change-undone"; requestId: string; result: UndoChangeResult; changes?: Change[] };
