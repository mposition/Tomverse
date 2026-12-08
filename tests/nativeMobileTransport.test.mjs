import assert from "node:assert/strict";
import test from "node:test";
import { createApiTransport } from "../apps/mobile/src/apiTransport.ts";
import { chatStreamDisplayText } from "../packages/chat-core/src/streamText.ts";
import { nativeChatBearerRoute } from "../lib/nativeBearerGate.ts";
import { mobileErrorText } from "../locales/mobileErrors.ts";
import { createChatLocationSession } from "../packages/chat-core/src/location.ts";
import { buildRoutingRetryChunk } from "../lib/routingRetrySignal.ts";
import { authenticatedFetch } from "../apps/mobile/src/authenticatedFetch.ts";

for (const language of ["en", "ko", "zh", "de", "fr", "es", "pt"]) test(`native credit refusals explain the balance or daily limit instead of a disconnection: ${language}`, () => {
  const balance = mobileErrorText({ status: 402, code: "CREDIT_BALANCE_INSUFFICIENT" }, language, "Connection interrupted");
  const daily = mobileErrorText({ status: 429, code: "PLAN_DAILY_CREDIT_LIMIT_REACHED" }, language, "Connection interrupted");
  const unavailable = mobileErrorText({ status: 403, code: "PLAN_FEATURE_UNAVAILABLE" }, language, "Connection interrupted");
  assert.notEqual(balance, "Connection interrupted");
  assert.notEqual(daily, "Connection interrupted");
  assert.notEqual(daily, unavailable);
  assert.notEqual(balance, daily);
  if (language === "ko") { assert.match(balance, /크레딧이 부족/); assert.match(daily, /오늘 남은 플랜 크레딧/); }
});

const bridge = { hasSession: async () => ({ signedIn: true }), signIn: async () => {}, signOut: async () => {} };

test("mobile attachment previews enroll only the saved-image GET and reuse the conversation unlock", async () => {
  const path = "/api/attachments/saved-image/preview";
  const token = `${Math.ceil(Date.now() / 1000) + 60}.fixture.signature`;
  assert.equal(nativeChatBearerRoute(path, "GET"), false);
  assert.equal(nativeChatBearerRoute(path, "GET", true), true);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal(nativeChatBearerRoute(path, method, true), false);
  for (const other of ["/api/attachments/saved-image", "/api/attachments/%2fprivate/preview", path + "/download"]) assert.equal(nativeChatBearerRoute(other, "GET", true), false);

  const signal = new AbortController().signal;
  const body = new Uint8Array([137, 80, 78, 71]);
  let mimeType = "image/png";
  const transport = createApiTransport(async (requested, init) => {
    if (requested === "/api/products/mobile/capabilities") return Response.json({ historyActions: true, reviewEasy: true, assistants: false, maxModels: 3, plan: "Free" });
    if (requested === "/api/conversations/private-chat/verify") return Response.json({ unlockToken: token });
    assert.equal(requested, path);
    assert.equal(init.signal, signal);
    assert.equal(init.cache, "no-store");
    assert.equal(new Headers(init.headers).get("X-Tomverse-Conversation-Unlocks"), `private-chat=${token}`);
    return new Response(body, { headers: { "Content-Type": mimeType } });
  }, bridge);
  await transport.history.unlock("private-chat", "fixture");
  const image = await transport.attachmentImage("saved-image", signal);
  assert.equal(image.type, "image/png");
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), body);
  mimeType = "text/html";
  await assert.rejects(transport.attachmentImage("saved-image", signal), /ATTACHMENT_IMAGE_UNAVAILABLE/);
});

test("a server without the image preview enrollment preserves the signed-in mobile session", async () => {
  let signedOut = false;
  const transport = createApiTransport(async path => path === "/api/user/account"
    ? Response.json({ id: "fixture" })
    : Response.json({ code: "TOKEN_INVALID" }, { status: 401 }), bridge);
  transport.onSessionLost(() => { signedOut = true; });
  await assert.rejects(transport.attachmentImage("saved-image", new AbortController().signal), /ATTACHMENT_IMAGE_UNAVAILABLE/);
  assert.equal(signedOut, false);
});

test("voice configuration recognizes continuous funding while preserving older server capabilities", async () => {
  let capability = { enabled: true, maxSeconds: 300, continuous: true };
  const transport = createApiTransport(async path => {
    assert.equal(path, "/api/products/chat/capabilities"); return Response.json({ voiceConversation: capability });
  }, bridge);
  assert.deepEqual(await transport.voiceConfiguration(), { enabled: true, maxSeconds: null });
  capability = { enabled: true, maxSeconds: 900 };
  assert.deepEqual(await transport.voiceConfiguration(), { enabled: true, maxSeconds: 900 });
});

