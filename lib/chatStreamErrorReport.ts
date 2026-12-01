import {
  contentFreeErrorMetadata,
  providerDiagnosticCode,
  safeErrorMetadata,
} from "@/lib/providerErrorClassification";
import type { ChatErrorReportGrantInput } from "@/lib/traceErrorEvidence";

/**
 * The error-report grant for a turn that failed after its 200 stream had
 * started (docs/policy/trace-feedback-automation.md section 3.3).
 *
 * The JSON error builders sign a grant into a response header. A stream that
 * has already begun has no header left to write, so the chat route signs the
 * same grant at settlement and carries it in the stream trailer. This module
 * is the pure half of that: it decides what the grant says. It signs nothing
 * and writes nothing, so a test can read its answer without a database.
 *
 * Only what the server itself observed goes in. Nothing here reads the
 * request, the answer text or a provider message.
 */

/**
 * Whether an error was raised by this process misusing its own runtime.
 *
 * Deliberately narrow. These Node codes report a call made with the wrong
 * state or the wrong argument -- writing to a stream controller that is
 * already closed is `ERR_INVALID_STATE` -- and no HTTP answer from a provider
 * can produce one. `TypeError` alone is not on the list: undici reports a
 * failed connection as `TypeError: fetch failed`, which is a network fact and
 * not a defect in this code.
 */
const LOCAL_RUNTIME_ERROR_CODE =
  /^ERR_(INVALID_[A-Z_]+|OUT_OF_RANGE|ASSERTION|INTERNAL_ASSERTION|MISSING_ARGS)$/;

export const isLocalRuntimeError = (error: unknown): boolean => {
  const metadata = safeErrorMetadata(error);
  if (metadata.statusCode !== undefined) return false;
  if (metadata.code && LOCAL_RUNTIME_ERROR_CODE.test(metadata.code)) return true;
  return metadata.name === "ReferenceError" || metadata.name === "RangeError";
};

/**
 * The caught error, reduced to what may leave this process.
 *
 * The grant hands its `error` to Sentry. A provider error's message, `cause`
 * and bodies can quote the request or the answer -- `AI_APICallError` carries
 * both -- and Sentry's sanitizer only masks credentials. Its stack cannot be
 * trusted either: the stack starts with the message, a message can span lines
 * that look exactly like frames, and a message reassigned after construction
 * leaves the old one in the stack with nothing to mark where it ends.
 *
 * So nothing of the original object goes: only the content-free metadata
 * every stream-error log line already uses, on a new error whose stack is that
 * one line. The trace, the occurrence and the code are what identify the
 * failure; no step of the report pipeline reads a frame.
 */
export const contentFreeError = (error: unknown): Error | undefined => {
  if (!error || typeof error !== "object") return undefined;
  const metadata = contentFreeErrorMetadata(error);
  const safe = new Error(
    [
      metadata.code,
      metadata.statusCode ? `HTTP_${metadata.statusCode}` : null,
      metadata.isRetryable === true ? "RETRYABLE" : null,
    ]
      .filter(Boolean)
      .join(" ") || "stream failure"
  );
  safe.name = metadata.name;
  safe.stack = `${safe.name}: ${safe.message}`;
  return safe;
};

const CODE_MAX_LENGTH = 160;

/** The shape the stream trailer accepts back: no prose, bounded. */
const boundedCode = (code: string) =>
  code.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, CODE_MAX_LENGTH);

export type StreamFailureGrantContext = {
  traceId: string;
  /** Which settlement branch judged the turn failed. */
  root: "AI_EMPTY_RESPONSE" | "AI_STREAM_FAILED";
  /** The code that branch already recorded for provider health. */
  diagnosticCode: string;
  provider: string | null;
  modelId: string | null;
  /** What the settlement caught, when it caught anything. */
  error?: unknown;
  /**
   * The last error the provider stream reported through `onError`.
   *
   * An empty answer usually reaches settlement as the SDK's
   * `AI_NoOutputGeneratedError`, which names the symptom. The error that
   * caused it was reported here first, and when that one is this process's
   * own fault it is the one the report should be filed under.
   */
  observedStreamError?: unknown;
  /** Set when the caller already knows the failure was on this side. */
  localLayer?: "storage" | "application" | null;
};

