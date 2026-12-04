import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROVIDER_CALL_DIAGNOSTIC_ROOTS,
  classifyProbeError,
  classifyProviderFailure,
  isProviderScopedFailureCategory,
  providerDiagnosticCode,
  providerReportsInsufficientBalance,
  safeErrorMetadata,
  redactProviderText,
} from "../lib/providerErrorClassification.ts";
import { classifyStreamFailure } from "../lib/routingStreamFailure.ts";

// Z.ai answers an empty balance with HTTP 429 and inner code 1113. Production
// probes read it as a rate limit for four days (2026-11-28 to 12-02) while the
// account was empty, so a user's failed GLM turn was triaged as transient.
const zaiEmptyBalanceError = () =>
  Object.assign(new Error("Insufficient balance or no resource package. Please recharge."), {
    name: "AI_APICallError",
    statusCode: 429,
    isRetryable: true,
    responseBody:
      '{"error":{"code":"1113","message":"Insufficient balance or no resource package. Please recharge."}}',
  });

test("a Z.ai 429 with inner code 1113 is an empty balance, not a rate limit", () => {
  const error = zaiEmptyBalanceError();
  assert.equal(providerReportsInsufficientBalance(error), true);
  const code = providerDiagnosticCode("AI_STREAM_FAILED", error);
  assert.equal(code, "AI_STREAM_FAILED.AI_APICallError.HTTP_429.INSUFFICIENT_BALANCE.RETRYABLE");
  const classification = classifyProviderFailure({ diagnosticCode: code, httpStatus: 429 });
  assert.equal(classification.category, "PAYMENT_REQUIRED");
  assert.equal(classification.scope, "provider");
  assert.equal(classifyProbeError(code.replace("AI_STREAM_FAILED", "PROVIDER_PROBE_FAILED")), "PAYMENT_REQUIRED");
});

test("the stream failure path records an empty balance as a provider credit refusal", () => {
  const classification = classifyStreamFailure({
    error: zaiEmptyBalanceError(),
    phase: "read",
    visibleTokenEmitted: false,
    downstreamOpen: true,
  });
  assert.equal(classification.errorClass, "provider_payment_required");
  assert.equal(classification.providerRefusal, "insufficient_credits");
});

test("the balance code is read from parsed data and from OpenAI's insufficient_quota", () => {
  assert.equal(
    providerReportsInsufficientBalance({ statusCode: 429, data: { error: { code: 1113 } } }),
    true
  );
  assert.equal(
    providerReportsInsufficientBalance({
      statusCode: 429,
      responseBody: '{"error":{"code":"insufficient_quota","type":"insufficient_quota"}}',
    }),
    true
  );
});

test("a real Z.ai rate limit (1302) and unreadable bodies stay RATE_LIMIT", () => {
  for (const responseBody of [
    '{"error":{"code":"1302","message":"High concurrency"}}',
    "not json",
    `{"error":{"code":"1113","pad":"${"x".repeat(5000)}"}}`,
  ]) {
    const error = { name: "AI_APICallError", statusCode: 429, responseBody };
    assert.equal(providerReportsInsufficientBalance(error), false);
    const code = providerDiagnosticCode("AI_STREAM_FAILED", error);
    assert.equal(code, "AI_STREAM_FAILED.AI_APICallError.HTTP_429");
    assert.equal(classifyProviderFailure({ diagnosticCode: code }).category, "RATE_LIMIT");
  }
});

test("the balance marker carries no provider text into the diagnostic code", () => {
  const code = providerDiagnosticCode("AI_STREAM_FAILED", zaiEmptyBalanceError());
  assert.doesNotMatch(code, /recharge|resource package|1113/i);
});

// The diagnostic codes below are the exact strings observed on staging while
// diagnosing the probe's standing failures, so these cases pin the mapping
// against real provider output rather than invented shapes.

test("classifyProbeError reports a 404 as model drift rather than UNKNOWN", () => {
  assert.equal(
    classifyProbeError("PROVIDER_PROBE_FAILED.AI_APICallError.HTTP_404"),
    "MODEL_NOT_FOUND"
  );
});

test("classifyProbeError reports a 400 as a rejected request rather than UNKNOWN", () => {
  assert.equal(
    classifyProbeError("PROVIDER_PROBE_FAILED.AI_APICallError.HTTP_400"),
    "BAD_REQUEST"
  );
});