test("a fresh transport restores actual answer models from durable attempts and preserves manual attribution", async () => {
  const transport = createApiTransport(async path => {
    assert.equal(path, "/api/conversations/saved");
    return Response.json({ id: "saved", selectedModels: ["requested-model"], messages: [
      { id: "auto-answer", role: "assistant", content: "Auto answer", modelId: "requested-model" },
      { id: "manual-answer", role: "assistant", content: "Manual answer", modelId: "manual-model" },
    ], responseAttempts: [{ assistantMessageId: "auto-answer", actualModelId: "actual-model", requestedModelId: "requested-model", status: "completed" }] });
  }, bridge);
  const saved = await transport.load("saved");
  assert.deepEqual(saved.messages.map(message => message.modelId), ["actual-model", "manual-model"]);
});

test("new mobile Chat and Review conversations enable web search without rewriting an existing choice", async () => {
  const calls = []; let webSearchMode = "off";
  const transport = createApiTransport(async (path, init = {}) => {
    if (typeof init === "function") init = init();
    calls.push({ path, ...init });
    if (path === "/api/products/mobile/capabilities") return Response.json({ reviewEasy: true, assistants: true, maxModels: 3, plan: "Max" });
    if (path === "/api/products/chat/conversations" || path === "/api/products/review/conversations") {
      webSearchMode = JSON.parse(init.body).webSearchMode; return Response.json({ id: "conversation-a" });
    }
    if (path === "/api/conversations/conversation-a") return Response.json({ id: "conversation-a", selectedModels: ["fixture-model"], messages: [], webSearchMode });
    throw Error(`Unexpected request ${path}`);
  }, bridge);
  assert.equal((await transport.load("conversation-a")).webSearchMode, "off");
  assert.equal((await transport.create("New question")).webSearchMode, "always");
  assert.equal((await transport.createReview(["fixture-model"])).webSearchMode, "always");
  assert.deepEqual(calls.filter(call => call.method === "POST").map(call => JSON.parse(call.body)), [
    { webSearchMode: "always", title: "New question" }, { selectedModels: ["fixture-model"], webSearchMode: "always" },
  ]);
});
function fixture({ unknown = false, routedModel = null, sourceReceipt = false, wrongReceiptTrace = false, location, authenticate, locationRequired = false, orphanAttempt = false, beforePersist = async () => {} } = {}) {
  const calls = []; let turns = 0;
  let sourceSequence = 0; let latestSourceId = "saved-source";
  const conversation = { id: "conversation-a", title: "Test", selectedModels: ["fixture-model"], messages: [], responseAttempts: orphanAttempt
    ? [{ assistantMessageId: "old-attempt", requestedModelId: "fixture-model", status: "incomplete", partialContent: "An unrelated old answer" }] : [] };
  const run = async (path, init = {}) => {
    if (typeof init === "function") init = init();
    calls.push({ path, ...init });
    if (path === "/api/chat/location-intent") return Response.json({ requiresLocation: locationRequired });
    if (path === "/api/user/account") return Response.json({ id: "location-owner", actionsEnabled: false });
    if (path === "/api/products/chat/conversations") return Response.json({ id: conversation.id });
    if (path === "/api/conversations/conversation-a/messages") {
      await beforePersist();
      const input = JSON.parse(init.body).messages[0];
      latestSourceId = sourceSequence++ === 0 ? "saved-source" : `saved-source-${sourceSequence}`;
      conversation.messages.push({ id: latestSourceId, role: "user", content: input.content });
      return Response.json({ messageMappings: [{ requestId: input.clientRequestId, messageId: latestSourceId }] });
    }
    if (path === "/api/conversations/conversation-a") return Response.json(conversation);
    if (path.startsWith("/api/products/chat/attempts/")) return Response.json({ attempt: conversation.responseAttempts[0] });
    if (path === "/api/chat") {
      turns++; const input = JSON.parse(init.body);
      assert.equal(input.sourceUserMessageId, latestSourceId);
      assert.equal(input.messages.filter(message => message.role === "user").at(-1).id, latestSourceId);
      assert.equal(input.modelId, "fixture-model");
      if (unknown) {
        conversation.responseAttempts = [{ assistantMessageId: input.assistantMessageId, requestedModelId: "fixture-model", status: "streaming", partialContent: "Saved partial" }];
        throw Error("Connection lost after dispatch");
      }
      conversation.messages.push({ id: input.assistantMessageId, role: "assistant", content: "안녕하세요!", status: "normal" });
      const receipt = { traceId: wrongReceiptTrace ? "old-trace" : "native-trace", assistantMessageId: input.assistantMessageId,
        attempt: 0, mode: new Headers(init.headers).has("x-tomverse-source-passages") ? "selected_recent" : "automatic",
        status: "dispatched", outcome: "seeded", plannerVersion: "ext-seed-v3-selected-recent",
        selectedCount: 1, recentCount: 2, uniqueMessageCount: 2, partial: true, omitted: false };
      const metadata = { completion: { status: "normal" }, ...(sourceReceipt ? { continuationReceipt: receipt } : {}) };
      const bytes = new TextEncoder().encode('안녕하세요!\u0000TOMVERSE_SEARCH_METADATA' + JSON.stringify(metadata));
      return new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close(); } }),
        { headers: { ...(routedModel ? { "X-Chat-Routed-Model": routedModel } : {}), ...(sourceReceipt ? {
          "X-Request-ID": "native-trace", "X-Chat-Continuation-Receipt": JSON.stringify({ ...receipt, status: "unknown" }) } : {}) } });
    }
    throw Error(`Unexpected request ${path}`);
  };
  const source = (path, init) => path === "/api/chat" && authenticate ? authenticate(path, init, run) : run(path, init);
  return { transport: createApiTransport(source, bridge, undefined, undefined, location), conversation, calls, turns: () => turns };
}

