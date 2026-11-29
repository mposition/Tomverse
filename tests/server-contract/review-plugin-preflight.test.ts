import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// A Desktop Review with a chosen plugin: each model's chat request reserves the
// plugin's tool definitions and result allowance on every pass of its tool
// loop, and re-checks credits and cost against that budget. The comparison
// preflight has to price the same budget, or it admits a comparison whose
// later models are refused one by one -- a comparison that runs in part.

process.env.E2E_DISABLE_DATABASE = "true";
process.env.DATABASE_URL = "postgresql://e2e:e2e@127.0.0.1:1/e2e";
process.env.NEXTAUTH_SECRET = "review-plugin-preflight-test-secret";
const root = resolve(import.meta.dirname, "../..");
const mod = (path: string) => pathToFileURL(resolve(root, path)).href;
const require = createRequire(import.meta.url);
const real = (path: string) => require(resolve(root, path));
const modelIds = ["gpt-5-6-luna", "gpt-5-4-mini"];
const registry = real("lib/modelRegistry.ts");
const { AVAILABLE_MODELS } = real("lib/models.ts");
mock.module(mod("lib/modelRegistry.ts"), { namedExports: { ...registry,
  getRuntimeModels: async () => AVAILABLE_MODELS.map((model: object) => ({ ...model, enabled: true, catalogDeleted: false })),
} });
let admissions: Array<Array<{ inputTokens: number; usageCredits: number }>> = [];
let builds: string[] = [];
let refuseModel: string | null = null;
const definitionTokens = 900;
mock.module("next-auth/next", { namedExports: { getServerSession: async () => ({ user: { id: "owner" } }) } });
// The Desktop app signs in with its bearer token; the account it names is what matters here.
mock.module(mod("lib/chatRouteSession.ts"), { namedExports: {
  resolveChatRouteSession: async () => ({ session: { user: { id: "owner" } } }),
} });
mock.module(mod("lib/prisma.ts"), { namedExports: { prisma: {
  conversation: {
    findFirst: async () => ({ kind: "chat", productKey: "review", password: null }),
    findUnique: async () => ({ userId: "owner", password: null, kind: "chat", productKey: "review",
      selectedModels: JSON.stringify(modelIds), messages: [], continuationBridge: null }),
  },
  conversationContinuationBridge: { findFirst: async () => null },
} } });
const settings = real("lib/appSettings.ts");
mock.module(mod("lib/appSettings.ts"), { namedExports: { ...settings,
  isExternalContinuationEnabled: async () => false, isExternalContinuationEnabledCached: async () => false,
  isImageGenerationEnabledCached: async () => false } });
const security = real("lib/apiSecurity.ts");
mock.module(mod("lib/apiSecurity.ts"), { namedExports: { ...security, consumeApiRateLimit: async () => {} } });
const billing = real("lib/billingEntitlements.ts");
const { getDefaultBillingPlan } = real("lib/billingPlanDefaults.ts");
mock.module(mod("lib/billingEntitlements.ts"), { namedExports: { ...billing, getUserBillingPlan: async () => getDefaultBillingPlan("max") } });
mock.module(mod("lib/chatTurnContext.ts"), { namedExports: {
  buildChatTurnContext: async () => ({ systemPrompt: null, profileTokens: 0, memory: { decision: { allowed: false } } }),
} });
// The builder reads the connection and its granted tools from the database; here it reports what the chat route would reserve.
mock.module(mod("lib/mcpConnectorChatTool.ts"), { namedExports: {
  MCP_CHAT_MAX_STEPS: 4,
  buildMcpChatTools: async ({ connectionId, model }: { connectionId: string; model: { id: string } }) => {
    builds.push(`${connectionId}:${model.id}`);
    if (model.id === refuseModel) throw new Error("model_tools_unavailable");
    return { tools: {}, definitionTokens, resultInputAllowance: 24_000 };
  },
} });
const chatSecurity = real("lib/chatSecurity.ts");
mock.module(mod("lib/chatSecurity.ts"), { namedExports: { ...chatSecurity,
  preflightChatComparisonAccess: async (_access: unknown, budgets: Array<{ inputTokens: number; usageCredits: number }>) => {
    admissions.push(budgets);
    return { modelCount: 2, requiredCredits: 2, admission: { admissionId: "test", token: "test", expiresAt: new Date().toISOString() } };
  },
} });
const switches = (on: boolean) => {
  for (const name of ["TOMVERSE_DESKTOP_AUTH_ENABLED", "TOMVERSE_DESKTOP_ACCOUNT_SETTINGS_ENABLED", "TOMVERSE_DESKTOP_PLUGINS_ENABLED", "TOMVERSE_DESKTOP_REVIEW_ENABLED",
    "MCP_CONNECTOR_PREVIEW_ENABLED"]) process.env[name] = "true";
  process.env.TOMVERSE_DESKTOP_REVIEW_PLUGIN_ENABLED = on ? "true" : "false";
};
const request = (extra: Record<string, unknown> = {}, origin = "tomverse://desktop") =>
  new Request("http://localhost/api/chat/preflight", { method: "POST", headers: { "Content-Type": "application/json", origin },
    body: JSON.stringify({ comparisonId: "1754000000000", conversationId: "review", modelIds, prompt: "Compare the open issues.",
      attachments: [], ...extra }) });
const reset = () => { admissions = []; builds = []; refuseModel = null; };

test("a Review's plugin tools are priced into every model's share of the comparison", async () => {
  const { POST } = await import(mod("app/api/chat/preflight/route.ts"));
  switches(true); reset();
  const baseline = await POST(request());
  assert.equal(baseline.status, 200, await baseline.clone().text());
  const withPlugin = await POST(request({ mcpConnectionId: "connection_1" }));
  assert.equal(withPlugin.status, 200, await withPlugin.text());
  assert.deepEqual(builds, modelIds.map((id) => `connection_1:${id}`));
  assert.equal(admissions.length, 2);
  const cost = chatSecurity.getChatBudgetReservedCostMicroUsd as (budget: object) => number;
  admissions[1].forEach((budget, index) => {
    const plain = admissions[0][index];
    // The definitions and the whole result allowance on each of the loop's four passes, as the chat route reserves them.
    assert.ok(budget.inputTokens - plain.inputTokens >= 4 * (definitionTokens + 24_000), `${modelIds[index]} input`);
    // The provider cost the guardrails check grows with it, and the credits never shrink.
    assert.ok(cost(budget) > cost(plain), `${modelIds[index]} cost`);
    assert.ok(budget.usageCredits >= plain.usageCredits, `${modelIds[index]} credits`);
  });
});

test("a model that cannot use the plugin refuses the whole comparison before anything is reserved", async () => {
  const { POST } = await import(mod("app/api/chat/preflight/route.ts"));
  switches(true); reset(); refuseModel = modelIds[1];
  const response = await POST(request({ mcpConnectionId: "connection_1" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "MCP_CONNECTION_OR_MODEL_UNAVAILABLE");
  assert.equal(admissions.length, 0);
});

test("a plugin in a comparison needs the Desktop Review switch and the Desktop app", async () => {
  const { POST } = await import(mod("app/api/chat/preflight/route.ts"));
  switches(false); reset();
  const off = await POST(request({ mcpConnectionId: "connection_1" }));
  assert.equal(off.status, 403);
  assert.equal((await off.json()).code, "MCP_CONNECTOR_UNAVAILABLE");
  switches(true);
  const web = await POST(request({ mcpConnectionId: "connection_1" }, "http://localhost"));
  assert.equal(web.status, 403);
  assert.equal(admissions.length, 0);
  assert.equal(builds.length, 0);
});
