import type { Task } from "../contract";
import { verificationBasis } from "./verificationBasis";

export type NextStep = "retry" | "continueStopped" | "fixChecks" | "runChecks" | "reviewChanges" | "planNext";

export function nextStep(task: Pick<Task, "id" | "status" | "changes" | "checks" | "readOnly" | "unreadable" | "quota">): NextStep | null {
  if (!task.id || task.unreadable) return null;
  if (task.status === "failed" || task.status === "unknown" || (task.status === "blocked" && !task.quota)) return "retry";
  if (task.status === "stopped") return "continueStopped";
  if (task.status !== "completed") return null;
  if (task.readOnly || task.changes.length === 0) return "planNext";
  const { passed, failed, unconfirmed } = verificationBasis(task.checks);
  if (failed > 0) return "fixChecks";
  if (passed === 0 || unconfirmed > 0) return "runChecks";
  return "reviewChanges";
}