test("native Chat refreshes approximate location per turn without persisting it in the question", async () => {
  let latitude = -27.46977;
  const location = createChatLocationSession(async () => ({ latitude, longitude: 153.02512, accuracy: 10, timestamp: Date.now() }));
  const f = fixture({ location });
  await f.transport.account();
  await f.transport.send(f.conversation, "No location", [], new AbortController().signal, () => {});
  await location.enable("location-owner");
  await f.transport.send(f.conversation, "Near here", [], new AbortController().signal, () => {});
  latitude = -33.8688;
  await f.transport.send(f.conversation, "And here", [], new AbortController().signal, () => {});
  const requests = f.calls.filter(call => call.path === "/api/chat").map(call => JSON.parse(call.body));
  assert.equal(requests[0].currentLocation, undefined);
  assert.equal(requests[1].currentLocation.latitude, -27.47);
  assert.equal(requests[2].currentLocation.latitude, -33.869);
  assert.equal(requests[2].currentLocation.accuracy, 150);
  assert.equal(JSON.stringify(f.calls.filter(call => call.path.endsWith("/messages"))).includes("latitude"), false);
  await f.transport.signOut();
  assert.equal(location.getSnapshot().enabled, false);
});

test("native location-dependent questions request permission before dispatch and reuse the grant", async () => {
  const permissions = [];
  const location = createChatLocationSession(async permission => {
    permissions.push(permission); return { latitude: -27.46977, longitude: 153.02512, accuracy: 10, timestamp: Date.now() };
  });
  const f = fixture({ location, locationRequired: true }); await f.transport.account();
  await f.transport.send(f.conversation, "지금 제가 있는 위치가 어디인가요?", [], new AbortController().signal, () => {});
  await f.transport.send(f.conversation, "What is nearby now?", [], new AbortController().signal, () => {});
  assert.deepEqual(permissions, [true, false]);
  assert.equal(f.calls.filter(call => call.path === "/api/chat/location-intent").length, 1);
  assert.equal(JSON.parse(f.calls.find(call => call.path === "/api/chat").body).currentLocation.latitude, -27.47);
  assert.equal(JSON.stringify(f.calls.filter(call => call.path.endsWith("/messages"))).includes("latitude"), false);
  location.disable();
  await f.transport.send(f.conversation, "Please continue", [], new AbortController().signal, () => {});
  assert.equal(permissions.length, 2);
  assert.equal(JSON.parse(f.calls.filter(call => call.path === "/api/chat").at(-1).body).currentLocation, undefined);
});

test("native intent uses the saved source question even when load appends an orphan assistant attempt", async () => {
  const location = createChatLocationSession(async () => ({ latitude: -27.47, longitude: 153.025, accuracy: 150, timestamp: Date.now() }));
  const f = fixture({ location, locationRequired: true, orphanAttempt: true });
  await f.transport.account();
  const question = "지금 제가 있는 위치가 어디인가요?";
  await f.transport.send(f.conversation, question, [], new AbortController().signal, () => {});
  assert.equal(JSON.parse(f.calls.find(call => call.path === "/api/chat/location-intent").body).text, question);
  const chat = JSON.parse(f.calls.find(call => call.path === "/api/chat").body);
  assert.equal(chat.messages.at(-1).content, "An unrelated old answer");
  assert.equal(chat.currentLocation.latitude, -27.47);
});

