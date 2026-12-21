import assert from "node:assert/strict";
import test from "node:test";

import {
  CHAT_IMAGE_INTENT_MAX_PROMPT_CHARS,
  CHAT_IMAGE_INTENT_MAX_REWRITE_CHARS,
  CHAT_IMAGE_INTENT_SYSTEM,
  IMAGE_SPEED_MIN_SAMPLES,
  typicalImageSeconds,
  chatImageIntentOutputSchema,
  chatImageIntentPrompt,
  chatImageIntentUserMessage,
  chatImageModelCandidates,
  latestUserTurnHasAttachments,
  latestUserTurnHasImageAttachment,
  parseChatImageIntentOutput,
  readChatImageDecision,
} from "../lib/chatImageIntentCore.ts";
import { askChatImageIntent, askChatImageTurn, pickedImageModelTurn } from "../lib/chatImageIntentClient.ts";
import { IMAGE_MODEL_REGISTRY } from "../lib/imageModelRegistry.ts";
import { imageRoutingNoteSchema } from "../lib/modelCatalogCore.ts";
import { IMAGE_ROUTING_NOTE_MAX_CHARS } from "../lib/runtimeImageProviders.ts";

const price = (quality, size, credits) => ({
  quality,
  size,
  credits,
  outputCostMicroUsd: credits * 100,
});

const models = [
  {
    id: "strong",
    name: "Strong Image",
    latencyClass: "slow",
    disabledReason: null,
    prices: [
      price("low", "1024x1024", 15),
      price("medium", "1024x1024", 70),
      price("high", "1024x1024", 250),
      price("high", "1536x1024", 200),
    ],
  },
  {
    id: "quick",
    name: "Quick Image",
    latencyClass: "fast",
    disabledReason: null,
    prices: [price("medium", "1024x1024", 30)],
  },
  {
    id: "held",
    name: "Held Image",
    latencyClass: "fast",
    disabledReason: "worst_case_cost_unbounded",
    prices: [price("medium", "1024x1024", 10)],
  },
  {
    id: "landscape-only",
    name: "Landscape Only",
    latencyClass: "balanced",
    disabledReason: null,
    prices: [price("medium", "1536x1024", 40)],
  },
];

const candidates = chatImageModelCandidates(models);

test("candidates use a priced native size per preset and exclude held models", () => {
  assert.deepEqual(candidates, [
    {
      id: "strong",
      name: "Strong Image",
      latency: "slow",
      credits: { draft: 15, standard: 70, final: 250 },
      sizes: { draft: "1024x1024", standard: "1024x1024", final: "1024x1024" },
    },
    { id: "quick", name: "Quick Image", latency: "fast", credits: { standard: 30 }, sizes: { standard: "1024x1024" } },
    { id: "landscape-only", name: "Landscape Only", latency: "balanced", credits: { standard: 40 }, sizes: { standard: "1536x1024" } },
  ]);
});

test("the registry seed yields at least one candidate", () => {
  assert.ok(chatImageModelCandidates(IMAGE_MODEL_REGISTRY).length >= 1);
});

test("the model sees the price list, then the capped message", () => {
  const message = chatImageIntentUserMessage(
    `  ${"a".repeat(CHAT_IMAGE_INTENT_MAX_PROMPT_CHARS + 50)}  `,
    candidates
  );
  assert.match(message, /- strong \(Strong Image; slow\): draft 15 \(1024x1024\), standard 70 \(1024x1024\), final 250 \(1024x1024\)/);
  assert.match(message, /- quick \(Quick Image; fast\): standard 30/);
  assert.ok(message.endsWith(`Message:\n${"a".repeat(CHAT_IMAGE_INTENT_MAX_PROMPT_CHARS)}`));
  assert.equal(chatImageIntentPrompt("   "), "");
});

test("the schema requires the decision, a listed model and a preset", () => {
  assert.deepEqual(chatImageIntentOutputSchema(candidates), {
    type: "object",
    properties: {
      image: { type: "boolean" },
      modelId: { type: "string", enum: ["strong", "quick", "landscape-only"] },
      preset: { type: "string", enum: ["draft", "standard", "final"] },
      prompt: { type: "string" },
      edit: { type: "boolean" },
    },
    required: ["image", "modelId", "preset", "prompt", "edit"],
    additionalProperties: false,
  });
});

test("the instructions pick by fit, then speed, then price, and keep code graphics in chat", () => {
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /SVG/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /When unsure, answer image=false/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /by fit first, speed second and price third/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /between models that fit about equally, pick the clearly faster one/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /only between models that fit about equally and take about as long, pick the one with fewer credits/);
  // Price alone must not decide: that sent every request to one provider.
  assert.doesNotMatch(CHAT_IMAGE_INTENT_SYSTEM, /choose the cheapest model/);
  const fit = CHAT_IMAGE_INTENT_SYSTEM.indexOf("whose note fits the request best");
  const speed = CHAT_IMAGE_INTENT_SYSTEM.indexOf("clearly faster one");
  const price = CHAT_IMAGE_INTENT_SYSTEM.indexOf("fewer credits");
  assert.ok(fit > 0 && fit < speed && speed < price);
});

