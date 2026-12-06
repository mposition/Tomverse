/**
 * What the stream's `catch` actually caught: §7's classification step.
 *
 * `decideFallback` takes a failure layer and an outcome and answers what to do
 * about them. Nothing produced those two values. The chat route's `pull()`
 * catch had one signal available -- `generatedText === ""` -- and the rollout
 * note used to treat it as proof of a fallback-eligible provider failure. It
 * is not. It says the server has not read a text chunk yet, which is
 * *necessary* and nowhere near sufficient: that same catch receives client
 * disconnects, user cancellations, controller-closed errors, and failures from
 * the completion handling that runs after the last chunk. §7 excludes
 * cancellation, client disconnect, policy rejection and insufficient credits
 * from automatic fallback by name, so something has to tell them apart before
 * the policy is consulted at all. This is that something.
 *
 * Pure, and deliberately so. It takes an error and three booleans about the
 * stream, and returns a verdict -- no Prisma, no provider client, no network.
 * The whole point of the first step of the fallback work is that the decision
 * can be driven off a test double before any real provider is involved.
 *
 * ## Why the layers come out the way they do
 *
 * `provider` is reserved for a failure of the provider's own text stream.
 * `stream` covers everything that is really about this process or this
 * connection: the client going away, the response controller being closed,
 * and the completion handling below the read. The distinction is what makes
 * the fallback safe, because `decideFallback` will substitute a model for a
 * `provider` failure and fails closed on a `stream` one. Filing our own
 * settlement bug as a provider failure would spend a second provider call to
 * re-run a request whose answer we already had.
 */

import {
  classifyProviderFailure,
  providerDiagnosticCode,
  safeErrorMessage,
  safeErrorMetadata,
  type ProviderFailureCategory,
} from "@/lib/providerErrorClassification";
import type { ProviderRefusal } from "@/lib/routingFallbackPolicy";
import { toolLoopRefusal } from "@/lib/toolLoopRefusal";
import type {
  RoutingAttemptErrorClass,
  RoutingAttemptOutcome,
  RoutingFailureLayer,
} from "@/lib/routingAttemptStore";

/** Where in the stream's lifecycle the error surfaced. */
export type StreamFailurePhase =
  /** `sourceReader.read()` rejected: the provider's stream failed. */
  | "read"
  /** The client's controller rejected an enqueue. */
  | "emit"
  /**
   * The completion handling that runs once the text stream is done -- usage,
   * finish reason, provider metadata, settlement.
   *
   * Never a fallback candidate whatever it looks like. The provider finished;
   * what failed is what Tomverse did afterwards, and no other model would fix
   * it.
   */
  | "completion";

export type StreamFailureObservation = {
  error: unknown;
  phase: StreamFailurePhase;
  /** Whether any chunk of this response has reached the client. */
  visibleTokenEmitted: boolean;
  /**
   * Whether the response the user is connected to is still open.
   *
   * Closed means the client is gone -- a navigation, a tab close, a dropped
   * connection. §7 excludes client disconnect from fallback, and this is the
   * only signal that says so.
   */
  downstreamOpen: boolean;
};

export type StreamFailureClassification = {
  outcome: Extract<
    RoutingAttemptOutcome,
    "failed_pre_token" | "failed_post_token" | "cancelled"
  >;
  /**
   * What actually happened, as the attempt record should say it.
   *
   * Separate from `outcome` because that one answers "may this be
   * substituted", and answers it conservatively: a lost connection is called
   * `cancelled` there so that no second model is tried, although nobody
   * cancelled anything. Recording that verdict as the observation put two
   * different turns under one name -- `lib/routerSignalCore.ts` drops
   * `cancelled` from the success rate on the grounds that the person changed
   * their mind, which is true of an abort and false of a dropped connection.
   *
   * So the disposition stays conservative and the observation stays true. A
   * connection that died without an answer is `failed_pre_token`: the person
   * did not get one. A turn the person abandoned is `cancelled`: they did not
   * ask for one any more.
   */
  observedOutcome: Extract<
    RoutingAttemptOutcome,
    "failed_pre_token" | "failed_post_token" | "cancelled"
  >;
  failureLayer: Extract<RoutingFailureLayer, "provider" | "stream" | "billing">;
  /**
   * A provider answer §7 refuses to route around, or null.
   *
   * Kept separate from the layer because it *is* a provider failure -- it
   * belongs in provider health and in the attempt record as one. What it is
   * not is a reason to try the same request on a different model.
   */
  providerRefusal: ProviderRefusal | null;
  /**
   * The fixed identifier this failure is recorded under.
   *
   * The provider categories were computed here and then dropped: everything
   * but `PAYMENT_REQUIRED` left this function as one `failureLayer:
   * "provider"`, so a rate limit and a 5xx and a DNS failure arrived in the
   * attempt record indistinguishable from each other. Telling capacity apart
   * from availability is a later change, and it cannot be made at all from
   * records that never kept the difference. This keeps it.
   *
   * It decides nothing on its own. The layer and the outcome are unchanged,
   * and `decideFallback` reads those.
   */
  errorClass: RoutingAttemptErrorClass;
  /**
   * Operator-facing, and never provider text. A classification nobody can
   * explain is a classification nobody can argue with when it is wrong.
   */
  reason: string;
};

