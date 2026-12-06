import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The tool-loop step guard measures what a step re-sends. An image or file in
 * the conversation is bytes, not text: serialised with JSON.stringify a
 * Uint8Array became an object of index keys, so one photo read as millions of
 * tokens and every chat turn with a tool was refused with model_input_budget
 * before any provider call (production traces 2026-11-30 to 2026-12-06).
 * Attachments now count as the flat per-file allowance the reservation holds.
 */

const mod = (file) => pathToFileURL(path.resolve(file)).href;
const { composeChatToolLoop, estimateStepInputTokens, stepPromptText, ChatToolLoopError } = await import(mod("lib/chatToolLoop.ts"));
const { NATIVE_ATTACHMENT_ESTIMATED_TOKENS } = await import(mod("lib/chatAttachmentTokens.ts"));

const photo = new Uint8Array(1_000_000).fill(137);
const withPhoto = (data) => [
    {
        role: "user",
        content: [
            { type: "text", text: "What is in this picture?" },
            { type: "file", data: { type: "data", data }, mediaType: "image/jpeg", filename: "photo.jpg" },
        ],
    },
    { role: "assistant", content: "A cat on a sofa." },
    { role: "user", content: "Remember that my cat is called Nabi." },
];

const loop = (inputTokens) => {
    const built = composeChatToolLoop({
        signal: new AbortController().signal,
        base: null,
        read: { tools: {}, definitionTokens: 300, resultInputAllowance: 900, maxSteps: 3, citations: () => [] },
    });
    built.setBudget({ inputTokens, outputTokens: 4_000, instructions: "You are a helpful assistant." });
    return built;
};

test("attachment bytes are not read as prompt text", () => {
    for (const data of [photo, Buffer.from(photo), photo.buffer, Buffer.from(photo).toString("base64")]) {
        const { text, attachments } = stepPromptText(withPhoto(data));
        assert.equal(attachments, 1);
        assert.ok(text.length < 1_000, `text stayed ${text.length} characters`);
        assert.ok(text.includes("Remember that my cat is called Nabi."));
        assert.ok(text.includes("photo.jpg"));
    }
    const image = stepPromptText([{ role: "user", content: [{ type: "image", image: photo, mediaType: "image/png" }] }]);
    assert.equal(image.attachments, 1);
    assert.ok(image.text.length < 200);
});

test("each attachment counts as the flat allowance the reservation holds", () => {
    const withoutPhoto = estimateStepInputTokens(withPhoto(photo).slice(1), "");
    const total = estimateStepInputTokens(withPhoto(photo), "");
    assert.ok(total >= NATIVE_ATTACHMENT_ESTIMATED_TOKENS);
    assert.ok(total < NATIVE_ATTACHMENT_ESTIMATED_TOKENS + withoutPhoto + 200, `estimate ${total}`);
});

test("a conversation with a photo in it is no longer refused on its first step", () => {
    const built = loop(40_000);
    const step = built.prepareStep({ messages: withPhoto(photo), steps: [] });
    assert.equal(step.maxOutputTokens, 4_000);
});

test("the guard still refuses attachments the reservation does not cover", () => {
    const built = loop(30_000);
    const twoPhotos = [...withPhoto(photo), ...withPhoto(photo)];
    assert.throws(
        () => built.prepareStep({ messages: twoPhotos, steps: [] }),
        (error) => error instanceof ChatToolLoopError && error.code === "model_input_budget"
    );
});
