import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mock, test } from "node:test";

/**
 * `PATCH /api/admin/app-settings` with `guestBrandTrioModelIds` -- the default
 * lineup a guest's and a new account's first comparison open on.
 *
 * The storage layer is replaced; the route's own decisions are what is under
 * test. A refused lineup answers 400 with the reason before anything is
 * audited or written, the way a refused lead already does. An accepted one is
 * audited under its own action, before and after, and stored together with the
 * lead it was sent with. And a lineup never rides along with the feature
 * flags: those are a different save with a different audit row.
 */

const ROOT = resolve(import.meta.dirname, "..", "..");
const mod = (relative: string) => pathToFileURL(resolve(ROOT, relative)).href;

type World = {
  session: unknown;
  isAdmin: boolean;
  canWrite: boolean;
  lineupRejection: string | null;
  settingRows: Map<string, string>;
  settingWrites: string[];
  rejectionCalls: Array<{ modelIds: readonly string[]; leadModelId?: string }>;
  audits: Array<{ action: string; metadata?: unknown; tx?: unknown }>;
  failCompletion: boolean;
  concurrentLead: string | null;
  reviewWrites: string[][];
  voiceModel: string;
  voiceOptions: string[] | null;
};

let world: World;
let installed = false;

const SETTINGS = {
  guestDefaultModelId: "gpt-6-luna",
  guestBrandTrioModelIds: ["gpt-6-luna", "claude-haiku-5-5", "gemini-flash-lite-latest"],
  aiChatEnabled: true,
  attachmentsEnabled: true,
  publicSharingEnabled: true,
};

async function loadRoute(): Promise<Pick<typeof import("@/app/api/admin/app-settings/route"), "GET" | "PATCH">> {
  if (!installed) {
    installed = true;
    mock.module(mod("node_modules/next-auth/next/index.js"), {
      namedExports: { getServerSession: async () => world.session },
    });
    mock.module(mod("lib/adminAuth.ts"), {
      namedExports: {
        isAdminSession: () => world.isAdmin,
        hasAdminPermission: () => world.canWrite,
      },
    });
    mock.module(mod("lib/adminAudit.ts"), {
      namedExports: {
        takeAuditChainLock: async () => {},
        writeAdminAuditLog: async (entry: World["audits"][number]) => {
          if (entry.tx && world.failCompletion) throw new Error("Synthetic completion failure");
          world.audits.push(entry);
          return `audit-${world.audits.length}`;
        },
      },
    });
    mock.module(mod("lib/prisma.ts"), {
      namedExports: {
        prisma: {
          appSetting: {
            findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
              [...world.settingRows].filter(([key]) => where.key.in.includes(key)).map(([key, value]) => ({ key, value })),
            findUnique: async ({ where: { key } }: { where: { key: string } }) => {
              const value = world.settingRows.get(key);
              return value === undefined ? null : { value };
            },
          },
          $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
            if (world.concurrentLead) world.settingRows.set("guestDefaultModelId", world.concurrentLead);
            const rows = new Map(world.settingRows);
            const writes: string[] = [];
            const result = await run({
              appSetting: {
                findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
                  [...rows].filter(([key]) => where.key.in.includes(key)).map(([key, value]) => ({ key, value })),
                upsert: async ({ create }: { create: { key: string; value: string } }) => {
                  rows.set(create.key, create.value);
                  writes.push(create.key);
                },
              },
              modelRegistryEntry: {
                findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
                  where.id.in.filter((id) => SETTINGS.guestBrandTrioModelIds.includes(id)).map((id) => ({ id })),
              },
            });
            world.settingRows = rows;
            world.settingWrites.push(...writes);
            return result;
          },
        },
      },
    });
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const realReauthentication = require(resolve(ROOT, "lib/adminReauthentication.ts")) as Record<string, unknown>;
    mock.module(mod("lib/adminReauthentication.ts"), {
      namedExports: { ...realReauthentication, assertRecentAdminAuthentication: async () => {} },
    });
    const realApiSecurity = require(resolve(ROOT, "lib/apiSecurity.ts")) as Record<string, unknown>;
    mock.module(mod("lib/apiSecurity.ts"), {
      namedExports: { ...realApiSecurity, consumeApiRateLimit: async () => {} },
    });
    mock.module(mod("lib/guestLeadFacts.ts"), {
      namedExports: {
        readGuestLeadFacts: async () => ({ stored: null, effective: SETTINGS.guestDefaultModelId, trio: SETTINGS.guestBrandTrioModelIds }),
      },
    });
    const off = async () => false;
    mock.module(mod("lib/providerModelDocEvidence.ts"), { namedExports: {
      getOpenAiLiveModelsAtRate: async (rate: number) => { assert.equal(rate, 50_000); return world.voiceOptions; },
    } });
    mock.module(mod("lib/voiceConversationModelSetting.ts"), { namedExports: {
      getVoiceConversationModel: async () => world.voiceModel,
      saveVoiceConversationModel: async (id: string) => { world.voiceModel = id; },
    } });
    mock.module(mod("lib/reviewProviderDefaults.ts"), {
      namedExports: {
        getAdminReviewProviderDefaults: async () => ({ reviewEasyDefaultProviders: ["openai"], reviewEasyProviderOptions: ["openai", "google", "anthropic"] }),
        updatePlatformReviewProviderDefaults: async (providers: string[]) => { world.reviewWrites.push(providers); },
      },
    });
    mock.module(mod("lib/appSettings.ts"), {
      namedExports: {
        getMemoryExtractionRevokedPairs: async () => ({ kind: "none" }),
        getPublicAppSettings: async () => SETTINGS,
        isAssistantKnowledgeEnabled: off,
        isAssistantProfilesEnabled: off,
        isExternalContinuationEnabled: off,
        isExternalImportEnabled: off,
        isImageGenerationEnabled: off,
        isMemoryExtractionEnabled: off,
        isMemoryInjectionEnabled: off,
        isChatStarterEnabled: off,
        guestDefaultLineupRejection: async (request: { modelIds: readonly string[]; leadModelId?: string }) => {
          world.rejectionCalls.push(request);
          return world.lineupRejection;
        },
        guestDefaultModelRejection: async () => null,
      },
    });
  }
  return import(mod("app/api/admin/app-settings/route.ts"));
}