/**
 * The provider's own category, as the identifier the attempt record keeps.
 *
 * One arm per member of `ProviderFailureCategory`, so a category added there
 * fails to compile here rather than silently arriving as `provider_unknown`.
 */
const errorClassForCategory = (
  category: ProviderFailureCategory
): RoutingAttemptErrorClass => {
  switch (category) {
    case "LOCAL_REJECTION":
      return "provider_local_rejection";
    case "REQUEST_CONTRACT":
      return "provider_request_contract";
    case "MODEL_NOT_FOUND":
      return "provider_model_not_found";
    case "MODEL_TRANSIENT":
      return "provider_model_transient";
    case "AUTHENTICATION":
      return "provider_authentication";
    case "PAYMENT_REQUIRED":
      return "provider_payment_required";
    case "RATE_LIMIT":
      return "provider_rate_limited";
    case "SERVER_ERROR":
      return "provider_server_error";
    case "NETWORK":
      return "provider_network";
    case "UNKNOWN":
      return "provider_unknown";
  }
};

/**
 * The error the platform raises when a request is aborted.
 *
 * Matched on name and code rather than on `instanceof`, because the abort can
 * come from the runtime's `AbortSignal`, from undici, or from the AI SDK
 * wrapping one of those, and only one of those three is a `DOMException` here.
 */
const isClientAbort = (error: unknown): boolean => {
  const metadata = safeErrorMetadata(error);
  return metadata.name === "AbortError" || metadata.code === "ABORT_ERR";
};

/**
 * The connection ended without an answer, and nobody asked it to.
 *
 * These share the *verdict* with a client abort -- a stream that died
 * mid-flight is not evidence that a different model would have answered, so
 * neither is substituted -- and they share nothing else. They are not user
 * cancellations, and until they had a name of their own the attempt record
 * said they were: `client_gone` asserts a cause, and this is the case where
 * that cause is not known to be true.
 *
 * `classifyProviderFailure` calls the same event `NETWORK`, and provider
 * health records it as one. Two subsystems disagreeing about one event is the
 * thing this work keeps finding, so the attempt record uses the same category
 * rather than a second word for it.
 */
const isConnectionLost = (error: unknown): boolean => {
  const metadata = safeErrorMetadata(error);
  return metadata.name === "TimeoutError" || metadata.code === "ECONNRESET";
};

const isClosedController = (error: unknown): boolean => {
  const metadata = safeErrorMetadata(error);
  return (
    metadata.code === "ERR_INVALID_STATE" &&
    (safeErrorMessage(error) ?? "").toLowerCase().includes("controller is already closed")
  );
};

/**
 * Whether a provider refused on safety grounds.
 *
 * Broad on purpose, and matched against the error's code, name and message.
 * The cost of a false positive is one fallback that does not happen; the cost
 * of a false negative is Tomverse quietly asking a second model to do the
 * thing the first one refused, which is the shape of shopping for a compliant
 * provider. Those are not comparable, so the match leans the safe way.
 *
 * The message is read here and never returned or logged: the reason strings
 * this module produces are written by hand, because a provider error can echo
 * the request that caused it.
 */
const isPolicyRefusal = (error: unknown): boolean => {
  const metadata = safeErrorMetadata(error);
  // Separators are stripped rather than enumerated. The same refusal arrives
  // as `content_filter` in a code, `content policy` in a message and
  // `ContentPolicyViolationError` in a class name, and a list of spellings is
  // a list that is always one provider behind.
  const compact = [metadata.code, metadata.name, safeErrorMessage(error)]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return [
    "contentfilter",
    "contentpolicy",
    "moderation",
    "safety",
    "prohibitedcontent",
    "blocklist",
  ].some((marker) => compact.includes(marker));
};