test("consent withdrawn while persistence is pending is removed from native execution", async () => {
  const location = createChatLocationSession(async () => ({ latitude: 1, longitude: 2, accuracy: 10, timestamp: Date.now() }));
  const f = fixture({ location, beforePersist: async () => location.disable() });
  await f.transport.account(); await location.enable("location-owner");
  await f.transport.send(f.conversation, "Without location now", [], new AbortController().signal, () => {});
  assert.equal(JSON.parse(f.calls.find(call => call.path === "/api/chat").body).currentLocation, undefined);
});

test("confirmed account deletion clears the native location identity and consent", async () => {
  const location = createChatLocationSession(async () => ({ latitude: 1, longitude: 2, accuracy: 10, timestamp: Date.now() }));
  const f = fixture({ location });
  await f.transport.account();
  await location.enable("location-owner");
  await assert.rejects(f.transport.deleteAccount("wrong confirmation"), /CONFIRMATION_REQUIRED/);
  assert.equal(location.isEnabled("location-owner"), true);
  await f.transport.deleteAccount("DELETE MY ACCOUNT");
  assert.equal(location.isEnabled("location-owner"), false);
  assert.equal(location.getSnapshot().enabled, false);
});

test("native Stop cancels a pending location read before provider dispatch", async () => {
  let release;
  const fix = () => ({ latitude: 1, longitude: 2, accuracy: 10, timestamp: Date.now() });
  let reads = 0;
  const location = createChatLocationSession(async () => ++reads === 1 ? fix() : new Promise(resolve => { release = resolve; }));
  const f = fixture({ location }); await f.transport.account(); await location.enable("location-owner");
  const controller = new AbortController();
  const pending = f.transport.send(f.conversation, "Stop", [], controller.signal, () => {});
  while (!release) await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(f.turns(), 0); release(fix());
});

for (const action of ["disable", "signOut", "abort"]) {
  test(`native ${action} while credential acquisition is pending fences location at actual dispatch`, async () => {
    let release;
    const location = createChatLocationSession(async () => ({ latitude: 1, longitude: 2, accuracy: 10, timestamp: Date.now() }));
    const f = fixture({ location, authenticate: (path, init, run) => authenticatedFetch(path, init, {
      apiOrigin: "https://tomverse.app",
      bridge: { getAccessToken: () => new Promise(resolve => { release = resolve; }) },
      fetchImpl: (_url, request) => run(path, request),
    }) });
    await f.transport.account(); await location.enable("location-owner");
    const controller = new AbortController();
    const pending = f.transport.send(f.conversation, "Pending credentials", [], controller.signal, () => {});
    while (!release) await new Promise(resolve => setImmediate(resolve));
    if (action === "disable") location.disable();
    else if (action === "signOut") await f.transport.signOut();
    else controller.abort();
    release({ accessToken: "fixture-access", expiresAt: Date.now() + 60_000 });
    if (action === "disable") {
      await pending;
      assert.equal(JSON.parse(f.calls.find(call => call.path === "/api/chat").body).currentLocation, undefined);
    } else {
      await assert.rejects(pending, { name: "AbortError" }); assert.equal(f.turns(), 0);
    }
  });
}

test("native credential retry rechecks consent before constructing its second chat payload", async () => {
  let grants = 0; const payloads = [];
  const location = createChatLocationSession(async () => ({ latitude: 1, longitude: 2, accuracy: 10, timestamp: Date.now() }));
  const f = fixture({ location, authenticate: (path, init, run) => authenticatedFetch(path, init, {
    apiOrigin: "https://tomverse.app",
    bridge: { getAccessToken: async () => ({ accessToken: `fixture-${++grants}`, expiresAt: Date.now() + 60_000 }) },
    fetchImpl: (_url, request) => {
      payloads.push(JSON.parse(request.body));
      if (payloads.length === 1) { location.disable(); return Promise.resolve(new Response(null, { status: 401 })); }
      return run(path, request);
    },
  }) });
  await f.transport.account(); await location.enable("location-owner");
  await f.transport.send(f.conversation, "One safe retry", [], new AbortController().signal, () => {});
  assert.equal(payloads.length, 2); assert.equal(payloads[0].currentLocation.latitude, 1);
  assert.equal(payloads[1].currentLocation, undefined);
});

