import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { DESKTOP_APP_ORIGIN } from "../../lib/nativeBearerGate";
import type { CodeTaskShare } from "@prisma/client";

process.env.TOMVERSE_DESKTOP_AUTH_ENABLED = "true";
process.env.TOMVERSE_DESKTOP_CODE_TASK_SHARE_ENABLED = "true";
process.env.PUBLIC_APP_URL = "https://tomverse.app";
process.env.E2E_DISABLE_DATABASE = "true";

const rows = new Map<string, CodeTaskShare>();
const suspended = new Set<string>();
const keyFor = ({ userId, taskKey }: Pick<CodeTaskShare, "userId" | "taskKey">) => userId + ":" + taskKey;
const codeTaskShare = {
  findUnique: async ({ where }: { where: { userId_taskKey: Pick<CodeTaskShare, "userId" | "taskKey"> } }) =>
    rows.get(keyFor(where.userId_taskKey)) ?? null,
  findFirst: async ({ where }: { where: { token: string; expiresAt: { gt: Date }; user: { accountStatus: string } } }) => {
    assert.equal(where.user.accountStatus, "active");
    return [...rows.values()].find((row) => row.token === where.token && row.expiresAt > where.expiresAt.gt && !suspended.has(row.userId)) ?? null;
  },
  findMany: async ({ where }: { where: { userId: string; expiresAt: { gt: Date } } }) =>
    [...rows.values()].filter((row) => row.userId === where.userId && row.expiresAt > where.expiresAt.gt)
      .map(({ token, title, expiresAt }) => ({ token, title, expiresAt })),
  deleteMany: async ({ where }: { where: { userId: string; taskKey?: string; token?: string; expiresAt?: { lte: Date } } }) => {
    const match = [...rows.entries()].find(([, row]) => row.userId === where.userId &&
      (where.token ? row.token === where.token : row.taskKey === where.taskKey) &&
      (!where.expiresAt || row.expiresAt <= where.expiresAt.lte));
    return { count: match && rows.delete(match[0]) ? 1 : 0 };
  },
  createMany: async ({ data }: { data: Omit<CodeTaskShare, "createdAt"> }) => {
    const key = keyFor(data);
    if (!rows.has(key)) rows.set(key, { ...data, createdAt: new Date() });
  },
};
const date = "2026-11-29T00:00:00.000Z";
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const snapshot = { version: 1, title: "First snapshot", conversationCreatedAt: date, sharedAt: date,
  messages: [{ id: "1", role: "user", content: "Saved question", modelId: null, createdAt: date, images: [image] }],
  diffs: ["--- a/src/file.ts\n+++ b/src/file.ts\n+export const x = 1;"] };
const taskKey = "f".repeat(64);
let sharingEnabled = true;

mock.module(new URL("../../lib/prisma.ts", import.meta.url).href, {
  namedExports: { prisma: { codeTaskShare, $transaction: async (fn: (tx: { codeTaskShare: typeof codeTaskShare }) => unknown) => fn({ codeTaskShare }) } },
});
mock.module(new URL("../../lib/chatRouteSession.ts", import.meta.url).href, {
  namedExports: { resolveChatRouteSession: async (request: Request) => {
    const id = request.headers.get("authorization")?.slice("Bearer ".length);
    return { session: id ? { user: { id } } : null };
  } },
});
mock.module(new URL("../../lib/appSettings.ts", import.meta.url).href, {
  namedExports: { getOperationalFeatureFlags: async () => ({ publicSharingEnabled: sharingEnabled }) },
});
mock.module(new URL("../../lib/billingEntitlements.ts", import.meta.url).href, {
  namedExports: { getUserBillingPlan: async () => ({ allowSharing: true }), featureNotIncludedResponse: () => new Response(null, { status: 403 }) },
});
mock.module(new URL("../../lib/securityAudit.ts", import.meta.url).href, { namedExports: { logSecurityAuditEvent: () => {} } });

test("a Code share is immutable, public only by its token, and revocable by its owning account", async () => {
  const realSecurity = await import("../../lib/apiSecurity");
  mock.module(new URL("../../lib/apiSecurity.ts", import.meta.url).href, {
    namedExports: { ...realSecurity, consumeApiRateLimit: async () => {} },
  });
  const owner = await import("../../app/api/products/code/task-share/route");
  const publicShare = await import("../../app/api/public/shares/[shareToken]/route");
  const post = (action: string, userId?: string, body?: unknown, origin = DESKTOP_APP_ORIGIN) => owner.POST(new Request(
    "https://tomverse.app/api/products/code/task-share", { method: "POST",
      headers: { origin, "content-type": "application/json", ...(userId && { authorization: "Bearer " + userId }) },
      body: JSON.stringify(action === "list" ? { action } : action === "revokeLink" ? { action, token: body } : { action, taskKey, snapshot: body }) },
  ));
  const read = (url: string) => {
    const link = new URL(url);
    return publicShare.GET(new Request(url), { params: Promise.resolve({ shareToken: link.pathname.split("/").at(-1)! }) });
  };
  assert.equal((await post("publish", undefined, snapshot)).status, 401);
  assert.equal((await post("publish", "owner", snapshot, "https://tomverse.app")).status, 404);
  const unsafeMedia = { ...snapshot, messages: [{ ...snapshot.messages[0], images: ["data:image/svg+xml;base64,PHN2Zy8+"] }] };
  assert.equal((await post("publish", "owner", unsafeMedia)).status, 400);
  const first = await post("publish", "owner", snapshot);
  assert.equal(first.status, 200);
  const { url } = await first.json();
  assert.match(url, /^https:\/\/tomverse\.app\/share\/[\w-]+\?product=code$/);
  const repeated = await (await post("publish", "owner", { ...snapshot, title: "Later turn" })).json();
  assert.equal(repeated.url, url);
  assert.equal((await (await post("status", "other")).json()).url, null);
  await post("revoke", "other");
  const visible = await read(url);
  assert.equal(visible.headers.get("Cache-Control"), "private, no-store, max-age=0");
  const firstSnapshot = (await visible.json()).snapshot;
  assert.equal(firstSnapshot.title, snapshot.title);
  assert.deepEqual(firstSnapshot.messages[0].images, [image]);
  assert.deepEqual(firstSnapshot.diffs, snapshot.diffs);
  const row = rows.get(keyFor({ userId: "owner", taskKey }))!;
  suspended.add("owner");
  assert.equal((await read(url)).status, 404);
  suspended.clear();
  process.env.TOMVERSE_DESKTOP_CODE_TASK_SHARE_ENABLED = "false";
  assert.equal((await read(url)).status, 404);
  assert.equal((await post("publish", "owner", snapshot)).status, 503);
  assert.deepEqual((await (await post("list", "other")).json()).shares, []);
  assert.equal((await (await post("list", "owner")).json()).shares[0].token, row.token);
  await post("revokeLink", "other", row.token);
  assert.equal(rows.size, 1);
  process.env.TOMVERSE_DESKTOP_CODE_TASK_SHARE_ENABLED = "true";
  row.expiresAt = new Date(0);
  assert.equal((await read(url)).status, 404);
  sharingEnabled = false;
  assert.equal((await post("publish", "owner", snapshot)).status, 503);
  await post("revokeLink", "owner", row.token);
  assert.equal(rows.size, 0);
});