/**
 * What happened, in the vocabulary `decideFallback` reads.
 *
 * Order matters and it is the order of §7's own sentence. The connection and
 * the user come first: whatever the provider did, if the client is gone or the
 * turn was cancelled there is nobody to show a second attempt to. Then the
 * phase, because a completion failure is ours. Only what survives all of that
 * is examined as a provider failure.
 */
export const classifyStreamFailure = (
  observation: StreamFailureObservation
): StreamFailureClassification => {
  const { error, phase, visibleTokenEmitted, downstreamOpen } = observation;

  if (!downstreamOpen) {
    return {
      outcome: "cancelled",
      observedOutcome: "cancelled",
      failureLayer: "stream",
      providerRefusal: null,
      errorClass: "client_gone",
      reason: "The response the user was connected to is no longer open.",
    };
  }

  if (isClientAbort(error) || isClosedController(error)) {
    return {
      outcome: "cancelled",
      observedOutcome: "cancelled",
      failureLayer: "stream",
      providerRefusal: null,
      errorClass: "client_gone",
      reason: "The turn was aborted or its response controller was already closed.",
    };
  }

  // Same verdict as an abort -- do not substitute -- and a different cause.
  // See `isConnectionLost`.
  if (isConnectionLost(error)) {
    return {
      outcome: "cancelled",
      // Nobody cancelled. See `observedOutcome`.
      observedOutcome: visibleTokenEmitted ? "failed_post_token" : "failed_pre_token",
      failureLayer: "stream",
      providerRefusal: null,
      errorClass: "provider_network",
      reason: "The connection ended before the provider answered.",
    };
  }

  // An enqueue that fails on an open-looking stream means the client stopped
  // reading between the check and the write. Same conclusion as a disconnect,
  // reached one step later.
  if (phase === "emit") {
    return {
      outcome: visibleTokenEmitted ? "failed_post_token" : "cancelled",
      observedOutcome: visibleTokenEmitted ? "failed_post_token" : "cancelled",
      failureLayer: "stream",
      providerRefusal: null,
      errorClass: "client_gone",
      reason: "The client stopped accepting the response.",
    };
  }

  // A tool-loop budget guard refused the next call before sending it
  // (lib/toolLoopRefusal.ts). Ours, and the reservation's: not the provider's,
  // and not a reason to try another model, which the same guard would refuse.
  if (toolLoopRefusal(error)) {
    const refused = visibleTokenEmitted ? "failed_post_token" : "failed_pre_token";
    return {
      outcome: refused,
      observedOutcome: refused,
      failureLayer: "billing",
      providerRefusal: null,
      errorClass: "request_failed",
      reason: "A tool-loop budget guard refused the next call before it was sent.",
    };
  }

  if (phase === "completion") {
    return {
      // Truthful about what the user saw, which is what §7's rule turns on.
      // A model that streamed nothing and then failed in completion handling
      // still emitted no visible token -- the layer, not the outcome, is what
      // keeps it from being substituted.
      outcome: visibleTokenEmitted ? "failed_post_token" : "failed_pre_token",
      observedOutcome: visibleTokenEmitted ? "failed_post_token" : "failed_pre_token",
      failureLayer: "stream",
      providerRefusal: null,
      errorClass: "completion_handling_failed",
      reason:
        "The provider's stream finished; the failure came from Tomverse's completion handling.",
    };
  }

  const outcome = visibleTokenEmitted ? "failed_post_token" : "failed_pre_token";

  if (isPolicyRefusal(error)) {
    return {
      outcome,
      observedOutcome: outcome,
      failureLayer: "provider",
      providerRefusal: "policy",
      errorClass: "provider_policy_refusal",
      reason: "The provider refused the request on content-policy grounds.",
    };
  }

  const category = classifyProviderFailure({
    diagnosticCode: providerDiagnosticCode("AI_STREAM_FAILED", error),
    httpStatus: safeErrorMetadata(error).statusCode ?? null,
  }).category;

  if (category === "PAYMENT_REQUIRED") {
    return {
      outcome,
      observedOutcome: outcome,
      failureLayer: "provider",
      providerRefusal: "insufficient_credits",
      errorClass: "provider_payment_required",
      reason: "The provider account cannot fund the request.",
    };
  }

  // Everything else is a provider failure, and until now every one of them
  // arrived here indistinguishable from the rest. The layer and the outcome
  // are unchanged -- this keeps the category the classifier already produced,
  // so that telling a rate limit apart from an outage is a question the
  // records can answer later.
  return {
    outcome,
    observedOutcome: outcome,
    failureLayer: "provider",
    providerRefusal: null,
    errorClass: errorClassForCategory(category),
    reason: "The provider's stream failed.",
  };
};