test("native enrollment is default-off, exact-path and method limited", () => {
  assert.equal(nativeChatBearerRoute("/api/chat/voice", "POST"), false);
  assert.equal(nativeChatBearerRoute("/api/chat/voice", "POST", true), true);
  assert.equal(nativeChatBearerRoute("/api/chat/voice", "GET", true), false);
  assert.equal(nativeChatBearerRoute("/api/chat", "POST"), false);
  assert.equal(nativeChatBearerRoute("/api/chat", "POST", false), false);
  assert.equal(nativeChatBearerRoute("/api/chat", "POST", true), true);
  assert.equal(nativeChatBearerRoute("/api/chat", "DELETE", true), false);
  assert.equal(nativeChatBearerRoute("/api/chat/other", "POST", true), false);
  assert.equal(nativeChatBearerRoute("/api/conversations/c1/messages", "POST", true), true);
  assert.equal(nativeChatBearerRoute("/api/conversations/c1/messages", "DELETE", true), false);
  assert.equal(nativeChatBearerRoute("/api/conversations/c1/share", "POST", true), false);
  assert.equal(nativeChatBearerRoute("/api/admin/users", "GET", true), false);
  assert.equal(nativeChatBearerRoute("/api/conversations/%2Fadmin", "PATCH", true), false);
});

test("native voice sends through the existing model and search pipeline and returns only the durable receipt", async () => {
  const f = fixture(); f.conversation.selectionMode = "auto"; f.conversation.webSearchMode = "always";
  const receipt = await f.transport.sendVoice(f.conversation, "Please check the current information", new AbortController().signal, () => {});
  assert.deepEqual(receipt, { sourceUserMessageId: "saved-source", conversationId: "conversation-a" });
  const calls = f.calls.filter(c => c.path === "/api/chat"); assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].body); assert.equal(body.webSearchMode, "always"); assert.equal(body.modelId, "fixture-model");
  assert.equal(f.turns(), 1);
});

test("shared stream display holds every partial control and respects quoted braces", () => {
  const marker = '\u0000TOMVERSE_ROUTING_RETRY{"modelId":"a}\\\"b","nested":{"x":1}}';
  for (let i = 1; i < marker.length; i++) assert.equal(chatStreamDisplayText(`Hello${marker.slice(0, i)}`), "Hello");
  assert.equal(chatStreamDisplayText(`Hello${marker} world`), "Hello world");
  assert.equal(chatStreamDisplayText('Hello\u0000TOMVERSE_SEARCH_METADATA{}'), "Hello");
});

test("native send saves once, adopts the server message identity and streams split UTF-8", async () => {
  const f = fixture(); const progress = [];
  await f.transport.send(f.conversation, "A question", [], new AbortController().signal, (value) => progress.push(value));
  assert.equal(progress.at(-1), "안녕하세요!");
  assert.ok(progress.every((value) => !value.includes("TOMVERSE") && !value.includes("�")));
  assert.equal(f.turns(), 1);
  assert.equal(f.calls.filter((call) => call.path.endsWith("/messages")).length, 1);
  const restored = await f.transport.load("conversation-a");
  assert.equal(restored.messages.at(-1).content, "안녕하세요!");
});

test("Auto's choice from the response header is attached to that answer after reload", async () => {
  const routed = fixture({ routedModel: "claude-haiku-5-5" });
  await routed.transport.send(routed.conversation, "A question", [], new AbortController().signal, () => {});
  const answer = (await routed.transport.load("conversation-a")).messages.find((message) => message.role === "assistant");
  assert.equal(answer.routedModelId, "claude-haiku-5-5");

  // A turn Auto did not route carries no header and gets no badge field.
  const manual = fixture();
  await manual.transport.send(manual.conversation, "A question", [], new AbortController().signal, () => {});
  const plain = (await manual.transport.load("conversation-a")).messages.find((message) => message.role === "assistant");
  assert.equal(plain.routedModelId, undefined);
});

test("an answer report goes to /api/feedback for that answer and returns its reference", async () => {
  const calls = [];
  const transport = createApiTransport(async (path, init = {}) => {
    if (typeof init === "function") init = init();
    calls.push({ path, body: init.body ? JSON.parse(init.body) : null });
    if (path === "/api/products/mobile/capabilities") return Response.json({ reviewEasy: true, assistants: true, maxModels: 3, plan: "Max" });
    if (path === "/api/feedback") return Response.json({ ok: true, reference: "TV-ABC123" });
    throw Error(`Unexpected request ${path}`);
  }, bridge);
  const result = await transport.reportAnswer({ messageId: "answer-1", modelId: "gpt-6-luna", message: "The answer is wrong.", language: "ko" });
  assert.deepEqual(result, { reference: "TV-ABC123" });
  const sent = calls.find((call) => call.path === "/api/feedback").body;
  assert.deepEqual(sent, { type: "bug", message: "The answer is wrong.", messageId: "answer-1", answerSignal: "needs_improvement", language: "ko", modelId: "gpt-6-luna" });
});