const patch = (body: unknown) =>
  new Request("https://tomverse.app/api/admin/app-settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const reset = (overrides: Partial<World> = {}) => {
  world = {
    session: { user: { id: "admin_1", email: "ops@tomverse.app" } },
    isAdmin: true,
    canWrite: true,
    lineupRejection: null,
    settingRows: new Map([
      ["guestDefaultModelId", SETTINGS.guestDefaultModelId],
      ["guestBrandTrioModelIds", JSON.stringify(SETTINGS.guestBrandTrioModelIds)],
    ]),
    settingWrites: [],
    rejectionCalls: [],
    audits: [],
    failCompletion: false,
    concurrentLead: null,
    reviewWrites: [],
    voiceModel: "gpt-live-1.1",
    voiceOptions: ["gpt-live-1.2", "gpt-live-1.1"],
    ...overrides,
  };
};

const LINEUP = ["gpt-6-luna", "claude-sonnet-5", "gemini-flash-lite-latest"];

test("an operator can discover and select a newly published Live model without a registry edit", async () => {
  reset();
  const { GET, PATCH } = await loadRoute();
  const read = () => GET(new Request("https://tomverse.app/api/admin/app-settings?section=voice-model"));
  assert.deepEqual(await (await read()).json(), { modelId: "gpt-live-1.1", options: world.voiceOptions, canWrite: true });
  assert.equal((await PATCH(patch({ voiceConversationModel: "gpt-live-1.2" }))).status, 200);
  assert.equal((await (await read()).json()).modelId, "gpt-live-1.2");
  assert.equal((await PATCH(patch({ voiceConversationModel: "gpt-live-1.1" }))).status, 200);
  assert.equal(world.voiceModel, "gpt-live-1.1");
});