test("a model's routing note reaches the call on its line; a model without one is listed as before", () => {
  const noted = chatImageModelCandidates([
    { ...models[0], routingNote: "  Best for: posters with text; weaker at: speed.  " },
    models[1],
    { ...models[1], id: "blank", routingNote: "   " },
  ]);
  assert.equal(noted.length, 3);
  assert.equal(noted[0].note, "Best for: posters with text; weaker at: speed.");
  assert.ok(noted.slice(1).every((candidate) => !("note" in candidate)));
  const message = chatImageIntentUserMessage("draw a poster", noted);
  assert.match(
    message,
    /- strong \(Strong Image; slow\): draft 15 \(1024x1024\), standard 70 \(1024x1024\), final 250 \(1024x1024\) -- Best for: posters with text; weaker at: speed\.\n/
  );
  assert.match(message, /- quick \(Quick Image; fast\): standard 30 \(1024x1024\)\n/);
});

test("a model with enough finished generations shows how long they took; others show their band alone", () => {
  // Owner decision 2026-11-15: fit, then speed, then price. The band of a
  // runtime model is the add form's default, so the comparison uses what
  // users actually waited.
  const at = (seconds) => ({ startedAt: new Date(0), completedAt: new Date(seconds * 1000) });
  const typical = typicalImageSeconds([
    ...[9, 11, 400].map((seconds) => ({ modelId: "strong", ...at(seconds) })),
    ...[4, 6].map((seconds) => ({ modelId: "quick", ...at(seconds) })),
    { modelId: "strong", startedAt: null, completedAt: new Date(5_000) },
    { modelId: "strong", startedAt: new Date(9_000), completedAt: new Date(5_000) },
  ]);
  // The median, so one stuck request does not make a model look slow; two runs say too little.
  assert.deepEqual(typical, { strong: 11 });
  assert.equal(IMAGE_SPEED_MIN_SAMPLES, 3);
  assert.deepEqual(
    typicalImageSeconds([10, 20, 30, 40].map((seconds) => ({ modelId: "even", ...at(seconds) }))),
    { even: 25 }
  );

  const timed = chatImageModelCandidates(models, { ...typical, quick: Number.NaN, held: 3 });
  assert.equal(timed[0].seconds, 11);
  assert.ok(!("seconds" in timed[1]));
  const message = chatImageIntentUserMessage("draw", timed);
  assert.match(message, /- strong \(Strong Image; slow, typically 11s\): draft 15/);
  assert.match(message, /- quick \(Quick Image; fast\): standard 30/);
});

test("every seed routing note is one line within the router's limit", () => {
  const notes = IMAGE_MODEL_REGISTRY.flatMap((model) => (model.routingNote ? [model.routingNote] : []));
  assert.ok(notes.length >= 1);
  for (const note of notes) assert.equal(imageRoutingNoteSchema.safeParse(note).success, true, note);
  assert.equal(imageRoutingNoteSchema.safeParse("two\nlines").success, false);
  assert.equal(imageRoutingNoteSchema.safeParse("x".repeat(IMAGE_ROUTING_NOTE_MAX_CHARS + 1)).success, false);
});

test("a valid image answer keeps the triaged model and preset", () => {
  assert.deepEqual(
    parseChatImageIntentOutput({ image: true, modelId: "strong", preset: "final" }, candidates),
    { image: true, modelId: "strong", preset: "final", prompt: null, edit: false }
  );
  assert.deepEqual(
    parseChatImageIntentOutput({ image: true, modelId: "quick", preset: "standard" }, candidates),
    { image: true, modelId: "quick", preset: "standard", prompt: null, edit: false }
  );
});

test("an unlisted model or an unoffered preset is dropped, not trusted", () => {
  assert.deepEqual(
    parseChatImageIntentOutput({ image: true, modelId: "held", preset: "standard" }, candidates),
    { image: true, modelId: null, preset: null, prompt: null, edit: false }
  );
  assert.deepEqual(
    parseChatImageIntentOutput({ image: true, modelId: "quick", preset: "final" }, candidates),
    { image: true, modelId: "quick", preset: null, prompt: null, edit: false }
  );
});

test("only an explicit image: true routes", () => {
  for (const output of [
    { image: false, modelId: "strong", preset: "final" },
    { image: "true", modelId: "strong", preset: "final" },
    {},
    null,
    undefined,
    "image",
    true,
  ]) {
    assert.deepEqual(parseChatImageIntentOutput(output, candidates), { image: false });
    assert.deepEqual(readChatImageDecision(output), { image: false });
  }
});

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