test("unknown chat execution is never resubmitted; restoration reads its durable checkpoint", async () => {
  const f = fixture({ unknown: true });
  await assert.rejects(f.transport.send(f.conversation, "A question", [], new AbortController().signal, () => {}));
  const restored = await f.transport.load("conversation-a");
  assert.equal(restored.activeAttempt, true);
  assert.equal(restored.messages.at(-1).content, "Saved partial");
  assert.equal(f.turns(), 1);
});

test("a final 401 invalidates the UI session and never turns into a guest request", async () => {
  const calls = []; const transport = createApiTransport(async (path) => { calls.push(path); return Response.json({ code: "MOBILE_REFRESH_REJECTED" }, { status: 401 }); }, bridge);
  let invalidated = 0; transport.onSessionLost(() => invalidated++);
  await assert.rejects(transport.list());
  assert.equal(invalidated, 1); assert.deepEqual(calls, ["/api/conversations"]);
});

test("restoration reconciles expired execution before enabling another send", async () => {
  const calls = []; let expired = false;
  const attempt = { assistantMessageId: "attempt-a", requestedModelId: "fixture-model", partialContent: "Saved partial" };
  const transport = createApiTransport(async (path) => {
    calls.push(path);
    if (path === "/api/products/chat/attempts/attempt-a") { expired = true; return Response.json({ attempt: { ...attempt, status: "failed" } }); }
    return Response.json({ id: "conversation-a", messages: [], selectedModels: ["fixture-model"], responseAttempts: [{ ...attempt, status: expired ? "failed" : "streaming" }] });
  }, bridge);
  const restored = await transport.load("conversation-a");
  assert.equal(restored.activeAttempt, false);
  assert.equal(restored.messages.at(-1).status, "failed");
  assert.equal(restored.messages.at(-1).content, "Saved partial");
  assert.deepEqual(calls, ["/api/conversations/conversation-a", "/api/products/chat/attempts/attempt-a", "/api/conversations/conversation-a"]);
});

test("voice transcription returns editable text and makes no chat execution", async () => {
  const calls = []; const transport = createApiTransport(async (path, init) => { calls.push({ path, init }); return Response.json({ transcript: "Hello 안녕하세요" }); }, bridge);
  const signal = new AbortController().signal;
  assert.equal(await transport.transcribe(new Blob(["synthetic"], { type: "audio/webm" }), signal), "Hello 안녕하세요");
  assert.equal(calls[0].path, "/api/chat/voice-transcription"); assert.equal(calls[0].init.signal, signal); assert.equal(calls.length, 1);
});

test("unsupported attachments stop before preparation or external upload", async () => {
  const transport = createApiTransport(async () => { throw Error("must not call"); }, bridge);
  await assert.rejects(transport.upload(new File(["no"], "file.exe", { type: "application/octet-stream" })), /ATTACHMENT_UNSUPPORTED_FORMAT/);
});

test("browser cancellation codes preserve the recovery message", () => {
  assert.equal(mobileErrorText(new DOMException("Aborted", "AbortError"), "ko", "Read saved answer"), "Read saved answer");
  assert.equal(mobileErrorText({ code: null }, "en", "Fallback"), "Fallback");
  assert.match(mobileErrorText({ code: "ATTACHMENT_UNSUPPORTED_FORMAT" }, "en", "Fallback"), /not supported/);
});

test("a non-JSON server refusal preserves its status without exposing HTML", async () => {
  const transport = createApiTransport(async () => new Response("<html>Unavailable</html>", { status: 503 }), bridge);
  await assert.rejects(transport.list(), (error) => error.status === 503 && error.code === "MOBILE_REQUEST_FAILED");
});


test("first-turn title generation uses the server CAS once and never reruns for a follow-up", async () => {
  const calls = [];
  const transport = createApiTransport(async (path, init) => {
    calls.push({path, init});
    if (path === "/api/products/mobile/capabilities") return Response.json({reviewEasy:true,assistants:true,maxModels:3,plan:"Max",conversationTitles:true});
    assert.equal(path, "/api/conversations/c1/generate-title");
    assert.deepEqual(JSON.parse(init.body), {expectedTitle:"Interim title"});
    return Response.json({updated:true,title:"Generated title"});
  }, bridge);
  const conversation = {id:"c1",title:"Interim title",selectedModels:[],messages:[{id:"u1",role:"user",content:"First question"},{id:"a1",role:"assistant",content:"Answer",status:"normal"}]};
  assert.equal(await transport.generateTitle(conversation), "Generated title");
  assert.equal(await transport.generateTitle(conversation), null);
  assert.equal(await transport.generateTitle({...conversation,id:"c2",messages:[...conversation.messages,{id:"u2",role:"user",content:"Follow-up"}]}), null);
  assert.equal(calls.length,2);
});

