import { z } from "zod";
import { reviewFinding, type ReviewModelResult } from "./review-contract";

export const independentReviewRoute = z.enum(["cli", "api"]);
export type IndependentReviewRoute = z.infer<typeof independentReviewRoute>;

export const independentReviewReason = z.enum(["workspace", "dirty", "diff", "secret", "no-checks", "author",
  "no-cli", "no-api", "api-unconfirmed", "api-again", "timeout", "provider", "reviewer-independence", "output", "interrupted"]);
export type IndependentReviewReason = z.infer<typeof independentReviewReason>;

/**
 * saved: the final view of an earlier session, read back from the task's saved display data. omitted: findings it did not keep. It is read-only: its review input is
 * gone with that session, so nothing can be retried or sent again (a paid review never goes out on its own after a restart).
 */
export type IndependentReviewView =
  | { status: "running"; route: IndependentReviewRoute; reviewer?: string }
  | { status: "done"; route: IndependentReviewRoute; reviewer: string; result: ReviewModelResult; saved?: true; omitted?: number }
  | { status: "failed"; route: IndependentReviewRoute; reason: IndependentReviewReason; canRetry: boolean; canSwitch?: boolean; reviewer?: string; saved?: true }
  | { status: "skipped"; route: IndependentReviewRoute; saved?: true };

const savedText = (max: number) => z.string().max(max);
/** The most findings a saved view keeps (most severe first), each cut so a saved review stays well within its file's bound. */
export const MAX_SAVED_REVIEW_FINDINGS = 30;
/** The final view as the task's display data keeps it: no charge details, no retry, and always read back as saved. */
export const savedIndependentReview = z.discriminatedUnion("status", [
  z.object({ status: z.literal("done"), route: independentReviewRoute, reviewer: savedText(200), omitted: z.int().positive().max(100_000).optional(), result: z.object({
    modelId: savedText(200), modelName: savedText(200), status: z.enum(["ok", "failed", "unparseable", "cancelled"]),
    summary: savedText(4_000).optional(), findings: z.array(reviewFinding).max(MAX_SAVED_REVIEW_FINDINGS), dropped: z.int().nonnegative().max(10_000).optional(),
  }).strict() }).strict(),
  z.object({ status: z.literal("failed"), route: independentReviewRoute, reason: independentReviewReason, reviewer: savedText(200).optional() }).strict(),
  z.object({ status: z.literal("skipped"), route: independentReviewRoute }).strict(),
]);
export type SavedIndependentReview = z.infer<typeof savedIndependentReview>;

export type IndependentReviewCandidate =
  | { route: IndependentReviewRoute; reason: IndependentReviewReason }
  /**
   * head: for the review before a pull request, the commit whose changes these are; only that commit may be pushed without a card.
   * run: the task run that read these changes, so what one run sent is not counted against another.
   */
  | { route: IndependentReviewRoute; providers: string[]; diff: string; head?: string; run?: string };

export const independentReviewDecision = z.enum(["retry", "retry-cli", "retry-api", "skip"]);
export type IndependentReviewDecision = z.infer<typeof independentReviewDecision>;
