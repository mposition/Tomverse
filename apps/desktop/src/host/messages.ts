import type { ApprovalRequest, Decision, Model, StartInput, Task } from "../contract";

export type Connection = { endpoint: string; key: string };
export type WorkerCommand =
  | { type: "catalog"; connection: Connection }
  | { type: "start"; runId: string; root: string; storage: string; protectedRoot: string; connection: Connection; input: StartInput }
  | { type: "answer"; runId: string; decision: Decision }
  | { type: "stop"; runId: string };

export type WorkerEvent =
  | { type: "catalog"; models: Model[] }
  | { type: "catalog-failed" }
  | { type: "task"; runId: string; task: Task }
  | { type: "approval"; runId: string; request: ApprovalRequest }
  | { type: "finished"; runId: string; task: Task };
