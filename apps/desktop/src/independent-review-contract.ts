import { z } from "zod";
import type { ReviewModelResult } from "./review-contract";

export const independentReviewRoute = z.enum(["cli", "api"]);
export type IndependentReviewRoute = z.infer<typeof independentReviewRoute>;

export type IndependentReviewReason =
  | "workspace" | "dirty" | "diff" | "secret" | "no-checks" | "author"
  | "no-cli" | "no-api" | "api-unconfirmed" | "api-again" | "timeout" | "provider" | "reviewer-independence" | "output" | "interrupted";

export type IndependentReviewView =
  | { status: "running"; route: IndependentReviewRoute; reviewer?: string }
  | { status: "done"; route: IndependentReviewRoute; reviewer: string; result: ReviewModelResult }
  | { status: "failed"; route: IndependentReviewRoute; reason: IndependentReviewReason; canRetry: boolean; canSwitch?: boolean; reviewer?: string }
  | { status: "skipped"; route: IndependentReviewRoute };

export type IndependentReviewCandidate =
  | { route: IndependentReviewRoute; reason: IndependentReviewReason }
  /**
   * head: for the review before a pull request, the commit whose changes these are; only that commit may be pushed without a card.
   * run: the task run that read these changes, so what one run sent is not counted against another.
   */
  | { route: IndependentReviewRoute; providers: string[]; diff: string; head?: string; run?: string };

export const independentReviewDecision = z.enum(["retry", "retry-cli", "retry-api", "skip"]);
export type IndependentReviewDecision = z.infer<typeof independentReviewDecision>;