test("classifyProbeError keeps the existing precedence ahead of the new branches", () => {
  assert.equal(classifyProbeError("PROVIDER_PROBE_FAILED.TimeoutError", true), "TIMEOUT");
  assert.equal(
    classifyProbeError("PROVIDER_PROBE_FAILED.AI_APICallError.HTTP_429"),
    "RATE_LIMIT"
  );
  assert.equal(
    classifyProbeError("PROVIDER_PROBE_FAILED.AI_APICallError.HTTP_401"),
    "AUTH"
  );
  assert.equal(
    classifyProbeError("PROVIDER_PROBE_FAILED.AI_APICallError.HTTP_503.RETRYABLE"),
    "SERVER_ERROR"
  );
  assert.equal(
    classifyProbeError("PROVIDER_PROBE_FAILED.ECONNRESET"),
    "NETWORK"
  );
  assert.equal(classifyProbeError(null), "UNKNOWN");
});

test("classifyProbeError anchors the new branches on the HTTP_ prefix", () => {
  // A bare /404/ or /400/ would also match digits inside a provider error
  // name, which is why these two branches are prefix-anchored while the
  // older status patterns are not.
  assert.equal(classifyProbeError("PROVIDER_PROBE_FAILED.Err404Handler"), "UNKNOWN");
});

test("providerDiagnosticCode still produces the shape the classifier matches", () => {
  const error = Object.assign(new Error("nope"), {
    name: "AI_APICallError",
    statusCode: 404,
  });
  const code = providerDiagnosticCode("PROVIDER_PROBE_FAILED", error);
  assert.equal(code, "PROVIDER_PROBE_FAILED.AI_APICallError.HTTP_404");
  assert.equal(classifyProbeError(code), "MODEL_NOT_FOUND");
});

test("safeErrorMetadata excludes provider request and response payloads", () => {
  const error = Object.assign(new Error("message includes SECRET_PROMPT"), {
    name: "AI_APICallError",
    code: "PROVIDER_FAILURE",
    statusCode: 502,
    isRetryable: true,
    requestBodyValues: { prompt: "SECRET_PROMPT" },
    responseBody: "SECRET_RESPONSE",
  });

  const serialized = JSON.stringify(safeErrorMetadata(error));
  assert.deepEqual(safeErrorMetadata(error), {
    name: "AI_APICallError",
    code: "PROVIDER_FAILURE",
    statusCode: 502,
    isRetryable: true,
  });
  assert.doesNotMatch(serialized, /SECRET_PROMPT|SECRET_RESPONSE/);
});

 // STG-R002: failure *scope* -- what a recorded failure is evidence of. The
// cases below are the ones that produced the Perplexity self-lock: a provider
// answering "400 invalid_message" was counted identically to a 503, so five
// rejections of one deep-research request pinned the whole provider (and every
// model under it) to Incident, with no success possible to clear it.

test("an HTTP 400 request-contract rejection is model scope, not provider scope", () => {
  const classification = classifyProviderFailure({
    diagnosticCode: "DEEP_RESEARCH_SUBMIT_FAILED.AI_APICallError.HTTP_400",
    httpStatus: 400,
  });
  assert.equal(classification.category, "REQUEST_CONTRACT");
  assert.equal(classification.scope, "model");
  assert.equal(isProviderScopedFailureCategory(classification.category), false);
});

test("the HTTP status is read from the diagnostic code when none is passed separately", () => {
  const classification = classifyProviderFailure({
    diagnosticCode: "AI_REQUEST_FAILED.AI_APICallError.HTTP_400",
  });
  assert.equal(classification.category, "REQUEST_CONTRACT");
  assert.equal(classification.scope, "model");
  assert.equal(classification.httpStatus, 400);
});

test("authentication, payment and rate-limit statuses stay provider scope", () => {
  for (const [status, category] of [
    [401, "AUTHENTICATION"],
    [403, "AUTHENTICATION"],
    [402, "PAYMENT_REQUIRED"],
    [429, "RATE_LIMIT"],
  ]) {
    const classification = classifyProviderFailure({
      diagnosticCode: "AI_REQUEST_FAILED.AI_APICallError",
      httpStatus: status,
    });
    assert.equal(classification.category, category, `HTTP ${status}`);
    assert.equal(classification.scope, "provider", `HTTP ${status}`);
  }
});

test("provider 5xx, timeouts and connection failures stay provider scope", () => {
  assert.equal(
    classifyProviderFailure({
      diagnosticCode: "AI_STREAM_FAILED.AI_APICallError.HTTP_503.RETRYABLE",
      httpStatus: 503,
    }).scope,
    "provider"
  );
  assert.equal(
    classifyProviderFailure({
      diagnosticCode: "AI_REQUEST_FAILED.TimeoutError",
      timedOut: true,
    }).category,
    "NETWORK"
  );
  assert.equal(
    classifyProviderFailure({ diagnosticCode: "AI_REQUEST_FAILED.ECONNRESET" })
      .scope,
    "provider"
  );
});

