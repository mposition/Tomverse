import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../..");
const mod = (path: string) => pathToFileURL(resolve(root, path)).href;
const require = createRequire(import.meta.url);
const { IMAGE_MODEL_REGISTRY } = require(resolve(root, "lib/imageModelRegistry.ts"));

const grok = IMAGE_MODEL_REGISTRY.find((model: { id: string }) => model.id === "grok-imagine-image-quality-20260403");
assert.ok(grok);
const recraft = IMAGE_MODEL_REGISTRY.find((model: { id: string }) => model.id === "recraftv4_pro");
assert.ok(recraft);
const previousEditFlag = process.env.IMAGE_RECRAFT_EDIT_ENABLED;
process.env.IMAGE_RECRAFT_EDIT_ENABLED = "true";
test.after(() => {
  if (previousEditFlag === undefined) delete process.env.IMAGE_RECRAFT_EDIT_ENABLED;
  else process.env.IMAGE_RECRAFT_EDIT_ENABLED = previousEditFlag;
});

const source = {
  id: "source-image", conversationId: "conv", groupId: "group", status: "succeeded",
  modelId: grok.id, failurePhase: null as string | null, attemptNumber: 1,
  prompt: "Original prompt", size: "1024x1024", quality: "medium",
  conversation: { kind: "chat", productKey: "chat", continuationBridge: null, archivedAt: null },
  target: { currentGenerationId: "source-image", group: { groupIdempotencyKey: "initial-answer", targets: [{ modelId: grok.id }] } },
  assets: [{ mimeType: "image/png", width: 1200, height: 800 }],
};
let visible = true;
let reserved: Record<string, unknown>[] = [];
let assistant: Record<string, unknown> | undefined;
type Replay = { id: string; targets: unknown[] };
let replay: Replay | null = null;
let raceReplay: Replay | null = null;

mock.module(mod("lib/chatRouteSession.ts"), { namedExports: {
  resolveChatRouteSession: async () => ({ session: { user: { id: "owner" } } }),
} });
mock.module(mod("lib/imageActionSource.ts"), { namedExports: {
  readImageActionSource: async () => visible ? source : null,
} });
mock.module(mod("lib/apiSecurity.ts"), { namedExports: {
  consumeApiRateLimit: async () => undefined,
  readLimitedJson: async (request: Request, _limit: number, schema: { parse: (body: unknown) => unknown }) => schema.parse(await request.json()),
  assertMessageCapacity: async () => undefined,
  apiSecurityResponse: () => null,
} });
mock.module(mod("lib/appSettings.ts"), { namedExports: { isImageGenerationEnabledCached: async () => true } });
mock.module(mod("lib/chatImageIntent.ts"), { namedExports: { chatImageTriageModelId: async () => "router" } });
mock.module(mod("lib/chatImageTurn.ts"), { namedExports: { chatImageTurnContent: (prompt: string) => `[Image generated] ${prompt}` } });
mock.module(mod("lib/chatSecurity.ts"), { namedExports: { chatErrorResponse: () => null, ChatAccessError: Error } });
mock.module(mod("lib/imageEditSource.ts"), { namedExports: { imageEditEnabled: () => true } });
mock.module(mod("lib/modelCatalog.ts"), { namedExports: {
  refreshImageModelCatalog: async () => [{ ...grok, disabledReason: null }, { ...recraft, disabledReason: null }],
} });
mock.module(mod("lib/prisma.ts"), { namedExports: { prisma: {
  imageGenerationGroup: { findFirst: async () => replay },
  imageCreditReservation: { findUnique: async () => ({
    pricingSnapshot: { edit: { attachmentId: "original" } }, reservedCredits: 350, pricingVersion: recraft.pricingVersion,
  }) },
  message: { findFirst: async () => ({ modelId: "original-panel-chat-model" }) },
  imageGenerationTarget: { findMany: async () => [{ modelId: grok.id }] },
} } });
mock.module(mod("lib/imageGenerationService.ts"), { namedExports: {
  storedImageEditSource: (snapshot: { edit?: { attachmentId?: string } }) => snapshot.edit ?? null,
  requestImageGeneration: async (input: Record<string, unknown>) => {
    if (raceReplay) {
      replay = raceReplay;
      return {
        reused: true, conversationId: "conv", groupId: raceReplay.id,
        targets: [{ modelId: (input.modelIds as string[])[0] }],
      };
    }
    reserved.push(input);
    if (typeof input.onReserved === "function") {
      await input.onReserved({ message: { create: async ({ data }: { data: Record<string, unknown> }) => {
        if (data.role === "assistant") assistant = data;
      } } });
    }
    return { conversationId: "conv", groupId: "new-group", targets: [{ modelId: (input.modelIds as string[])[0] }] };
  },
  processImageGenerationGroup: async () => undefined,
} });

