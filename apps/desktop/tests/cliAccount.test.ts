import assert from "node:assert/strict";
import test from "node:test";
import { unknownCliAccount } from "../src/code-execution";
import { claudeAccountFromStatus } from "../src/host/claude-account";

const now = Date.parse("2026-11-22T00:00:00.000Z");
const subscription = { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", subscriptionType: "pro" };
const signedOut = { loggedIn: false, authMethod: "none", apiProvider: "firstParty" };
const parse = (value: unknown, exitCode = 0) => claudeAccountFromStatus(JSON.stringify(value), exitCode, now);

test("CLI account status distinguishes subscription, API billing and unknown without forwarding credentials or identity", () => {
  assert.deepEqual(parse({ ...subscription, email: "fixture@example.invalid", token: "fixture-secret" }),
    { status: "signedIn", billingSource: "provider_subscription" });
  assert.deepEqual(parse({ ...subscription, subscriptionType: "free" }), { status: "signedIn", billingSource: "unknown" });
  assert.deepEqual(parse({ ...subscription, subscriptionType: null }), { status: "signedIn", billingSource: "unknown" });
  assert.deepEqual(parse({ ...subscription, apiProvider: "custom" }), { status: "signedIn", billingSource: "unknown" });
  assert.deepEqual(parse({ ...subscription, authMethod: "api_key" }), { status: "signedIn", billingSource: "provider_api" });
  assert.deepEqual(parse({ ...subscription, authMethod: "third_party", apiProvider: "bedrock" }), { status: "signedIn", billingSource: "provider_api" });
  assert.deepEqual(parse({ ...subscription, authMethod: "oauth_token" }), { status: "signedIn", billingSource: "unknown" });
});

test("CLI account checks drop stale, malformed and other-profile status", () => {
  assert.deepEqual(parse({ ...subscription, loginExpiresAt: "2026-11-01T00:00:00.000Z" }),
    { status: "signInExpired", billingSource: "unknown" });
  assert.deepEqual(parse(signedOut, 1), { status: "signInRequired", billingSource: "unknown" });
  assert.deepEqual(parse(subscription, 1), unknownCliAccount);
  assert.deepEqual(parse({ ...subscription, loginExpiresAt: "tomorrow" }), unknownCliAccount);
  assert.deepEqual(claudeAccountFromStatus("truncated JSON", 0), unknownCliAccount);
  const status = JSON.stringify({ ...subscription, configDirectory: "different-profile" });
  assert.deepEqual(claudeAccountFromStatus(status, 0, now, "current-test-profile"), unknownCliAccount);
});