test("a 404 is model scope: the provider is fine, the model id is not", () => {
  const classification = classifyProviderFailure({
    diagnosticCode: "AI_REQUEST_FAILED.AI_APICallError.HTTP_404",
    httpStatus: 404,
  });
  assert.equal(classification.category, "MODEL_NOT_FOUND");
  assert.equal(classification.scope, "model");
});

test("an empty model response stays a model-scoped outcome", () => {
  assert.equal(
    classifyProviderFailure({ diagnosticCode: "AI_EMPTY_RESPONSE.STOP" }).scope,
    "model"
  );
  assert.equal(
    classifyProviderFailure({ diagnosticCode: "DEEP_RESEARCH_JOB_FAILED" }).scope,
    "model"
  );
});

test("a locally rejected request is not provider evidence, whatever status it carries", () => {
  // ChatAccessError carries its own HTTP status (429 for our own quota, 402
  // for insufficient credit) and safeErrorMetadata surfaces it, so a
  // status-first classifier would file Tomverse's own rate limiting as the
  // provider's. The diagnostic root, not the status, decides whether a call
  // ever left this process.
  for (const code of [
    "CHAT_QUOTA_EXCEEDED",
    "CREDIT_BALANCE_INSUFFICIENT",
    "ATTACHMENT_TOO_LARGE",
    "DEEP_RESEARCH_INVALID_MESSAGES",
  ]) {
    const classification = classifyProviderFailure({
      diagnosticCode: code,
      httpStatus: 429,
    });
    assert.equal(classification.category, "LOCAL_REJECTION", code);
    assert.equal(classification.scope, "none", code);
  }
});

test("an unclassifiable provider-call failure still counts against the provider", () => {
  const classification = classifyProviderFailure({
    diagnosticCode: "AI_REQUEST_FAILED.SomethingNew",
  });
  assert.equal(classification.category, "UNKNOWN");
  assert.equal(classification.scope, "provider");
});

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

/** Every .ts/.tsx file under app/ and lib/, walked rather than listed. */
const sourceFiles = (relativeDir) => {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) found.push(full);
    }
  };
  walk(path.join(repoRoot, relativeDir));
  return found;
};

test("every diagnostic code recorded as a provider failure is a known root", () => {
  // Guards the allowlist against drift: a provider-call code that is not
  // registered here silently stops counting towards provider health, which is
  // a monitoring regression rather than a visible failure.
  //
  // The files are *discovered*, not listed. The list this replaced named six
  // route handlers, and COMPARISON_REVIEW_FAILED sat unnoticed in a service
  // outside it for as long as AI Review has existed -- so every AI Review
  // failure, including a real outage, classified as a local rejection. A drift
  // test that a new file can be added beside is not a drift test.
  const literals = new Set();
  for (const file of [...sourceFiles("app"), ...sourceFiles("lib")]) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(
      /(?:recordProviderFailure\(\s*[^,]+,\s*|providerDiagnosticCode\(\s*)"([A-Z][A-Z0-9_]*)"/g
    )) {
      literals.add(match[1]);
    }
  }
  assert.ok(literals.size > 0, "no diagnostic literals were found to check");
  for (const literal of literals) {
    assert.ok(
      PROVIDER_CALL_DIAGNOSTIC_ROOTS.includes(literal),
      `${literal} is recorded as a provider failure but is not in PROVIDER_CALL_DIAGNOSTIC_ROOTS`
    );
  }
});

test("the scan reaches services, not only route handlers", () => {
  // The specific hole this closes. If the walk ever stops covering lib/, this
  // fails before the allowlist silently goes stale again.
  const found = sourceFiles("lib").some((file) =>
    readFileSync(file, "utf8").includes('recordProviderFailure(candidate.provider, "COMPARISON_REVIEW_FAILED"')
  );
  assert.ok(found, "lib/ is no longer being scanned for provider-failure codes");
});

test("redactProviderText strips credentials a provider echoed back", () => {
  const redacted = redactProviderText(
    "failed with Authorization: Bearer sk-abcdef1234567890",
    200
  );
  assert.ok(!redacted.includes("sk-abcdef1234567890"));
  assert.ok(!redacted.includes("Bearer sk-"));
  assert.match(redacted, /\[REDACTED\]/);
  assert.equal(redactProviderText("   ", 200), null);
  assert.equal(redactProviderText(undefined, 200), null);
});