test("the client posts the text and reads the decision", async () => {
  let seen;
  const decision = await askChatImageIntent("draw a cat", {}, async (url, init) => {
    seen = { url, init };
    return jsonResponse({ image: true, modelId: "quick", preset: "draft" });
  });
  assert.deepEqual(decision, { image: true, modelId: "quick", preset: "draft", prompt: null, edit: false });
  assert.equal(seen.url, "/api/chat/image-intent");
  assert.equal(seen.init.method, "POST");
  assert.deepEqual(JSON.parse(seen.init.body), { text: "draw a cat" });
  assert.ok(seen.init.signal instanceof AbortSignal);
  assert.deepEqual(
    await askChatImageIntent("x", {}, async () => jsonResponse({ image: true, preset: "huge" })),
    { image: true, modelId: null, preset: null, prompt: null, edit: false }
  );
});

test("the client falls back to chat on no, refusal, malformed body or failure", async () => {
  const chat = { image: false };
  assert.deepEqual(await askChatImageIntent("x", {}, async () => jsonResponse(chat)), chat);
  assert.deepEqual(
    await askChatImageIntent("x", {}, async () => jsonResponse({ error: "nope" }, 429)),
    chat
  );
  assert.deepEqual(
    await askChatImageIntent("x", {}, async () => new Response("not json", { status: 200 })),
    chat
  );
  assert.deepEqual(
    await askChatImageIntent("x", {}, async () => {
      throw new TypeError("network");
    }),
    chat
  );
});

test("the send reads the answer as the image turn to make, or none for text", async () => {
  assert.deepEqual(
    await askChatImageTurn("draw a cat", {}, async () =>
      jsonResponse({ image: true, modelId: "quick", preset: "draft", edit: true })),
    { modelIds: ["quick"], preset: "draft", edit: true }
  );
  assert.deepEqual(
    await askChatImageTurn("x", {}, async () => jsonResponse({ image: true, preset: "huge" })),
    { modelIds: [], preset: null }
  );
  assert.equal(await askChatImageTurn("x", {}, async () => jsonResponse({ image: false })), undefined);
  // The send starts beside the question and reads it later, so a failure is a
  // text answer, never a rejection left for nobody to catch.
  assert.equal(
    await askChatImageTurn("x", {}, async () => {
      throw new TypeError("network");
    }),
    undefined
  );
});

test("a picked image model's turn keeps the routing decision id so the decision links to its group", () => {
  const routingDecisionId = "c".repeat(25);
  assert.deepEqual(
    pickedImageModelTurn({ modelIds: ["quick"], preset: "draft", prompt: "a blue cat", edit: true, routingDecisionId }, "strong", true),
    { modelIds: ["strong"], preset: "draft", prompt: "a blue cat", edit: true, routingDecisionId }
  );
  // No photo, no edit; no decision, the standard preset and nothing to link.
  assert.deepEqual(
    pickedImageModelTurn({ modelIds: [], preset: null, edit: true, routingDecisionId }, "strong", false),
    { modelIds: ["strong"], preset: "standard", routingDecisionId }
  );
  assert.deepEqual(pickedImageModelTurn(undefined, "strong", true), { modelIds: ["strong"], preset: "standard" });
});

test("a follow-up's rewritten prompt is kept only when a previous image was shown", () => {
  const output = { image: true, modelId: "strong", preset: "standard", prompt: "  a blue cat icon  " };
  assert.deepEqual(parseChatImageIntentOutput(output, candidates, true), {
    image: true,
    modelId: "strong",
    preset: "standard",
    prompt: "a blue cat icon",
    edit: false,
  });
  assert.equal(parseChatImageIntentOutput(output, candidates).prompt, null);
  assert.equal(
    parseChatImageIntentOutput({ ...output, prompt: "   " }, candidates, true).prompt,
    null
  );
  // At the limit it is kept whole; over it, refused rather than cut -- the
  // change is usually at the end, and a cut prompt would be charged for the
  // wrong picture.
  const atLimit = "x".repeat(CHAT_IMAGE_INTENT_MAX_REWRITE_CHARS);
  assert.equal(
    parseChatImageIntentOutput({ ...output, prompt: atLimit }, candidates, true).prompt,
    atLimit
  );
  assert.deepEqual(
    parseChatImageIntentOutput({ ...output, prompt: `${atLimit}, now in blue` }, candidates, true),
    { image: false }
  );
  assert.deepEqual(
    readChatImageDecision({ image: true, modelId: "strong", preset: "draft", prompt: `${atLimit}!` }),
    { image: false }
  );
});