test("title conflict, failed answers and old capability versions never change names or discard sessions", async () => {
  for (const supported of [true,false]) {
    let requests=0; let lost=0;
    const transport=createApiTransport(async path=>{
      if(path==="/api/products/mobile/capabilities")return Response.json({reviewEasy:true,assistants:true,maxModels:3,plan:"Max",conversationTitles:supported});
      requests++; return Response.json({updated:false,title:"Would overwrite rename"});
    },bridge);
    transport.onSessionLost(()=>lost++);
    const conversation={id:"c1",title:"Interim",selectedModels:[],messages:[{id:"u",role:"user",content:"Question"},{id:"a",role:"assistant",content:"Answer",status:"failed"}]};
    assert.equal(await transport.generateTitle(conversation),null); assert.equal(requests,0);
    conversation.messages[1].status="normal";
    assert.equal(await transport.generateTitle(conversation),null); assert.equal(requests,supported?1:0); assert.equal(lost,0);
    if(!supported) await assert.rejects(transport.usage(),/NATIVE_USAGE_UNAVAILABLE/);
  }
});

test("usage retry refreshes server support before any cookie-only endpoint is called", async () => {
  let enabled=false;let reads=0;let lost=0;
  const transport=createApiTransport(async path=>{
    if(path==="/api/products/mobile/capabilities")return Response.json({reviewEasy:true,assistants:true,maxModels:3,plan:"Max",accountUsage:enabled});
    assert.equal(path,"/api/user/usage");reads++;return Response.json({plan:"Max",usage:{creditsMonth:25},limits:{creditsMonth:100}});
  },bridge);
  transport.onSessionLost(()=>lost++);
  await assert.rejects(transport.usage(),error=>error.code==="NATIVE_USAGE_UNAVAILABLE");
  assert.equal(reads,0);assert.equal(lost,0);enabled=true;
  assert.equal((await transport.usage()).usage.creditsMonth,25);assert.equal(reads,1);
});

test("native source coordinates and bound receipts survive response readback without entering later prompts", async () => {
  const f = fixture({ sourceReceipt: true });
  const received = [];
  await f.transport.send(f.conversation, "Use the selected source.", [], new AbortController().signal, () => {}, {
    sourcePassages: [{ ordinal: 250, start: 10, end: 40 }], onReceipt: receipt => received.push(receipt),
  });
  const first = f.calls.find(call => call.path === "/api/chat");
  assert.equal(new Headers(first.headers).get("x-tomverse-source-passages"), "250:10:40");
  assert.equal(received.at(-1).status, "dispatched");
  assert.equal(received.at(-1).uniqueMessageCount, 2);
  const loaded = await f.transport.load(f.conversation.id);
  assert.equal(loaded.messages.at(-1).continuationReceipt.assistantMessageId, received.at(-1).assistantMessageId);
  await f.transport.send(loaded, "Next question", [], new AbortController().signal, () => {});
  const second = f.calls.filter(call => call.path === "/api/chat")[1];
  assert.equal(new Headers(second.headers).has("x-tomverse-source-passages"), false);
  assert.equal(second.body.includes("continuationReceipt"), false);
  await f.transport.signOut();
  assert.equal((await f.transport.load(f.conversation.id)).messages.some(message => message.continuationReceipt), false);
});

test("native receipts reject another trace and preserve explicit empty coordinates", async () => {
  const f = fixture({ sourceReceipt: true, wrongReceiptTrace: true });
  const received = [];
  await f.transport.send(f.conversation, "Question", [], new AbortController().signal, () => {}, {
    sourcePassages: [], onReceipt: receipt => received.push(receipt),
  });
  assert.equal(new Headers(f.calls.find(call => call.path === "/api/chat").headers).get("x-tomverse-source-passages"), "");
  assert.deepEqual(received, []);
});