test("voice changes require write access, an independently verified rate and a standalone save", async () => {
  const { PATCH } = await loadRoute();
  for (const { state, body, status } of [
    { state: { canWrite: false }, body: { voiceConversationModel: "gpt-live-1.2" }, status: 403 },
    { state: { voiceOptions: null }, body: { voiceConversationModel: "gpt-live-1.2" }, status: 503 },
    { state: { voiceOptions: [] }, body: { voiceConversationModel: "gpt-live-1.2" }, status: 400 },
    { state: {}, body: { voiceConversationModel: "gpt-live-1.2", guestDefaultModelId: "other" }, status: 400 },
  ]) {
    reset(state);
    assert.equal((await PATCH(patch(body))).status, status);
    assert.equal(world.voiceModel, "gpt-live-1.1");
  }
});

test("an accepted Review default save uses its own write path", async () => {
  reset();
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ reviewEasyDefaultProviders: ["google", "openai"] }));
  assert.equal(response.status, 200);
  assert.deepEqual(world.reviewWrites, [["google", "openai"]]);
  assert.deepEqual(world.settingWrites, []);
});

test("Review defaults refuse unknown, duplicated and mixed settings writes", async () => {
  reset();
  const { PATCH } = await loadRoute();
  for (const body of [
    { reviewEasyDefaultProviders: ["unknown"] },
    { reviewEasyDefaultProviders: ["openai", "openai"] },
    { reviewEasyDefaultProviders: ["google"], guestDefaultModelId: "gpt-6-luna" },
  ]) assert.equal((await PATCH(patch(body))).status, 400);
  assert.deepEqual(world.reviewWrites, []);
});

test("Review defaults keep the existing administrator write permission", async () => {
  reset({ canWrite: false });
  const { PATCH } = await loadRoute();
  assert.equal((await PATCH(patch({ reviewEasyDefaultProviders: ["google"] }))).status, 403);
  assert.deepEqual(world.reviewWrites, []);
});

test("an accepted lineup is audited under its own action and stored with its lead", async () => {
  reset();
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestBrandTrioModelIds: LINEUP, guestDefaultModelId: LINEUP[0] }));
  assert.equal(response.status, 200);
  assert.ok(world.rejectionCalls.length > 0);
  assert.deepEqual(world.rejectionCalls[0], { modelIds: LINEUP, leadModelId: LINEUP[0] });
  assert.deepEqual(world.settingWrites, ["guestDefaultModelId", "guestBrandTrioModelIds"]);
  assert.equal(world.settingRows.get("guestBrandTrioModelIds"), JSON.stringify(LINEUP));
  assert.deepEqual(world.audits.map(({ action }) => action), [
    "app_settings.guest_default_lineup.update_started",
    "app_settings.guest_default_lineup.update_completed",
  ]);
  assert.deepEqual(world.audits[1].metadata, {
    startedAuditId: "audit-1",
    fields: ["guestDefaultModelId", "guestBrandTrioModelIds"],
    changes: { guestBrandTrioModelIds: { before: SETTINGS.guestBrandTrioModelIds, after: LINEUP } },
  });
});

test("a refused lineup answers 400 with the reason, before any audit or write", async () => {
  reset({ lineupRejection: '"claude-sonnet-5" is priced as Advanced, not Standard, so a guest could not pay for it.' });
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestBrandTrioModelIds: LINEUP }));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /not Standard/);
  assert.deepEqual(world.settingWrites, []);
  assert.deepEqual(world.audits, []);
});

test("a lineup is never saved together with the feature flags", async () => {
  reset();
  const { PATCH } = await loadRoute();
  const response = await PATCH(
    patch({
      guestBrandTrioModelIds: LINEUP,
      aiChatEnabled: true,
      attachmentsEnabled: true,
      publicSharingEnabled: true,
      imageGenerationEnabled: false,
      externalConversationImportEnabled: false,
      externalConversationContinuationEnabled: false,
      chatStarterEnabled: false,
      assistantProfilesEnabled: false,
      assistantKnowledgeEnabled: false,
    })
  );
  assert.equal(response.status, 400);
  assert.deepEqual(world.settingWrites, []);
  assert.deepEqual(world.audits, []);
});