test("the previous image is shown to the call before the message", () => {
  const message = chatImageIntentUserMessage("더 파랗게 해줘", candidates, "a simple cat icon");
  assert.match(message, /Previous image:\na simple cat icon\n\nMessage:\n더 파랗게 해줘$/);
  assert.doesNotMatch(chatImageIntentUserMessage("cat", candidates), /Previous image/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /make it bluer/);
});

test("the client sends the conversation so a follow-up can find its image", async () => {
  let body;
  await askChatImageIntent("더 파랗게", { conversationId: "conv-1" }, async (_url, init) => {
    body = JSON.parse(init.body);
    return jsonResponse({ image: true, modelId: "quick", preset: "standard", prompt: "a blue cat" });
  });
  assert.deepEqual(body, { text: "더 파랗게", conversationId: "conv-1" });
});

test("only the message being sent decides attachment eligibility", () => {
  const pdf = [{ id: "file-1" }];
  assert.equal(
    latestUserTurnHasAttachments([
      { role: "user", content: "summarise this", attachments: pdf },
      { role: "assistant", content: "summary" },
      { role: "user", content: "고양이를 그려줘" },
    ]),
    false
  );
  assert.equal(
    latestUserTurnHasAttachments([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "redraw this", attachments: pdf },
    ]),
    true
  );
  assert.equal(latestUserTurnHasAttachments([]), false);
});

test("with an attached photo only an edit routes, and never with a rewrite", () => {
  const edit = { image: true, modelId: "strong", preset: "standard", prompt: "ignored", edit: true };
  assert.deepEqual(parseChatImageIntentOutput(edit, candidates, false, true), {
    image: true,
    modelId: "strong",
    preset: "standard",
    prompt: null,
    edit: true,
  });
  // A photo sent with a message that is not about changing it stays in chat.
  assert.deepEqual(
    parseChatImageIntentOutput({ ...edit, edit: false }, candidates, false, true),
    { image: false }
  );
  // Without a photo the call's edit flag is never believed.
  assert.equal(parseChatImageIntentOutput(edit, candidates).edit, false);
  assert.equal(readChatImageDecision(edit).edit, true);
});

test("the attached photo is announced to the call and explained in its instructions", () => {
  const message = chatImageIntentUserMessage("뒤의 소나무를 30% 줄여줘", candidates, null, true);
  assert.match(message, /Attached photo:\nThe user attached a photo to this message\.\n\nMessage:\n/);
  assert.doesNotMatch(chatImageIntentUserMessage("cat", candidates), /Attached photo/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /image=true and edit=true/);
  assert.match(CHAT_IMAGE_INTENT_SYSTEM, /Without that section edit is always false/);
});

test("a photo on the message being sent makes it edit-eligible; other files do not", () => {
  assert.equal(
    latestUserTurnHasImageAttachment([
      { role: "user", content: "make it smaller", attachments: [{ id: "a", mediaType: "image/jpeg" }] },
    ]),
    true
  );
  assert.equal(
    latestUserTurnHasImageAttachment([
      { role: "user", content: "x", attachments: [{ id: "a", mediaType: "application/pdf" }] },
    ]),
    false
  );
  assert.equal(
    latestUserTurnHasImageAttachment([
      { role: "user", content: "x", attachments: [{ id: "a", mediaType: "image/png" }] },
      { role: "assistant", content: "ok" },
      { role: "user", content: "now this" },
    ]),
    false
  );
});

test("the client says when the message carries a photo", async () => {
  let body;
  await askChatImageIntent("뒤 소나무를 줄여줘", { conversationId: "c", attachedPhoto: true }, async (_url, init) => {
    body = JSON.parse(init.body);
    return jsonResponse({ image: false });
  });
  assert.deepEqual(body, { text: "뒤 소나무를 줄여줘", conversationId: "c", attachedPhoto: true });
});

test("2K-only Recraft can be routed for generation and for a verified edit at its native size", () => {
  const recraft = IMAGE_MODEL_REGISTRY.find(model => model.id === "recraftv4_pro");
  assert.ok(recraft);
  const model = { ...recraft, disabledReason: null };
  const old = process.env.IMAGE_RECRAFT_EDIT_ENABLED;
  try {
    delete process.env.IMAGE_RECRAFT_EDIT_ENABLED;
    assert.equal(chatImageModelCandidates([model])[0].sizes.standard, "2048x2048");
    assert.deepEqual(chatImageModelCandidates([model], {}, true), []);
    assert.deepEqual(chatImageModelCandidates([model], {}, false, true), []);
    process.env.IMAGE_RECRAFT_EDIT_ENABLED = "true";
    const [candidate] = chatImageModelCandidates([model], {}, true);
    assert.equal(candidate.sizes.standard, "2048x2048");
    assert.equal(candidate.credits.standard, 350);
  } finally {
    if (old === undefined) delete process.env.IMAGE_RECRAFT_EDIT_ENABLED;
    else process.env.IMAGE_RECRAFT_EDIT_ENABLED = old;
  }
});
