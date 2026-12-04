import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { DESKTOP_APP_ORIGIN } from "../../lib/nativeBearerGate";

test("Code title requests use the account title quota and require the Desktop release switch", async () => {
  process.env.TOMVERSE_DESKTOP_AUTH_ENABLED = "true";
  delete process.env.TOMVERSE_DESKTOP_CODE_TASK_TITLE_ENABLED;
  process.env.E2E_DISABLE_DATABASE = "true";
  const messages: string[] = [];
  const quota: string[] = [];
  const realSecurity = await import("../../lib/apiSecurity");
  mock.module(new URL("../../lib/apiSecurity.ts", import.meta.url).href, {
    namedExports: { ...realSecurity, consumeApiRateLimit: async (_req: Request, user: string, bucket: string) => { quota.push(user, bucket); } },
  });
  mock.module(new URL("../../lib/chatRouteSession.ts", import.meta.url).href, {
    namedExports: { resolveChatRouteSession: async (request: Request) => ({
      session: request.headers.has("authorization") ? { user: { id: "owner" } } : null,
    }) },
  });
  mock.module(new URL("../../lib/conversationTitle.ts", import.meta.url).href, {
    namedExports: { generateConversationTitle: async (message: string) => {
      messages.push(message);
      return { ok: true, title: "Generated Code title" };
    }, recordTitleGenerationUsage: async () => {} },
  });
  const { POST } = await import("../../app/api/products/code/task-title/route");
  const call = (authorized: boolean, message = "Inspect the project") => POST(new Request(
    "https://tomverse.app/api/products/code/task-title", { method: "POST",
      headers: { origin: DESKTOP_APP_ORIGIN, "content-type": "application/json", ...(authorized && { authorization: "Bearer fixture" }) },
      body: JSON.stringify({ message }) },
  ));
  assert.equal((await call(true)).status, 404);
  process.env.TOMVERSE_DESKTOP_CODE_TASK_TITLE_ENABLED = "true";
  assert.equal((await call(false)).status, 401);
  assert.equal((await call(true, "x".repeat(2001))).status, 400);
  assert.deepEqual(await (await call(true)).json(), { title: "Generated Code title" });
  assert.deepEqual(messages, ["Inspect the project"]);
  assert.deepEqual(quota, ["owner", "conversation-title-generate", "owner", "conversation-title-generate"]);
});
