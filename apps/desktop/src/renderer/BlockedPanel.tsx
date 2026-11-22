import type { RunStatus } from "../contract";

const guidance: Partial<Record<RunStatus, string>> = {
  blocked: "The Code runtime paused the task. Open its recorded events to see the reported limit or approval.",
  failed: "Open the recorded events to see the failure reported by the Code runtime.",
  unknown: "Review the workspace and recorded API requests before retrying. The run may have had an effect.",
};

export function BlockedPanel({ status }: { status: RunStatus }) {
  const message = guidance[status];
  return message ? <p className="notice">{message}</p> : null;
}