test("a lineup that is not exactly three ids is refused by the schema", async () => {
  reset();
  const { PATCH } = await loadRoute();
  for (const lineup of [LINEUP.slice(0, 2), [...LINEUP, "mistral-small-4"]]) {
    const response = await PATCH(patch({ guestBrandTrioModelIds: lineup }));
    assert.equal(response.status, 400);
  }
  assert.deepEqual(world.rejectionCalls, []);
  assert.deepEqual(world.settingWrites, []);
});

test("a lead-only save keeps its own path and action", async () => {
  reset();
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestDefaultModelId: "claude-haiku-5-5" }));
  assert.equal(response.status, 200);
  assert.deepEqual(world.settingWrites, ["guestDefaultModelId"]);
  assert.equal(world.settingRows.get("guestDefaultModelId"), "claude-haiku-5-5");
  assert.deepEqual(world.audits.map(({ action }) => action), [
    "app_settings.guest_default_model.update_started",
    "app_settings.guest_default_model.update_completed",
  ]);
});

test("a reader without ops:write cannot change the lineup", async () => {
  reset({ canWrite: false });
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestBrandTrioModelIds: LINEUP }));
  assert.equal(response.status, 403);
  assert.deepEqual(world.settingWrites, []);
});

test("a guest-lead-only save does not write or audit an optional feature flag", async () => {
  reset();
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestDefaultModelId: "claude-haiku-5-5", scheduledTasksEnabled: true }));
  assert.equal(response.status, 200);
  assert.deepEqual(world.settingWrites, ["guestDefaultModelId"]);
  assert.doesNotMatch(JSON.stringify(world.audits.map(({ metadata }) => metadata)), /scheduledTasksEnabled/);
});

test("feature-flag audit deltas distinguish false, unset, unchanged, and unreadable values", async () => {
  reset();
  world.settingRows.set("feature.aiChatEnabled", "false");
  world.settingRows.set("feature.attachmentsEnabled", "true");
  world.settingRows.set("feature.publicSharingEnabled", "synthetic-private-value");
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({
    aiChatEnabled: true,
    attachmentsEnabled: true,
    publicSharingEnabled: false,
    imageGenerationEnabled: false,
    externalConversationImportEnabled: false,
    externalConversationContinuationEnabled: false,
    chatStarterEnabled: false,
    assistantProfilesEnabled: false,
    assistantKnowledgeEnabled: false,
  }));
  assert.equal(response.status, 200);
  const metadata = world.audits[1].metadata as { changes: Record<string, unknown> };
  assert.deepEqual(metadata.changes.aiChatEnabled, { before: false, after: true });
  assert.equal("attachmentsEnabled" in metadata.changes, false);
  assert.deepEqual(metadata.changes.publicSharingEnabled, { before: { redacted: true }, after: false });
  assert.deepEqual(metadata.changes.imageGenerationEnabled, { before: null, after: false });
  assert.doesNotMatch(JSON.stringify(world.audits.map(({ metadata: value }) => value)), /synthetic-private-value/);
});

test("a failed completion audit rolls back the settings and keeps the attempt record", async () => {
  reset({ failCompletion: true });
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestDefaultModelId: "claude-haiku-5-5" }));
  assert.equal(response.status, 500);
  assert.equal(world.settingRows.get("guestDefaultModelId"), SETTINGS.guestDefaultModelId);
  assert.deepEqual(world.audits.map(({ action }) => action), ["app_settings.guest_default_model.update_started"]);
  assert.deepEqual(world.audits[0].metadata, { fields: ["guestDefaultModelId"] });
});

test("an intervening guest selection write refuses a stale save without a completion", async () => {
  reset({ concurrentLead: "gemini-flash-lite-latest" });
  const { PATCH } = await loadRoute();
  const response = await PATCH(patch({ guestDefaultModelId: "claude-haiku-5-5" }));
  assert.equal(response.status, 409);
  assert.equal(world.settingRows.get("guestDefaultModelId"), "gemini-flash-lite-latest");
  assert.deepEqual(world.settingWrites, []);
  assert.deepEqual(world.audits.map(({ action }) => action), ["app_settings.guest_default_model.update_started"]);
});