const url = "http://localhost/api/images/generations/source-image/actions";
const params = { params: Promise.resolve({ generationId: "source-image" }) };
const post = (quote: Record<string, unknown>, prompt?: string) => {
  const body = Object.fromEntries(Object.entries(quote).filter(([key]) => key !== "name"));
  return new Request(url, { method: "POST", body: JSON.stringify({
    ...body, ...(prompt ? { prompt } : {}), requestId: "19e2688d-bd89-4f3c-8f70-3927f27538bb",
  }) });
};
const load = () => import(mod("app/api/images/generations/[generationId]/actions/route.ts"));

test("a result edit quotes native options and binds the chosen original and exact price", async () => {
  const { GET, POST } = await load();
  const { quotes, preferredSize } = await (await GET(new Request(url), params)).json();
  assert.equal(preferredSize, "1536x1024");
  const quote = quotes.find((item: { modelId: string }) => item.modelId === recraft.id);
  assert.equal(quote.size, "2048x2048");
  assert.equal(quote.credits, 350);
  const response = await POST(post(quote, "Change the date only"), params);
  assert.equal(response.status, 202);
  const [request] = reserved;
  assert.deepEqual(request.editSource, { sourceGenerationId: source.id });
  assert.equal(request.expectedCredits, 350);
  assert.equal(request.prompt, "Change the date only");
  assert.equal(request.conversationId, source.conversationId);
});

test("an altered quote and unavailable source cannot reserve or generate", async () => {
  reserved = [];
  const { GET, POST } = await load();
  const { quotes } = await (await GET(new Request(url), params)).json();
  assert.equal((await POST(post({ ...quotes[0], credits: 1 }, "change colour"), params)).status, 409);
  visible = false;
  try {
    assert.equal((await POST(post(quotes[0], "change colour"), params)).status, 404);
    assert.deepEqual(reserved, []);
  } finally {
    visible = true;
  }
});

test("an alternate model keeps a failed edit's input and excludes existing models", async () => {
  source.status = "failed";
  source.conversation.productKey = "review";
  source.failurePhase = "provider_output_invalid";
  const { GET, POST } = await load();
  const { quotes } = await (await GET(new Request(url), params)).json();
  assert.deepEqual(quotes.map((quote: { modelId: string }) => quote.modelId), [recraft.id]);
  assert.equal((await POST(post(quotes[0]), params)).status, 202);
  assert.deepEqual(reserved.at(-1)?.editSource, { attachmentId: "original" });
  assert.equal(reserved.at(-1)?.prompt, source.prompt);
  assert.equal(assistant?.modelId, "original-panel-chat-model");
});


test("a paid replay returns the earlier group only for the exact original prompt and quote", async () => {
  source.status = "succeeded";
  source.conversation.productKey = "chat";
  const { GET, POST } = await load();
  const { quotes } = await (await GET(new Request(url), params)).json();
  const quote = quotes.find((option: { modelId: string }) => option.modelId === recraft.id);
  replay = { id: "earlier-group", targets: [{ modelId: quote.modelId, generations: [{
    id: "earlier-attempt", prompt: "Change the date", size: quote.size, quality: quote.quality,
  }] }] };
  reserved = [];
  try {
    const before = process.env.IMAGE_RECRAFT_EDIT_ENABLED;
    delete process.env.IMAGE_RECRAFT_EDIT_ENABLED;
    try {
      const accepted = await POST(post(quote, "Change the date"), params);
      assert.equal(accepted.status, 200);
      assert.deepEqual(await accepted.json(), { groupId: "earlier-group" });
      assert.equal((await POST(post(quote, "Change the logo"), params)).status, 409);
      assert.equal((await POST(post({ ...quote, credits: 351 }, "Change the date"), params)).status, 409);
      assert.deepEqual(reserved, []);
    } finally {
      if (before !== undefined) process.env.IMAGE_RECRAFT_EDIT_ENABLED = before;
    }
  } finally {
    replay = null;
  }
});


test("a concurrent replay is checked again after the reservation returns an existing group", async () => {
  const { GET, POST } = await load();
  const { quotes } = await (await GET(new Request(url), params)).json();
  const quote = quotes.find((option: { modelId: string }) => option.modelId === recraft.id);
  raceReplay = { id: "race-winner-group", targets: [{ modelId: quote.modelId, generations: [{
    id: "race-winner-attempt", prompt: "Keep this prompt", size: quote.size, quality: quote.quality,
  }] }] };
  reserved = [];
  try {
    const response = await POST(post(quote, "Keep this prompt"), params);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { groupId: "race-winner-group" });
    replay = null;
    assert.equal((await POST(post(quote, "Different prompt"), params)).status, 409);
    assert.deepEqual(reserved, []);
  } finally {
    raceReplay = null;
    replay = null;
  }
});