export const streamFailureGrantInput = (
  context: StreamFailureGrantContext
): ChatErrorReportGrantInput => {
  const observedIsLocal = isLocalRuntimeError(context.observedStreamError);
  const subject = observedIsLocal
    ? context.observedStreamError
    : (context.error ?? context.observedStreamError);
  const failureLayer =
    context.localLayer ??
    (observedIsLocal || isLocalRuntimeError(context.error)
      ? "application"
      : "provider_stream");
  return {
    traceId: context.traceId,
    routeClass: "chat",
    errorCode: boundedCode(
      observedIsLocal
        ? providerDiagnosticCode(context.root, context.observedStreamError)
        : context.diagnosticCode
    ),
    // The response this failure rode on had already been sent as a 200.
    httpStatus: 200,
    phase: "stream",
    failureLayer,
    provider: context.provider,
    modelId: context.modelId,
    retryable: safeErrorMetadata(subject).isRetryable ?? null,
    // Never the original object: see `contentFreeError`.
    ...(contentFreeError(subject) ? { error: contentFreeError(subject) } : {}),
  };
};

/** A provider status that rejects what the request carried, not the call. */
const CONTENT_REJECTION_STATUS = new Set([400, 413, 415, 422]);

export type EmptyResponseCause = {
  /** The root the turn's health record and report are filed under. */
  root: "AI_EMPTY_RESPONSE" | "AI_STREAM_FAILED";
  diagnosticCode: string;
  /** The error whose metadata is recorded; never sent anywhere whole. */
  cause: unknown;
  /**
   * The provider refused a request that carried the user's own files.
   *
   * Counted for the provider's error trail but not as a model failure, and
   * the user is told the file could not be read. On 2026-11-21 one PDF that
   * Mistral OCR had already refused was sent natively, both xAI and Anthropic
   * answered 400, and the turns paged "Model failure for 5 minutes" for two
   * providers while telling the user to pick another model.
   */
  attachmentRejected: boolean;
};

/**
 * What an answer that ended empty is evidence of.
 *
 * The SDK settles an empty stream as `AI_NoOutputGeneratedError`, which names
 * the symptom. When the provider had answered the call with an HTTP error, the
 * stream reported that first through `onError`, and that error is the cause:
 * it is filed under `AI_STREAM_FAILED` with its status, where a 4xx classifies
 * as a request-contract rejection instead of a model that answered nothing.
 */
export const emptyResponseCause = (input: {
  completionError: unknown;
  observedStreamError: unknown;
  /** The finish reason, already reduced to a code. */
  finishReasonCode: string;
  /** Whether the request sent the provider any user file (image, PDF). */
  carriedFiles: boolean;
}): EmptyResponseCause => {
  const observedStatus = safeErrorMetadata(input.observedStreamError).statusCode;
  if (input.observedStreamError && observedStatus !== undefined) {
    return {
      root: "AI_STREAM_FAILED",
      diagnosticCode: providerDiagnosticCode("AI_STREAM_FAILED", input.observedStreamError),
      cause: input.observedStreamError,
      attachmentRejected: input.carriedFiles && CONTENT_REJECTION_STATUS.has(observedStatus),
    };
  }
  return {
    root: "AI_EMPTY_RESPONSE",
    diagnosticCode: input.completionError
      ? providerDiagnosticCode("AI_EMPTY_RESPONSE", input.completionError)
      : `AI_EMPTY_RESPONSE.${input.finishReasonCode}`,
    cause: input.completionError,
    attachmentRejected: false,
  };
};

/** Operational diagnostics use closed labels even when a provider sends an unfamiliar reason. */
export function emptyChatObservation(input: {
  cause: EmptyResponseCause;
  observedStreamError: unknown;
  finishReason: unknown;
}) {
  const { statusCode: status, name } = safeErrorMetadata(input.cause.cause);
  const providerStatus = status !== undefined && Number.isInteger(status) && status >= 400 && status <= 599 ? status : null;
  const cause = input.cause.attachmentRejected ? "attachment_rejected"
    : providerStatus !== null ? "provider_http_error"
    : isLocalRuntimeError(input.observedStreamError) || isLocalRuntimeError(input.cause.cause) ? "application_stream_error"
    : input.observedStreamError ? "observed_stream_error"
    : input.cause.cause && name !== "AI_NoOutputGeneratedError" ? "completion_error"
    : "no_visible_output";
  const finishReason = ["stop", "length", "content-filter", "tool-calls", "error", "other"].find(reason => reason === input.finishReason) ?? "unknown";
  return { cause, providerStatus, finishReason };
}
