import assert from "node:assert/strict";
import test from "node:test";
import { CHAT_TURN_TIMING_EVENT, chatTurnTimingEvent } from "../lib/chatTurnTiming.ts";
import { createChatSearchObservation } from "../lib/chatSearchObservation.ts";

/**
 * CHAT-LATENCY-01. The timing line is the one latency record written on every
 * turn, so what it may and may not say is pinned here: durations from the
 * server's own start, a first-chunk time only when a visible chunk was sent,
 * and nothing that could carry the user's words.
 */

const base = {
    traceId: "trace-1",
    modelId: "gpt-5-6-luna",
    provider: "openai",
    mode: "manual",
    requestReceivedAt: 1_000,
    endedAt: 4_500,
};

test("a completed turn reports both server durations from the request start", () => {
    const event = chatTurnTimingEvent({ ...base, outcome: "completed", firstVisibleChunkAt: 1_800 });
    assert.equal(event.event, CHAT_TURN_TIMING_EVENT);
    assert.equal(event.outcome, "completed");
    assert.equal(event.firstVisibleChunkSent, true);
    assert.equal(event.serverMsToFirstVisibleChunk, 800);
    assert.equal(event.serverMsToSettlement, 3_500);
    assert.equal(event.timestamp, new Date(4_500).toISOString());
});

test("a turn that never sent a visible chunk has no first-chunk time, not zero", () => {
    for (const outcome of ["failed", "cancelled", "empty", "failed_before_stream"]) {
        const event = chatTurnTimingEvent({ ...base, outcome, firstVisibleChunkAt: null });
        assert.equal(event.firstVisibleChunkSent, false, outcome);
        assert.equal(event.serverMsToFirstVisibleChunk, null, outcome);
        assert.equal(event.serverMsToSettlement, 3_500, outcome);
    }
});

test("a clock that stepped backwards never produces a negative duration", () => {
    const event = chatTurnTimingEvent({ ...base, outcome: "completed", firstVisibleChunkAt: 900, endedAt: 950 });
    assert.equal(event.serverMsToFirstVisibleChunk, 0);
    assert.equal(event.serverMsToSettlement, 0);
});

test("the event carries only operational fields", () => {
    const event = chatTurnTimingEvent({ ...base, outcome: "completed", firstVisibleChunkAt: 1_800 });
    assert.deepEqual(Object.keys(event).sort(), [
        "event",
        "firstVisibleChunkSent",
        "mode",
        "modelId",
        "outcome",
        "provider",
        "serverMsToFirstVisibleChunk",
        "serverMsToSettlement",
        "timestamp",
        "traceId",
    ]);
});

test("empty turns retain their routing mode for trace correlation", () => {
    for (const mode of ["manual", "auto", "unknown"]) {
        assert.equal(chatTurnTimingEvent({ ...base, mode, outcome: "empty", firstVisibleChunkAt: null }).mode, mode);
    }
});

test("search timing uses provider response intervals and withholds incomplete timings", () => {
    const search = createChatSearchObservation({ flagEnabled: true, planOffered: true, plannedQueries: 1,
        selectionEligible: true, snapshot: () => ({ sources: [], backendRequestCount: 0, succeededRequestCount: 0 }) });
    assert.equal(search.summary(null).presearchMs, null);
    search.recordPresearchMs(35);
    search.sdk.onLanguageModelCallStart({ messages: [] });
    search.sdk.onStepEnd({ text: "", toolCalls: [{ toolName: "web_search" }],
        performance: { stepTimeMs: 65, responseTimeMs: 14.5, timeToFirstOutputMs: 8 } });
    search.sdk.onLanguageModelCallStart({ messages: [] });
    search.sdk.onStepEnd({ text: "answer", toolCalls: [],
        performance: { stepTimeMs: 35, responseTimeMs: 20.5, timeToFirstOutputMs: 10 } });
    const result = search.summary("answer");
    assert.equal(result.presearchMs, 35);
    assert.equal(result.answerProviderMs, 35);
    assert.equal(result.firstProviderOutputMs, 8);

    assert.equal(search.summary(null).answerProviderMs, null);
    search.sdk.onLanguageModelCallStart({ messages: [] });
    assert.equal(search.summary("answer").answerProviderMs, null);
    assert.equal(search.summary("answer").firstProviderOutputMs, null);
});

test("an empty or failed turn says which finish reason left it without an answer", () => {
    assert.equal(chatTurnTimingEvent({ ...base, outcome: "empty", firstVisibleChunkAt: null, finishReason: "stop" }).finishReason, "stop");
    assert.equal(chatTurnTimingEvent({ ...base, outcome: "failed", firstVisibleChunkAt: null, finishReason: "content-filter" }).finishReason, "content-filter");
    assert.equal(chatTurnTimingEvent({ ...base, outcome: "empty", firstVisibleChunkAt: null, finishReason: "Not An Enum value" }).finishReason, "other");
    assert.equal("finishReason" in chatTurnTimingEvent({ ...base, outcome: "completed", firstVisibleChunkAt: 1_800, finishReason: "stop" }), false);
    assert.equal("finishReason" in chatTurnTimingEvent({ ...base, outcome: "empty", firstVisibleChunkAt: null, finishReason: null }), false);
});
