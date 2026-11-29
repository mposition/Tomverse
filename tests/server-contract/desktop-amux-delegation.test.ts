import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { DESKTOP_AMUX_DELEGATION_CARD, DESKTOP_APP_ORIGIN, desktopWriteApiRoute } from "../../lib/nativeBearerGate";

test("the Desktop AMUX adapter admits only the exact card of a recent owner session", async () => {
  process.env.TOMVERSE_DESKTOP_AUTH_ENABLED = "true";
  delete process.env.TOMVERSE_DESKTOP_AMUX_DELEGATION_ENABLED;
  process.env.E2E_DISABLE_DATABASE = "true";
  let owner = true;
  let status = "active";
  let createdAt = new Date();
  let sourceVersion = "a".repeat(40);
  const reads: string[] = [];
  const moduleUrl = (name: string) => new URL(`../../lib/${name}.ts`, import.meta.url).href;
  mock.module(moduleUrl("adminAuth"), { namedExports: { isAdminOwnerAccount: () => owner, adminSessionMaxAgeMs: () => 8 * 60 * 60 * 1000 } });
  mock.module(moduleUrl("desktopAuthServer"), { namedExports: { requireDesktopBearer: async (request: Request) =>
    request.headers.has("authorization") ? { ok: true, identity: { userId: "u", deviceId: "d", familyId: "f" } }
      : { ok: false, response: new Response(null, { status: 401 }) } } });
  mock.module(moduleUrl("desktopSettingsSessionCore"), { namedExports: { readLiveDesktopFamilyCreatedAt: async () => createdAt } });
  mock.module(moduleUrl("prisma"), { namedExports: { prisma: {
    user: { findUnique: async () => ({ id: "u", email: "owner@example.test", accountStatus: status }) },
  } } });
  const security = await import("../../lib/apiSecurity");
  mock.module(moduleUrl("apiSecurity"), { namedExports: { ...security, consumeApiRateLimit: async () => {} } });
  mock.module(moduleUrl("amux/cardRead"), { namedExports: { readAmuxCardBySourceKey: async (sourceKey: string) => {
    reads.push(sourceKey);
    return { kind: "found", card: { sourceKey, status: "todo", priority: "high", archived: false,
      importSource: { sourceVersion, sourceDigest: "withheld" }, remainingGoal: { availability: "not_stored" },
      dependencies: [{ sourceKey: "AMUX-OTHER", id: "private-id" }] } };
  } } });
  const { POST } = await import("../../app/api/products/code/delegation/amux-card/route");
  const call = (extra: Record<string, string> = {}, body: unknown = { card: "AMUX-PUBLIC-003" }) => POST(new Request(
    "https://example.test" + DESKTOP_AMUX_DELEGATION_CARD, {
      method: "POST", headers: { origin: DESKTOP_APP_ORIGIN, authorization: "Bearer fixture", "content-type": "application/json", ...extra },
      body: JSON.stringify(body),
    },
  ));
  assert.equal(desktopWriteApiRoute(DESKTOP_AMUX_DELEGATION_CARD, "POST"), false);
  assert.equal((await call()).status, 404);
  process.env.TOMVERSE_DESKTOP_AMUX_DELEGATION_ENABLED = "true";
  assert.equal(desktopWriteApiRoute(DESKTOP_AMUX_DELEGATION_CARD, "POST"), true);
  assert.equal(desktopWriteApiRoute(DESKTOP_AMUX_DELEGATION_CARD, "GET"), false);
  assert.equal((await call({ cookie: "session=fixture" })).status, 404);
  owner = false;
  assert.equal((await call()).status, 404);
  owner = true;
  status = "suspended";
  assert.equal((await call()).status, 404);
  status = "active";
  createdAt = new Date(0);
  assert.equal((await call()).status, 404);
  createdAt = new Date();
  assert.equal((await call({}, { card: "AMUX-PUBLIC-003", action: "write" })).status, 400);
  assert.deepEqual(reads, []);
  const response = await call();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), { sourceKey: "AMUX-PUBLIC-003", status: "todo", priority: "high",
    archived: false, sourceVersion: "a".repeat(40), dependencies: ["AMUX-OTHER"] });
  assert.deepEqual(reads, ["AMUX-PUBLIC-003"]);
  sourceVersion = "unknown";
  assert.equal((await call()).status, 404);
});