test("native retry announcements stay unknown until the matching attempt receipt arrives", async () => {
    for (const trailerAttempt of [0, 1]) {
        const received = [];
        const f = fixture({ sourceReceipt: true, authenticate: async (path, init, run) => {
            const response = await run(path, init);
            const initial = JSON.parse(response.headers.get("X-Chat-Continuation-Receipt"));
            const receipt = { ...initial, attempt: trailerAttempt, status: "not_sent", selectedCount: 0, recentCount: 0, uniqueMessageCount: 0 };
            const chunks = ["Earlier text" + buildRoutingRetryChunk("fallback-model"), "\u0000TOMVERSE_SEARCH_METADATA" + JSON.stringify({ continuationReceipt: receipt })];
            return new Response(new ReadableStream({ start(controller) {
                for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
                controller.close();
            } }), { headers: response.headers });
        } });
        await f.transport.send(f.conversation, "Question", [], new AbortController().signal, () => {}, { onReceipt: receipt => received.push(receipt) });
        assert.equal(received.at(-1).attempt, 1);
        assert.equal(received.at(-1).status, trailerAttempt === 0 ? "unknown" : "not_sent");
    }
});

test("native cancellation ignores late stream receipts after the known response header", async () => {
    const controller = new AbortController();
    const received = [];
    const f = fixture({ sourceReceipt: true });
    await f.transport.send(f.conversation, "Question", [], controller.signal, () => {}, {
        onReceipt: receipt => { received.push(receipt); controller.abort(); },
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].status, "unknown");
});

// Review→Chat ends at an editable draft. Only the user's Send uses the existing
// create/persistQuestion/stream path, and the edited reference travels exactly once.
import { formatReviewChat } from "../lib/reviewToChat.ts";
import { nativeReviewChatCopy } from "../locales/nativeReviewChat.ts";
import { appendNativeReviewChatDraft } from "../apps/mobile/src/nativeReviewChat.ts";
import { makeReviewReportFixture } from "./fixtures/reviewAnalysisReport.ts";

for (const [label, prepare] of [
  ["whole secondary reviewer", source => ({ source: { ...source, reviewer: "secondary" } })],
  ["one primary item", source => ({ source, selection: { section: "differences", ordinal: 0, itemId: "server-item" } })],
  ["one Quick Summary item", source => ({ source: { kind: "quick", conversationId: source.conversationId, setup: source.setup, review: { id: "quick-1", reviewerModelId: "quick-judge", responseMap: source.review.responseMap,
    result: { commonConclusions: [{ text: "Quick common point", citations: [{ responseId: "A", quote: "Do not deploy before approval.", verified: true }], verified: true }], importantDifferences: [{ text: "Quick other point", citations: [], verified: false }], modelKeyClaims: [], verificationNeeded: ["Quick unverified date"] } } },
    selection: { section: "commonConclusions", ordinal: 0 } })],
]) test(`native Send carries the edited Review reference once: ${label}`, async () => {
  const { source, selection } = prepare(makeReviewReportFixture());
  const reference = formatReviewChat(source, selection, "체크리스트로 만들어줘", nativeReviewChatCopy("ko")).text;
  const draft = appendNativeReviewChatDraft("Keep my original draft", reference).replace("체크리스트로 만들어줘", "체크리스트로 만들어줘 (edited)");
  const f = fixture();
  await f.transport.send(f.conversation, draft, [], new AbortController().signal, () => {});
  const saved = f.calls.filter(call => call.path.endsWith("/messages"));
  const chat = f.calls.filter(call => call.path === "/api/chat");
  assert.equal(saved.length, 1); assert.equal(chat.length, 1);
  assert.equal(JSON.parse(saved[0].body).messages[0].content, draft);
  const body = JSON.parse(chat[0].body);
  assert.equal(body.messages.filter(message => message.role === "user").at(-1).content, draft);
  assert.equal(chat[0].body.split("비교 참고 자료").length - 1, 1, "reference appears once");
  assert.ok(body.messages.every(message => message.role === "user" || !String(message.content).includes("비교 참고 자료")), "never promoted to instructions");
  assert.doesNotMatch(chat[0].body, /PRIVATE_FULL_ANSWER/);
  if (source.reviewer === "secondary") assert.match(chat[0].body, /두 번째 검토자의 별도 견해/);
  else assert.doesNotMatch(chat[0].body, /두 번째 검토자의 별도 견해/);
  if (selection?.section === "differences") assert.doesNotMatch(chat[0].body, /승인 전에는 배포하지 않습니다/);
  if (source.kind === "quick") { assert.match(chat[0].body, /Quick common point/); assert.doesNotMatch(chat[0].body, /Quick other point/); assert.match(chat[0].body, /Quick unverified date/); }
  assert.match(chat[0].body, /Keep my original draft/);
  assert.ok(f.calls.every(call => !/comparison-reviews|compare-summary/.test(call.path)), "Send never re-runs analysis");
});
