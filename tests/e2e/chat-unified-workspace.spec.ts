import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { GUEST_BRAND_TRIO_MODEL_IDS } from "../../lib/appDefaults";
import { buildStreamKeepaliveChunk } from "../../lib/chatStreamKeepalive";
import { buildRoutingRetryChunk } from "../../lib/routingRetrySignal";
import { buildChatStreamTrailerChunk } from "../../lib/webSearchStreamTrailer";
import {
  expectNoHorizontalOverflow,
  createQaPdfBuffer,
  mockAttachmentUpload,
  mockAuthenticatedApi,
  openModelPickerCatalogue,
  prepareGuestPage,
  type QaConversationMessage,
} from "./support/app-fixtures";
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  mockUserUsage,
  setDeterministicTheme,
  setRootFontSize,
  submitComposer,
  suppressTransientUi,
} from "./support/chat-state-fixtures";

/**
 * Chat's additive entry and one-transcript contract, exercised with the real
 * client and fabricated API responses. No provider or database runs here.
 *
 * The server fixture cookie proves only that the client can be mounted. Real
 * entry eligibility and ownership are judged separately by server contracts.
 * The saved messages below are a mock of history, NOT persistence evidence.
 *
 * Controlled response bodies follow installChatModelStub's existing pattern,
 * with request recording and an explicit transport failure added locally.
 * The single init script makes recording survive reload without relying on
 * the order in which several fetch-patching init scripts would execute.
 */
const MODEL_A = "gpt-5-6-luna";
const MODEL_B = "claude-sonnet-5";
const CONVERSATION = "qa-conversation";
const SECOND_CONVERSATION = "qa-chat-second";
const UNCLASSIFIED_CONVERSATION = "qa-chat-unclassified";
const UNCLASSIFIED_ANSWER = "A late owned answer from the unclassified conversation.";
const FIRST_ANSWER = "A retained answer, written before the model changed.";
const SECOND_ANSWER = "B retained answer, from a different answering model.";

const qaMessageId = (conversationId: string, requestId: string) => {
  const bytes = createHash("sha256")
    .update(`qa-message\0${conversationId}\0${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const value = bytes.toString("hex");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
};

type RecordedRequest = {
  modelId: string;
  conversationId?: string;
  messages?: Array<{ role: string; content: unknown }>;
  [key: string]: unknown;
};

type ConversationFixture = {
  id: string;
  title: string;
  selectedModels: string[];
  messages: QaConversationMessage[];
  productKey: "chat" | "review";
  surface: "chat" | "workspace" | "continuation";
  selectionMode?: "manual" | "auto";
};

type DraftFixture = {
  scopeKey: string;
  text: string;
  attachmentReferences: Array<{ uploadId?: string; attachmentId?: string }>;
  attachments: Array<Record<string, unknown>>;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

function installControlledChatFetch(options: {
  useChatNetworkFixture?: boolean;
  routerRequiresLocation?: boolean;
  routedModelId?: string;
  responseErrorCode?: string;
  timingToken?: string;
  timedAnswer?: string;
  responseErrorOnceCode?: string;
  responseErrorOnceDetails?: Record<string, unknown>;
  durableAttemptResponse?: boolean;
  messageSaveBodyStall?: boolean;
  messageReceiptBodyStall?: boolean;
} = {}) {
  const originalFetch = window.fetch.bind(window);
  const controls: Array<{
    request: RecordedRequest;
    push(text: string): void;
    finish(): void;
    fail(): void;
    aborted: boolean;
  }> = [];
  (window as unknown as { __unifiedChatControls: typeof controls }).__unifiedChatControls = controls;
  let hasReturnedOneShotError = false;
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (!options.useChatNetworkFixture && method === "POST" && /\/api\/chat\/router-location($|\?)/.test(url)) {
      if (options.routerRequiresLocation && !JSON.parse(String(init?.body)).routerLocationContinuation) {
        return Response.json({ requiresLocation: true, continuation: "fixture" }, { headers: {
          "X-Chat-Router-Location-Version": "1", "X-Chat-Response-Mode": "router-location",
        } });
      }
      const response = await window.fetch("/api/chat", init);
      const headers = new Headers(response.headers);
      headers.set("X-Chat-Router-Location-Version", "1");
      return new Response(response.body, { status: response.status, headers });
    }
    const isReceipt = /\/api\/conversations\/[^/]+\/messages\/receipt(?:$|\?)/.test(url);
    const isMessageSave = !isReceipt && /\/api\/conversations\/[^/]+\/messages(?:$|\?)/.test(url);
    if (method === "POST" && (
      (options.messageSaveBodyStall && isMessageSave) ||
      (options.messageReceiptBodyStall && isReceipt)
    )) {
      const response = await originalFetch(input, init);
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const abort = () => {
            try { controller.error(new DOMException("Aborted", "AbortError")); } catch { /* Settled. */ }
          };
          if (signal?.aborted) abort();
          else signal?.addEventListener("abort", abort, { once: true });
        },
      });
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: new Headers(response.headers),
      });
    }
    if (options.useChatNetworkFixture || method !== "POST" || !/\/api\/chat($|\?)/.test(url)) {
      return originalFetch(input, init);
    }
    const request = JSON.parse(String(init?.body ?? "{}")) as RecordedRequest;
    const countKey = "__qa_unified_chat_post_count";
    const priorCount = Number(window.sessionStorage.getItem(countKey) ?? "0");
    window.sessionStorage.setItem(countKey, String(priorCount + 1));
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const encoder = new TextEncoder();
    const control = {
      request,
      push: (text: string) => { void text; },
      finish: () => {},
      fail: () => {},
      aborted: false,
    };
    const responseErrorCode = options.responseErrorCode ??
      (!hasReturnedOneShotError ? options.responseErrorOnceCode : undefined);
    if (responseErrorCode) {
      hasReturnedOneShotError = true;
      controls.push(control);
      return new Response(JSON.stringify({
        code: responseErrorCode,
        error: "QA controlled model refusal",
        traceId: "qa-unified-refusal",
        ...(options.responseErrorOnceDetails
          ? { details: options.responseErrorOnceDetails }
          : {}),
      }), {
        status: responseErrorCode === "MODEL_RETIRED"
          ? 410
          : responseErrorCode === "CHAT_CONTEXT_BUNDLE_STALE"
            ? 409
            : 402,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (options.durableAttemptResponse) {
      controls.push(control);
      const assistantMessageId = String(request.assistantMessageId ?? "");
      const sourceUserMessageId = String(request.sourceUserMessageId ?? "");
      const conversationId = String(request.conversationId ?? "");
      const requestedModelId = String(request.modelId ?? "");
      return new Response(JSON.stringify({
        attempt: {
          assistantMessageId,
          conversationId,
          sourceUserMessageId,
          requestedModelId,
          actualModelId: options.routedModelId ?? requestedModelId,
          provider: "openai",
          status: "completed",
          partialContent: "The already-running attempt completed once.",
          checkpointRevision: 3,
          finishReason: "stop",
          failureCode: null,
          terminalAt: "2026-09-13T00:00:03.000Z",
          createdAt: "2026-09-13T00:00:00.000Z",
          updatedAt: "2026-09-13T00:00:03.000Z",
        },
        message: {
          id: assistantMessageId,
          role: "assistant",
          content: "The already-running attempt completed once.",
          status: "normal",
          modelId: options.routedModelId ?? requestedModelId,
          pendingJobId: null,
          searchMetadata: null,
          createdAt: "2026-09-13T00:00:00.000Z",
        },
      }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-Chat-Response-Mode": "durable-attempt",
          "X-Request-ID": "qa-durable-reattach",
        },
      });
    }
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        control.push = (text) => {
          try { controller.enqueue(encoder.encode(text)); } catch { /* Settled. */ }
        };
        control.finish = () => {
          try { controller.close(); } catch { /* Settled. */ }
        };
        control.fail = () => {
          try { controller.error(new TypeError("QA transport interrupted")); } catch { /* Settled. */ }
        };
        const abort = () => {
          control.aborted = true;
          try { controller.error(new DOMException("Aborted", "AbortError")); } catch { /* Settled. */ }
        };
        const timedAnswer = options.timedAnswer;
        if (timedAnswer) {
          setTimeout(() => control.push(timedAnswer), 40);
          setTimeout(() => control.finish(), 80);
        }
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      },
    });
    const streamCountKey = "__qa_unified_provider_stream_count";
    const priorStreamCount = Number(window.sessionStorage.getItem(streamCountKey) ?? "0");
    window.sessionStorage.setItem(streamCountKey, String(priorStreamCount + 1));
    controls.push(control);
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Request-ID": "qa-unified-chat-trace",
        ...(options.timingToken ? { "X-Response-Latency-Token": options.timingToken } : {}),
        ...(options.routedModelId ? { "X-Chat-Routed-Model": options.routedModelId } : {}),
      },
    });
  }) as typeof window.fetch;
}

async function requests(page: Page) {
  return page.evaluate(() => (
    window as unknown as { __unifiedChatControls: Array<{ request: RecordedRequest }> }
  ).__unifiedChatControls.map((control) => control.request));
}

async function persistentChatPostCount(page: Page) {
  return page.evaluate(() =>
    Number(window.sessionStorage.getItem("__qa_unified_chat_post_count") ?? "0")
  );
}

async function persistentProviderStreamCount(page: Page) {
  return page.evaluate(() =>
    Number(window.sessionStorage.getItem("__qa_unified_provider_stream_count") ?? "0")
  );
}

async function drive(page: Page, index: number, action: "push" | "finish" | "fail", text = "") {
  await expect.poll(async () => (await requests(page)).length).toBeGreaterThan(index);
  await page.evaluate(({ index, action, text }) => {
    const control = (window as unknown as {
      __unifiedChatControls: Array<{ push(text: string): void; finish(): void; fail(): void }>;
    }).__unifiedChatControls[index];
    if (action === "push") control.push(text);
    else control[action]();
  }, { index, action, text });
}

const actionMenuTrigger = (page: Page) =>
  page.getByTestId("composer-tools-button");

async function attachDraftFile(page: Page) {
  await actionMenuTrigger(page).click();
  await page.getByTestId("tools-attach-row").click();
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("attach-local-file-row").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "recovery.pdf",
    mimeType: "application/pdf",
    buffer: createQaPdfBuffer(),
  });
}

async function openChat(page: Page, options: {
  useChatNetworkFixture?: boolean;
  routerRequiresLocation?: boolean;
  viewport?: { width: number; height: number };
  messages?: QaConversationMessage[];
  disabledPanels?: string[];
  unclassifiedThird?: boolean;
  fresh?: boolean;
  accountDefaults?: string[];
  newAccount?: boolean;
  selectedModels?: string[];
  routedModelId?: string;
  responseErrorCode?: string;
  timingToken?: string;
  timedAnswer?: string;
  responseErrorOnceCode?: string;
  responseErrorOnceDetails?: Record<string, unknown>;
  durableAttemptResponse?: boolean;
  contextBundle?: string | null;
  contextBundles?: Array<string | null>;
  sharedDrafts?: Map<string, DraftFixture>;
  legacyReview?: boolean;
  continuation?: boolean;
  messageSaveFailure?: boolean;
  messageSaveFailureOnce?: boolean;
  messageSaveFailureStatus?: number;
  messageSaveResponseBody?: unknown;
  messageSaveResponseLostAfterCommit?: boolean;
  messageSaveBodyStall?: boolean;
  holdMessageSaveBeforeTransaction?: boolean;
  holdFirstMessageSaveBeforeTransaction?: boolean;
  holdMessageSaveResponseAfterCommit?: boolean;
  holdBeforeModelSendAfterPayload?: boolean;
  holdBeforeModelSendAfterPayloadOnCall?: number;
  messageReceiptUnavailable?: boolean;
  messageReceiptResponseBody?: unknown;
  messageReceiptBodyStall?: boolean;
  holdMessageReceipt?: boolean;
  messageDeadlineMs?: number;
  holdDraftHydrate?: boolean;
  holdNextDraftMutation?: boolean;
  draftSyncFailure?: boolean;
  historyPageFailureOnCursorRead?: number;
  holdHistoryPageFailure?: boolean;
  holdContextBundleOnce?: boolean;
  /** From this first-page read on, every first page is malformed until healFirstHistoryPage(). */
  malformedFirstHistoryPageOnRead?: number;
  malformedDraftRead?: boolean;
  invalidDraftAttachmentRead?: boolean;
  lockedSecondConversation?: boolean;
  lockedInitialConversation?: boolean;
  initialConversationId?: string;
  initialSelectionMode?: "manual" | "auto";
  autoSelectionOffered?: boolean;
  confirmAutoOnCreate?: boolean;
  holdBlankChatCapability?: boolean;
  autoSelectionPatchResponseLostAfterCommit?: boolean;
  autoSelectionPatchServerErrorAfterCommit?: boolean;
  autoSelectionReadbackUnavailableAfterLostPatch?: boolean;
  autoConversationCreateResponseLostAfterCommit?: boolean;
  autoConversationCreateServerErrorAfterCommit?: boolean;
  draftFailurePlan?: Array<{ method: string; scopeKey: string }>;
  chatAppearance?: "classic" | "studio";
  parallelPreparation?: boolean;
} = {}) {
  await prepareGuestPage(page, "en", "classic", options.chatAppearance ?? "classic");
  await mockAuthenticatedApi(page, { selectedModels: [MODEL_A] });
  if (options.parallelPreparation) await page.context().addCookies([{
    name: "__tomverse_e2e_parallel_preparation", value: "1", url: "http://127.0.0.1",
  }]);
  const userSettingsWrites: Array<Record<string, unknown>> = [];
  if (options.accountDefaults) {
    await page.route("**/api/user/settings**", async (route) => {
      if (route.request().method() !== "GET") userSettingsWrites.push(route.request().postDataJSON() ?? {});
      await route.fulfill({ json: {
        defaultModel: MODEL_A, newConversationModelIds: [...options.accountDefaults!],
        isNewAccount: options.newAccount ?? false,
        theme: "light", language: "en", timeZone: "UTC",
        timeZoneInitializedAt: "2026-05-01T00:00:00.000Z",
        timeZoneChangedAt: "2026-05-01T00:00:00.000Z", imageHandoffAutoGenerate: false,
      } });
    });
  }
  await mockUserUsage(page, { plan: "Pro" });
  await setDeterministicTheme(page, "light");
  await suppressTransientUi(page);
  await page.context().addCookies([{
    name: "__tomverse_e2e_chat_workspace", value: "1", url: "http://127.0.0.1:3100",
  }]);
  const conversations: ConversationFixture[] = [{
    id: CONVERSATION, title: "QA unified Chat", selectedModels: options.selectedModels ?? [MODEL_A],
    productKey: options.legacyReview || options.continuation ? "review" : "chat",
    surface: options.continuation
      ? "continuation"
      : options.legacyReview
        ? "workspace"
        : "chat",
    messages: options.messages ?? [
      { id: "seed-u", role: "user", content: "A prior question." },
      { id: "seed-a", role: "assistant", content: FIRST_ANSWER, modelId: MODEL_A, status: "normal" },
    ],
    selectionMode: options.initialSelectionMode ?? "manual",
  }, {
    id: SECOND_CONVERSATION, title: "Second unified Chat", selectedModels: [MODEL_B],
    productKey: "chat", surface: "chat",
    messages: [
      { id: "other-u", role: "user", content: "A second conversation question." },
      { id: "other-a", role: "assistant", content: SECOND_ANSWER, modelId: MODEL_B, status: "normal" },
    ],
  }];
  if (options.unclassifiedThird) conversations.push({
    id: UNCLASSIFIED_CONVERSATION, title: "Unclassified Chat", selectedModels: [MODEL_A],
    productKey: "chat", surface: "chat", messages: [
      { id: "late-u", role: "user", content: "An older third question." },
      { id: "late-a", role: "assistant", content: UNCLASSIFIED_ANSWER, modelId: MODEL_A, status: "normal" },
    ],
  });
  const writes: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  const historyReads: string[] = [];
  let blankChatCapabilityReads = 0;
  let blankChatCapabilityStarted = false;
  let releaseBlankChatCapability = () => {};
  const blankChatCapabilityGate = new Promise<void>((resolve) => {
    releaseBlankChatCapability = resolve;
  });
  let autoSelectionPatchResponseLost = false;
  let autoSelectionRecoveryReadPending = false;
  let autoSelectionRecoveryReadCount = 0;
  let responseAttempts: Array<Record<string, unknown>> = [];
  let attemptReadCount = 0;
  const attemptPollFailures: Array<{ status: number; retryAfter?: string }> = [];
  let contextBundleRead = 0;
  let contextBundleStarted = false;
  let releaseContextBundle = () => {};
  const contextBundleGate = new Promise<void>((resolve) => {
    releaseContextBundle = resolve;
  });
  let messageSaveFailureReturned = false;
  let draftHydrateStarted = false;
  let draftReadCount = 0;
  const draftReadScopes: string[] = [];
  const draftRequests: Array<{ method: string; scopeKey: string }> = [];
  let draftFailuresReturned = 0;
  let draftMutationStarted = false;
  let messageSaveStarted = false;
  let messageSaveCommitted = false;
  let messageSaveResponseSettledCount = 0;
  let messageSaveCount = 0;
  let messageReceiptStarted = false;
  let releaseDraftHydrate = () => {};
  let releaseDraftMutation = () => {};
  let releaseMessageSave = () => {};
  let releaseMessageSaveResponse = () => {};
  let releaseMessageReceipt = () => {};
  const draftHydrateGate = new Promise<void>((resolve) => {
    releaseDraftHydrate = resolve;
  });
  const draftMutationGate = new Promise<void>((resolve) => {
    releaseDraftMutation = resolve;
  });
  const messageSaveGate = new Promise<void>((resolve) => {
    releaseMessageSave = resolve;
  });
  const messageSaveResponseGate = new Promise<void>((resolve) => {
    releaseMessageSaveResponse = resolve;
  });
  const messageReceiptGate = new Promise<void>((resolve) => {
    releaseMessageReceipt = resolve;
  });
  let holdDraftMutation = options.holdNextDraftMutation ?? false;
  const drafts = options.sharedDrafts ?? new Map<string, DraftFixture>();
  const accountBDrafts = new Map<string, DraftFixture>();
  const accountBConversations: ConversationFixture[] = [];
  let exposePreviousAccountDrafts = true;
  let visibleConversations = conversations;
  let historyCursorReadCount = 0;
  let firstHistoryPageReadCount = 0;
  let firstHistoryPageHealed = false;
  let historyPageFailureStarted = false;
  let contextBundleResponseSettled = false;
  let releaseHistoryPageFailure = () => {};
  const historyPageFailureGate = new Promise<void>((resolve) => {
    releaseHistoryPageFailure = resolve;
  });
  const payload = (row: ConversationFixture) => ({
    ...row, disabledPanels: options.disabledPanels ?? [], webSearchMode: "off", memoryMode: "inherit",
    selectionMode: row.selectionMode ?? "manual",
    autoSelection: {
      offered: row.productKey === "chat" && (options.autoSelectionOffered ?? false),
    },
    assistantProfile: null,
    isLocked: (options.lockedSecondConversation && row.id === SECOND_CONVERSATION) ||
      (options.lockedInitialConversation && row.id === CONVERSATION),
    shareEnabled: false, nextCursor: null,
    responseAttempts,
  });
  const settleMessageSaveResponse = async (operation: Promise<void>) => {
    try {
      await operation;
    } finally {
      messageSaveResponseSettledCount += 1;
    }
  };
  await page.route("**/api/products/chat/capabilities", async (route) => {
    blankChatCapabilityReads += 1;
    blankChatCapabilityStarted = true;
    if (options.holdBlankChatCapability) await blankChatCapabilityGate;
    await route.fulfill({
      headers: { "Cache-Control": "private, no-store" },
      json: {
        autoSelection: { offered: options.autoSelectionOffered ?? false },
      },
    });
  });
  await page.route(/\/api\/products\/chat\/attempts\/[^?]+(?:\?.*)?$/, async (route) => {
    attemptReadCount += 1;
    const forcedFailure = attemptPollFailures.shift();
    if (forcedFailure) {
      return route.fulfill({
        status: forcedFailure.status,
        headers: forcedFailure.retryAfter
          ? { "Retry-After": forcedFailure.retryAfter }
          : undefined,
        json: { code: "QA_ATTEMPT_POLL_FAILURE" },
      });
    }
    const assistantMessageId = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").pop() ?? ""
    );
    const attempt = responseAttempts.find(
      (candidate) => candidate.assistantMessageId === assistantMessageId
    );
    if (!attempt) {
      return route.fulfill({ status: 404, json: { code: "CHAT_ATTEMPT_NOT_FOUND" } });
    }
    const { canonicalMessage, ...publicAttempt } = attempt;
    const completedMessage = publicAttempt.status === "completed"
      ? canonicalMessage ?? {
          id: publicAttempt.assistantMessageId,
          role: "assistant",
          content: publicAttempt.partialContent,
          status: publicAttempt.finishReason === "length" ? "incomplete" : "normal",
          modelId: publicAttempt.actualModelId ?? publicAttempt.requestedModelId,
          pendingJobId: null,
          searchMetadata: null,
          createdAt: publicAttempt.createdAt,
        }
      : null;
    return route.fulfill({
      json: {
        attempt: publicAttempt,
        ...(completedMessage ? { message: completedMessage } : {}),
      },
    });
  });
  await page.route(/\/api\/products\/chat\/drafts\/[^?]+(?:\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const scopeKey = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const currentDrafts = exposePreviousAccountDrafts ? drafts : accountBDrafts;
    draftRequests.push({ method, scopeKey });
    if (method === "GET") {
      draftReadCount += 1;
      draftReadScopes.push(scopeKey);
    }
    const plannedFailure = options.draftFailurePlan?.findIndex(
      (candidate) => candidate.method === method && candidate.scopeKey === scopeKey
    ) ?? -1;
    if (plannedFailure >= 0) options.draftFailurePlan?.splice(plannedFailure, 1);
    const shouldFailDraftRequest = options.draftSyncFailure || plannedFailure >= 0;
    if (method === "GET" && shouldFailDraftRequest) {
      draftFailuresReturned += 1;
      return route.fulfill({ status: 503, json: { code: "QA_DRAFT_SYNC_FAILED" } });
    }
    if (method === "GET") {
      // The fixture's Map is account A's server store. Account B must never
      // hydrate it merely because both accounts use the public `new` scope.
      const current = exposePreviousAccountDrafts
        ? currentDrafts.get(scopeKey) ?? null
        : null;
      if (options.holdDraftHydrate) {
        draftHydrateStarted = true;
        await draftHydrateGate;
      }
      if (options.invalidDraftAttachmentRead && current) {
        return route.fulfill({
          status: 409,
          json: {
            code: "CHAT_DRAFT_ATTACHMENT_INVALID",
            currentRevision: current.revision,
            currentDraft: {
              ...current,
              attachmentReferences: [],
              attachments: [],
            },
          },
        });
      }
      return route.fulfill({
        json: options.malformedDraftRead ? {} : { scopeKey, draft: current },
      });
    }
    if (holdDraftMutation) {
      holdDraftMutation = false;
      draftMutationStarted = true;
      await draftMutationGate;
    }
    if (shouldFailDraftRequest) {
      draftFailuresReturned += 1;
      return route.fulfill({ status: 503, json: { code: "QA_DRAFT_SYNC_FAILED" } });
    }
    const current = currentDrafts.get(scopeKey) ?? null;
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    writes.push({ method, path: url.pathname, body });
    const expectedRevision = Number(body.expectedRevision);
    if (expectedRevision !== (current?.revision ?? 0)) {
      return route.fulfill({
        status: 409,
        json: {
          code: "CHAT_DRAFT_REVISION_CONFLICT",
          currentRevision: current?.revision ?? null,
          currentDraft: current,
        },
      });
    }
    if (method === "DELETE") {
      currentDrafts.delete(scopeKey);
      return route.fulfill({ status: 204, body: "" });
    }
    const now = "2026-09-13T00:00:00.000Z";
    const references = Array.isArray(body.attachmentReferences)
      ? body.attachmentReferences as Array<{ uploadId?: string; attachmentId?: string }>
      : [];
    const next = {
      scopeKey,
      text: typeof body.text === "string" ? body.text : "",
      attachmentReferences: references,
      attachments: references.map((reference, ordinal) => ({
        id: reference.attachmentId ?? reference.uploadId ?? `qa-draft-${ordinal}`,
        ordinal,
        name: `draft-${ordinal}.txt`,
        mediaType: "text/plain",
        size: 1,
        kind: "text",
        ...reference,
      })),
      revision: expectedRevision + 1,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    currentDrafts.set(scopeKey, next);
    return route.fulfill({ json: { draft: next } });
  });
  await page.route(/\/api\/(?:products\/chat\/conversations|conversations)(?:\/[^?]*)?(?:\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const path = url.pathname;
    const body = method === "GET" ? {} : (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    if (method !== "GET") writes.push({ method, path, body });
    if (path === "/api/conversations" && method === "GET") {
      return route.fulfill({ json: visibleConversations.map((row) => (
        row.id === UNCLASSIFIED_CONVERSATION ? { ...payload(row), surface: undefined } : payload(row)
      )) });
    }
    if (path === "/api/conversations" && method === "POST") {
      const created: ConversationFixture = {
        id: "qa-review-created",
        title: "New Review",
        productKey: "review",
        surface: "workspace",
        selectedModels: Array.isArray(body.selectedModels)
          ? body.selectedModels as string[]
          : [MODEL_A],
        messages: [],
      };
      visibleConversations.push(created);
      return route.fulfill({ status: 201, json: payload(created) });
    }
    if (path === "/api/products/chat/conversations" && method === "POST") {
      const createAuto = options.confirmAutoOnCreate && options.autoSelectionOffered &&
        route.request().headers()["x-chat-initial-selection-mode"] === "auto";
      const created: ConversationFixture = {
        id: exposePreviousAccountDrafts ? "qa-chat-created" : "qa-chat-created-b",
        title: "New Chat", productKey: "chat", surface: "chat",
        ...(createAuto ? { selectionMode: "auto" as const } : {}),
        selectedModels: Array.isArray(body.selectedModels) ? body.selectedModels as string[] : [MODEL_A],
        messages: [],
      };
      visibleConversations.push(created);
      if (options.autoConversationCreateResponseLostAfterCommit) {
        return route.abort("failed");
      }
      if (options.autoConversationCreateServerErrorAfterCommit) {
        return route.fulfill({ status: 500, json: { code: "QA_CREATE_FORMAT_FAILED" } });
      }
      return route.fulfill({ status: 201, json: { ...payload(created), ...(createAuto ? {
        userId: exposePreviousAccountDrafts ? "qa-user" : "qa-user-b", kind: "chat", isLocked: false,
      } : {}) } });
    }
    if (path.endsWith("/messages/receipt") && method === "POST") {
      messageReceiptStarted = true;
      if (options.holdMessageReceipt) await messageReceiptGate;
      if (options.messageReceiptUnavailable) {
        return route.fulfill({ status: 503, json: { code: "QA_RECEIPT_UNAVAILABLE" } });
      }
      if (options.messageReceiptResponseBody !== undefined) {
        return route.fulfill({
          status: 200,
          headers: { "Cache-Control": "private, no-store" },
          json: options.messageReceiptResponseBody,
        });
      }
      const receipt = body as {
        draftConsume?: { scopeKey?: string; expectedRevision?: number; requestId?: string };
        message?: { clientRequestId?: string; content?: string; attachmentUploadIds?: string[]; attachmentReferences?: unknown[] };
      };
      const receiptConversation = visibleConversations.find((candidate) =>
        path === `/api/conversations/${candidate.id}/messages/receipt`
      );
      if (!receiptConversation || !receipt.draftConsume || !receipt.message) {
        return route.fulfill({ status: 200, json: { outcome: "ambiguous", attachments: [] } });
      }
      const receiptRequestId = receipt.message.clientRequestId ?? "";
      const receiptMessageId = qaMessageId(receiptConversation.id, receiptRequestId);
      const existing = receiptConversation.messages.find((candidate) =>
        candidate.id === receiptMessageId
      );
      if (existing && existing.role === "user" &&
          existing.content === receipt.message.content) {
        return route.fulfill({
          status: 200,
          headers: { "Cache-Control": "private, no-store" },
          json: {
            outcome: "committed",
            requestId: receiptRequestId,
            messageId: receiptMessageId,
            attachments: existing.attachments ?? [],
          },
        });
      }
      const currentDrafts = exposePreviousAccountDrafts ? drafts : accountBDrafts;
      const currentDraft = receipt.draftConsume.scopeKey
        ? currentDrafts.get(receipt.draftConsume.scopeKey)
        : null;
      const references = receipt.message.attachmentReferences ??
        (receipt.message.attachmentUploadIds ?? []).map((uploadId) => ({ uploadId }));
      const unchanged = Boolean(
        currentDraft &&
        currentDraft.revision === receipt.draftConsume.expectedRevision &&
        currentDraft.text === receipt.message.content &&
        JSON.stringify(currentDraft.attachmentReferences) === JSON.stringify(references)
      );
      return route.fulfill({
        status: 200,
        headers: { "Cache-Control": "private, no-store" },
        json: { outcome: unchanged ? "unchanged" : "ambiguous", attachments: [] },
      });
    }
    const row = visibleConversations.find((candidate) => path === `/api/conversations/${candidate.id}` || path === `/api/conversations/${candidate.id}/messages`);
    if (!row) return route.fulfill({ status: 404, json: { code: "CONVERSATION_NOT_FOUND" } });
    if (
      method === "GET" &&
      autoSelectionRecoveryReadPending &&
      path === `/api/conversations/${row.id}`
    ) {
      autoSelectionRecoveryReadPending = false;
      autoSelectionRecoveryReadCount += 1;
    }
    if (
      method === "GET" &&
      autoSelectionPatchResponseLost &&
      options.autoSelectionReadbackUnavailableAfterLostPatch &&
      path === `/api/conversations/${row.id}`
    ) {
      return route.fulfill({ status: 503, json: { code: "QA_DETAIL_UNAVAILABLE" } });
    }
    if (path.endsWith("/messages") && method === "POST") {
      messageSaveStarted = true;
      messageSaveCount += 1;
      if (options.holdMessageSaveBeforeTransaction ||
          (options.holdFirstMessageSaveBeforeTransaction && messageSaveCount === 1)) {
        await messageSaveGate;
      }
      if (
        options.messageSaveFailure ||
        (options.messageSaveFailureOnce && !messageSaveFailureReturned)
      ) {
        messageSaveFailureReturned = true;
        return settleMessageSaveResponse(route.fulfill({
          status: options.messageSaveFailureStatus ?? 500,
          json: { code: "QA_MESSAGE_SAVE_FAILED" },
        }));
      }
      // A mock of the server's ordered restored-reference response, not proof
      // of object copying or DB atomicity. Those require the separate real-DB
      // tests. In particular, no attachmentId is invented as an uploadId.
      const bound: Array<NonNullable<QaConversationMessage["attachments"]>[number] & { messageId: string }> = [];
      const messageMappings: Array<{ requestId: string; messageId: string }> = [];
      for (const requestMessage of (body.messages ?? []) as Array<Omit<QaConversationMessage, "id"> & {
        clientRequestId: string;
        attachmentReferences?: Array<{ attachmentId: string }>;
        attachmentUploadIds?: string[];
      }>) {
        const messageId = qaMessageId(row.id, requestMessage.clientRequestId);
        const message = { ...requestMessage, id: messageId };
        messageMappings.push({ requestId: requestMessage.clientRequestId, messageId });
        const attachments = message.attachmentReferences
          ? message.attachmentReferences.map((reference, ordinal) => {
              const original = row.messages.flatMap((saved) => saved.attachments ?? [])
                .find((attachment) => attachment.id === reference.attachmentId);
              if (!original) throw new Error("QA restored attachment reference is not in this conversation");
              const id = `qa-restored-${message.id}-${ordinal}`;
              return { ...original, id, attachmentId: id, ordinal };
            })
          : message.attachmentUploadIds?.map((uploadId, ordinal) => {
              const id = `qa-uploaded-${message.id}-${ordinal}`;
              return {
                id,
                attachmentId: id,
                uploadId,
                ordinal,
                name: "recovery.pdf",
                mediaType: "application/pdf",
                size: createQaPdfBuffer().byteLength,
                kind: "file" as const,
              };
            });
        if (attachments) bound.push(...attachments.map((attachment) => ({ ...attachment, messageId: message.id })));
        if (!row.messages.some((saved) => saved.id === message.id)) row.messages.push({
          ...message, ...(attachments ? { attachments } : {}),
        });
      }
      let draftConsumed = false;
      if (body.draftConsume && typeof body.draftConsume === "object") {
        const consume = body.draftConsume as {
          scopeKey?: string;
          expectedRevision?: number;
          requestId?: string;
        };
        const currentDrafts = exposePreviousAccountDrafts ? drafts : accountBDrafts;
        const draft = consume.scopeKey ? currentDrafts.get(consume.scopeKey) : null;
        if (
          draft &&
          draft.revision === consume.expectedRevision &&
          (body.messages as Array<{ clientRequestId?: string }>)[0]?.clientRequestId === consume.requestId
        ) {
          currentDrafts.delete(consume.scopeKey!);
          draftConsumed = true;
        }
      }
      messageSaveCommitted = true;
      if (options.holdMessageSaveResponseAfterCommit) {
        await messageSaveResponseGate;
      }
      if (options.messageSaveResponseLostAfterCommit) {
        return settleMessageSaveResponse(route.abort("failed"));
      }
      return settleMessageSaveResponse(route.fulfill({ status: 201, json:
        options.messageSaveResponseBody ?? {
          success: true,
          created: 1,
          messageMappings,
          attachments: bound,
          draftConsumed,
        }
      }));
    }
    if (method === "PATCH" && Array.isArray(body.selectedModels)) row.selectedModels = body.selectedModels as string[];
    if (method === "PATCH" && (body.selectionMode === "manual" || body.selectionMode === "auto")) {
      if (body.selectionMode === "auto" && !options.autoSelectionOffered) {
        return route.fulfill({ status: 403, json: { code: "AUTO_SELECTION_NOT_AVAILABLE" } });
      }
      row.selectionMode = body.selectionMode;
      if (options.autoSelectionPatchResponseLostAfterCommit && !autoSelectionPatchResponseLost) {
        autoSelectionPatchResponseLost = true;
        autoSelectionRecoveryReadPending = true;
        return route.abort("failed");
      }
      if (options.autoSelectionPatchServerErrorAfterCommit && !autoSelectionPatchResponseLost) {
        autoSelectionPatchResponseLost = true;
        autoSelectionRecoveryReadPending = true;
        return route.fulfill({ status: 500, json: { code: "QA_PATCH_RESPONSE_FAILED" } });
      }
    }
    if (method === "GET") historyReads.push(url.pathname + url.search);
    if (method === "GET" && row.id === CONVERSATION && !url.searchParams.has("cursor") &&
        options.malformedFirstHistoryPageOnRead !== undefined && !firstHistoryPageHealed &&
        ++firstHistoryPageReadCount >= options.malformedFirstHistoryPageOnRead) {
      return route.fulfill({ json: {
        ...payload(row), messages: null,
        messagePage: { hasMore: false, nextCursor: null },
      } });
    }
    if (method === "GET" && options.historyPageFailureOnCursorRead && row.id === CONVERSATION) {
      const cursor = url.searchParams.get("cursor");
      if (cursor && ++historyCursorReadCount === options.historyPageFailureOnCursorRead) {
        historyPageFailureStarted = true;
        if (options.holdHistoryPageFailure) await historyPageFailureGate;
        return route.fulfill({ status: 503, json: { code: "QA_HISTORY_PAGE_UNAVAILABLE" } });
      }
      const cursorIndex = cursor ? row.messages.findIndex((message) => message.id === cursor) : -1;
      if (cursor && cursorIndex < 0) throw new Error("QA history cursor was not found");
      const start = cursorIndex + 1;
      const messages = row.messages.slice(start, start + 50);
      const hasMore = start + messages.length < row.messages.length;
      return route.fulfill({ json: {
        ...payload(row), messages,
        messagePage: { hasMore, nextCursor: hasMore ? messages.at(-1)?.id ?? null : null },
      } });
    }
    return route.fulfill({ json: method === "GET"
      ? { ...payload(row), messagePage: { hasMore: false, nextCursor: null } }
      : payload(row) });
  });
  if (options.continuation) {
    await page.route(
      `**/api/conversations/${CONVERSATION}/continuation*`,
      (route) => route.fulfill({ json: {
        conversationId: CONVERSATION,
        provider: "chatgpt",
        importedAt: "2026-09-01T00:00:00.000Z",
        contextSeedVersion: "qa-continuation-seed-v1",
        seed: {
          messageCount: 0,
          truncatedMessageCount: 0,
          omittedMessageCount: 0,
          fromOrdinal: 0,
          toOrdinal: 0,
        },
        source: {
          status: "available",
          externalConversationId: "qa-external-conversation",
          title: "QA imported source",
          messageTotal: 0,
          offset: 0,
          limit: 100,
          messages: [],
        },
      } })
    );
  }
  // No title generation, provider operation or real ownership mutation escapes
  // the fabricated routes, even if a regression calls an unexpected endpoint.
  await page.route("**/api/conversations/*/generate-title", (route) => route.fulfill({ json: { title: "QA Chat" } }));
  // Same no-memory contract used by chat-memory-context.spec.ts. Preparation
  // stays local too; a dummy database refusal is not needed for this journey.
  await page.route("**/api/chat/context", (route) => {
    if (options.holdContextBundleOnce && contextBundleRead === 0) {
      contextBundleStarted = true;
      return contextBundleGate.then(async () => {
        contextBundleRead += 1;
        await route.fulfill({ json: { ok: true, contextBundle: options.contextBundle ?? null,
          memoryUsedCount: 0 } });
        contextBundleResponseSettled = true;
      });
    }
    const bundles = options.contextBundles;
    const contextBundle = bundles
      ? bundles[Math.min(contextBundleRead, bundles.length - 1)] ?? null
      : options.contextBundle ?? null;
    contextBundleRead += 1;
    return route.fulfill({
      json: { ok: true, contextBundle, memoryUsedCount: 0 },
    });
  });
  await page.addInitScript(installControlledChatFetch, {
    useChatNetworkFixture: options.useChatNetworkFixture,
    routerRequiresLocation: options.routerRequiresLocation,
    timingToken: options.timingToken,
    timedAnswer: options.timedAnswer,
    routedModelId: options.routedModelId,
    responseErrorCode: options.responseErrorCode,
    responseErrorOnceCode: options.responseErrorOnceCode,
    responseErrorOnceDetails: options.responseErrorOnceDetails,
    durableAttemptResponse: options.durableAttemptResponse,
    messageSaveBodyStall: options.messageSaveBodyStall,
    messageReceiptBodyStall: options.messageReceiptBodyStall,
  });
  if (options.messageDeadlineMs) {
    await page.addInitScript((deadlineMs) => {
      window.__tomverseChatMessageDeadlineMs = deadlineMs;
    }, options.messageDeadlineMs);
  }
  if (options.holdBeforeModelSendAfterPayload ||
      options.holdBeforeModelSendAfterPayloadOnCall !== undefined) {
    await page.addInitScript((holdOnCall) => {
      const target = window as unknown as {
        __tomverseChatBeforeModelSendGate?: Promise<void>;
        __tomverseReleaseChatBeforeModelSend?: () => void;
        __tomverseChatBeforeModelSendStarted?: boolean;
        __tomverseChatBeforeModelSendCallCount?: number;
        __tomverseChatBeforeModelSendHoldOnCall?: number;
      };
      target.__tomverseChatBeforeModelSendGate = new Promise<void>((resolve) => {
        target.__tomverseReleaseChatBeforeModelSend = resolve;
      });
      target.__tomverseChatBeforeModelSendStarted = false;
      target.__tomverseChatBeforeModelSendCallCount = 0;
      target.__tomverseChatBeforeModelSendHoldOnCall = holdOnCall;
    }, options.holdBeforeModelSendAfterPayloadOnCall);
  }
  await page.setViewportSize(options.viewport ?? DESKTOP_VIEWPORT);
  const workspacePath = options.continuation
    ? `/continuations/${CONVERSATION}`
    : options.legacyReview
      ? "/review"
      : "/chat";
  const initialConversationId = options.initialConversationId ?? CONVERSATION;
  await page.goto(`${workspacePath}?lang=en${options.fresh ? "" : `&conversation=${initialConversationId}`}`);
  await expect(page.getByTestId("chat-textarea")).toBeVisible();
  if (!options.fresh && !options.lockedInitialConversation &&
      conversations.some((conversation) => conversation.id === initialConversationId)) {
    // The server-rendered panel can already show history one commit before
    // ChatPageClient finishes adopting the URL conversation as the composer
    // scope. Tests that start an upload in that gap would correctly bind it
    // to `new`, then accidentally assert behavior for the stored conversation.
    await expect.poll(() => page.evaluate(() =>
      window.sessionStorage.getItem("tomverse_active_chat_id")
    )).toBe(initialConversationId);
  }
  return {
    conversations, writes, historyReads, userSettingsWrites, drafts,
    get blankChatCapabilityReads() { return blankChatCapabilityReads; },
    get autoSelectionRecoveryReadCount() { return autoSelectionRecoveryReadCount; },
    blankChatCapabilityStarted: () => blankChatCapabilityStarted,
    releaseBlankChatCapability,
    contextBundleStarted: () => contextBundleStarted,
    contextBundleResponseSettled: () => contextBundleResponseSettled,
    releaseContextBundle,
    historyPageFailureStarted: () => historyPageFailureStarted,
    releaseHistoryPageFailure,
    // The workspace reads the first page more than once on open; a later read
    // must not replace the malformed one before the test has seen its error.
    healFirstHistoryPage: () => { firstHistoryPageHealed = true; },
    detail: (id: string) => payload(conversations.find((row) => row.id === id)!),
    hidePreviousAccount: () => {
      visibleConversations = accountBConversations;
      exposePreviousAccountDrafts = false;
    },
    showPreviousAccount: () => {
      visibleConversations = conversations;
      exposePreviousAccountDrafts = true;
    },
    setResponseAttempts: (attempts: Array<Record<string, unknown>>) => {
      responseAttempts = attempts;
    },
    setAttemptPollFailures: (
      failures: Array<{ status: number; retryAfter?: string }>
    ) => {
      attemptPollFailures.push(...failures);
    },
    attemptReadCount: () => attemptReadCount,
    draftReadCount: () => draftReadCount,
    draftReadScopes: () => [...draftReadScopes],
    draftRequests: () => [...draftRequests],
    draftFailuresReturned: () => draftFailuresReturned,
    draftHydrateStarted: () => draftHydrateStarted,
    draftMutationStarted: () => draftMutationStarted,
    messageSaveStarted: () => messageSaveStarted,
    messageSaveCommitted: () => messageSaveCommitted,
    messageSaveResponseSettledCount: () => messageSaveResponseSettledCount,
    messageReceiptStarted: () => messageReceiptStarted,
    releaseDraftHydrate,
    releaseDraftMutation,
    releaseMessageSave,
    releaseMessageSaveResponse,
    releaseMessageReceipt,
    beforeModelSendStarted: () => page.evaluate(() => Boolean(
      (window as unknown as { __tomverseChatBeforeModelSendStarted?: boolean })
        .__tomverseChatBeforeModelSendStarted
    )),
    releaseBeforeModelSend: () => page.evaluate(() => {
      (window as unknown as { __tomverseReleaseChatBeforeModelSend?: () => void })
        .__tomverseReleaseChatBeforeModelSend?.();
    }),
  };
}

async function chooseModel(page: Page, modelId: string) {
  const picker = await openModelPickerCatalogue(page);
  await picker.locator(`[data-testid="model-option"][data-model-id="${modelId}"]`).click();
  await expect(picker.getByTestId("selected-model-chip")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("#chat-input-popover")).toHaveCount(0);
}

async function chooseConversation(page: Page, conversationId: string) {
  // ChatPageClient chooses its shell from a `(max-width: 767px)` media query,
  // so a caller that resizes across that boundary immediately before this still
  // has the outgoing shell mounted. Asking "is the mobile shell visible?" once
  // could therefore be answered for the shell on its way out: on a resize down
  // to mobile it opened no drawer, then spent the whole timeout clicking the
  // unmounting desktop sidebar's item, which Playwright reported as "element
  // was detached from the DOM, retrying". Instrumenting the helper showed the
  // mobile branch had never run at all. So wait for the shell the current
  // viewport implies, and for the other one to be gone -- while both are
  // mounted the item below matches twice.
  const mobile = (page.viewportSize()?.width ?? 0) <= 767;
  await expect(
    page.getByTestId(mobile ? "mobile-chat-shell" : "desktop-chat-shell")
  ).toBeVisible();
  await expect(
    page.getByTestId(mobile ? "desktop-chat-shell" : "mobile-chat-shell")
  ).toHaveCount(0);
  if (mobile) {
    await page.getByTestId("mobile-sidebar-open").click();
    await expect(page.getByTestId("mobile-sidebar-drawer")).toBeVisible();
  }
  await page.locator(
    `[data-testid="sidebar-conversation-item"][data-conversation-id="${conversationId}"]`
  ).click();
}

async function chooseNewChat(page: Page) {
  const mobileShell = page.getByTestId("mobile-chat-shell");
  if (await mobileShell.isVisible()) {
    await page.getByTestId("mobile-sidebar-open").click();
    await expect(page.getByTestId("mobile-sidebar-drawer")).toBeVisible();
  }
  await page.getByTestId("sidebar-new-chat").click();
}

async function switchToFixtureAccountB(
  page: Page,
  state: Awaited<ReturnType<typeof openChat>>
) {
  state.hidePreviousAccount();
  await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
    user: { id: "qa-user-b", name: "QA B", email: "qa-b@example.test" },
    expires: "2099-01-01T00:00:00.000Z",
  } }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("chat-textarea")).toHaveValue("");
}

async function switchToFixtureAccountA(
  page: Page,
  state: Awaited<ReturnType<typeof openChat>>
) {
  state.showPreviousAccount();
  await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
    user: { id: "qa-user", name: "QA User", email: "qa@example.test" },
    expires: "2099-01-01T00:00:00.000Z",
  } }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const mobileShell = page.getByTestId("mobile-chat-shell");
  if (await mobileShell.isVisible()) {
    await page.getByTestId("mobile-sidebar-open").click();
    await expect(page.getByTestId("mobile-sidebar-drawer")).toBeVisible();
  }
  await expect(page.locator(
    `[data-testid="sidebar-conversation-item"][data-conversation-id="${CONVERSATION}"]`
  )).toHaveCount(1);
  if (await mobileShell.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("mobile-sidebar-drawer")).toHaveCount(0);
  }
}

const message = (page: Page, text: string) => page.getByTestId("chat-message").filter({ hasText: text });

const fusionEnabled = process.env.E2E_CHAT_ROUTER_LOCATION_FUSION_ENABLED === "true" &&
  process.env.E2E_CHAT_LOCATION_INTENT_ENABLED !== "false" &&
  process.env.E2E_CHAT_FRESH_LOCATION_PREPARATION_ENABLED === "false";
const existingFusionEnabled = process.env.E2E_CHAT_ROUTER_LOCATION_FUSION_ENABLED === "true" &&
  process.env.E2E_CHAT_LOCATION_INTENT_ENABLED !== "false" &&
  process.env.E2E_CHAT_EXISTING_ROUTER_LOCATION_FUSION_ENABLED === "true";
const savedChatPaths = /\/api\/chat(?:\/router-location)?$/;
const routerLocationHeaders = { "X-Chat-Router-Location-Version": "1" };

async function countDeviceLocationReads(page: Page, denied = false) {
  await page.addInitScript(deny => {
    const state = window as typeof window & { __qaFusionGpsReads: number };
    state.__qaFusionGpsReads = 0;
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition(success: PositionCallback, failure: PositionErrorCallback) {
        state.__qaFusionGpsReads++;
        if (deny) failure({ code: 1 } as GeolocationPositionError);
        else success({ coords: { latitude: -27.47, longitude: 153.025, accuracy: 100 },
          timestamp: Date.now() } as GeolocationPosition);
      },
    } });
  }, denied);
  return () => page.evaluate(() => (window as typeof window & { __qaFusionGpsReads: number }).__qaFusionGpsReads);
}

function makeGate() {
  let release = () => {};
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

const freshQuestion = "What is near me?";
const locationIntentOff = process.env.E2E_CHAT_LOCATION_INTENT_ENABLED === "false";
const freshLocationEarly = !locationIntentOff && process.env.E2E_CHAT_FRESH_LOCATION_PREPARATION_ENABLED !== "false";

async function prepareGatedFreshSend(page: Page, viewport: { width: number; height: number }) {
  const locationReads = await countDeviceLocationReads(page);
  const state = await openChat(page, { fresh: true, autoSelectionOffered: true, viewport,
    holdMessageSaveResponseAfterCommit: true, routerRequiresLocation: true });
  const create = makeGate();
  const intent = makeGate();
  let createStarted = false;
  const intentBodies: unknown[] = [];
  await page.route("**/api/products/chat/conversations", async route => {
    if (route.request().method() === "POST") { createStarted = true; await create.promise; }
    await route.fallback();
  });
  await page.route("**/api/chat/location-intent", async route => {
    const body = route.request().postDataJSON();
    intentBodies.push(body);
    await intent.promise;
    await route.fulfill({ json: { requiresLocation: true,
      ...(body.freshAccountId ? { preparationOutcome: "classified" } : {}) } });
  });
  await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
  // A draft edit alone must not start semantic work. The normalized, frozen
  // message is the only text the classifier may receive after Send.
  await page.getByTestId("chat-textarea").fill(`  ${freshQuestion}\n`);
  expect(intentBodies).toHaveLength(0);
  await page.getByTestId("chat-send-button").click();
  await expect.poll(() => createStarted).toBe(true);
  if (freshLocationEarly) await expect.poll(() => intentBodies.length).toBe(1);
  else expect(intentBodies).toHaveLength(0);
  return { state, create, intent, intentBodies, locationReads };
}

test.describe("E02 authenticated follow-up and reconnect", () => {
  test("a follow-up transport failure keeps newer input through reconnect and reload", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.startsWith("mobile") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const state = await openChat(page, { viewport });
    const question = "Synthetic E02 follow-up after the retained answer.";
    const draft = "Synthetic E02 newer unsent input\nwith whitespace  ";
    await submitComposer(page, question, viewport.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const sent = (await requests(page))[0];
    expect(sent.messages?.some(({ role, content }) => role === "assistant" && content === FIRST_ANSWER)).toBe(true);
    await drive(page, 0, "push", "Synthetic E02 interrupted partial.");
    await page.getByTestId("chat-textarea").fill(draft);
    await drive(page, 0, "fail");
    await expect(page.getByTestId("restore-chat-question")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(draft);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(draft);
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(draft);
    expect(await persistentChatPostCount(page)).toBe(1);
    const savedQuestion = state.conversations[0].messages.filter(({ role, content }) => role === "user" && content === question);
    expect(savedQuestion).toHaveLength(1);
    await page.reload();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(draft);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(message(page, question)).toHaveCount(1);
    expect(await persistentChatPostCount(page)).toBe(1);
    expect(state.conversations[0].messages.filter(({ role, content }) => role === "user" && content === question)).toEqual(savedQuestion);
    await testInfo.attach("E02-synthetic-account-error-readback", {
      body: JSON.stringify({ sent, savedQuestion, draft: state.drafts.get(CONVERSATION), postCount: await persistentChatPostCount(page) }),
      contentType: "application/json",
    });
  });

  test("reload restores a pending follow-up and draft, then polls without replaying the send", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.startsWith("mobile") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const pendingQuestion = "Synthetic E02 pending follow-up.";
    const draft = "Synthetic E02 successor draft\nwith whitespace  ";
    const state = await openChat(page, { viewport, messages: [
      { id: "seed-u", role: "user", content: "Synthetic E02 first saved question." },
      { id: "seed-a", role: "assistant", content: FIRST_ANSWER, modelId: MODEL_A, status: "normal" },
      { id: "e02-pending-u", role: "user", content: pendingQuestion },
    ] });
    await page.getByTestId("chat-textarea").fill(draft);
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(draft);
    const active = {
      assistantMessageId: "e02-pending-a", conversationId: CONVERSATION,
      sourceUserMessageId: "e02-pending-u", requestedModelId: MODEL_A, actualModelId: MODEL_A,
      provider: "openai", status: "streaming", partialContent: "Synthetic E02 saved partial.",
      checkpointRevision: 1, finishReason: null, failureCode: null, terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z", updatedAt: "2026-09-13T00:00:01.000Z",
    };
    state.setResponseAttempts([active]);
    await page.reload();
    await expect(message(page, "Synthetic E02 saved partial.")).toBeVisible();
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(message(page, pendingQuestion)).toHaveCount(1);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(draft);
    await expect.poll(state.attemptReadCount).toBeGreaterThan(0);
    await page.getByTestId("chat-textarea").press("Enter");
    // Mobile Enter edits a multiline draft; desktop Enter attempts submission.
    const expectedDraft = viewport.width < 768 ? `${draft}\n` : draft;
    await expect(page.getByTestId("chat-textarea")).toHaveValue(expectedDraft);
    expect(await persistentChatPostCount(page)).toBe(0);
    state.setResponseAttempts([{ ...active, status: "completed", checkpointRevision: 2,
      partialContent: "Synthetic E02 saved partial. Recovered ending.", finishReason: "stop",
      terminalAt: "2026-09-13T00:00:02.000Z", updatedAt: "2026-09-13T00:00:02.000Z" }]);
    await expect(message(page, "Recovered ending.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(expectedDraft);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter(({ method, path }) => method === "POST" && path.endsWith("/messages"))).toHaveLength(0);
    const visible = await page.getByTestId("chat-message").evaluateAll((messages) => messages.map((node) => node.getAttribute("data-message-id")));
    expect(new Set(visible).size).toBe(visible.length);
    await testInfo.attach("E02-synthetic-account-reconnect-readback", {
      body: JSON.stringify({ draft: state.drafts.get(CONVERSATION), writes: state.writes, postCount: await persistentChatPostCount(page) }),
      contentType: "application/json",
    });
  });
});

test.describe("Chat unified workspace", { tag: "@ui-risk" }, () => {
  test("draft sync failure is visible and retry keeps the local question", async ({ page }) => {
    const state = await openChat(page, { draftSyncFailure: true });
    await page.getByTestId("chat-textarea").fill("Local text must survive");
    await expect.poll(state.draftReadCount).toBeGreaterThan(0);
    await expect(page.getByTestId("draft-sync-failed"), {
      message: `draft reads: ${state.draftReadScopes().join(",")}`,
    }).toBeVisible();
    const beforeRetry = state.draftReadCount();
    await page.getByTestId("draft-sync-retry").click();
    await expect.poll(state.draftReadCount).toBeGreaterThan(beforeRetry);
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Local text must survive");
  });

  test("leaving a failed hydration scope cancels its retry without restarting the new scope", async ({ page }) => {
    // Three failures, not one, so that a retry is still *pending* at the moment
    // this scope is left -- the only state in which there is a cancel to
    // observe. With one failure neither environment reached it. Locally the
    // switch beat the one-second timer, so nothing was pending and removing the
    // product's guard altogether did not fail this test. In CI the mobile
    // drawer took longer than a second, so the timer had already fired, which
    // is correct -- the user had not left yet -- and the old assertion of one
    // read in total failed on behaviour that was right. Three failures leave a
    // pending delay of 1_000 * 2 ** 2 (useConversationDrafts.ts): four seconds,
    // which the drawer cannot outlast.
    const state = await openChat(page, {
      holdDraftHydrate: true,
      draftFailurePlan: [
        { method: "GET", scopeKey: CONVERSATION },
        { method: "GET", scopeKey: CONVERSATION },
        { method: "GET", scopeKey: CONVERSATION },
      ],
    });
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    const readsFor = (scopeKey: string) => state.draftRequests().filter(
      (entry) => entry.method === "GET" && entry.scopeKey === scopeKey
    ).length;
    // Reads at roughly 0s, 1s and 3s; the third arms the four-second retry.
    await expect.poll(() => readsFor(CONVERSATION), { timeout: 20_000 }).toBe(3);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect.poll(state.draftHydrateStarted).toBe(true);
    // Exactly three, not "however many there are now". Taking the count as a
    // baseline here would let a runner slow enough to miss the four-second
    // window pass with no cancel at all: the fourth read would land before the
    // switch, nothing would be pending, and the comparison below would hold.
    // Independent review found that gap, which the earlier guard-removal check
    // could not see because the switch always wins on a fast machine. Asserting
    // the number says the scenario this test needs actually happened, and fails
    // loudly rather than silently passing when it did not.
    expect(readsFor(CONVERSATION)).toBe(3);
    expect(readsFor(SECOND_CONVERSATION)).toBe(1);

    // Past that pending retry. Uncancelled it bumps the hydrate revision, and
    // because the effect always reads the *active* scope the extra read lands
    // on the scope just entered rather than the one left -- which is the half
    // of this test's name the guard actually protects.
    await page.waitForTimeout(5_000);
    expect(readsFor(CONVERSATION)).toBe(3);
    expect(readsFor(SECOND_CONVERSATION)).toBe(1);
    state.releaseDraftHydrate();
  });

  test("leaving a failed persistence scope cancels its background retry", async ({ page }) => {
    // Three failures for the same reason as the hydration test above: with one,
    // the retry had either already fired or was never pending by the time the
    // mobile drawer finished, so neither a correct product nor a broken one
    // changed the outcome. The third failure leaves a four-second retry pending.
    const state = await openChat(page, {
      draftFailurePlan: [
        { method: "PUT", scopeKey: CONVERSATION },
        { method: "PUT", scopeKey: CONVERSATION },
        { method: "PUT", scopeKey: CONVERSATION },
      ],
    });
    await page.getByTestId("chat-textarea").fill("Do not retry this from another Chat.");
    const writesFor = (scopeKey: string) => state.draftRequests().filter(
      (entry) => entry.method === "PUT" && entry.scopeKey === scopeKey
    ).length;
    await expect.poll(() => writesFor(CONVERSATION), { timeout: 20_000 }).toBe(3);
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();

    await chooseConversation(page, SECOND_CONVERSATION);
    // The new scope's own hydrate read is the signal that the switch has taken
    // effect; the question is whether the write retry pending for the scope
    // just left survives it. Here the uncancelled retry re-saves that same key,
    // so the extra request lands on the scope left rather than the one entered.
    await expect.poll(() => state.draftRequests().some(
      (entry) => entry.method === "GET" && entry.scopeKey === SECOND_CONVERSATION
    )).toBe(true);
    // Still exactly three, for the reason given in the hydration test above: a
    // baseline taken here would make a runner that missed the four-second
    // window pass without any cancel having to happen.
    expect(writesFor(CONVERSATION)).toBe(3);
    await page.waitForTimeout(5_000);
    expect(writesFor(CONVERSATION)).toBe(3);
  });

  test("a transport failure followed by a revision conflict clears the stale failure banner", async ({ page }) => {
    const sharedDrafts = new Map<string, DraftFixture>();
    // Two planned failures, not one. The product retries a failed persist by
    // itself after 1_000 * 2 ** (failureCount - 1) ms
    // (useConversationDrafts.ts), so the conflict this test is about is the
    // product's own doing and arrives whether or not anything is clicked. With
    // one failure it arrived at one second, which was both too soon to observe
    // the banner reliably and exactly when the old test was clicking that
    // banner's button: Playwright reported "element was detached from the DOM"
    // on mobile-safari three nights in four. Two failures put the conflict at
    // three seconds -- a retry at one second that fails again, then the one
    // that meets the revision below.
    const state = await openChat(page, {
      sharedDrafts,
      draftFailurePlan: [
        { method: "PUT", scopeKey: CONVERSATION },
        { method: "PUT", scopeKey: CONVERSATION },
      ],
    });
    // The hydrate read must see the store still empty, or this test would be
    // about hydrating a server draft rather than a persist that failed.
    await expect.poll(state.draftReadCount).toBeGreaterThan(0);
    await page.getByTestId("chat-textarea").fill("Keep this local version until I choose.");

    const now = "2026-09-13T00:00:00.000Z";
    // Raised before the first PUT is even answered, so no part of this test
    // races the retry timer. The planned failure is consumed ahead of the
    // fixture's revision check, so that PUT still fails in transport.
    sharedDrafts.set(CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "Server version after the transport failure.",
      attachmentReferences: [],
      attachments: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();

    // Waited for, not clicked. The retry button keeps its coverage in "draft
    // sync failure is visible and retry keeps the local question", where every
    // request fails and the banner therefore stays put long enough to click.
    const conflictNotice = page.getByTestId("draft-conflict-dialog");
    await expect(conflictNotice).toBeVisible({ timeout: 20_000 });
    await expect(conflictNotice).toHaveAttribute("role", "alert");
    await expect(conflictNotice).not.toHaveAttribute("aria-modal");
    await expect(page.getByTestId("draft-sync-failed")).toHaveCount(0);

    // The assertion that carries this test's name is the last one, not the one
    // above: while the conflict is open the banner is not rendered whatever the
    // failure flag says. Removing applyConflict's `setSyncFailure(key, false)`
    // leaves the one above green and fails the last one, because resolving the
    // conflict lets the uncleared failure surface again.
    await page.getByTestId("draft-conflict-use-server").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(
      "Server version after the transport failure."
    );
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    await expect(page.getByTestId("draft-sync-failed")).toHaveCount(0);
  });

  test("a dangling server attachment becomes an explicit choice and either choice can repair it", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "The server text remains recoverable.",
      attachmentReferences: [{ attachmentId: "missing_attachment" }],
      attachments: [{
        id: "missing_attachment", ordinal: 0, name: "missing.pdf",
        mediaType: "application/pdf", size: 12, kind: "file",
        attachmentId: "missing_attachment",
      }],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }]]);
    const state = await openChat(page, {
      sharedDrafts,
      invalidDraftAttachmentRead: true,
    });

    await expect(page.getByTestId("draft-conflict-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    await page.getByTestId("draft-conflict-use-server").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(
      "The server text remains recoverable."
    );
    await expect.poll(() => state.drafts.get(CONVERSATION)?.revision).toBe(2);
    expect(state.drafts.get(CONVERSATION)?.attachmentReferences).toEqual([]);
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    await expect(page.getByTestId("draft-sync-failed")).toHaveCount(0);
  });

  test("a malformed PUT conflict preserves local input as a retryable sync failure", async ({ page }) => {
    const state = await openChat(page);
    await expect.poll(state.draftReadCount).toBeGreaterThan(0);
    await page.waitForTimeout(100);
    await page.route(`**/api/products/chat/drafts/${CONVERSATION}`, async (route) => {
      if (route.request().method() === "PUT") {
        return route.fulfill({ status: 409, body: "not-json" });
      }
      return route.fallback();
    });

    const local = "Malformed conflict cannot erase this local question.";
    await page.getByTestId("chat-textarea").fill(local);
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(local);
  });

  test("a successful GET without an explicit draft envelope preserves local input", async ({ page }) => {
    const state = await openChat(page, {
      holdDraftHydrate: true,
      malformedDraftRead: true,
    });
    await expect.poll(state.draftHydrateStarted).toBe(true);
    const local = "A 200 without draft evidence cannot replace this question.";
    await page.getByTestId("chat-textarea").fill(local);
    state.releaseDraftHydrate();

    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(local);
  });

  test("a wrong-scope draft response cannot overwrite the active local question", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: SECOND_CONVERSATION,
      text: "This response belongs to another Chat.",
      attachmentReferences: [],
      attachments: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }]]);
    const state = await openChat(page, { sharedDrafts, holdDraftHydrate: true });
    await expect.poll(state.draftHydrateStarted).toBe(true);
    const local = "Keep this active Chat's local question.";
    await page.getByTestId("chat-textarea").fill(local);
    state.releaseDraftHydrate();

    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(local);
  });

  test("a malformed DELETE conflict remains a retryable failure, not a server choice", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "Remove this draft only after a valid acknowledgement.",
      attachmentReferences: [],
      attachments: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }]]);
    await openChat(page, { sharedDrafts });
    const textarea = page.getByTestId("chat-textarea");
    await expect(textarea).toHaveValue(
      "Remove this draft only after a valid acknowledgement."
    );
    await page.route(`**/api/products/chat/drafts/${CONVERSATION}`, async (route) => {
      if (route.request().method() === "DELETE") {
        return route.fulfill({
          status: 409,
          json: { code: "CHAT_DRAFT_REVISION_CONFLICT" },
        });
      }
      return route.fallback();
    });

    await textarea.fill("");
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    await expect(textarea).toHaveValue("");
  });

  test("a PUT success with a different snapshot is not accepted as durable", async ({ page }) => {
    const state = await openChat(page);
    await expect.poll(state.draftReadCount).toBeGreaterThan(0);
    await page.waitForTimeout(100);
    await page.route(`**/api/products/chat/drafts/${CONVERSATION}`, async (route) => {
      if (route.request().method() === "PUT") {
        const now = "2026-09-13T00:00:00.000Z";
        return route.fulfill({ json: { draft: {
          scopeKey: CONVERSATION,
          text: "A different server snapshot.",
          attachmentReferences: [],
          attachments: [],
          revision: 1,
          createdAt: now,
          updatedAt: now,
        } } });
      }
      return route.fallback();
    });
    const local = "Only this exact local snapshot may be acknowledged.";
    await page.getByTestId("chat-textarea").fill(local);
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(local);
  });

  test("a DELETE 200 response is not accepted as deletion evidence", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "Delete only on the exact endpoint acknowledgement.",
      attachmentReferences: [],
      attachments: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }]]);
    await openChat(page, { sharedDrafts });
    const textarea = page.getByTestId("chat-textarea");
    await expect(textarea).toHaveValue(
      "Delete only on the exact endpoint acknowledgement."
    );
    await page.route(`**/api/products/chat/drafts/${CONVERSATION}`, async (route) => {
      if (route.request().method() === "DELETE") {
        return route.fulfill({ status: 200, json: {} });
      }
      return route.fallback();
    });

    await textarea.fill("");
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await expect(textarea).toHaveValue("");
  });

  test("a successful edit supersedes an older persistence failure retry", async ({ page }) => {
    const sharedDrafts = new Map<string, DraftFixture>();
    const state = await openChat(page, {
      sharedDrafts,
      draftFailurePlan: [{ method: "PUT", scopeKey: CONVERSATION }],
    });
    const textarea = page.getByTestId("chat-textarea");
    await textarea.fill("First snapshot fails.");
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();

    await textarea.fill("Second snapshot succeeds and owns the retry schedule.");
    await expect.poll(() => state.draftRequests().filter(
      ({ method, scopeKey }) => method === "PUT" && scopeKey === CONVERSATION
    ).length).toBe(2);
    await expect(page.getByTestId("draft-sync-failed")).toHaveCount(0);
    await page.waitForTimeout(1_100);

    expect(state.draftRequests().filter(
      ({ method, scopeKey }) => method === "PUT" && scopeKey === CONVERSATION
    )).toHaveLength(2);
    expect(sharedDrafts.get(CONVERSATION)?.revision).toBe(1);
    expect(sharedDrafts.get(CONVERSATION)?.text).toBe(
      "Second snapshot succeeds and owns the retry schedule."
    );
  });

  test("a mutation failing after navigation cannot recreate its cancelled retry", async ({ page }) => {
    const state = await openChat(page, {
      holdNextDraftMutation: true,
      draftFailurePlan: [{ method: "PUT", scopeKey: CONVERSATION }],
    });
    await page.getByTestId("chat-textarea").fill("The late failure stays manual.");
    await expect.poll(state.draftMutationStarted).toBe(true);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect.poll(() => page.evaluate(() =>
      window.sessionStorage.getItem("tomverse_active_chat_id")
    )).toBe(SECOND_CONVERSATION);
    state.releaseDraftMutation();
    await expect.poll(state.draftFailuresReturned).toBe(1);
    await page.waitForTimeout(100);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("draft-sync-failed")).toBeVisible();
    await page.waitForTimeout(1_100);

    expect(state.draftRequests().filter(
      ({ method, scopeKey }) => method === "PUT" && scopeKey === CONVERSATION
    )).toHaveLength(1);
  });

  test("authenticated Chat restores a text-and-attachment draft after reload without an answer POST", async ({ page }) => {
    const state = await openChat(page);
    await mockAttachmentUpload(page);
    await attachDraftFile(page);
    await expect(page.getByTestId("attachment-complete")).toContainText("recovery.pdf");
    await page.getByTestId("chat-textarea").fill("Keep this exact unsent question.");
    await expect.poll(() => state.drafts.get(CONVERSATION)?.revision ?? 0).toBeGreaterThan(0);
    const stored = state.drafts.get(CONVERSATION)!;
    // The real endpoint derives this safe metadata from the owned upload row;
    // the draft PUT intentionally sent only its opaque id.
    stored.attachments = stored.attachments.map((attachment) => ({
      ...attachment,
      name: "recovery.pdf",
      mediaType: "application/pdf",
      size: createQaPdfBuffer().byteLength,
      kind: "file",
    }));
    expect(await persistentChatPostCount(page)).toBe(0);

    await page.reload();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(
      "Keep this exact unsent question."
    );
    await expect(page.getByTestId("attachment-complete")).toContainText("recovery.pdf");
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a late hydrate with a different server draft latches conflict without overwriting or autosaving local edits", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "Remote draft captured when hydration began.",
      attachmentReferences: [],
      attachments: [],
      revision: 4,
      createdAt: now,
      updatedAt: now,
    }]]);
    const state = await openChat(page, { sharedDrafts, holdDraftHydrate: true });
    await expect.poll(state.draftHydrateStarted).toBe(true);
    const local = "Local edit made while hydration was delayed.";
    await page.getByTestId("chat-textarea").fill(local);
    state.releaseDraftHydrate();

    await expect(page.getByTestId("draft-conflict-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(local);
    await page.waitForTimeout(700);
    expect(state.writes.filter((write) => write.method === "PUT")).toHaveLength(0);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a late hydrate recognizes the same upload despite a different client attachment id", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "",
      attachmentReferences: [{ uploadId: "upl-qa-1" }],
      attachments: [{
        // The public draft contract uses the opaque reference as its id. The
        // locally selected file still has a different client-only id, so this
        // exercises identity matching by uploadId without inventing a server
        // response that production can never emit.
        id: "upl-qa-1",
        ordinal: 0,
        name: "recovery.pdf",
        mediaType: "application/pdf",
        size: createQaPdfBuffer().byteLength,
        kind: "file",
        uploadId: "upl-qa-1",
      }],
      revision: 4,
      createdAt: now,
      updatedAt: now,
    }]]);
    const state = await openChat(page, { sharedDrafts, holdDraftHydrate: true });
    await expect.poll(state.draftHydrateStarted).toBe(true);
    await mockAttachmentUpload(page);
    await attachDraftFile(page);
    await expect(page.getByTestId("attachment-complete")).toContainText("recovery.pdf");

    state.releaseDraftHydrate();
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    await page.getByTestId("chat-textarea").fill("Stable upload identity keeps the CAS revision.");
    await expect.poll(() => sharedDrafts.get(CONVERSATION)?.revision).toBe(5);
    expect(sharedDrafts.get(CONVERSATION)?.attachmentReferences).toEqual([
      { uploadId: "upl-qa-1" },
    ]);
    expect(state.writes.filter((write) => write.method === "PUT")).toHaveLength(1);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("two tabs race one draft revision; the stale tab gets 409 and keeps its local question", async ({ page, context }) => {
    const first = await openChat(page);
    const stalePage = await context.newPage();
    const stale = await openChat(stalePage, { sharedDrafts: first.drafts });
    const firstTextarea = page.getByTestId("chat-textarea");
    const staleTextarea = stalePage.getByTestId("chat-textarea");

    // Both tabs hydrated revision 0. The first tab wins revision 1; the
    // second tab still writes expectedRevision=0 and is refused.
    await firstTextarea.fill("First tab owns revision one.");
    await expect.poll(() => first.drafts.get(CONVERSATION)?.revision).toBe(1);
    await staleTextarea.fill("Stale tab local text must survive the conflict.");
    await expect(stalePage.getByTestId("draft-conflict-dialog")).toBeVisible();
    await expect(staleTextarea).toHaveValue(
      "Stale tab local text must survive the conflict."
    );
    const writesAtConflict = stale.writes.filter(
      (write) => write.method === "PUT" && write.path.endsWith(`/drafts/${CONVERSATION}`)
    ).length;
    await staleTextarea.fill("Edited again, but still explicitly unresolved.");
    await page.waitForTimeout(700);
    expect(stale.writes.filter(
      (write) => write.method === "PUT" && write.path.endsWith(`/drafts/${CONVERSATION}`)
    )).toHaveLength(writesAtConflict);
    await stalePage.getByTestId("chat-send-button").click({ force: true });
    await stalePage.waitForTimeout(300);
    expect(await persistentChatPostCount(stalePage)).toBe(0);
    await expect(stalePage.getByTestId("draft-conflict-dialog")).toBeVisible();
    expect(first.drafts.get(CONVERSATION)?.text).toBe(
      "First tab owns revision one."
    );
    await stalePage.getByTestId("draft-conflict-overwrite-local").click();
    await expect.poll(() => first.drafts.get(CONVERSATION)?.text).toBe(
      "Edited again, but still explicitly unresolved."
    );
    await expect(stalePage.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    expect(await persistentChatPostCount(stalePage)).toBe(0);
  });

  test("choosing the server draft replaces the stale tab without another PUT", async ({ page, context }) => {
    const first = await openChat(page);
    const stalePage = await context.newPage();
    const stale = await openChat(stalePage, { sharedDrafts: first.drafts });
    await page.getByTestId("chat-textarea").fill("The server-side winner.");
    await expect.poll(() => first.drafts.get(CONVERSATION)?.revision).toBe(1);
    await stalePage.getByTestId("chat-textarea").fill("The stale local draft.");
    await expect(stalePage.getByTestId("draft-conflict-dialog")).toBeVisible();
    const writesBeforeChoice = stale.writes.length;

    await stalePage.getByTestId("draft-conflict-use-server").click();
    await expect(stalePage.getByTestId("chat-textarea")).toHaveValue(
      "The server-side winner."
    );
    await stalePage.waitForTimeout(700);
    expect(stale.writes).toHaveLength(writesBeforeChoice);
  });

  test("send waits for a pending autosave 409 and cannot bypass the unresolved conflict", async ({ page }) => {
    const now = "2026-09-13T00:00:00.000Z";
    const sharedDrafts = new Map<string, DraftFixture>([[CONVERSATION, {
      scopeKey: CONVERSATION,
      text: "Hydrated revision one.",
      attachmentReferences: [],
      attachments: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }]]);
    const state = await openChat(page, {
      sharedDrafts,
      holdNextDraftMutation: true,
    });
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Hydrated revision one.");
    const local = "This write will lose its CAS race.";
    await page.getByTestId("chat-textarea").fill(local);
    await expect.poll(state.draftMutationStarted).toBe(true);
    sharedDrafts.set(CONVERSATION, {
      ...sharedDrafts.get(CONVERSATION)!,
      text: "A different tab now owns revision two.",
      revision: 2,
      updatedAt: "2026-09-13T00:00:02.000Z",
    });

    await page.getByTestId("chat-send-button").click();
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    state.releaseDraftMutation();

    await expect(page.getByTestId("draft-conflict-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(local);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a model switch while prepare waits for a draft PUT aborts before Message persistence", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, {
      holdNextDraftMutation: true,
      viewport,
    });
    const prompt = "The delayed exact draft belongs only to the original model.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await expect.poll(state.draftMutationStarted).toBe(true);
    await page.getByTestId("chat-send-button").click();
    await chooseModel(page, MODEL_B);
    state.releaseDraftMutation();

    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    await expect(page.getByText(
      "The conversation or model changed while preparing the answer. Check your question and send again.",
      { exact: true }
    )).toBeVisible();
    expect(state.writes.filter((write) => write.path.endsWith("/messages"))).toEqual([]);
    expect(await requests(page)).toHaveLength(0);
  });

  test("the client sends one frozen draftConsume with the user message before one answer dispatch", async ({ page }) => {
    const state = await openChat(page);
    await page.getByTestId("chat-textarea").fill("Consume this revision once.");
    await expect.poll(() => state.drafts.get(CONVERSATION)?.revision ?? 0).toBeGreaterThan(0);
    await page.getByTestId("chat-send-button").click();
    await drive(page, 0, "push", "One accepted answer.");
    await drive(page, 0, "finish");
    await expect(message(page, "One accepted answer.")).toBeVisible();

    const messageWrite = state.writes.find(
      (write) => write.path === `/api/conversations/${CONVERSATION}/messages`
    );
    expect(messageWrite?.body.draftConsume).toMatchObject({
      scopeKey: CONVERSATION,
    });
    expect(
      (messageWrite?.body.draftConsume as { expectedRevision: number }).expectedRevision
    ).toBeGreaterThan(0);
    const sourceRequestId = (messageWrite?.body.draftConsume as { requestId: string }).requestId;
    expect((messageWrite?.body.messages as Array<{ clientRequestId: string }>)[0].clientRequestId).toBe(sourceRequestId);
    const sourceMessageId = qaMessageId(CONVERSATION, sourceRequestId);
    expect(sourceMessageId).not.toBe(sourceRequestId);
    expect((await requests(page))[0].sourceUserMessageId).toBe(sourceMessageId);
    expect(state.drafts.has(CONVERSATION)).toBe(false);
    expect(await persistentChatPostCount(page)).toBe(1);
  });

  test("a committed Message whose HTTP response is lost is recovered once before provider dispatch", async ({ page }) => {
    const state = await openChat(page, { messageSaveResponseLostAfterCommit: true });
    const prompt = "The receipt proves this committed question.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();
    await expect.poll(state.messageReceiptStarted).toBe(true);
    await drive(page, 0, "push", "Recovered after the lost response.");
    await drive(page, 0, "finish");

    await expect(message(page, "Recovered after the lost response.")).toBeVisible();
    expect(state.drafts.has(CONVERSATION)).toBe(false);
    expect(state.conversations[0].messages.filter((item) => item.content === prompt)).toHaveLength(1);
    expect(await persistentProviderStreamCount(page)).toBe(1);
  });

  test("a gateway 504 with an unchanged receipt remains recovery locked", async ({ page }) => {
    const state = await openChat(page, {
      messageSaveFailure: true,
      messageSaveFailureStatus: 504,
    });
    const prompt = "The gateway cannot prove whether upstream took the lock.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();

    await expect.poll(state.messageReceiptStarted).toBe(true);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    const recoveryNotice = page.getByTestId("message-receipt-recovery-dialog");
    await expect(recoveryNotice).toBeVisible();
    await expect(recoveryNotice).toHaveAttribute("role", "alert");
    await expect(recoveryNotice).not.toHaveAttribute("aria-modal");
    expect(state.drafts.get(CONVERSATION)?.text).toBe(prompt);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a committed lost response across A-to-B-to-A clears A without stale navigation or dispatch", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, {
      messageSaveResponseLostAfterCommit: true,
      holdMessageReceipt: true,
      viewport,
    });
    const prompt = "Account A committed before its response was lost.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();
    await expect.poll(state.messageReceiptStarted).toBe(true);
    await switchToFixtureAccountB(page, state);
    await switchToFixtureAccountA(page, state);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");

    state.releaseMessageReceipt();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    expect(state.drafts.has(CONVERSATION)).toBe(false);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a completed 409 receipt across A-to-B-to-A restores A's authoritative revision", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, {
      messageSaveFailure: true,
      messageSaveFailureStatus: 409,
      holdMessageReceipt: true,
      viewport,
    });
    const prompt = "Account A rollback remains an explicit retry.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();
    await expect.poll(state.messageReceiptStarted).toBe(true);
    await switchToFixtureAccountB(page, state);
    await switchToFixtureAccountA(page, state);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");

    state.releaseMessageReceipt();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    expect(state.drafts.get(CONVERSATION)?.text).toBe(prompt);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a timed-out Message stays locked when its early receipt only sees the unchanged draft", async ({ page }) => {
    const state = await openChat(page, {
      holdMessageSaveBeforeTransaction: true,
      messageDeadlineMs: 50,
    });
    const prompt = "The original request may still take the lock later.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();
    await expect.poll(state.messageSaveStarted).toBe(true);
    await expect.poll(state.messageReceiptStarted).toBe(true);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    expect(await persistentChatPostCount(page)).toBe(0);

    // The original request commits after the receipt's unchanged observation.
    // The client must remain locked because unchanged was not authoritative
    // for a transport timeout.
    state.releaseMessageSave();
    await page.waitForTimeout(150);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    expect(state.drafts.has(CONVERSATION)).toBe(false);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("an unavailable receipt locks only account A and reload safely rehydrates its draft", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, {
      messageSaveFailure: true,
      messageReceiptUnavailable: true,
      viewport,
    });
    const prompt = "Account A needs an explicit recovery reload.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");

    await switchToFixtureAccountB(page, state);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toHaveCount(0);
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    await page.getByTestId("chat-textarea").fill("Account B remains editable.");

    await switchToFixtureAccountA(page, state);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await page.getByTestId("message-receipt-recovery-reload").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a Message response body stall is covered by the deadline and a committed receipt dispatches once", async ({ page }) => {
    const state = await openChat(page, {
      messageSaveBodyStall: true,
      messageDeadlineMs: 50,
    });
    const prompt = "The Message body never completes, but its transaction committed.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();

    await expect.poll(state.messageReceiptStarted).toBe(true);
    await drive(page, 0, "push", "The receipt recovered the body stall.");
    await drive(page, 0, "finish");
    await expect(message(page, "The receipt recovered the body stall.")).toBeVisible();
    expect(state.drafts.has(CONVERSATION)).toBe(false);
    expect(await persistentProviderStreamCount(page)).toBe(1);
  });

  test("a receipt response body stall reaches bounded recovery without provider dispatch", async ({ page }) => {
    const state = await openChat(page, {
      messageSaveFailure: true,
      messageSaveFailureStatus: 504,
      messageReceiptBodyStall: true,
      messageDeadlineMs: 50,
    });
    const prompt = "Neither gateway response body proves the Message outcome.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();

    await expect.poll(state.messageReceiptStarted).toBe(true);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("malformed Message and receipt success bodies remain indeterminate", async ({ page }) => {
    const state = await openChat(page, {
      messageSaveResponseBody: { success: true, created: 1, attachments: [] },
      messageReceiptResponseBody: { outcome: "committed", attachments: null },
    });
    const prompt = "A 2xx without draftConsumed is not transaction evidence.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();

    await expect.poll(state.messageReceiptStarted).toBe(true);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("an invalid committed attachment receipt cannot consume the local draft or dispatch", async ({ page }) => {
    const state = await openChat(page, {
      messageSaveResponseBody: {
        success: true, created: 1, draftConsumed: true, attachments: [],
      },
      messageReceiptResponseBody: {
        outcome: "committed",
        attachments: [{
          id: "", ordinal: 0, name: "recovery.pdf",
          mediaType: "application/pdf", size: 12, kind: "file",
        }],
      },
    });
    await mockAttachmentUpload(page);
    await attachDraftFile(page);
    await expect(page.getByTestId("attachment-complete")).toContainText("recovery.pdf");
    await page.getByTestId("chat-textarea").fill("The committed receipt has an invalid binding.");
    await page.getByTestId("chat-send-button").click();

    await expect.poll(state.messageReceiptStarted).toBe(true);
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("text and attachment sends persist and dispatch one whitespace-canonical snapshot", async ({ page }) => {
    const state = await openChat(page);
    await mockAttachmentUpload(page);
    await attachDraftFile(page);
    await expect(page.getByTestId("attachment-complete")).toContainText("recovery.pdf");
    await page.getByTestId("chat-textarea").fill("  Canonical attachment question.  \n");
    await page.getByTestId("chat-send-button").click();
    await drive(page, 0, "push", "Canonical answer.");
    await drive(page, 0, "finish");
    await expect(message(page, "Canonical answer.")).toBeVisible();

    const draftPuts = state.writes.filter(
      (write) => write.method === "PUT" && write.path.endsWith(`/drafts/${CONVERSATION}`)
    );
    expect(draftPuts.at(-1)?.body.text).toBe("Canonical attachment question.");
    const messageWrite = state.writes.find(
      (write) => write.path === `/api/conversations/${CONVERSATION}/messages`
    );
    expect((messageWrite?.body.messages as Array<{ content: string }>)[0].content).toBe(
      "Canonical attachment question."
    );
    const providerMessages = (await requests(page))[0].messages as Array<{
      role: string;
      content: string;
    }>;
    expect(providerMessages.at(-1)).toMatchObject({
      role: "user",
      content: "Canonical attachment question.",
    });
  });

  test("a text-only send uses the same trimmed snapshot for draft, Message, and provider", async ({ page }) => {
    const state = await openChat(page);
    await page.getByTestId("chat-textarea").fill("\n  Canonical text-only question.\t ");
    await page.getByTestId("chat-send-button").click();
    await drive(page, 0, "push", "Text-only answer.");
    await drive(page, 0, "finish");

    const draftPuts = state.writes.filter(
      (write) => write.method === "PUT" && write.path.endsWith(`/drafts/${CONVERSATION}`)
    );
    expect(draftPuts.at(-1)?.body.text).toBe("Canonical text-only question.");
    const messageWrite = state.writes.find(
      (write) => write.path === `/api/conversations/${CONVERSATION}/messages`
    );
    expect((messageWrite?.body.messages as Array<{ content: string }>)[0].content).toBe(
      "Canonical text-only question."
    );
    const providerMessages = (await requests(page))[0].messages as Array<{
      role: string;
      content: string;
    }>;
    expect(providerMessages.at(-1)?.content).toBe("Canonical text-only question.");
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
  });

  // The server consumes a draft only when the Message bytes equal it. A new
  // Auto Chat froze the raw composer text but saved the trimmed Message, so a
  // trailing IME newline was refused with 409 and every such send ended in
  // receipt recovery ("Confirm this saved question").
  test("a new Auto Chat freezes and saves one trimmed snapshot for draft, Message, and provider", async ({ page }) => {
    const state = await openChat(page, { fresh: true, autoSelectionOffered: true });
    await expect(page.getByTestId("composer-auto-routing-toggle"))
      .toHaveAttribute("aria-checked", "true");
    await page.getByTestId("chat-textarea").fill("\n  Canonical new Auto question.\n");
    await page.getByTestId("chat-send-button").click();
    await drive(page, 0, "push", "New Auto answer.");
    await drive(page, 0, "finish");
    await expect(message(page, "New Auto answer.")).toBeVisible();
    await expect(page.getByTestId("message-receipt-recovery-dialog")).toHaveCount(0);

    const messageWrite = state.writes.find(
      (write) => write.method === "POST" &&
        write.path === "/api/conversations/qa-chat-created/messages"
    );
    expect((messageWrite?.body.draftConsume as { scopeKey?: string })?.scopeKey).toBe("new");
    const draftPuts = state.writes.filter(
      (write) => write.method === "PUT" && write.path.endsWith("/drafts/new")
    );
    expect(draftPuts.at(-1)?.body.text).toBe("Canonical new Auto question.");
    expect((messageWrite?.body.messages as Array<{ content: string }>)[0].content).toBe(
      "Canonical new Auto question."
    );
    const providerMessages = (await requests(page))[0].messages as Array<{
      role: string;
      content: string;
    }>;
    expect(providerMessages.at(-1)?.content).toBe("Canonical new Auto question.");
    // The sent question leaves the composer.
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
  });

  for (const chatAppearance of ["classic", "studio"] as const) {
    test(`a sent question leaves the ${chatAppearance} composer in new and stored Auto Chats`, async ({ page }) => {
      await openChat(page, { fresh: true, autoSelectionOffered: true, chatAppearance });
      await expect(page.getByTestId("composer-auto-routing-toggle"))
        .toHaveAttribute("aria-checked", "true");
      await page.getByTestId("chat-textarea").fill("First Auto question.\n");
      await page.getByTestId("chat-send-button").click();
      await drive(page, 0, "push", "First Auto answer.");
      await drive(page, 0, "finish");
      await expect(message(page, "First Auto answer.")).toBeVisible();
      await expect(page.getByTestId("chat-textarea")).toHaveValue("");

      await page.getByTestId("chat-textarea").fill("Second Auto question.");
      await page.getByTestId("chat-send-button").click();
      await drive(page, 1, "push", "Second Auto answer.");
      await drive(page, 1, "finish");
      await expect(message(page, "Second Auto answer.")).toBeVisible();
      await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    });
  }

  // Preparing a send (image intent, Refiner, saving) can take many seconds.
  // The question is echoed above meanwhile; the composer must not also hold
  // it, or the send looks ignored.
  for (const chatAppearance of ["classic", "studio"] as const) {
    test(`the ${chatAppearance} composer is empty while a sent question is still being saved`, async ({ page }) => {
      const state = await openChat(page, { holdMessageSaveBeforeTransaction: true, chatAppearance });
      const prompt = "Wait for the slow save.";
      await page.getByTestId("chat-textarea").fill(prompt);
      await page.getByTestId("chat-send-button").click();
      await expect.poll(state.messageSaveStarted).toBe(true);
      await expect(page.getByTestId("chat-send-echo")).toContainText(prompt);
      await expect(page.getByTestId("chat-textarea")).toHaveValue("");

      state.releaseMessageSave();
      await drive(page, 0, "push", "Saved slowly.");
      await drive(page, 0, "finish");
      await expect(message(page, "Saved slowly.")).toBeVisible();
      await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    });
  }

  test("a duplicate live request adopts the durable attempt response without opening a second stream", async ({ page }) => {
    await openChat(page, { durableAttemptResponse: true });
    await page.getByTestId("chat-textarea").fill("Attach to the one durable attempt.");
    await page.getByTestId("chat-send-button").click();

    await expect(message(page, "The already-running attempt completed once.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    expect(await persistentChatPostCount(page)).toBe(1);
    expect(await requests(page)).toHaveLength(1);
  });

  test("a post-claim context collision retries with a fresh assistant id and reaches one provider stream", async ({ page }) => {
    await openChat(page, {
      responseErrorOnceCode: "CHAT_CONTEXT_BUNDLE_STALE",
      responseErrorOnceDetails: {
        requiresPreflight: true,
        refusalReason: "already_consumed",
      },
      contextBundles: ["qa-consumed-context-bundle", "qa-fresh-context-bundle"],
    });
    await page.getByTestId("chat-textarea").fill("Recover this claimed collision once.");
    await page.getByTestId("chat-send-button").click();
    await drive(page, 1, "push", "Recovered with one provider invocation.");
    await drive(page, 1, "finish");
    await expect(message(page, "Recovered with one provider invocation.")).toBeVisible();

    const sent = await requests(page);
    expect(sent).toHaveLength(2);
    expect(sent[0].assistantMessageId).not.toBe(sent[1].assistantMessageId);
    expect(sent[0].contextBundle).toBe("qa-consumed-context-bundle");
    expect(sent[0].sourceUserMessageId).toBe(sent[1].sourceUserMessageId);
    expect(sent[1].contextBundle).toBe("qa-fresh-context-bundle");
    expect(await persistentProviderStreamCount(page)).toBe(1);
  });

  test("a failed later history page stays unloaded until retry restores the complete send context", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `history-user-${index}`, role: "user", content: `Saved question ${index + 1}.` },
      { id: `history-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Saved answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      viewport: MOBILE_VIEWPORT,
      messages: savedMessages,
      historyPageFailureOnCursorRead: 1,
    });

    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await expect(message(page, "Saved question 1.")).toHaveCount(0);
    await expect(message(page, "Saved answer 26.")).toHaveCount(0);
    await submitComposer(page, "Use the whole saved conversation.", MOBILE_VIEWPORT.width);
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);

    await page.getByTestId("chat-history-load-retry").click();
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await expect(page.getByTestId("chat-history-load-error")).toHaveCount(0);
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Use the whole saved conversation.");
    await submitComposer(page, "Use the whole saved conversation.", MOBILE_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const outgoing = (await requests(page))[0].messages as Array<{ id?: string; content: unknown }>;
    expect(outgoing.slice(0, savedMessages.length).map((item) => item.id))
      .toEqual(savedMessages.map((item) => item.id));
    expect(outgoing.at(-1)?.content).toBe("Use the whole saved conversation.");
    expect(state.historyReads.some((read) => read.includes("cursor=history-answer-24"))).toBe(true);
    await drive(page, 0, "push", "Answer with complete history.");
    await drive(page, 0, "finish");
  });

  test("an in-flight history page does not announce a load failure before it fails", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `history-user-${index}`, role: "user", content: `Saved question ${index + 1}.` },
      { id: `history-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Saved answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      messages: savedMessages,
      historyPageFailureOnCursorRead: 1,
      holdHistoryPageFailure: true,
    });
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    await expect(page.getByTestId("chat-panel-loading")).toBeVisible();
    await expect(page.getByTestId("chat-send-button")).toBeDisabled();
    await submitComposer(page, "Wait until loading completes.", DESKTOP_VIEWPORT.width);
    await page.waitForTimeout(150);
    await expect(page.getByTestId("app-toast").filter({ hasText: "Your conversations are safe." }))
      .toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);

    state.releaseHistoryPageFailure();
    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await submitComposer(page, "Wait until loading completes.", DESKTOP_VIEWPORT.width);
    await expect(page.getByTestId("app-toast").filter({ hasText: "Your conversations are safe." }))
      .toBeVisible();
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a cached transcript cannot bypass a failed later-page refresh", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `history-user-${index}`, role: "user", content: `Saved question ${index + 1}.` },
      { id: `history-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Saved answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      viewport: DESKTOP_VIEWPORT,
      messages: savedMessages,
      historyPageFailureOnCursorRead: 2,
    });
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${SECOND_CONVERSATION}"]`).click();
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${CONVERSATION}"]`).click();

    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await expect(message(page, "Saved question 1.")).toHaveCount(0);
    await submitComposer(page, "Do not send partial cached history.", DESKTOP_VIEWPORT.width);
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);

    await page.getByTestId("chat-history-load-retry").click();
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Do not send partial cached history.");
    await submitComposer(page, "Do not send partial cached history.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const outgoing = (await requests(page))[0].messages as Array<{ id?: string; content: unknown }>;
    expect(outgoing.slice(0, savedMessages.length).map((item) => item.id))
      .toEqual(savedMessages.map((item) => item.id));
    expect(outgoing.at(-1)?.content).toBe("Do not send partial cached history.");
    await drive(page, 0, "finish");
  });

  test("a global Chat send rechecks history after async preparation and viewport remount", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `history-user-${index}`, role: "user", content: `Saved question ${index + 1}.` },
      { id: `history-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Saved answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      messages: savedMessages,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
      holdContextBundleOnce: true,
    });
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await submitComposer(page, "Wait for the refreshed full history.", DESKTOP_VIEWPORT.width);
    await expect.poll(state.contextBundleStarted).toBe(true);
    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(page.getByTestId("mobile-chat-shell")).toBeVisible();
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await expect(page.getByTestId("desktop-chat-shell")).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);

    state.releaseContextBundle();
    await expect.poll(state.contextBundleResponseSettled).toBe(true);
    await expect(page.getByTestId("app-toast").filter({ hasText: "Your conversations are safe." }))
      .toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);
    state.releaseHistoryPageFailure();
    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Wait for the refreshed full history.");

    await page.getByTestId("chat-history-load-retry").click();
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await submitComposer(page, "Wait for the refreshed full history.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const outgoing = (await requests(page))[0].messages as Array<{ id?: string; content?: unknown }>;
    expect(outgoing.slice(0, savedMessages.length).map((item) => item.id))
      .toEqual(savedMessages.map((item) => item.id));
    await drive(page, 0, "finish");
  });

  test("a committed Chat Message survives a history refresh started during its POST", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `history-user-${index}`, role: "user", content: `Saved question ${index + 1}.` },
      { id: `history-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Saved answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      messages: savedMessages,
      holdMessageSaveBeforeTransaction: true,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
    });
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await submitComposer(page, "Finish the accepted request after the remount.", DESKTOP_VIEWPORT.width);
    await expect.poll(state.messageSaveStarted).toBe(true);
    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(page.getByTestId("mobile-chat-shell")).toBeVisible();
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await expect(page.getByTestId("desktop-chat-shell")).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);

    state.releaseMessageSave();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    expect(await persistentChatPostCount(page)).toBe(0);
    state.releaseHistoryPageFailure();
    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await page.getByTestId("chat-history-load-retry").click();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const outgoing = (await requests(page))[0].messages as Array<{ id?: string; content?: unknown }>;
    expect(outgoing.slice(0, savedMessages.length).map((item) => item.id))
      .toEqual(savedMessages.map((item) => item.id));
    expect(outgoing.filter((item) => item.id === savedMessages.at(-1)?.id)).toHaveLength(1);
    expect(outgoing.filter((item) => item.content === "Finish the accepted request after the remount."))
      .toHaveLength(1);
    await expect(message(page, "Finish the accepted request after the remount.")).toHaveCount(1);
    await drive(page, 0, "finish");
  });

  test("an undispatched saved Chat Message is reported only on its originating conversation", async ({ page }, testInfo) => {
    const isMobileProject = testInfo.project.name.includes("mobile");
    const viewport = isMobileProject
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const remountViewport = isMobileProject
      ? DESKTOP_VIEWPORT
      : MOBILE_VIEWPORT;
    const activeShell = page.getByTestId(isMobileProject ? "mobile-chat-shell" : "desktop-chat-shell");
    const remountShell = page.getByTestId(isMobileProject ? "desktop-chat-shell" : "mobile-chat-shell");
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `abandoned-user-${index}`, role: "user", content: `Abandoned question ${index + 1}.` },
      { id: `abandoned-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Abandoned answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const prompt = "Keep the accepted turn tied to this conversation.";
    const state = await openChat(page, {
      viewport,
      messages: savedMessages,
      holdMessageSaveBeforeTransaction: true,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
    });
    await expect(message(page, "Abandoned answer 26.")).toBeVisible();
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveStarted).toBe(true);
    await page.setViewportSize(remountViewport);
    await expect(remountShell).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    await page.setViewportSize(viewport);
    await expect(activeShell).toBeVisible();

    state.releaseMessageSave();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    expect(await persistentChatPostCount(page)).toBe(0);
    state.releaseHistoryPageFailure();
    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);

    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toBeVisible();
    await expect(message(page, prompt)).toHaveCount(1);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(1);
    await page.reload();
    await expect(message(page, prompt)).toHaveCount(1);
    expect(await persistentChatPostCount(page)).toBe(0);
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toHaveCount(0);
  });

  test("a full Chat unmount preserves one saved-undispatched notice for the same conversation", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const isMobileProject = testInfo.project.name.includes("mobile");
    const viewport = isMobileProject
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const remountViewport = isMobileProject
      ? DESKTOP_VIEWPORT
      : MOBILE_VIEWPORT;
    const activeShell = page.getByTestId(isMobileProject ? "mobile-chat-shell" : "desktop-chat-shell");
    const remountShell = page.getByTestId(isMobileProject ? "desktop-chat-shell" : "mobile-chat-shell");
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `unmount-user-${index}`, role: "user", content: `Unmount question ${index + 1}.` },
      { id: `unmount-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Unmount answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const prompt = "Keep this durable turn across a full Chat unmount.";
    const state = await openChat(page, {
      viewport,
      messages: savedMessages,
      holdMessageSaveBeforeTransaction: true,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
    });
    await expect(message(page, "Unmount answer 26.")).toBeVisible();
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveStarted).toBe(true);
    await page.setViewportSize(remountViewport);
    await expect(remountShell).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    await page.setViewportSize(viewport);
    await expect(activeShell).toBeVisible();
    state.releaseMessageSave();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    expect(await persistentChatPostCount(page)).toBe(0);

    if (await page.getByTestId("mobile-chat-shell").isVisible()) {
      await page.getByTestId("mobile-sidebar-open").click();
      await expect(page.getByTestId("mobile-sidebar-drawer")).toBeVisible();
    }
    await page.getByTestId("account-menu-trigger").click();
    await page.getByTestId("account-email-updates").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/settings/notifications");
    state.releaseHistoryPageFailure();
    await page.getByTestId("settings-return-to-chat").click();
    await expect(page.getByTestId("chat-textarea")).toBeVisible();
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    await expect(message(page, prompt)).toHaveCount(1);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("re-clicking the active Chat row preserves and consumes its saved-undispatched notice once", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const isMobileProject = testInfo.project.name.includes("mobile");
    const viewport = isMobileProject
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const remountViewport = isMobileProject
      ? DESKTOP_VIEWPORT
      : MOBILE_VIEWPORT;
    const activeShell = page.getByTestId(isMobileProject ? "mobile-chat-shell" : "desktop-chat-shell");
    const remountShell = page.getByTestId(isMobileProject ? "desktop-chat-shell" : "mobile-chat-shell");
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `reclick-user-${index}`, role: "user", content: `Re-click question ${index + 1}.` },
      { id: `reclick-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Re-click answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const prompt = "Keep this durable turn when the active row is clicked again.";
    const state = await openChat(page, {
      viewport,
      messages: savedMessages,
      holdMessageSaveBeforeTransaction: true,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
    });
    await expect(message(page, "Re-click answer 26.")).toBeVisible();
    await page.evaluate(() => {
      const tracker = window as unknown as { __qaSavedNoticeEvents: string[] };
      tracker.__qaSavedNoticeEvents = [];
      window.addEventListener("tomverse:toast", (event) => {
        const text = (event as CustomEvent<{ message?: string }>).detail?.message;
        if (text) tracker.__qaSavedNoticeEvents.push(text);
      });
    });
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveStarted).toBe(true);
    await page.setViewportSize(remountViewport);
    await expect(remountShell).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    await page.setViewportSize(viewport);
    await expect(activeShell).toBeVisible();
    state.releaseMessageSave();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);

    await chooseConversation(page, CONVERSATION);
    state.releaseHistoryPageFailure();
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    await chooseConversation(page, SECOND_CONVERSATION);
    await chooseConversation(page, CONVERSATION);
    await expect.poll(async () => (await page.evaluate(() =>
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
    )).filter((item) => savedNoticeCopy.test(item)).length).toBe(1);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("New Chat from a continuation preserves its armed saved-undispatched notice", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `continuation-user-${index}`, role: "user", content: `Continuation question ${index + 1}.` },
      { id: `continuation-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Continuation answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const prompt = "Keep this continuation turn after New Chat.";
    const state = await openChat(page, {
      viewport,
      continuation: true,
      selectedModels: [MODEL_A, MODEL_B],
      messages: savedMessages,
      holdBeforeModelSendAfterPayload: true,
    });
    await expect(message(page, "Continuation answer 26.")).toBeVisible();
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    await expect.poll(state.beforeModelSendStarted).toBe(true);

    await chooseNewChat(page);
    await expect.poll(() => new URL(page.url()).pathname).toBe("/review");
    await state.releaseBeforeModelSend();
    expect(await persistentChatPostCount(page)).toBe(0);
    await page.goto(`/continuations/${CONVERSATION}?lang=en`);
    await expect(page.getByTestId("chat-textarea")).toBeVisible();
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    expect(state.conversations[0]!.messages.filter((item) => item.content === prompt))
      .toHaveLength(1);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  for (const surface of ["review", "continuation"] as const) {
    test(`provider-start stays monotonic when a later ${surface} sibling panel cleans up`, async ({ page }, testInfo) => {
      const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
      const viewport = testInfo.project.name.includes("mobile")
        ? MOBILE_VIEWPORT
        : DESKTOP_VIEWPORT;
      const prompt = `One ${surface} panel starts this provider request before its sibling leaves.`;
      const state = await openChat(page, {
        viewport,
        legacyReview: surface === "review",
        continuation: surface === "continuation",
        selectedModels: [MODEL_A, MODEL_B],
        // A crosses provider-start; B is stopped at the shared preparation
        // boundary until navigation has run B's cleanup.
        holdBeforeModelSendAfterPayloadOnCall: 2,
      });
      await page.evaluate(() => {
        const tracker = window as unknown as { __qaSavedNoticeEvents: string[] };
        tracker.__qaSavedNoticeEvents = [];
        window.addEventListener("tomverse:toast", (event) => {
          const message = (event as CustomEvent<{ message?: string }>).detail?.message;
          if (message) tracker.__qaSavedNoticeEvents.push(message);
        });
      });

      await submitComposer(page, prompt, viewport.width);
      await expect.poll(state.beforeModelSendStarted).toBe(true);
      await expect.poll(() => persistentChatPostCount(page)).toBe(1);
      const providerRequests = await requests(page);
      expect(providerRequests).toHaveLength(1);
      expect(providerRequests[0]).toMatchObject({
        modelId: MODEL_A,
        conversationId: CONVERSATION,
      });
      expect(providerRequests[0].messages?.at(-1)?.content).toBe(prompt);

      if (surface === "continuation") {
        await chooseNewChat(page);
        await expect.poll(() => new URL(page.url()).pathname).toBe("/review");
      } else {
        await chooseConversation(page, SECOND_CONVERSATION);
        await expect(message(page, SECOND_ANSWER)).toBeVisible();
      }
      await state.releaseBeforeModelSend();

      await expect.poll(() => page.evaluate(() =>
        sessionStorage.getItem("tomverse_saved_question_not_sent_dispositions_v1")
      )).toBeNull();
      await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
        .toHaveCount(0);
      expect((await page.evaluate(() =>
        (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
      )).filter((item) => savedNoticeCopy.test(item))).toHaveLength(0);
      expect(await persistentChatPostCount(page)).toBe(1);
      await drive(page, 0, "finish");
    });
  }

  test("a late global Message commit response reports on the first return to its origin", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const prompt = "Keep this late durable turn with its original Chat.";
    const state = await openChat(page, {
      viewport,
      holdMessageSaveResponseAfterCommit: true,
    });

    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveCommitted).toBe(true);
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();

    state.releaseMessageSaveResponse();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    await expect.poll(() => page.evaluate(() =>
      sessionStorage.getItem("tomverse_saved_question_not_sent_dispositions_v1")
    )).not.toBeNull();
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);

    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toBeVisible();
    await expect(message(page, prompt)).toHaveCount(1);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(1);
  });

  test("a settled URL handoff does not suppress a later conversation's saved notice", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const prompt = "Keep B's accepted turn after leaving for C.";
    const state = await openChat(page, {
      viewport,
      unclassifiedThird: true,
      holdMessageSaveResponseAfterCommit: true,
    });
    await page.evaluate(() => {
      const tracker = window as unknown as { __qaSavedNoticeEvents: string[] };
      tracker.__qaSavedNoticeEvents = [];
      window.addEventListener("tomverse:toast", (event) => {
        const message = (event as CustomEvent<{ message?: string }>).detail?.message;
        if (message) tracker.__qaSavedNoticeEvents.push(message);
      });
    });

    // The server-rendered handoff is A. Once it has settled, the retained
    // client tree must not keep treating that frozen prop as a permanent
    // restriction on B's later disposition.
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveCommitted).toBe(true);
    await chooseConversation(page, UNCLASSIFIED_CONVERSATION);
    await expect(message(page, UNCLASSIFIED_ANSWER)).toBeVisible();

    state.releaseMessageSaveResponse();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    await expect.poll(() => page.evaluate(() =>
      sessionStorage.getItem("tomverse_saved_question_not_sent_dispositions_v1")
    )).not.toBeNull();
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    await expect.poll(async () => (await page.evaluate(() =>
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
    )).filter((item) => savedNoticeCopy.test(item)).length).toBe(1);
    await expect.poll(() => page.evaluate(() =>
      sessionStorage.getItem("tomverse_saved_question_not_sent_dispositions_v1")
    )).toBeNull();
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.conversations[1]!.messages.filter((item) => item.content === prompt))
      .toHaveLength(1);
  });

  test("cancelling a locked initial URL handoff releases later conversation notices", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const prompt = "B remains eligible after the locked A handoff is cancelled.";
    const state = await openChat(page, {
      viewport,
      lockedInitialConversation: true,
      unclassifiedThird: true,
      holdMessageSaveResponseAfterCommit: true,
    });

    await expect(page.getByRole("heading", { name: "Unlock" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveCommitted).toBe(true);
    await chooseConversation(page, UNCLASSIFIED_CONVERSATION);
    await expect(message(page, UNCLASSIFIED_ANSWER)).toBeVisible();

    state.releaseMessageSaveResponse();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.conversations[1]!.messages.filter((item) => item.content === prompt))
      .toHaveLength(1);
  });

  test("a missing initial URL handoff releases later conversation notices", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const prompt = "B remains eligible after the missing URL handoff ends.";
    const state = await openChat(page, {
      viewport,
      initialConversationId: "qa-missing-or-unowned",
      unclassifiedThird: true,
      holdMessageSaveResponseAfterCommit: true,
    });

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveCommitted).toBe(true);
    await chooseConversation(page, UNCLASSIFIED_CONVERSATION);
    await expect(message(page, UNCLASSIFIED_ANSWER)).toBeVisible();

    state.releaseMessageSaveResponse();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.conversations[1]!.messages.filter((item) => item.content === prompt))
      .toHaveLength(1);
  });

  test("a late Review global commit after A-to-B-to-A records one notice without dispatch", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const prompt = "Keep this late Review composer turn undispatched.";
    const state = await openChat(page, {
      viewport,
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      holdMessageSaveResponseAfterCommit: true,
    });
    await page.evaluate(() => {
      const tracker = window as unknown as { __qaSavedNoticeEvents: string[] };
      tracker.__qaSavedNoticeEvents = [];
      window.addEventListener("tomverse:toast", (event) => {
        const message = (event as CustomEvent<{ message?: string }>).detail?.message;
        if (message) tracker.__qaSavedNoticeEvents.push(message);
      });
    });

    await submitComposer(page, prompt, viewport.width);
    await expect.poll(state.messageSaveCommitted).toBe(true);
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await chooseConversation(page, CONVERSATION);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();

    state.releaseMessageSaveResponse();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
    await expect(page.getByTestId("app-toast").filter({ hasText: savedNoticeCopy }))
      .toBeVisible();
    await expect.poll(async () => (await page.evaluate(() =>
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
    )).filter((item) => savedNoticeCopy.test(item)).length).toBe(1);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect((await requests(page)).every((request) =>
      request.messages?.every((item) => item.content !== prompt) ?? true
    )).toBe(true);
    expect(state.conversations[0]!.messages.filter((item) => item.content === prompt))
      .toHaveLength(1);
  });

  test("cancelling a locked conversation selection does not abandon the current saved turn", async ({ page }, testInfo) => {
    const isMobileProject = testInfo.project.name.includes("mobile");
    const viewport = isMobileProject
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const remountViewport = isMobileProject
      ? DESKTOP_VIEWPORT
      : MOBILE_VIEWPORT;
    const activeShell = page.getByTestId(isMobileProject ? "mobile-chat-shell" : "desktop-chat-shell");
    const remountShell = page.getByTestId(isMobileProject ? "desktop-chat-shell" : "mobile-chat-shell");
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `locked-user-${index}`, role: "user", content: `Locked question ${index + 1}.` },
      { id: `locked-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Locked answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      viewport,
      messages: savedMessages,
      lockedSecondConversation: true,
      holdMessageSaveBeforeTransaction: true,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
    });
    await submitComposer(page, "A saved turn remains owned by A.", viewport.width);
    await expect.poll(state.messageSaveStarted).toBe(true);
    await page.setViewportSize(remountViewport);
    await expect(remountShell).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    await page.setViewportSize(viewport);
    await expect(activeShell).toBeVisible();
    state.releaseMessageSave();
    await expect.poll(state.messageSaveResponseSettledCount).toBe(1);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(page.getByRole("heading", { name: "Unlock" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => page.evaluate(() =>
      sessionStorage.getItem("tomverse_active_chat_id"))).toBe(CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toHaveCount(0);
    // A refused lock prompt is a navigation attempt, not a committed
    // selection. A responsive cleanup/remount must therefore keep A's
    // selection ticket and must not manufacture an abandonment notice.
    await page.setViewportSize(remountViewport);
    await expect(remountShell).toBeVisible();
    await page.setViewportSize(viewport);
    await expect(activeShell).toBeVisible();
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);
    state.releaseHistoryPageFailure();
  });

  test("a remounted panel learns that its inherited history request failed", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `history-user-${index}`, role: "user", content: `Saved question ${index + 1}.` },
      { id: `history-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Saved answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      messages: savedMessages,
      historyPageFailureOnCursorRead: 2,
      holdHistoryPageFailure: true,
    });
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    const item = (id: string) => page.locator(
      `[data-testid="sidebar-conversation-item"][data-conversation-id="${id}"]`
    );
    await item(SECOND_CONVERSATION).click();
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await item(CONVERSATION).click();
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    await item(SECOND_CONVERSATION).click();
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await item(CONVERSATION).click();
    await expect(page.getByTestId("chat-panel-loading")).toBeVisible();
    state.releaseHistoryPageFailure();

    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await expect(message(page, "Saved question 1.")).toHaveCount(0);
    await submitComposer(page, "Wait for inherited load recovery.", DESKTOP_VIEWPORT.width);
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);
    await page.getByTestId("chat-history-load-retry").click();
    await expect(message(page, "Saved answer 26.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Wait for inherited load recovery.");
    await submitComposer(page, "Wait for inherited load recovery.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const outgoing = (await requests(page))[0].messages as Array<{ id?: string }>;
    expect(outgoing.slice(0, savedMessages.length).map((item) => item.id))
      .toEqual(savedMessages.map((item) => item.id));
    await drive(page, 0, "finish");
  });

  test("a Review model-only follow-up waits for complete history and retains its draft through retry", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `review-user-${index}`, role: "user", content: `Review question ${index + 1}.` },
      { id: `review-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Review answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      messages: savedMessages,
      historyPageFailureOnCursorRead: 1,
      holdHistoryPageFailure: true,
    });
    await expect.poll(state.historyPageFailureStarted).toBe(true);
    const form = page.getByTestId("model-only-form").first();
    const input = page.getByTestId("model-only-input").first();
    const send = page.getByTestId("model-only-send").first();
    await input.fill("Review with the full prior history.");
    await expect(send).toBeDisabled();
    await form.evaluate((element) => element.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);

    state.releaseHistoryPageFailure();
    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await expect(input).toHaveValue("Review with the full prior history.");
    await expect(send).toBeDisabled();
    await form.evaluate((element) => element.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);

    await page.getByTestId("chat-history-load-retry").click();
    await expect(message(page, "Review answer 26.")).toBeVisible();
    await expect(input).toHaveValue("Review with the full prior history.");
    await expect(send).toBeEnabled();
    await send.click();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(1);
    await drive(page, 0, "finish");
  });

  test("a Review model-only turn stays visible when its saved Message races a remount load", async ({ page }) => {
    const savedMessages: QaConversationMessage[] = Array.from({ length: 26 }, (_, index) => ([
      { id: `review-user-${index}`, role: "user", content: `Review question ${index + 1}.` },
      { id: `review-answer-${index}`, role: "assistant", modelId: MODEL_A,
        content: `Review answer ${index + 1}.`, status: "normal" },
    ] as QaConversationMessage[])).flat();
    const state = await openChat(page, {
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      messages: savedMessages,
      holdMessageSaveBeforeTransaction: true,
      historyPageFailureOnCursorRead: 3,
      holdHistoryPageFailure: true,
    });
    await expect(message(page, "Review answer 26.")).toBeVisible();
    await page.getByTestId("model-only-input").first().fill("Show this accepted Review question while answering.");
    await page.getByTestId("model-only-send").first().click();
    await expect.poll(state.messageSaveStarted).toBe(true);
    // Each swap is waited for rather than assumed. What this test forces is a
    // remount, and the only thing that produces one here is crossing the
    // shell's `(max-width: 767px)` boundary -- openChat starts every project at
    // the desktop viewport, so these two resizes are meant to be two crossings.
    // Back to back they are coalesced in WebKit: the mobile shell never
    // rendered, the panes never remounted, and not one further history read
    // followed, so the third cursored read below could not arrive and
    // mobile-safari failed every night. Measured on the old test: the reads
    // stopped at the two the first mount makes.
    await page.setViewportSize(MOBILE_VIEWPORT);
    await expect(page.getByTestId("mobile-chat-shell")).toBeVisible();
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await expect(page.getByTestId("desktop-chat-shell")).toBeVisible();
    await expect.poll(state.historyPageFailureStarted).toBe(true);

    state.releaseMessageSave();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await expect(message(page, "Show this accepted Review question while answering.")).toHaveCount(1);
    await expect(page.getByTestId("chat-history-load-error")).toHaveCount(0);
    state.releaseHistoryPageFailure();
    await expect(message(page, "Show this accepted Review question while answering.")).toHaveCount(1);
    const outgoing = (await requests(page))[0].messages as Array<{ id?: string; content?: unknown }>;
    expect(outgoing.slice(0, savedMessages.length).map((item) => item.id))
      .toEqual(savedMessages.map((item) => item.id));
    expect(outgoing.filter((item) => item.content === "Show this accepted Review question while answering."))
      .toHaveLength(1);
    await drive(page, 0, "finish");
  });

  test("a Review question saved behind a newer turn is not mislabeled as unsaved", async ({ page }) => {
    const state = await openChat(page, {
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      holdFirstMessageSaveBeforeTransaction: true,
    });
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await page.getByTestId("model-only-input").first().fill("Earlier Review-only question.");
    await page.getByTestId("model-only-send").first().click();
    await expect.poll(state.messageSaveStarted).toBe(true);

    await submitComposer(page, "Newer global Review question.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBeGreaterThan(0);
    await expect.poll(() => state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`).length).toBe(2);
    state.releaseMessageSave();
    await expect.poll(() => state.conversations[0]!.messages.some((item) =>
      item.content === "Earlier Review-only question.")).toBe(true);
    await expect(page.getByTestId("app-toast").filter({
      hasText: "Your question was saved, but no answer request was sent.",
    })).toBeVisible();
    await expect(page.getByTestId("app-toast").filter({
      hasText: "The conversation or model changed while preparing the answer.",
    })).toHaveCount(0);
    expect((await requests(page)).every((request) =>
      request.messages?.every((item) =>
        item.content !== "Earlier Review-only question.") ?? true)).toBe(true);
    await drive(page, 0, "finish");
    const dispatchedBeforeReload = await persistentChatPostCount(page);
    await page.reload();
    await expect(message(page, "Earlier Review-only question.")).toBeVisible();
    expect(await persistentChatPostCount(page)).toBe(dispatchedBeforeReload);
  });

  test("a saved Review notice follows its conversation instead of the active workspace", async ({ page }, testInfo) => {
    const savedNoticeCopy = /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./;
    const noticeViewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, {
      viewport: DESKTOP_VIEWPORT,
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      holdFirstMessageSaveBeforeTransaction: true,
    });
    await page.evaluate(() => {
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents = [];
      window.addEventListener("tomverse:toast", (event) => {
        const message = (event as CustomEvent<{ message?: string }>).detail?.message;
        if (message) (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents.push(message);
      });
    });
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await page.getByTestId("model-only-input").first().fill("Conversation-scoped Review question.");
    await page.getByTestId("model-only-send").first().click();
    await expect.poll(state.messageSaveStarted).toBe(true);

    await submitComposer(page, "Newer Review turn owns the panel.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBeGreaterThan(0);
    await expect.poll(() => state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`).length).toBe(2);
    await page.setViewportSize(noticeViewport);
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();

    state.releaseMessageSave();
    await expect.poll(() => state.conversations[0]!.messages.some((item) =>
      item.content === "Conversation-scoped Review question.")).toBe(true);
    await expect(page.getByTestId("app-toast").filter({
      hasText: savedNoticeCopy,
    })).toHaveCount(0);
    expect((await page.evaluate(() =>
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
    )).filter((item) => savedNoticeCopy.test(item))).toHaveLength(0);

    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({
      hasText: savedNoticeCopy,
    })).toBeVisible();
    await expect.poll(async () => (await page.evaluate(() =>
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
    )).filter((item) => savedNoticeCopy.test(item)).length).toBe(1);
    await expect.poll(() => new URL(page.url()).pathname).toBe("/review");
    await expect.poll(() => page.evaluate(() =>
      sessionStorage.getItem("tomverse_active_chat_id"))).toBe(CONVERSATION);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    expect((await requests(page)).every((request) =>
      request.messages?.every((item) =>
        item.content !== "Conversation-scoped Review question.") ?? true)).toBe(true);
    expect(state.conversations[0]!.messages.filter((item) =>
      item.content === "Conversation-scoped Review question.")).toHaveLength(1);
    await drive(page, 0, "finish");
    await page.waitForTimeout(3_300);
    await chooseConversation(page, SECOND_CONVERSATION);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("app-toast").filter({
      hasText: savedNoticeCopy,
    })).toHaveCount(0);
    expect((await page.evaluate(() =>
      (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents
    )).filter((item) => savedNoticeCopy.test(item))).toHaveLength(1);
  });

  test("a late Review receipt wakes the active A tree after a rapid A-to-B-to-A switch", async ({ page }) => {
    const prompt = "A late durable receipt must wake the current A tree.";
    const state = await openChat(page, {
      viewport: DESKTOP_VIEWPORT,
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      holdFirstMessageSaveBeforeTransaction: true,
    });
    await page.getByTestId("model-only-input").first().fill(prompt);
    await page.getByTestId("model-only-send").first().click();
    await expect.poll(state.messageSaveStarted).toBe(true);

    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await chooseConversation(page, CONVERSATION);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();

    state.releaseMessageSave();
    await expect(page.getByTestId("app-toast").filter({
      hasText: /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./,
    })).toBeVisible();
    expect((await requests(page)).every((request) =>
      request.messages?.every((item) => item.content !== prompt) ?? true
    )).toBe(true);
    expect(state.conversations[0]!.messages.filter((item) =>
      item.content === prompt)).toHaveLength(1);
  });

  for (const returnToA of [false, true]) {
    test(`a saved Review question from an old identity raises no notice after ${returnToA ? "A-to-B-to-A" : "A-to-B"}`, async ({ page }) => {
      const state = await openChat(page, {
        legacyReview: true,
        selectedModels: [MODEL_A, MODEL_B],
        holdMessageSaveBeforeTransaction: true,
      });
      await page.evaluate(() => {
        const tracker = window as unknown as { __qaSavedNoticeEvents: string[] };
        tracker.__qaSavedNoticeEvents = [];
        window.addEventListener("tomverse:toast", (event) => {
          const message = (event as CustomEvent<{ message?: string }>).detail?.message;
          if (message) tracker.__qaSavedNoticeEvents.push(message);
        });
      });
      await page.getByTestId("model-only-input").first().fill("Account A saved question.");
      await page.getByTestId("model-only-send").first().click();
      await expect.poll(state.messageSaveStarted).toBe(true);

      await switchToFixtureAccountB(page, state);
      await expect(message(page, FIRST_ANSWER)).toHaveCount(0);
      if (returnToA) {
        await switchToFixtureAccountA(page, state);
        await chooseConversation(page, CONVERSATION);
        await expect(message(page, FIRST_ANSWER)).toBeVisible();
      }
      state.releaseMessageSave();
      await expect.poll(() => state.conversations[0]!.messages.some((item) =>
        item.content === "Account A saved question.")).toBe(true);
      await expect.poll(state.messageSaveResponseSettledCount).toBe(1);
      const notices = await page.evaluate(() =>
        (window as unknown as { __qaSavedNoticeEvents: string[] }).__qaSavedNoticeEvents);
      expect(notices).not.toContain(
        "Your question was saved, but no answer request was sent. Reload this conversation to check it before trying again."
      );
      expect(await persistentChatPostCount(page)).toBe(0);
    });
  }

  test("a persisted A disposition is cleared across full-unmount B and A mounts", async ({ page }) => {
    const prompt = "A full reload must not carry this old account notice.";
    const state = await openChat(page, {
      legacyReview: true,
      selectedModels: [MODEL_A, MODEL_B],
      holdFirstMessageSaveBeforeTransaction: true,
    });
    await page.getByTestId("model-only-input").first().fill(prompt);
    await page.getByTestId("model-only-send").first().click();
    await expect.poll(state.messageSaveStarted).toBe(true);
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    state.releaseMessageSave();
    await expect.poll(() => state.conversations[0]!.messages.some((item) =>
      item.content === prompt)).toBe(true);
    await expect.poll(() => page.evaluate(() => {
      const raw = sessionStorage.getItem(
        "tomverse_saved_question_not_sent_dispositions_v1"
      );
      return raw ? JSON.parse(raw).length : 0;
    })).toBe(1);

    // Fully unmount ChatPageClient first. The application session provider
    // remains alive on the settings route, so B can become current while no
    // Chat identity effect exists to clear A's persisted disposition.
    await page.getByTestId("account-menu-trigger").click();
    await page.getByTestId("account-email-updates").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/settings/notifications");
    state.hidePreviousAccount();
    await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
      user: { id: "qa-user-b", name: "QA B", email: "qa-b@example.test" },
      expires: "2099-01-01T00:00:00.000Z",
    } }));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.getByTestId("settings-return-to-chat").click();
    await expect(page.getByTestId("chat-textarea")).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      sessionStorage.getItem("tomverse_saved_question_not_sent_dispositions_v1")
    )).toBeNull();

    // Unmount the B Chat tree as well, restore A in the shared provider, then
    // mount a fresh A Chat tree. The A disposition was already destroyed by
    // B's owner binding and must not reappear.
    await page.getByTestId("account-menu-trigger").click();
    await page.getByTestId("account-email-updates").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/settings/notifications");
    state.showPreviousAccount();
    await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
      user: { id: "qa-user", name: "QA User", email: "qa@example.test" },
      expires: "2099-01-01T00:00:00.000Z",
    } }));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.getByTestId("settings-return-to-chat").click();
    await expect(page.getByTestId("chat-textarea")).toBeVisible();
    await chooseConversation(page, CONVERSATION);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(page.getByTestId("app-toast").filter({
      hasText: /Your question was saved, but no answer request was sent\.|질문은 저장되었지만 답변 요청은 전송되지 않았습니다\./,
    })).toHaveCount(0);
    expect((await requests(page)).every((request) =>
      request.messages?.every((item) => item.content !== prompt) ?? true
    )).toBe(true);
  });

  test("a malformed first history page remains retryable without a send", async ({ page }) => {
    const state = await openChat(page, { malformedFirstHistoryPageOnRead: 2 });
    await expect(page.getByTestId("chat-history-load-error")).toBeVisible();
    await expect(message(page, FIRST_ANSWER)).toHaveCount(0);
    await submitComposer(page, "Wait for valid first page.", DESKTOP_VIEWPORT.width);
    await page.waitForTimeout(150);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter((write) => write.method === "POST" &&
      write.path === `/api/conversations/${CONVERSATION}/messages`)).toHaveLength(0);

    state.healFirstHistoryPage();
    await page.getByTestId("chat-history-load-retry").click();
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("Wait for valid first page.");
    await submitComposer(page, "Wait for valid first page.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await drive(page, 0, "finish");
  });

  test("reload adopts a durable partial and passively polls to terminal without resubmitting", async ({ page }) => {
    const state = await openChat(page);
    const active = {
      assistantMessageId: "durable-assistant-1",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "streaming",
      partialContent: "Checkpoint before reload.",
      checkpointRevision: 2,
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:02.000Z",
    };
    state.setResponseAttempts([active]);
    await page.reload();
    await expect(message(page, "Checkpoint before reload.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    await expect.poll(state.attemptReadCount).toBeGreaterThan(0);
    await page.getByTestId("chat-textarea").fill("Keep this successor draft while recovery is active.");
    await expect(page.getByTestId("chat-send-button")).toHaveCount(0);
    await expect(page.getByTestId("chat-stop-all-button")).toHaveCount(0);
    await page.getByTestId("chat-textarea").press("Enter");
    await page.waitForTimeout(100);
    expect(await persistentChatPostCount(page)).toBe(0);
    expect(state.writes.filter(
      (write) => write.method === "POST" &&
        write.path === `/api/conversations/${CONVERSATION}/messages`
    )).toHaveLength(0);
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(
      "Keep this successor draft while recovery is active."
    );

    state.setResponseAttempts([{
      ...active,
      status: "completed",
      partialContent: "Checkpoint before reload. Final suffix.",
      checkpointRevision: 3,
      finishReason: "stop",
      terminalAt: "2026-09-13T00:00:03.000Z",
      updatedAt: "2026-09-13T00:00:03.000Z",
    }]);
    await expect(message(page, "Final suffix.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("terminal polling hydrates citations, generated files, and context disclosure from the canonical Message", async ({ page }) => {
    const state = await openChat(page);
    const active = {
      assistantMessageId: "durable-metadata-answer",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "streaming",
      partialContent: "The answer is still running.",
      checkpointRevision: 1,
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:01.000Z",
    };
    state.setResponseAttempts([active]);
    await page.reload();
    await expect(message(page, "still running")).toBeVisible();
    await expect.poll(state.attemptReadCount).toBeGreaterThan(0);

    state.setResponseAttempts([{
      ...active,
      status: "completed",
      partialContent: "The recovered answer cites its source and includes a file.",
      checkpointRevision: 2,
      finishReason: "stop",
      terminalAt: "2026-09-13T00:00:02.000Z",
      updatedAt: "2026-09-13T00:00:02.000Z",
      canonicalMessage: {
        id: "durable-metadata-answer",
        role: "assistant",
        content: "The recovered answer cites its source and includes a file.",
        status: "normal",
        modelId: MODEL_A,
        pendingJobId: null,
        createdAt: "2026-09-13T00:00:00.000Z",
        searchMetadata: {
          requested: true,
          supported: true,
          executed: true,
          provider: "openai",
          citations: [{
            url: "https://example.test/recovery-source",
            title: "Recovery source",
          }],
        },
        memoryUsedCount: 2,
        knowledgeChunkCount: 1,
        artifacts: [{
          id: "artifact-recovered-1",
          ordinal: 0,
          format: "csv",
          filename: "recovered-result.csv",
          mediaType: "text/csv",
          byteSize: 42,
          status: "ready",
          modelId: MODEL_A,
        }],
      },
    }]);

    await expect(message(page, "recovered answer")).toBeVisible();
    await expect(page.getByTestId("search-citation-item")).toContainText("Recovery source");
    await expect(page.getByTestId("generated-artifact-filename")).toHaveText("recovered-result.csv");
    await expect(page.getByTestId("knowledge-usage-disclosure")).toContainText("1");
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("malformed completed metadata keeps the bounded exponential polling backoff", async ({ page }) => {
    const state = await openChat(page);
    const active = {
      assistantMessageId: "durable-malformed-metadata",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "streaming",
      partialContent: "A committed prefix remains visible.",
      checkpointRevision: 1,
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:01.000Z",
    };
    state.setResponseAttempts([active]);
    await page.reload();
    await expect(message(page, "committed prefix")).toBeVisible();
    await expect.poll(state.attemptReadCount).toBeGreaterThan(0);

    const beforeMalformed = state.attemptReadCount();
    state.setResponseAttempts([{
      ...active,
      status: "completed",
      checkpointRevision: 2,
      finishReason: "stop",
      terminalAt: "2026-09-13T00:00:02.000Z",
      updatedAt: "2026-09-13T00:00:02.000Z",
      canonicalMessage: {
        id: "another-assistant-message",
        role: "assistant",
        content: "This malformed replacement must not be accepted.",
        status: "normal",
        modelId: MODEL_A,
        pendingJobId: null,
        searchMetadata: null,
        createdAt: "2026-09-13T00:00:00.000Z",
      },
    }]);
    await expect.poll(state.attemptReadCount).toBeGreaterThan(beforeMalformed);
    const afterFirstMalformed = state.attemptReadCount();
    await page.waitForTimeout(6_500);

    expect(state.attemptReadCount() - afterFirstMalformed).toBeLessThanOrEqual(3);
    await expect(message(page, "committed prefix")).toBeVisible();
    await expect(message(page, "malformed replacement")).toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("reload does not render an empty pre-dispatch request refusal as an assistant message", async ({ page }) => {
    const state = await openChat(page);
    state.setResponseAttempts([{
      assistantMessageId: "refused-before-dispatch",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: null,
      provider: null,
      status: "failed",
      partialContent: "",
      checkpointRevision: 0,
      finishReason: "error",
      failureCode: "request_refused",
      terminalAt: "2026-09-13T00:00:01.000Z",
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:01.000Z",
    }]);

    await page.reload();
    await expect(page.locator(
      '[data-testid="chat-message"][data-message-role="assistant"]'
    )).toHaveCount(1);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(page.getByTestId("chat-recovery-notice")).toHaveCount(0);
    expect(state.attemptReadCount()).toBe(0);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("conversation recovery keeps polling an active attempt after the selected model changes", async ({ page }) => {
    const state = await openChat(page, { selectedModels: [MODEL_B] });
    const active = {
      assistantMessageId: "durable-prior-model",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "streaming",
      partialContent: "The prior model is still answering.",
      checkpointRevision: 1,
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:01.000Z",
    };
    state.setResponseAttempts([active]);
    await page.reload();
    await expect(message(page, "The prior model is still answering.")).toBeVisible();
    await expect.poll(state.attemptReadCount).toBeGreaterThan(0);
    state.setResponseAttempts([{
      ...active,
      status: "completed",
      partialContent: "The prior model finished after the switch.",
      checkpointRevision: 2,
      finishReason: "stop",
      terminalAt: "2026-09-13T00:00:02.000Z",
      updatedAt: "2026-09-13T00:00:02.000Z",
    }]);
    await expect(message(page, "The prior model finished after the switch.")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a terminal attempt lookup refusal releases the composer without a provider resend", async ({ page }) => {
    const state = await openChat(page);
    state.setResponseAttempts([{
      assistantMessageId: "durable-forbidden-poll",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "streaming",
      partialContent: "Keep this last authorized checkpoint.",
      checkpointRevision: 1,
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:01.000Z",
    }]);
    state.setAttemptPollFailures([{ status: 404 }]);
    await page.reload();
    await expect(message(page, "Keep this last authorized checkpoint.")).toBeVisible();
    await expect(page.getByTestId("chat-recovery-notice")).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a 429 attempt poll honors retry and later reaches terminal without resending", async ({ page }) => {
    const state = await openChat(page);
    const active = {
      assistantMessageId: "durable-rate-limited-poll",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "streaming",
      partialContent: "Checkpoint before a poll throttle.",
      checkpointRevision: 1,
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:00:01.000Z",
    };
    state.setResponseAttempts([active]);
    state.setAttemptPollFailures([{ status: 429, retryAfter: "0" }]);
    await page.reload();
    await expect.poll(state.attemptReadCount).toBeGreaterThan(0);
    state.setResponseAttempts([{
      ...active,
      status: "completed",
      partialContent: "Completed after the bounded poll retry.",
      checkpointRevision: 2,
      finishReason: "stop",
      terminalAt: "2026-09-13T00:00:03.000Z",
      updatedAt: "2026-09-13T00:00:03.000Z",
    }]);
    await expect.poll(state.attemptReadCount).toBeGreaterThan(1);
    await expect(message(page, "Completed after the bounded poll retry.")).toBeVisible();
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("an expired worker keeps its committed prefix and surfaces a terminal recovery", async ({ page }) => {
    const state = await openChat(page);
    state.setResponseAttempts([{
      assistantMessageId: "durable-assistant-expired",
      conversationId: CONVERSATION,
      sourceUserMessageId: "seed-u",
      requestedModelId: MODEL_A,
      actualModelId: MODEL_A,
      provider: "openai",
      status: "failed",
      partialContent: "Useful committed prefix.",
      checkpointRevision: 4,
      finishReason: "error",
      failureCode: "worker_lease_expired",
      terminalAt: "2026-09-13T00:05:00.000Z",
      createdAt: "2026-09-13T00:00:00.000Z",
      updatedAt: "2026-09-13T00:05:00.000Z",
    }]);
    await page.reload();
    await expect(message(page, "Useful committed prefix.")).toBeVisible();
    await expect(page.getByTestId("chat-recovery-notice")).toBeVisible();
    expect(state.attemptReadCount()).toBe(0);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("the Chat workspace alias and canonical Review keep their product routes", async ({ page }) => {
    await prepareGuestPage(page, "en");
    await mockAuthenticatedApi(page);
    const response = await page.goto("/chat/workspace?lang=en");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("chat-textarea")).toBeVisible();
    await page.goto("/review?lang=en");
    await expect(page.getByTestId("chat-textarea")).toBeVisible();
  });

  test("legacy Review keeps sending a text-only turn when best-effort message save fails", async ({ page }) => {
    await openChat(page, { legacyReview: true, messageSaveFailure: true });
    await page.getByTestId("chat-textarea").fill("Review must retain its non-durable behavior.");
    await page.getByTestId("chat-send-button").click();
    await drive(page, 0, "push", "Review provider response.");
    await drive(page, 0, "finish");
    await expect(message(page, "Review provider response.")).toBeVisible();
    expect(await persistentChatPostCount(page)).toBe(1);
  });

  test("legacy Review keeps its composer single-flight while a provider response is active", async ({ page }) => {
    await openChat(page, { legacyReview: true });
    const textarea = page.getByTestId("chat-textarea");
    await textarea.fill("Only one Review turn may be active.");
    await page.getByTestId("chat-send-button").click();

    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await expect(textarea).toBeDisabled();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    expect(await requests(page)).toHaveLength(1);
    expect(await persistentChatPostCount(page)).toBe(1);

    await drive(page, 0, "finish");
    await expect(textarea).toBeEnabled();
  });

  test("authenticated Chat can compose a successor draft without submitting it during a stream", async ({ page }) => {
    const state = await openChat(page);
    const textarea = page.getByTestId("chat-textarea");
    await textarea.fill("The accepted turn starts one stream.");
    await page.getByTestId("chat-send-button").click();

    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await expect(textarea).toBeEnabled();
    await expect(page.getByTestId("chat-send-button")).toHaveCount(0);
    await expect(page.getByTestId("chat-stop-all-button")).toHaveCount(0);
    await textarea.fill("This is the next durable draft, not a second request.");
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(
      "This is the next durable draft, not a second request."
    );
    await textarea.press("Enter");
    await page.waitForTimeout(100);
    expect(await requests(page)).toHaveLength(1);
    expect(await persistentChatPostCount(page)).toBe(1);

    await drive(page, 0, "finish");
  });

  test("a fresh Chat creates the Chat product and sends exactly one answer request", async ({ page }) => {
    const state = await openChat(page, { fresh: true });
    await submitComposer(page, "Create one new Chat answer.", DESKTOP_VIEWPORT.width);
    await drive(page, 0, "push", "One answer only.");
    await drive(page, 0, "finish");
    await expect(message(page, "One answer only.")).toBeVisible();
    const calls = await requests(page);
    expect(calls).toHaveLength(1);
    expect(calls[0].conversationId).toBe("qa-chat-created");
    const createPaths = ["/api/conversations", "/api/products/chat/conversations", "/api/products/review/conversations"];
    const creates = state.writes.filter((write) => write.method === "POST" && createPaths.includes(write.path));
    expect(creates.map((write) => write.path)).toEqual(["/api/products/chat/conversations"]);
    expect(creates[0].body).not.toHaveProperty("productKey");
    expect(creates[0].body.selectedModels).toHaveLength(1);
  });

  for (const confirmAutoOnCreate of [true, false]) test(`a fresh Chat stores Auto before its first Send via ${confirmAutoOnCreate ? "atomic creation" : "legacy mode update"}`, async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      confirmAutoOnCreate,
      autoSelectionOffered: true,
    });
    // A background history read may still launch when the panel mounts.
    // With a confirmed creation, it cannot delay the first message save.
    const detail = makeGate();
    if (confirmAutoOnCreate) {
      await page.route("**/api/conversations/qa-chat-created", async route => {
        if (route.request().method() === "GET") await detail.promise;
        await route.fallback();
      });
    }
    const prompt = "Route this first Chat turn only after Auto is stored.";
    const textarea = page.getByTestId("chat-textarea");
    await expect(page.getByTestId("composer-auto-routing-toggle")).toBeVisible();
    await expect.poll(() => state.blankChatCapabilityReads).toBe(1);
    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    const autoPanelSummary = page.getByTestId("desktop-auto-panel-summary");
    await expect(autoPanelSummary).toBeVisible();
    await expect(autoPanelSummary).toContainText("Smart Adaptive");
    await expect(
      page.getByTestId("desktop-model-panel").getByRole("combobox")
    ).toHaveCount(0);
    expect(state.writes.filter((write) =>
      write.path === "/api/products/chat/conversations" ||
      write.path === "/api/conversations/qa-chat-created"
    )).toHaveLength(0);
    expect(await requests(page)).toHaveLength(0);
    await textarea.fill(prompt);
    await expect.poll(() => state.drafts.get("new")?.text).toBe(prompt);
    await page.getByTestId("chat-send-button").click();
    try {
      if (confirmAutoOnCreate) await expect.poll(state.messageSaveCommitted).toBe(true);
    } finally { detail.release(); }
    await expect.poll(() => state.conversations.find(
      (conversation) => conversation.id === "qa-chat-created"
    )?.selectionMode).toBe("auto");

    const authorityWrites = state.writes.filter((write) =>
      write.path === "/api/products/chat/conversations" ||
      (write.path === "/api/conversations/qa-chat-created" &&
        write.body.selectionMode === "auto")
    );
    expect(authorityWrites.map((write) => `${write.method} ${write.path}`)).toEqual([
      "POST /api/products/chat/conversations",
      ...(confirmAutoOnCreate ? [] : ["PATCH /api/conversations/qa-chat-created"]),
    ]);

    await drive(page, 0, "push", "The first stored-Auto answer.");
    await drive(page, 0, "finish");
    await expect(message(page, "The first stored-Auto answer.")).toBeVisible();
    const calls = await requests(page);
    expect(calls).toHaveLength(1);
    expect(calls[0].conversationId).toBe("qa-chat-created");
    expect(calls[0].messages?.at(-1)?.content).toBe(prompt);
    expect(state.conversations.find(
      (conversation) => conversation.id === "qa-chat-created"
    )?.messages.filter(
      (item) => item.role === "user" && item.content === prompt
    )).toHaveLength(1);
    expect(state.drafts.has("new")).toBe(false);
    expect(state.drafts.has("qa-chat-created")).toBe(false);
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/conversations/qa-chat-created/messages"
    )).toHaveLength(1);
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
  });

  test("the first Send waits for the Auto write to commit before dispatching once", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
    });
    let releaseAutoPatch = () => {};
    const autoPatchGate = new Promise<void>((resolve) => {
      releaseAutoPatch = resolve;
    });
    let autoPatchStarted = false;
    await page.route("**/api/conversations/qa-chat-created", async (route) => {
      const body = route.request().method() === "PATCH"
        ? route.request().postDataJSON() as Record<string, unknown> | null
        : null;
      if (
        route.request().method() === "PATCH" &&
        body?.selectionMode === "auto"
      ) {
        autoPatchStarted = true;
        await autoPatchGate;
      }
      return route.fallback();
    });

    const prompt = "Wait for the exact stored Auto authority before sending.";
    await page.getByTestId("chat-textarea").fill(prompt);
    await page.getByTestId("chat-send-button").click();
    await expect.poll(() => autoPatchStarted).toBe(true);
    expect(await requests(page)).toHaveLength(0);

    releaseAutoPatch();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const calls = await requests(page);
    expect(calls[0]?.conversationId).toBe("qa-chat-created");
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
    expect(state.writes.filter((write) =>
      write.method === "PATCH" &&
      write.path === "/api/conversations/qa-chat-created" &&
      write.body.selectionMode === "auto"
    )).toHaveLength(1);
    await drive(page, 0, "finish");
  });

  test("typing during first Auto preparation preserves the successor draft after one original Send", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
    });
    let releaseAutoPatch = () => {};
    const autoPatchGate = new Promise<void>((resolve) => {
      releaseAutoPatch = resolve;
    });
    let autoPatchStarted = false;
    await page.route("**/api/conversations/qa-chat-created", async (route) => {
      const body = route.request().method() === "PATCH"
        ? route.request().postDataJSON() as Record<string, unknown> | null
        : null;
      if (
        route.request().method() === "PATCH" &&
        body?.selectionMode === "auto"
      ) {
        autoPatchStarted = true;
        await autoPatchGate;
      }
      return route.fallback();
    });

    const submitted = "Send this exact first question after Auto is stored.";
    const successor = "Keep this newer text as the next unsent Chat draft.";
    const textarea = page.getByTestId("chat-textarea");
    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toBeVisible();
    await expect.poll(() => state.blankChatCapabilityReads).toBe(1);
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    await textarea.fill(submitted);
    await page.getByTestId("chat-send-button").click();
    await expect.poll(() => autoPatchStarted).toBe(true);
    expect(await requests(page)).toHaveLength(0);

    await textarea.fill(successor);
    // The original revision remains frozen on the server until the Message
    // transaction consumes it. The successor is local during that window and
    // is persisted under the created Chat only after the consume is known.
    await expect(textarea).toHaveValue(successor);
    expect(state.drafts.get("new")?.text).toBe(submitted);
    releaseAutoPatch();

    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const calls = await requests(page);
    expect(calls[0]?.conversationId).toBe("qa-chat-created");
    expect(calls[0]?.messages?.at(-1)?.content).toBe(submitted);
    expect(state.conversations.find(
      (conversation) => conversation.id === "qa-chat-created"
    )?.messages.filter(
      (item) => item.role === "user" && item.content === submitted
    )).toHaveLength(1);
    await expect(textarea).toHaveValue(successor);
    await expect.poll(() => state.drafts.get("qa-chat-created")?.text).toBe(successor);
    expect(state.drafts.has("new")).toBe(false);
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/conversations/qa-chat-created/messages"
    )).toHaveLength(1);
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
    expect(state.writes.filter((write) =>
      write.method === "PATCH" &&
      write.path === "/api/conversations/qa-chat-created" &&
      write.body.selectionMode === "auto"
    )).toHaveLength(1);
    await drive(page, 0, "finish");
  });

  test("a manual model choice made before capability hydration keeps the blank Chat manual", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
      holdBlankChatCapability: true,
    });
    let manualIntentCalls = 0;
    await page.route("**/api/chat/location-intent", async route => {
      manualIntentCalls++;
      expect(route.request().postDataJSON().freshAccountId).toBeUndefined();
      expect(state.messageSaveCommitted()).toBe(true);
      await route.fulfill({ json: { requiresLocation: false } });
    });
    await expect.poll(state.blankChatCapabilityStarted).toBe(true);
    await chooseModel(page, MODEL_B);
    state.releaseBlankChatCapability();

    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toBeVisible();
    await expect(composerAuto).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("chat-textarea").fill(
      "Keep my explicit model choice manual after capability hydration."
    );
    await page.getByTestId("chat-send-button").click();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    expect(state.writes.filter((write) =>
      write.method === "PATCH" && write.body.selectionMode === "auto"
    )).toHaveLength(0);
    expect((await requests(page))[0]?.modelId).toBe(MODEL_B);
    expect(manualIntentCalls).toBe(locationIntentOff ? 0 : 1);
    await drive(page, 0, "finish");
  });

  test("product switching restores each product's idle draft without copying it", async ({ page }) => {
    await openChat(page, { fresh: true, autoSelectionOffered: true });
    const textarea = page.getByTestId("chat-textarea");
    const chatDraft = "An unsent draft that belongs only to Tomverse Chat.";
    const reviewDraft = "A separate unsent draft that belongs only to Tomverse Review.";
    const switchProduct = async (product: "chat" | "review") => {
      const control = page.getByTestId(`chat-product-${product}`);
      await expect(control).toBeEnabled();
      await control.click();
    };

    await textarea.fill(chatDraft);
    await switchProduct("review");
    await expect(page).toHaveURL(/\/review\?lang=en$/);
    await expect(textarea).toHaveValue("");
    await textarea.fill(reviewDraft);

    await switchProduct("chat");
    await expect(page).toHaveURL(/\/chat\?lang=en$/);
    await expect(textarea).toHaveValue(chatDraft);
    await switchProduct("review");
    await expect(page).toHaveURL(/\/review\?lang=en$/);
    await expect(textarea).toHaveValue(reviewDraft);
    expect(await requests(page)).toHaveLength(0);
  });

  test("product switching is blocked while an accepted question is pending", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      legacyReview: true,
      holdMessageSaveBeforeTransaction: true,
    });
    await page.getByTestId("chat-textarea").fill(
      "Do not duplicate this pending Review question across products."
    );
    await page.getByTestId("chat-send-button").click();
    await expect.poll(state.messageSaveStarted).toBe(true);

    const chatSwitch = page.getByTestId("chat-product-chat");
    await expect(chatSwitch).toHaveAttribute("aria-disabled", "true");
    await chatSwitch.evaluate((element: HTMLElement) => element.click());
    await expect(page).toHaveURL(/\/review\?lang=en$/);
    expect(await requests(page)).toHaveLength(0);

    state.releaseMessageSave();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await drive(page, 0, "finish");
  });

  test("a lost Auto PATCH response is verified by one read and never creates a second Chat", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
      autoSelectionPatchResponseLostAfterCommit: true,
    });
    await page.getByTestId("chat-textarea").fill(
      "Keep the single created Chat when the Auto response is lost."
    );
    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    await composerAuto.click();
    await expect(composerAuto).toHaveAttribute("aria-checked", "false");
    await composerAuto.click();
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
    expect(state.writes.filter((write) =>
      write.method === "PATCH" &&
      write.path === "/api/conversations/qa-chat-created" &&
      write.body.selectionMode === "auto"
    )).toHaveLength(1);
    expect(state.autoSelectionRecoveryReadCount).toBe(1);
    const exactDetailReads = state.historyReads.filter((read) =>
      read === "/api/conversations/qa-chat-created"
    ).length;
    expect(exactDetailReads).toBeGreaterThanOrEqual(2);
    expect(exactDetailReads).toBeLessThanOrEqual(3);
  });

  test("a post-commit Auto PATCH 5xx is verified by one read instead of retried", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
      autoSelectionPatchServerErrorAfterCommit: true,
    });
    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    await composerAuto.click();
    await expect(composerAuto).toHaveAttribute("aria-checked", "false");
    await composerAuto.click();
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    expect(state.writes.filter((write) =>
      write.method === "PATCH" &&
      write.path === "/api/conversations/qa-chat-created" &&
      write.body.selectionMode === "auto"
    )).toHaveLength(1);
    expect(state.autoSelectionRecoveryReadCount).toBe(1);
    const exactDetailReads = state.historyReads.filter((read) =>
      read === "/api/conversations/qa-chat-created"
    ).length;
    expect(exactDetailReads).toBeGreaterThanOrEqual(2);
    expect(exactDetailReads).toBeLessThanOrEqual(3);
  });

  test("a lost stored-mode response adopts the server-confirmed mode without repeating the PATCH", async ({ page }) => {
    const state = await openChat(page, {
      autoSelectionOffered: true,
      initialSelectionMode: "auto",
      autoSelectionPatchResponseLostAfterCommit: true,
    });
    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");

    await composerAuto.click();
    await expect(composerAuto).toHaveAttribute("aria-checked", "false");
    expect(state.conversations[0]?.selectionMode).toBe("manual");
    expect(state.writes.filter((write) =>
      write.method === "PATCH" &&
      write.path === `/api/conversations/${CONVERSATION}` &&
      write.body.selectionMode === "manual"
    )).toHaveLength(1);
  });

  test("an unverifiable stored-mode write blocks another change and Send", async ({ page }) => {
    const state = await openChat(page, {
      autoSelectionOffered: true,
      initialSelectionMode: "auto",
      autoSelectionPatchResponseLostAfterCommit: true,
      autoSelectionReadbackUnavailableAfterLostPatch: true,
    });
    const prompt = "Do not send while the stored Auto mode is unknown.";
    const composerAuto = page.getByTestId("composer-auto-routing-toggle");
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("chat-textarea").fill(prompt);

    await composerAuto.click();
    await expect(page.getByText(
      "That Auto setting could not be saved.",
      { exact: true }
    )).toBeVisible();
    await expect(composerAuto).toHaveAttribute("aria-checked", "true");
    await composerAuto.click();
    await page.getByTestId("chat-send-button").click();
    await page.waitForTimeout(100);

    expect(state.writes.filter((write) =>
      write.method === "PATCH" &&
      write.path === `/api/conversations/${CONVERSATION}` &&
      write.body.selectionMode === "manual"
    )).toHaveLength(1);
    expect(await requests(page)).toHaveLength(0);
  });

  test("an unknown blank-Chat create blocks retries and any first Send in that draft scope", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
      autoConversationCreateResponseLostAfterCommit: true,
      confirmAutoOnCreate: true,
    });
    await page.getByTestId("chat-textarea").fill(
      "Do not retry an Auto create whose outcome is unknown."
    );
    await page.getByTestId("chat-send-button").click();
    await expect(page.getByText(
      "That Auto setting could not be saved.",
      { exact: true }
    )).toBeVisible();
    await page.getByTestId("chat-send-button").click();
    await page.waitForTimeout(100);
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
    expect(await requests(page)).toHaveLength(0);
  });

  test("a post-commit blank-Chat create 5xx blocks another create and first Send", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
      autoConversationCreateServerErrorAfterCommit: true,
      confirmAutoOnCreate: true,
    });
    await page.getByTestId("chat-textarea").fill(
      "Treat a create 5xx as an unknown committed row."
    );
    await page.getByTestId("chat-send-button").click();
    await expect(page.getByText(
      "That Auto setting could not be saved.",
      { exact: true }
    )).toBeVisible();
    await page.getByTestId("chat-send-button").click();
    await page.waitForTimeout(100);
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
    expect(await requests(page)).toHaveLength(0);
  });

  test("a late failed Auto preparation cannot overwrite the next blank Chat authority", async ({ page }) => {
    const state = await openChat(page, {
      fresh: true,
      autoSelectionOffered: true,
    });
    let releaseOldCreate = () => {};
    const oldCreateGate = new Promise<void>((resolve) => {
      releaseOldCreate = resolve;
    });
    let createCalls = 0;
    let oldCreateStarted = false;
    await page.route("**/api/products/chat/conversations", async (route) => {
      createCalls += 1;
      if (createCalls === 1) {
        oldCreateStarted = true;
        await oldCreateGate;
        return route.abort("failed");
      }
      return route.fallback();
    });

    await page.getByTestId("chat-textarea").fill("Abandon this first Auto draft.");
    await page.getByTestId("composer-auto-routing-toggle").click();
    await expect(page.getByTestId("composer-auto-routing-toggle"))
      .toHaveAttribute("aria-checked", "false");
    await page.getByTestId("composer-auto-routing-toggle").click();
    await expect.poll(() => oldCreateStarted).toBe(true);
    await chooseNewChat(page);
    await expect(page.getByTestId("composer-auto-routing-toggle")).toBeVisible();
    const nextPrompt = "Keep the next blank Chat and its stored Auto authority.";
    await page.getByTestId("chat-textarea").fill(nextPrompt);
    await expect(page.getByTestId("composer-auto-routing-toggle"))
      .toHaveAttribute("aria-checked", "true");
    await page.getByTestId("chat-send-button").click();

    releaseOldCreate();
    await expect.poll(() => createCalls).toBe(2);
    await page.waitForTimeout(50);
    await expect(page.getByTestId("composer-auto-routing-toggle"))
      .toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    expect((await requests(page))[0]?.conversationId).toBe("qa-chat-created");
    expect(state.writes.filter((write) =>
      write.method === "POST" &&
      write.path === "/api/products/chat/conversations"
    )).toHaveLength(1);
  });

  for (const autoSelectionOffered of [false, true]) {
    test(`a failed first Message save retries the same created Chat and never copies or deletes the new-scope draft (${autoSelectionOffered ? "Auto" : "manual"})`, async ({ page }) => {
      const locationReads = await countDeviceLocationReads(page);
      const state = await openChat(page, {
        fresh: true,
        autoSelectionOffered,
        messageSaveFailureOnce: true,
        routerRequiresLocation: true,
        messageSaveFailureStatus: 409,
      });
      const intentRequests: Array<{ freshAccountId?: string }> = [];
      await page.route("**/api/chat/location-intent", async route => {
        const body = route.request().postDataJSON();
        intentRequests.push(body);
        await route.fulfill({ json: { requiresLocation: true,
          ...(body.freshAccountId ? { preparationOutcome: "classified" } : {}) } });
      });
      if (autoSelectionOffered) {
        await expect(page.getByTestId("composer-auto-routing-toggle"))
          .toHaveAttribute("aria-checked", "true");
      }
      const prompt = "Retry this exact new-scope draft after the network refusal.";
      await page.getByTestId("chat-textarea").fill(prompt);
      await expect.poll(() => state.drafts.get("new")?.revision ?? 0).toBeGreaterThan(0);
      await page.getByTestId("chat-send-button").click();
      await expect(page.getByText(
        "The question could not be saved with its files. Your draft has been kept.",
        { exact: true }
      )).toBeVisible();
      await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
      expect(await persistentChatPostCount(page)).toBe(0);
      expect(intentRequests).toHaveLength(autoSelectionOffered && freshLocationEarly ? 1 : 0);
      expect(await locationReads()).toBe(0);

      const draftWritesAfterFailure = state.writes.filter((write) =>
        write.path.includes("/api/products/chat/drafts/")
      );
      expect(draftWritesAfterFailure.some((write) =>
        write.path.endsWith("/drafts/qa-chat-created") || write.method === "DELETE"
      )).toBe(false);
      expect(state.drafts.has("new")).toBe(true);
      expect(state.drafts.has("qa-chat-created")).toBe(false);

      await page.getByTestId("chat-send-button").click();
      await drive(page, 0, "push", "One answer after the Message retry.");
      await drive(page, 0, "finish");
      await expect(message(page, "One answer after the Message retry.")).toBeVisible();
      expect(await locationReads()).toBe(locationIntentOff ? 0 : 1);

      const creates = state.writes.filter((write) =>
        write.method === "POST" && write.path === "/api/products/chat/conversations"
      );
      expect(creates).toHaveLength(1);
      const messageWrites = state.writes.filter((write) =>
        write.method === "POST" && write.path === "/api/conversations/qa-chat-created/messages"
      );
      expect(messageWrites).toHaveLength(2);
      expect((messageWrites[1]?.body.draftConsume as { scopeKey?: string })?.scopeKey).toBe("new");
      expect(state.drafts.has("new")).toBe(false);
      expect(state.drafts.has("qa-chat-created")).toBe(false);
      expect(await persistentProviderStreamCount(page)).toBe(1);
    });
  }

  test("a late Chat create response cannot adopt itself after navigation to another conversation", async ({ page }) => {
    await openChat(page, { fresh: true });
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    await page.route("**/api/products/chat/conversations", async (route) => {
      held = true;
      await gate;
      await route.fallback();
    });
    await submitComposer(page, "The abandoned new-Chat question.", DESKTOP_VIEWPORT.width);
    await expect.poll(() => held).toBe(true);
    await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${SECOND_CONVERSATION}"]`).click();
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    const laterDraft = "Keep this draft in the second conversation.";
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    release();
    await expect(page.getByText("The conversation or model changed while preparing the answer. Check your question and send again.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    await page.getByTestId("chat-textarea").fill(laterDraft);
    await expect(page).toHaveURL(new RegExp(`conversation=${SECOND_CONVERSATION}`));
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(laterDraft);
    expect(await requests(page)).toHaveLength(0);
  });

  test("New Chat from a still-null conversation invalidates an earlier pending create", async ({ page }) => {
    await openChat(page, { fresh: true });
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    await page.route("**/api/products/chat/conversations", async (route) => {
      held = true;
      await gate;
      await route.fallback();
    });
    await submitComposer(page, "Earlier fresh Chat question that is now abandoned.", DESKTOP_VIEWPORT.width);
    await expect.poll(() => held).toBe(true);
    await page.getByTestId("sidebar-new-chat").click();
    const nextDraft = "New blank Chat draft that must remain untouched.";
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    expect(new URL(page.url()).searchParams.get("conversation")).toBeNull();
    const response = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/products/chat/conversations");
    release();
    await response;
    // Previously this exact null -> null reset sent the abandoned question.
    // No provider runs; the fixture records any answer-fetch attempt locally.
    await expect(page.getByText("The conversation or model changed while preparing the answer. Check your question and send again.", { exact: true })).toBeVisible();
    expect(await requests(page)).toHaveLength(0);
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    await page.getByTestId("chat-textarea").fill(nextDraft);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(nextDraft);
    expect(new URL(page.url()).searchParams.get("conversation")).toBeNull();
  });

  for (const entry of ["fresh", "fresh new-account", "New Chat"] as const) {
    test(`multi-model account defaults keep their settings while ${entry} uses one local Chat model`, async ({ page }) => {
      const accountDefaults = [MODEL_A, MODEL_B];
      const state = await openChat(page, { accountDefaults, fresh: entry !== "New Chat", newAccount: entry === "fresh new-account" });
      if (entry === "New Chat") await page.getByTestId("sidebar-new-chat").click();
      await expect(page.getByTestId("chat-single-model-notice")).toHaveCount(0);
      await submitComposer(page, "Send with one Chat-local default model.", DESKTOP_VIEWPORT.width);
      await drive(page, 0, "push", "A single default answer.");
      await drive(page, 0, "finish");
      expect(await requests(page)).toHaveLength(1);
      // A fresh new account opens on the new-account default lineup, not on
      // the account defaults, so its one Chat-local model is that lineup's
      // lead. This expected MODEL_A for every entry and held only while the
      // default lead was gpt-5-6-luna, which MODEL_A happens to be.
      const localModel = entry === "fresh new-account" ? GUEST_BRAND_TRIO_MODEL_IDS[0] : MODEL_A;
      expect(state.writes.filter((write) => write.path === "/api/products/chat/conversations").map((write) => write.body.selectedModels)).toEqual([[localModel]]);
      expect(state.userSettingsWrites).toEqual([]);
      expect(accountDefaults).toEqual([MODEL_A, MODEL_B]);
    });
  }

  test("an existing multi-model Chat keeps its stored selection and refuses silent collapse", async ({ page }) => {
    const state = await openChat(page, { selectedModels: [MODEL_A, MODEL_B] });
    await expect(page.getByTestId("chat-single-model-notice")).toBeVisible();
    await page.getByTestId("chat-textarea").fill("Do not silently rewrite this saved selection.");
    await expect(page.getByTestId("chat-send-button")).toBeDisabled();
    expect(state.conversations[0].selectedModels).toEqual([MODEL_A, MODEL_B]);
    expect(state.writes.filter((write) => write.method === "PATCH")).toEqual([]);
    expect(await requests(page)).toHaveLength(0);
  });

  test("A-to-B selection keeps all answers and includes A's answer in B's request context", async ({ page }) => {
    const state = await openChat(page);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await chooseModel(page, MODEL_B);
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(page.getByTestId("chat-message-list")).toHaveCount(1);
    await submitComposer(page, "Continue the prior answer with model B.", DESKTOP_VIEWPORT.width);
    await drive(page, 0, "push", "The new answer is from B.");
    await drive(page, 0, "finish");
    await expect(message(page, "The new answer is from B.")).toHaveAttribute("data-model-id", MODEL_B);
    await expect(message(page, FIRST_ANSWER)).toHaveAttribute("data-model-id", MODEL_A);
    const calls = await requests(page);
    expect(calls).toHaveLength(1);
    expect(calls[0].modelId).toBe(MODEL_B);
    expect(JSON.stringify(calls[0].messages)).toContain(FIRST_ANSWER);
    expect(state.historyReads.length).toBeGreaterThan(0);
    expect(state.historyReads.every((url) => !new URL(url, "http://local").searchParams.has("modelId"))).toBe(true);
  });

  test("a saved paused selection leaves its existing transcript readable without sending", async ({ page }) => {
    await openChat(page, { disabledPanels: [MODEL_A] });
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await expect(page.getByTestId("chat-send-button")).toBeDisabled();
    expect(await requests(page)).toHaveLength(0);
  });

  test("changing selection during a stream retains its attribution and stop ownership", async ({ page }) => {
    await openChat(page);
    await submitComposer(page, "Keep this A stream open.", DESKTOP_VIEWPORT.width);
    await drive(page, 0, "push", "A partial before model switch.");
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    await chooseModel(page, MODEL_B);
    await drive(page, 0, "push", " A partial after model switch.");
    await expect(message(page, "A partial before model switch.")).toContainText("A partial after model switch.");
    await expect(message(page, "A partial before model switch.")).toHaveAttribute("data-model-id", MODEL_A);
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    await page.getByTestId("stop-this-response").click();
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    expect(await page.evaluate(() => (window as unknown as { __unifiedChatControls: Array<{ aborted: boolean }> }).__unifiedChatControls[0].aborted)).toBe(true);
    expect(await requests(page)).toHaveLength(1);
  });

  for (const decision of ["negative", "positive", "denied", "missing", "unsupported", "legacy404", "rateLimited"] as const) {
    test(`a saved fresh Router location ${decision} decision preserves the question and final answer`, async ({ page }, testInfo) => {
      test.skip(process.env.E2E_CHAT_LOCATION_INTENT_ENABLED === "false", "Requires location intent");
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const gpsReads = await countDeviceLocationReads(page, decision === "denied");
      const state = await openChat(page, { fresh: true, viewport, autoSelectionOffered: true,
        useChatNetworkFixture: true, holdMessageSaveResponseAfterCommit: true });
      const question = "Which evidence should I review?";
      const answer = "The complete answer for this saved question.";
      const sourceUrl = "https://example.test/saved-routing-evidence";
      const trailer = buildChatStreamTrailerChunk({ searchMetadata: {
        requested: true, supported: true, executed: true, provider: "openai", queryCount: 1,
        citations: [{ url: sourceUrl, title: "Saved turn evidence" }],
      } });
      const posts: RecordedRequest[] = [];
      const paths: string[] = [];
      const lookupKinds: string[] = [];
      let answerCalls = 0;
      const needsLocation = decision !== "negative" && decision !== "rateLimited";
      const fallbackToChat = decision === "unsupported" || decision === "legacy404" || decision === "rateLimited";
      await page.route("**/api/chat/location-intent", async route => {
        const intent = route.request().postDataJSON();
        expect(intent.text).toBe(question);
        lookupKinds.push(intent.freshAccountId ? "fresh" : "saved");
        await route.fulfill({ json: { requiresLocation: needsLocation,
          ...(intent.freshAccountId ? { preparationOutcome: "classified" } : {}) } });
      });
      await page.route(savedChatPaths, async route => {
        const body: RecordedRequest = route.request().postDataJSON();
        posts.push(body);
        paths.push(new URL(route.request().url()).pathname);
        if (body.routerLocationFusion && decision === "legacy404") {
          await route.fulfill({ status: 404, contentType: "text/html", body: "Not found" });
          return;
        }
        if (body.routerLocationFusion && !body.routerLocationContinuation && decision !== "negative") {
          await route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
            json: decision === "rateLimited" ? { requiresLocation: null, locationRateLimited: true }
              : decision === "unsupported" ? { requiresLocation: null }
              : { requiresLocation: decision === "missing" ? null : true, continuation: "fixture-continuation" } });
        } else {
          answerCalls++;
          await route.fulfill({ headers: body.routerLocationFusion ? routerLocationHeaders : {},
            contentType: "text/plain; charset=utf-8", body: answer + trailer });
        }
      });
      await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
      await submitComposer(page, question, viewport.width);
      await expect.poll(state.messageSaveCommitted).toBe(true);
      expect(posts).toHaveLength(0);
      expect(lookupKinds).toEqual(freshLocationEarly ? ["fresh"] : []);
      expect(await gpsReads()).toBe(0);
      state.releaseMessageSaveResponse();
      await expect(message(page, answer)).toBeVisible();
      await expect(page.getByTestId("search-citation-item").getByRole("link")).toHaveAttribute("href", sourceUrl);
      expect(answerCalls).toBe(1);
      const resumed = fusionEnabled && decision !== "negative";
      expect(posts).toHaveLength(resumed ? 2 : 1);
      expect(paths).toEqual(fusionEnabled
        ? ["/api/chat/router-location", ...(resumed ? [fallbackToChat ? "/api/chat" : "/api/chat/router-location"] : [])]
        : ["/api/chat"]);
      expect(posts[0].routerLocationFusion).toBe(fusionEnabled ? true : undefined);
      const last = posts.at(-1)!;
      expect(last.messages?.at(-1)?.content).toBe(question);
      expect(lookupKinds).toEqual(freshLocationEarly ? ["fresh"]
        : !fusionEnabled || decision === "unsupported" || decision === "legacy404" || decision === "missing" ? ["saved"] : []);
      expect(await gpsReads()).toBe(needsLocation ? 1 : 0);
      if (needsLocation && decision !== "denied") expect(last.currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
      else expect(last.currentLocation).toBeUndefined();
      if (resumed) {
        expect(posts[0].currentLocation).toBeUndefined();
        const { routerLocationFusion, ...original } = posts[0];
        const continued = { ...last };
        delete continued.routerLocationFusion;
        delete continued.routerLocationContinuation;
        delete continued.currentLocation;
        expect(routerLocationFusion).toBe(true);
        expect(last.routerLocationFusion).toBe(fallbackToChat ? undefined : true);
        expect(last.routerLocationContinuation).toBe(fallbackToChat ? undefined : "fixture-continuation");
        expect(continued).toEqual(original);
      }
    });
  }

  test("a Router location limit leaves manual location available for the next send without another classifier", async ({ page }, testInfo) => {
    test.skip(!fusionEnabled, "Requires Router location fusion");
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const gpsReads = await countDeviceLocationReads(page);
    await openChat(page, { fresh: true, viewport, autoSelectionOffered: true, useChatNetworkFixture: true });
    const waiting = makeGate();
    const posts: RecordedRequest[] = [];
    let lookups = 0;
    await page.route("**/api/chat/location-intent", route => {
      lookups++;
      return route.fulfill({ json: { requiresLocation: true } });
    });
    await page.route(savedChatPaths, async route => {
      posts.push(route.request().postDataJSON());
      if (posts.length === 1) {
        await waiting.promise;
        return route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
          json: { requiresLocation: null, locationRateLimited: true } });
      }
      return route.fulfill({ contentType: "text/plain",
        body: posts.length === 2 ? "Answered without device location." : "Answered with the manual grant." });
    });
    await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
    await submitComposer(page, "Which station is nearby?", viewport.width);
    await expect.poll(() => posts.length).toBe(1);
    expect(await gpsReads()).toBe(0);
    await page.getByTestId("composer-tools-button").click();
    await expect(page.getByTestId("tools-location-row")).toBeDisabled();
    await page.keyboard.press("Escape");
    waiting.release();
    await expect(message(page, "Answered without device location.")).toBeVisible();
    expect(posts).toHaveLength(2);
    expect(posts[1].currentLocation).toBeUndefined();
    expect(lookups).toBe(0);
    expect(await gpsReads()).toBe(0);
    await page.getByTestId("composer-tools-button").click();
    await page.getByTestId("tools-location-row").click();
    await expect(page.getByTestId("tools-location-row")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await submitComposer(page, "How about my current location?", viewport.width);
    await expect(message(page, "Answered with the manual grant.")).toBeVisible();
    expect(lookups).toBe(0);
    expect(await gpsReads()).toBe(2);
    expect(posts).toHaveLength(3);
    expect(posts[0].currentLocation).toBeUndefined();
    expect(posts[2].routerLocationFusion).toBeUndefined();
    expect(posts[2].currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
  });

  for (const recovery of ["unclaimed", "claimed", "already_consumed"] as const) {
    test(`a Router location stale quote recovers once after ${recovery} refusal`, async ({ page }, testInfo) => {
      test.skip(!fusionEnabled, "Requires Router location fusion");
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      await openChat(page, { fresh: true, viewport, autoSelectionOffered: true, useChatNetworkFixture: true,
        contextBundles: ["qa-initial-quote", "qa-refreshed-quote"] });
      const posts: RecordedRequest[] = [];
      const paths: string[] = [];
      let standalone = 0;
      await page.route("**/api/chat/location-intent", route => {
        standalone++;
        return route.fulfill({ json: { requiresLocation: false } });
      });
      await page.route(savedChatPaths, route => {
        const body = route.request().postDataJSON();
        paths.push(new URL(route.request().url()).pathname);
        posts.push(body);
        if (posts.length === 1) return route.fulfill({ status: 409, headers: routerLocationHeaders, json: {
          error: "Context quote expired.", code: "CHAT_CONTEXT_BUNDLE_STALE", details: {
            refusalReason: recovery === "already_consumed" ? "already_consumed" : "expired",
            ...(recovery !== "unclaimed" ? { routerLocationRecovery: "saved" } : {}),
          },
        } });
        return route.fulfill({ headers: body.routerLocationFusion ? routerLocationHeaders : {},
          contentType: "text/plain", body: "Answered with the refreshed quote." });
      });
      await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
      await submitComposer(page, "Answer once with the current quote.", viewport.width);
      await expect(message(page, "Answered with the refreshed quote.")).toBeVisible();
      expect(paths).toEqual(["/api/chat/router-location", recovery === "unclaimed" ? "/api/chat/router-location" : "/api/chat"]);
      expect(standalone).toBe(recovery === "unclaimed" ? 0 : 1);
      expect(posts[0].sourceUserMessageId).toBe(posts[1].sourceUserMessageId);
      expect(posts[0].assistantMessageId === posts[1].assistantMessageId).toBe(recovery !== "already_consumed");
      expect(posts.map(body => body.contextBundle)).toEqual(["qa-initial-quote", "qa-refreshed-quote"]);
    });
  }

  for (const failure of ["handled404", "unknownVersion", "invalidDecision", "resume404", "resumeTransport", "resumeStale"] as const) {
    test(`a Router location ${failure} failure does not retry paid Chat`, async ({ page }, testInfo) => {
      test.skip(!fusionEnabled, "Requires Router location fusion");
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const gpsReads = await countDeviceLocationReads(page);
      await openChat(page, { fresh: true, viewport, autoSelectionOffered: true, useChatNetworkFixture: true });
      const paths: string[] = [];
      let standalone = 0;
      await page.route("**/api/chat/location-intent", route => {
        standalone++;
        return route.fulfill({ json: { requiresLocation: false } });
      });
      const afterPermission = failure.startsWith("resume");
      await page.route(savedChatPaths, async route => {
        paths.push(new URL(route.request().url()).pathname);
        if (afterPermission && paths.length === 1) {
          return route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
            json: { requiresLocation: true, continuation: "only-saved-request" } });
        }
        if (failure === "resumeTransport") return route.abort("connectionreset");
        if (failure === "resumeStale") return route.fulfill({ status: 409, headers: routerLocationHeaders, json: {
          code: "CHAT_CONTEXT_BUNDLE_STALE", details: { refusalReason: "expired", routerLocationRecovery: "saved" },
        } });
        if (failure === "invalidDecision") return route.fulfill({
          headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" }, json: { requiresLocation: true },
        });
        return route.fulfill({ status: failure === "unknownVersion" ? 200 : 404,
          headers: failure === "handled404" ? routerLocationHeaders : {},
          json: { error: "The request could not continue." } });
      });
      await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
      await submitComposer(page, "Where is a station near me?", viewport.width);
      await expect(page.getByTestId("chat-recovery-notice")).toBeVisible();
      expect(paths).toEqual(afterPermission ? ["/api/chat/router-location", "/api/chat/router-location"] : ["/api/chat/router-location"]);
      expect(standalone).toBe(0);
      expect(await gpsReads()).toBe(afterPermission ? 1 : 0);
    });
  }

  for (const existing of [false, true]) test(`a late positive Router location decision after navigation cannot resume a saved ${existing ? "existing" : "fresh"} turn`, async ({ page }, testInfo) => {
    test.skip(!(existing ? existingFusionEnabled : fusionEnabled), "Requires Router location fusion");
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const gpsReads = await countDeviceLocationReads(page);
    await openChat(page, { fresh: !existing, viewport, initialSelectionMode: "auto", autoSelectionOffered: true, useChatNetworkFixture: true });
    const held = Promise.withResolvers<void>();
    let chatCalls = 0;
    await page.route("**/api/chat/router-location", async route => {
      chatCalls++;
      await held.promise;
      await route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
        json: { requiresLocation: true, continuation: "stale" } });
    });
    await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
    await submitComposer(page, "Where is the nearest station?", viewport.width);
    await expect.poll(() => chatCalls).toBe(1);
    await chooseConversation(page, SECOND_CONVERSATION);
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    const served = page.waitForResponse(response => new URL(response.url()).pathname === "/api/chat/router-location");
    held.resolve();
    await served;
    await chooseConversation(page, existing ? CONVERSATION : "qa-chat-created");
    await expect(page.getByTestId("stop-this-response")).toHaveCount(0);
    expect(chatCalls).toBe(1);
    expect(await gpsReads()).toBe(0);
  });

  test("an existing Auto turn drops a late positive decision while a manual selection change is pending", async ({ page }, testInfo) => {
    test.skip(!existingFusionEnabled, "Requires existing Router location fusion");
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const gpsReads = await countDeviceLocationReads(page);
    await openChat(page, { viewport, initialSelectionMode: "auto", autoSelectionOffered: true, useChatNetworkFixture: true });
    const decision = Promise.withResolvers<void>();
    const manualPatch = Promise.withResolvers<void>();
    let aliasCalls = 0;
    let manualPatchStarted = false;
    await page.route("**/api/chat/router-location", async route => {
      aliasCalls++;
      await decision.promise;
      await route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
        json: { requiresLocation: true, continuation: "stale" } });
    });
    await page.route(`**/api/conversations/${CONVERSATION}`, async route => {
      if (route.request().method() === "PATCH" && route.request().postDataJSON()?.selectionMode === "manual") {
        manualPatchStarted = true;
        await manualPatch.promise;
      }
      await route.fallback();
    });
    const toggle = page.getByTestId("composer-auto-routing-toggle");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await submitComposer(page, "Where is the nearest station?", viewport.width);
    await expect.poll(() => aliasCalls).toBe(1);
    try {
      await toggle.click();
      await expect.poll(() => manualPatchStarted).toBe(true);
      await expect(toggle).toHaveAttribute("aria-checked", "true");
      const served = page.waitForResponse(response => new URL(response.url()).pathname === "/api/chat/router-location");
      decision.resolve();
      await served;
      await expect(page.getByTestId("stop-this-response")).toHaveCount(0);
      expect(await gpsReads()).toBe(0);
      expect(aliasCalls).toBe(1);
    } finally {
      decision.resolve();
      manualPatch.resolve();
    }
    await expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  test("stopping a saved Router location turn during device permission prevents its continuation", async ({ page }, testInfo) => {
    test.skip(!fusionEnabled, "Requires Router location fusion");
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
        getCurrentPosition(success: PositionCallback) {
          Object.assign(window, { __qaGrantSavedLocation: () =>
            success({ coords: { latitude: -27.47, longitude: 153.025, accuracy: 100 },
              timestamp: Date.now() } as GeolocationPosition) });
        },
      } });
    });
    await openChat(page, { fresh: true, viewport, autoSelectionOffered: true, useChatNetworkFixture: true });
    const posts: RecordedRequest[] = [];
    await page.route("**/api/chat/router-location", route => {
      posts.push(route.request().postDataJSON());
      return route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
        json: { requiresLocation: true, continuation: "cancelled" } });
    });
    await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
    await submitComposer(page, "What is nearby?", viewport.width);
    await page.waitForFunction(() => "__qaGrantSavedLocation" in window);
    await page.getByTestId("stop-this-response").click();
    await page.evaluate(() => (window as typeof window & { __qaGrantSavedLocation: () => void }).__qaGrantSavedLocation());
    await expect(page.getByTestId("stop-this-response")).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(posts[0].currentLocation).toBeUndefined();
  });

  for (const suppressed of [false, true]) {
    test(`a fresh Router location turn honors previously ${suppressed ? "disabled" : "enabled"} manual location`, async ({ page }, testInfo) => {
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const gpsReads = await countDeviceLocationReads(page);
      await openChat(page, { fresh: true, viewport, autoSelectionOffered: true, useChatNetworkFixture: true });
      const posts: RecordedRequest[] = [];
      let standalone = 0;
      await page.route("**/api/chat/location-intent", route => {
        standalone++;
        return route.fulfill({ json: { requiresLocation: true } });
      });
      await page.route("**/api/chat", route => {
        posts.push(route.request().postDataJSON());
        return route.fulfill({ contentType: "text/plain", body: "Here is the requested answer." });
      });
      await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
      await page.getByTestId("composer-tools-button").click();
      await page.getByTestId("tools-location-row").click();
      await expect(page.getByTestId("tools-location-row")).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Escape");
      if (suppressed) await page.getByTestId("chat-location-disable").click();
      await submitComposer(page, "What is near me?", viewport.width);
      await expect(message(page, "Here is the requested answer.")).toBeVisible();
      expect(posts).toHaveLength(1);
      expect(posts[0].routerLocationFusion).toBeUndefined();
      expect(standalone).toBe(0);
      expect(await gpsReads()).toBe(suppressed ? 1 : 2);
      if (suppressed) expect(posts[0].currentLocation).toBeUndefined();
      else expect(posts[0].currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
    });
  }

  test("a fresh Auto send overlaps semantic intent with create and saves the question before requesting GPS", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const { state, create, intent, intentBodies, locationReads } = await prepareGatedFreshSend(page, viewport);
    expect(state.messageSaveStarted()).toBe(false);
    expect(await locationReads()).toBe(0);
    expect(await requests(page)).toHaveLength(0);
    create.release();
    await expect.poll(state.messageSaveCommitted).toBe(true);
    expect(state.messageSaveResponseSettledCount()).toBe(0);
    expect(await locationReads()).toBe(0);
    expect(await requests(page)).toHaveLength(0);
    // The actual save transaction can finish with semantic intent still pending.
    // A positive decision alone cannot enable the device before acknowledgement.
    if (freshLocationEarly) {
      const responded = page.waitForResponse(response => new URL(response.url()).pathname === "/api/chat/location-intent");
      intent.release();
      await responded;
      expect(await locationReads()).toBe(0);
    }
    state.releaseMessageSaveResponse();
    if (!locationIntentOff && !freshLocationEarly && !fusionEnabled) await expect.poll(() => intentBodies.length).toBe(1);
    intent.release();
    await drive(page, 0, "push", "The complete fresh answer.");
    await expect(message(page, "The complete fresh answer.")).toBeVisible();
    await drive(page, 0, "finish");
    const [payload] = await requests(page);
    expect(payload.messages?.at(-1)?.content).toBe(freshQuestion);
    const saved = state.conversations.find(row => row.id === "qa-chat-created");
    expect(saved?.messages.filter(row => row.role === "user").map(row => row.content)).toEqual([freshQuestion]);
    expect(intentBodies).toEqual(locationIntentOff || fusionEnabled ? [] : [{ text: freshQuestion,
      ...(freshLocationEarly ? { freshAccountId: "qa-user" } : {}) }]);
    expect(await locationReads()).toBe(locationIntentOff ? 0 : 1);
    if (locationIntentOff) expect(payload.currentLocation).toBeUndefined();
    else expect(payload.currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
  });

  for (const change of ["conversation", "account"] as const) {
    test(`a fresh Auto send abandoned by a ${change} change cannot send coordinates or a question`, async ({ page }, testInfo) => {
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const { state, create, intent, intentBodies, locationReads } = await prepareGatedFreshSend(page, viewport);
      if (change === "conversation") await chooseConversation(page, SECOND_CONVERSATION);
      if (change === "account") await switchToFixtureAccountB(page, state);
      const response = page.waitForResponse(value => new URL(value.url()).pathname === "/api/products/chat/conversations" && value.request().method() === "POST");
      create.release(); intent.release(); state.releaseMessageSaveResponse();
      await response;
      await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
      expect(state.messageSaveStarted()).toBe(false);
      expect(await locationReads()).toBe(0);
      expect(await persistentChatPostCount(page)).toBe(0);
      expect(intentBodies).toHaveLength(freshLocationEarly ? 1 : 0);
    });
  }

  // While the first Send creates the Chat in Smart Adaptive, the picker takes
  // no model: every row is disabled, as the recommendation cards and the switch
  // are, and the send goes ahead on Smart Adaptive (owner decision 2026-11-21).
  // A clickable row that ignored the click let this test pass only when its
  // check ran before the model call.
  test("a fresh Auto send locks the model choice while it creates the Chat, and goes ahead on Smart Adaptive", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const { state, create, intent } = await prepareGatedFreshSend(page, viewport);
    const picker = await openModelPickerCatalogue(page);
    await expect(picker.locator(`[data-testid="model-option"][data-model-id="${MODEL_B}"]`)).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator("#chat-input-popover")).toHaveCount(0);
    create.release(); intent.release(); state.releaseMessageSaveResponse();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const [payload] = await requests(page);
    expect(payload.messages?.at(-1)?.content).toBe(freshQuestion);
    await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
  });

  for (const outcome of ["not_dispatched", "unknown"] as const) {
    test(`a fresh Auto send continues after ${outcome} location preparation`, async ({ page }, testInfo) => {
      test.skip(!freshLocationEarly, "Requires the fresh location classifier");
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const locationReads = await countDeviceLocationReads(page);
      const state = await openChat(page, { fresh: true, autoSelectionOffered: true, viewport,
        holdMessageSaveResponseAfterCommit: true });
      const paths: string[] = [];
      await page.route("**/api/chat/location-intent", async route => {
        const body = route.request().postDataJSON();
        expect(body.text).toBe(freshQuestion);
        if (body.freshAccountId) {
          paths.push("fresh");
          return outcome === "not_dispatched"
            ? route.fulfill({ json: { requiresLocation: false, preparationOutcome: outcome } })
            : route.abort("connectionreset");
        }
        paths.push("saved");
        expect(state.messageSaveCommitted()).toBe(true);
        return route.fulfill({ json: { requiresLocation: true } });
      });
      await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
      await submitComposer(page, freshQuestion, viewport.width);
      await expect.poll(state.messageSaveCommitted).toBe(true);
      expect(paths).toEqual(["fresh"]);
      expect(await locationReads()).toBe(0);
      state.releaseMessageSaveResponse();
      await drive(page, 0, "push", "The question was answered.");
      await drive(page, 0, "finish");
      await expect(message(page, "The question was answered.")).toBeVisible();
      expect(paths).toEqual(outcome === "not_dispatched" ? ["fresh", "saved"] : ["fresh"]);
      expect(await locationReads()).toBe(outcome === "not_dispatched" ? 1 : 0);
      const [payload] = await requests(page);
      if (outcome === "not_dispatched") expect(payload.currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
      else expect(payload.currentLocation).toBeUndefined();
    });
  }

  test("a server deadline on an empty manual stream is reported as a failure", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    await openChat(page, { viewport, initialSelectionMode: "manual", timingToken: "manual-timing-proof" });
    const reports: unknown[] = [];
    await page.route("**/api/chat/timing", async route => {
      reports.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    await submitComposer(page, "Manual question with a simulated server deadline.", viewport.width);
    await drive(page, 0, "push", buildStreamKeepaliveChunk({
      state: "stalled", elapsedMs: 90_000, code: "CHAT_FIRST_RESPONSE_TIMEOUT",
    }));
    await drive(page, 0, "finish");
    await expect.poll(() => reports).toMatchObject([
      { token: "manual-timing-proof", outcome: "failed", failure: "server_deadline", firstContentMs: null },
    ]);
  });

  test("fresh Auto first content and completion include the real browser handoff with controlled endpoint delays", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const answer = "The complete controlled fresh answer.";
    const state = await openChat(page, { fresh: true, viewport, autoSelectionOffered: true,
      timedAnswer: answer, timingToken: "fresh-timing-proof" });
    const reports: Array<Record<string, unknown>> = [];
    let intentCalls = 0; let creates = 0;
    await page.route("**/api/chat/timing", async route => {
      reports.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    await page.route("**/api/products/chat/conversations", async route => {
      if (route.request().method() === "POST") { creates++; await new Promise(resolve => setTimeout(resolve, 350)); }
      await route.fallback();
    });
    await page.route("**/api/chat/location-intent", async route => {
      const body = route.request().postDataJSON();
      expect(body.text).toBe(freshQuestion);
      intentCalls++;
      await new Promise(resolve => setTimeout(resolve, 420));
      await route.fulfill({ json: { requiresLocation: false,
        ...(body.freshAccountId ? { preparationOutcome: "classified" } : {}) } });
    });
    await expect(page.getByTestId("composer-auto-routing-toggle")).toHaveAttribute("aria-checked", "true");
    await submitComposer(page, freshQuestion, viewport.width);
    await expect(message(page, answer)).toBeVisible();
    await expect.poll(() => reports.length).toBe(1);
    expect(state.messageSaveCommitted()).toBe(true);
    expect(creates).toBe(1);
    expect(intentCalls).toBe(locationIntentOff || fusionEnabled ? 0 : 1);
    const dispatched = await requests(page);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].messages?.at(-1)?.content).toBe(freshQuestion);
    expect(reports[0].outcome).toBe("completed");
    const { firstContentMs, completionMs, stages } = reports[0] as {
      firstContentMs: number; completionMs: number; stages: Record<string, number> };
    expect(firstContentMs).toBeGreaterThan(0);
    expect(completionMs).toBeGreaterThanOrEqual(firstContentMs);
    if (freshLocationEarly) expect(stages.freshLocationOverlapMs).toBeGreaterThan(0);
    else expect(stages.freshLocationOverlapMs).toBeUndefined();
    await testInfo.attach("fresh-send-latency", { contentType: "application/json",
      body: JSON.stringify({ freshLocationEarly, locationIntentOff, repeat: testInfo.repeatEachIndex,
        firstContentMs, completionMs, overlapMs: stages.freshLocationOverlapMs ?? null,
        creates, intentCalls, dispatches: dispatched.length }) });
  });

  test("an explicit concurrency retry on an existing Auto question uses ordinary Chat and the same saved source", async ({ page }, testInfo) => {
    test.skip(!existingFusionEnabled, "Requires existing conversation Router location fusion");
    const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
    const state = await openChat(page, { viewport, initialSelectionMode: "auto", autoSelectionOffered: true, useChatNetworkFixture: true });
    const paths: string[] = [], bodies: RecordedRequest[] = [];
    await page.route("**/api/chat/concurrency", route => route.fulfill({ json: { available: true } }));
    await page.route(savedChatPaths, route => {
      const path = new URL(route.request().url()).pathname;
      paths.push(path); bodies.push(route.request().postDataJSON());
      return path === "/api/chat/router-location"
        ? route.fulfill({ status: 429, headers: routerLocationHeaders, json: { code: "CHAT_CONCURRENCY_EXCEEDED", error: "Busy" } })
        : route.fulfill({ contentType: "text/plain", body: "The explicitly retried answer." });
    });
    await expect(message(page, FIRST_ANSWER)).toBeVisible();
    await submitComposer(page, "Retry this saved question only when I request it.", viewport.width);
    const retry = page.getByTestId("concurrency-retry-button");
    await expect(retry).toBeEnabled();
    expect(paths).toEqual(["/api/chat/router-location"]);
    await retry.click();
    await expect(message(page, "The explicitly retried answer.")).toBeVisible();
    expect(paths).toEqual(["/api/chat/router-location", "/api/chat"]);
    expect(bodies[0].routerLocationScope).toBe("existing");
    expect(bodies[1].routerLocationFusion).toBeUndefined();
    expect(bodies[1].routerLocationContinuation).toBeUndefined();
    expect(bodies[1].promptRefinerDecision).toBeUndefined();
    expect(bodies[1].sourceUserMessageId).toBe(bodies[0].sourceUserMessageId);
    expect(bodies[1].assistantMessageId).not.toBe(bodies[0].assistantMessageId);
    expect(state.writes.filter(write => write.method === "POST" && write.path.endsWith("/messages") &&
      (write.body.messages as Array<{ role: string }> | undefined)?.some(message => message.role === "user"))).toHaveLength(1);
  });

  for (const outcome of ["negative", "positive", "legacy404"] as const) {
    test(`an existing Auto turn preserves the held Refiner decision and authored text on ${outcome} location routing`, async ({ page }, testInfo) => {
      test.skip(process.env.E2E_CHAT_LOCATION_INTENT_ENABLED === "false", "Requires location intent");
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const question = "Which place is  closest to my current location?";
      const answer = "The complete answer to this saved follow-up.";
      const refiner = { scopeId: "44444444-4444-4444-8444-444444444444",
        suggestionId: "55555555-5555-4555-8555-555555555555", epoch: 1, decision: "accepted" };
      const clientRequestId = "66666666-6666-4666-8666-666666666666";
      let scopeRead = false, refinerCalls = 0, lookups = 0;
      const gpsReads = await countDeviceLocationReads(page);
      await page.route("**/api/chat/prompt-refiner/scope", route => {
        scopeRead = true;
        return route.fulfill({ json: { scopeId: refiner.scopeId, epoch: refiner.epoch } });
      });
      await page.route("**/api/chat/prompt-refiner/prepare", route => {
        refinerCalls++;
        return route.fulfill({ json: { outcome: "auto_held", decision: refiner, clientRequestId } });
      });
      const state = await openChat(page, { viewport, parallelPreparation: true, initialSelectionMode: "auto",
        autoSelectionOffered: true, useChatNetworkFixture: true, holdMessageSaveResponseAfterCommit: true });
      await page.route("**/api/chat/location-intent", route => {
        lookups++;
        expect(route.request().postDataJSON()).toEqual({ text: question });
        return route.fulfill({ json: { requiresLocation: outcome === "positive" } });
      });
      const paths: string[] = [], bodies: RecordedRequest[] = [];
      await page.route(savedChatPaths, async route => {
        const path = new URL(route.request().url()).pathname;
        const body = route.request().postDataJSON();
        paths.push(path); bodies.push(body);
        if (body.routerLocationFusion && outcome === "legacy404") return route.fulfill({ status: 404, body: "Not found" });
        if (body.routerLocationFusion && !body.routerLocationContinuation && outcome === "positive") {
          return route.fulfill({ headers: { ...routerLocationHeaders, "X-Chat-Response-Mode": "router-location" },
            json: { requiresLocation: true, continuation: "saved-existing" } });
        }
        return route.fulfill({ headers: { "Content-Type": "text/plain", ...routerLocationHeaders }, body: answer });
      });
      await expect(message(page, FIRST_ANSWER)).toBeVisible();
      await expect.poll(() => scopeRead).toBe(true);
      await submitComposer(page, question, viewport.width);
      await expect.poll(state.messageSaveCommitted).toBe(true);
      expect(paths).toEqual([]);
      expect(await gpsReads()).toBe(0);
      if (existingFusionEnabled) expect(lookups).toBe(0);
      state.releaseMessageSaveResponse();
      await expect(message(page, answer)).toBeVisible();
      const alias = "/api/chat/router-location";
      expect(paths).toEqual(!existingFusionEnabled ? ["/api/chat"] : outcome === "negative" ? [alias]
        : [alias, outcome === "legacy404" ? "/api/chat" : alias]);
      expect(refinerCalls).toBe(1);
      expect(lookups).toBe(existingFusionEnabled && outcome !== "legacy404" ? 0 : 1);
      expect(await gpsReads()).toBe(outcome === "positive" ? 1 : 0);
      for (const [index, body] of bodies.entries()) {
        expect(body.routerLocationScope).toBe(paths[index] === alias ? "existing" : undefined);
        expect(body.promptRefinerDecision).toEqual(refiner);
        expect(body.sourceUserMessageId).toBe(qaMessageId(CONVERSATION, clientRequestId));
        expect(body.messages?.at(-1)?.content).toBe(question);
        expect(body.messages?.some(message => message.content === FIRST_ANSWER)).toBe(true);
      }
      if (outcome === "positive") expect(bodies.at(-1)?.currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
    });
  }

  for (const selection of ["retained", "changed", "changed-after-save"] as const) {
    test(`Refiner and location decisions overlap without early GPS or stale dispatch (${selection})`, async ({ page }, testInfo) => {
      const parallel = process.env.E2E_CHAT_PARALLEL_PREPARATION_ENABLED !== "false" && !existingFusionEnabled;
      test.skip(selection === "changed-after-save" && !parallel, "Requires standalone location preparation");
      const viewport = testInfo.project.name.startsWith("mobile-") ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const scopeId = "44444444-4444-4444-8444-444444444444";
      let scopeRead = false; let refinerStarted = false; let intentStarted = false; let intentCount = 0;
      let release = () => {};
      const gate = new Promise<void>(resolve => { release = resolve; });
      const location = makeGate();
      const locationReads = await countDeviceLocationReads(page);
      await page.route("**/api/chat/prompt-refiner/scope", route => {
        scopeRead = true;
        return route.fulfill({ json: { scopeId, epoch: 1 } });
      });
      await page.route("**/api/chat/prompt-refiner/prepare", async route => {
        refinerStarted = true; await gate;
        await route.fulfill({ json: { outcome: "original_fallback", reason: "no_change" } });
      });
      const state = await openChat(page, { viewport, parallelPreparation: true, initialSelectionMode: "auto", autoSelectionOffered: true, routerRequiresLocation: true });
      await page.route("**/api/chat/location-intent", async route => {
        intentStarted = true; intentCount++;
        expect(route.request().postDataJSON().text).toBe("What is near me?");
        await location.promise;
        await route.fulfill({ json: { requiresLocation: true } });
      });
      await expect.poll(() => scopeRead).toBe(true);
      await submitComposer(page, "What is near me?", viewport.width);
      await expect.poll(() => refinerStarted).toBe(true);
      if (parallel) await expect.poll(() => intentStarted).toBe(true);
      else expect(intentStarted).toBe(false);
      expect(await locationReads()).toBe(0);
      expect(await requests(page)).toHaveLength(0);
      expect(state.writes.filter(write => write.method === "POST" && write.path.endsWith("/messages"))).toHaveLength(0);
      if (selection === "changed") await chooseModel(page, MODEL_B);
      release();
      if (parallel && selection !== "changed") {
        await expect.poll(state.messageSaveCommitted).toBe(true);
        expect(await requests(page)).toHaveLength(0);
        expect(await locationReads()).toBe(0);
      }
      if (selection === "changed-after-save") {
        await chooseConversation(page, SECOND_CONVERSATION);
        await expect(message(page, SECOND_ANSWER)).toBeVisible();
      }
      location.release();
      if (selection !== "retained") {
        await expect(page.getByTestId("chat-textarea")).toBeEnabled();
        expect(await requests(page)).toHaveLength(0);
        expect(await locationReads()).toBe(0);
        if (selection === "changed-after-save") {
          await chooseConversation(page, CONVERSATION);
          await page.getByTestId("restore-chat-question").click();
          await expect(page.getByTestId("chat-textarea")).toHaveValue("What is near me?");
          expect(await requests(page)).toHaveLength(0);
          expect(await locationReads()).toBe(0);
          expect(intentCount).toBe(1);
        }
      } else {
        await drive(page, 0, "push", "The complete location answer.");
        await drive(page, 0, "finish");
        const payload = (await requests(page))[0];
        expect(payload.currentLocation).toMatchObject({ latitude: -27.47, longitude: 153.025 });
        expect(intentCount).toBe(existingFusionEnabled ? 0 : 1);
        expect(await locationReads()).toBe(1);
        expect(state.writes.filter(write => write.method === "POST" && write.path.endsWith("/messages"))).toHaveLength(1);
      }
    });
  }

  test("send timing covers the real preparation and stream without changing the answer", async ({ page }) => {
    await openChat(page, { timingToken: "fixture-timing-proof", initialSelectionMode: "auto", autoSelectionOffered: true });
    const reports: Array<Record<string, unknown>> = [];
    await page.route("**/api/chat/timing", async route => {
      reports.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    const state = { contextStarted: false, released: false };
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/chat/context", async route => {
      state.contextStarted = true;
      await gate;
      state.released = true;
      await route.fallback();
    });
    await submitComposer(page, "Preserve the exact question and its full answer.", DESKTOP_VIEWPORT.width);
    await expect.poll(() => state.contextStarted).toBe(true);
    expect(await requests(page)).toHaveLength(0);
    release();
    await drive(page, 0, "push", "The same complete answer.");
    await expect(message(page, "The same complete answer.")).toBeVisible();
    await drive(page, 0, "finish");
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0]).toMatchObject({ outcome: "completed", token: "fixture-timing-proof" });
    const stages = reports[0].stages as Record<string, number>;
    for (const key of ["contextPrepareMs", "draftPrepareMs", "modelSyncMs", "messageSaveMs", "panelHandoffMs",
      "locationMs", "responseHeadersMs", "dispatchToContentMs", "contentToEndMs", "clientFinalizeMs"]) {
      expect(stages[key], key).toBeGreaterThanOrEqual(0);
    }
    expect(reports[0].firstContentMs).toBeGreaterThanOrEqual(reports[0].prepareMs as number);
    expect(reports[0].completionMs).toBeGreaterThanOrEqual(reports[0].firstContentMs as number);
    expect(JSON.stringify(reports)).not.toContain("Preserve the exact");
    expect(JSON.stringify(reports)).not.toContain("The same complete answer");
    expect(await requests(page)).toHaveLength(1);
  });

  for (const heldEndpoint of ["context", "message-save"] as const) {
    test(heldEndpoint === "context"
      ? "changing selection during context preparation retains the draft and sends only after explicit submit"
      : "a model change before a committed Message response removes the consumed draft without dispatch",
    async ({ page }) => {
      await openChat(page);
      let release = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      let held = false;
      let blockNext = true;
      const path = heldEndpoint === "context"
        ? "**/api/chat/context"
        : `**/api/conversations/${CONVERSATION}/messages`;
      await page.route(path, async (route) => {
        if (route.request().method() === "POST" && blockNext) {
          blockNext = false;
          held = true;
          await gate;
        }
        await route.fallback();
      });
      const prompt = `Keep the original ${heldEndpoint} draft.`;
      await submitComposer(page, prompt, DESKTOP_VIEWPORT.width);
      await expect.poll(() => held).toBe(true);
      await chooseModel(page, MODEL_B);
      release();
      await expect(page.getByTestId("chat-textarea")).toBeEnabled();
      expect(await requests(page)).toHaveLength(0);
      if (heldEndpoint === "context") {
        await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
        await expect(page.getByText("The conversation or model changed while preparing the answer. Check your question and send again.", { exact: true })).toBeVisible();
        await page.getByTestId("chat-send-button").click();
        await drive(page, 0, "push", "Only the explicitly resubmitted model B answer.");
        await drive(page, 0, "finish");
        expect(await requests(page)).toHaveLength(1);
        expect((await requests(page))[0].modelId).toBe(MODEL_B);
      } else {
        // The Message transaction completed after the model changed. Its
        // exact consumed snapshot must disappear even though the stale screen
        // is not allowed to dispatch or navigate.
        await expect(page.getByTestId("chat-textarea")).toHaveValue("");
        await expect(page.getByText("The conversation or model changed while preparing the answer. Check your question and send again.", { exact: true })).toHaveCount(0);
        await page.reload();
        await expect(page.getByTestId("chat-textarea")).toHaveValue("");
        expect(await requests(page)).toHaveLength(0);
      }
    });

    test(`the ${heldEndpoint} preparation lock prevents a crash-only successor until Message acceptance`, async ({ page }) => {
      const state = await openChat(page);
      let release = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      let held = false;
      let blockNext = true;
      const path = heldEndpoint === "context"
        ? "**/api/chat/context"
        : `**/api/conversations/${CONVERSATION}/messages`;
      await page.route(path, async (route) => {
        if (route.request().method() === "POST" && blockNext) {
          blockNext = false;
          held = true;
          await gate;
        }
        await route.fallback();
      });
      const sentPrompt = "Submit this original question.";
      const nextDraft = "A newly edited next question, not yet submitted.";
      await submitComposer(page, sentPrompt, DESKTOP_VIEWPORT.width);
      await expect.poll(() => held).toBe(true);
      const textarea = page.getByTestId("chat-textarea");
      await expect(textarea).toHaveAttribute("readonly", "");
      await textarea.pressSequentially(nextDraft);
      // The sent question is echoed above, so the locked composer shows nothing
      // -- and typing into it changes nothing.
      await expect(page.getByTestId("chat-send-echo")).toContainText(sentPrompt);
      await expect(textarea).toHaveValue("");
      release();
      await expect.poll(async () => (await requests(page)).length).toBe(1);
      await expect(textarea).not.toHaveAttribute("readonly", "");
      await expect(textarea).toBeEnabled();
      await expect(textarea).toHaveValue("");
      await textarea.fill(nextDraft);
      await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(nextDraft);
      const lastDraftPut = state.writes.filter((write) =>
        write.method === "PUT" && write.path.endsWith(`/drafts/${CONVERSATION}`)
      ).at(-1);
      expect(lastDraftPut?.body).toMatchObject({
        expectedRevision: 0,
        text: nextDraft,
      });
      expect(await requests(page)).toHaveLength(1);
      expect(JSON.stringify((await requests(page))[0].messages)).toContain(sentPrompt);

      // Reload is the crash boundary. The successor could only be created
      // after Message acceptance, when revision zero persistence was active.
      await page.reload();
      await expect(page.getByTestId("chat-textarea")).toHaveValue(nextDraft);
      expect(await requests(page)).toHaveLength(0);
      await page.getByTestId("chat-send-button").click();
      await drive(page, 0, "push", "Answering only the explicitly resubmitted question.");
      await drive(page, 0, "finish");
      const calls = await requests(page);
      expect(calls).toHaveLength(1);
      expect(JSON.stringify(calls[0].messages)).toContain(nextDraft);
    });
  }

  test("a routed header and fallback signal name the actual author, never the current selection", async ({ page }) => {
    const fallbackModel = "gpt-5-6-terra";
    await openChat(page, { routedModelId: MODEL_B });
    await submitComposer(page, "An answer with a routed then fallback author.", DESKTOP_VIEWPORT.width);
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    const reply = page.locator('[data-testid="chat-message"][data-message-role="assistant"]').last();
    await expect(reply).toHaveAttribute("data-model-id", MODEL_B);
    await chooseModel(page, MODEL_B);
    await drive(page, 0, "push", buildRoutingRetryChunk(fallbackModel));
    await drive(page, 0, "push", "The fallback model wrote this answer.");
    await drive(page, 0, "finish");
    await expect(message(page, "The fallback model wrote this answer.")).toHaveAttribute("data-model-id", fallbackModel);
    await expect(message(page, "The fallback model wrote this answer.").getByTestId("auto-routed-by")).toHaveCount(0);
    expect((await requests(page))[0].modelId).toBe(MODEL_A);
    expect(await requests(page)).toHaveLength(1);
  });

  test("transport failure keeps partial text and restoration does not send until explicit submit", async ({ page }, testInfo) => {
    await openChat(page);
    const prompt = "The exact interrupted question.";
    await submitComposer(page, prompt, DESKTOP_VIEWPORT.width);
    await drive(page, 0, "push", "Partial text must not become an error title.");
    await expect(message(page, "Partial text must not become an error title.")).toBeVisible();
    await drive(page, 0, "fail");
    await expect(page.getByTestId("chat-recovery-notice")).toBeVisible();
    await expect(message(page, "Partial text must not become an error title.")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("chat-desktop-partial-recovery.png"), fullPage: true });
    await page.getByTestId("restore-chat-question").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    expect(await requests(page)).toHaveLength(1);
    await page.getByTestId("chat-send-button").click();
    await drive(page, 1, "push", "Explicit new attempt.");
    await drive(page, 1, "finish");
    await expect(message(page, "Explicit new attempt.")).toBeVisible();
    expect(await requests(page)).toHaveLength(2);
  });

  test("a failure before the first chunk is recoverable without an empty assistant in the next request", async ({ page }) => {
    await openChat(page);
    const prompt = "A failed-before-first-chunk question.";
    await submitComposer(page, prompt, DESKTOP_VIEWPORT.width);
    await drive(page, 0, "fail");
    await expect(page.getByTestId("chat-recovery-notice")).toBeVisible();
    await page.getByTestId("restore-chat-question").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    expect(await requests(page)).toHaveLength(1);
    await page.getByTestId("chat-send-button").click();
    await drive(page, 1, "push", "The explicit restored send succeeded.");
    await drive(page, 1, "finish");
    const second = (await requests(page))[1];
    const emptyAssistants = second.messages?.filter((message) => message.role === "assistant" && typeof message.content === "string" && message.content.trim() === "");
    expect(emptyAssistants).toEqual([]);
    expect(JSON.stringify(second.messages)).toContain(prompt);
    expect(await requests(page)).toHaveLength(2);
  });

  for (const errorCode of ["MODEL_RETIRED", "CREDIT_BALANCE_INSUFFICIENT"] as const) {
    test(`${errorCode} recovery returns focus to its button after an unfocused nested click and keyboard activation`, async ({ page }, testInfo) => {
      const viewport = testInfo.project.name === "mobile-chromium" ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const state = await openChat(page, { responseErrorCode: errorCode, viewport });
      await submitComposer(page, "Keep the transcript unchanged when I close recovery model selection.", viewport.width);
      const recoveryButton = page.getByRole("button", { name: "Choose another model", exact: true });
      await expect(recoveryButton).toBeVisible();
      const textarea = page.getByTestId("chat-textarea");
      await expect(textarea).toBeEnabled();
      const transcript = await page.getByTestId("chat-message").allTextContents();
      const writesBeforeOpen = [...state.writes];
      const picker = page.locator("#chat-input-popover");

      // dispatchEvent deliberately omits the browser's default click focus.
      // This reproduces the relevant event condition, NOT a Safari/macOS run.
      // The icon is the target; the recovery button must remain currentTarget.
      await textarea.focus();
      await expect(textarea).toBeFocused();
      await recoveryButton.locator("svg path").first().dispatchEvent("click");
      await expect(picker).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await expect(recoveryButton).toBeFocused();

      // Normal keyboard activation must keep the same focus-return contract.
      await recoveryButton.press("Enter");
      await expect(picker).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await expect(recoveryButton).toBeFocused();
      await expect(page).toHaveURL(new RegExp(`conversation=${CONVERSATION}`));
      expect(state.conversations[0].selectedModels).toEqual([MODEL_A]);
      expect(await page.getByTestId("chat-message").allTextContents()).toEqual(transcript);
      expect(state.writes).toEqual(writesBeforeOpen);
      expect(state.writes.filter((write) => write.method === "DELETE")).toEqual([]);
      expect(await requests(page)).toHaveLength(1);
    });

    test(`${errorCode} recovery opens the model picker and changes selection without deleting history or resending`, async ({ page }, testInfo) => {
      const viewport = testInfo.project.name === "mobile-chromium" ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT;
      const state = await openChat(page, { responseErrorCode: errorCode, viewport });
      await submitComposer(page, "Keep this refused question while I choose another model.", viewport.width);
      const recoveryButton = page.getByRole("button", { name: "Choose another model", exact: true });
      await expect(recoveryButton).toBeVisible();
      await expect(message(page, FIRST_ANSWER)).toBeVisible();
      const transcript = await page.getByTestId("chat-message").allTextContents();
      expect(await requests(page)).toHaveLength(1);
      await recoveryButton.click();
      const picker = page.locator("#chat-input-popover");
      // Do not use the general picker-opening helper here: that would conceal
      // an inert recovery button by independently opening the normal trigger.
      await expect(picker).toBeVisible();
      await picker.getByTestId("model-picker-open-all").click();
      await picker.locator(`[data-testid="model-option"][data-model-id="${MODEL_B}"]`).click();
      await expect(picker.getByTestId("selected-model-chip")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await expect.poll(() => state.conversations[0].selectedModels).toEqual([MODEL_B]);
      await expect(page).toHaveURL(new RegExp(`conversation=${CONVERSATION}`));
      expect(await page.getByTestId("chat-message").allTextContents()).toEqual(transcript);
      expect(state.writes.filter((write) => write.method === "DELETE")).toEqual([]);
      expect(await requests(page)).toHaveLength(1);
    });
  }

  test("reload is GET-only and restores the selected failed question, not the newest question", async ({ page }) => {
    const olderPrompt = "The older failed question that must be restored.";
    const newerPrompt = "A later successful and unrelated question.";
    const state = await openChat(page, { messages: [
      { id: "old-u", role: "user", content: olderPrompt },
      { id: "old-a", role: "assistant", content: "Saved failed answer.", modelId: MODEL_A, status: "error" },
      { id: "new-u", role: "user", content: newerPrompt },
      { id: "new-a", role: "assistant", content: "Saved successful answer.", modelId: MODEL_B, status: "normal" },
    ] });
    const writesBeforeReload = state.writes.length;
    await page.reload();
    await expect(message(page, "Saved successful answer.")).toBeVisible();
    await page.waitForTimeout(500);
    expect(await requests(page)).toHaveLength(0);
    expect(state.writes.slice(writesBeforeReload)).toEqual([]);
    await page.getByTestId("restore-chat-question").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(olderPrompt);
    expect(await requests(page)).toHaveLength(0);
  });

  test("a saved user-only interruption restores its draft without claiming a failed answer", async ({ page }) => {
    const prompt = "A saved question with no persisted answer yet.";
    await openChat(page, { messages: [{ id: "pending-u", role: "user", content: prompt }] });
    await page.reload();
    await expect(message(page, prompt)).toBeVisible();
    await expect(page.locator('[data-testid="chat-message"][data-message-role="assistant"]')).toHaveCount(0);
    expect(await requests(page)).toHaveLength(0);
    await page.getByTestId("restore-chat-question").click();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    expect(await requests(page)).toHaveLength(0);
  });

  test("leaving and re-entering the same in-memory Chat reuses its live partial stream", async ({ page }) => {
    await openChat(page);
    await submitComposer(page, "An in-memory stream to revisit.", DESKTOP_VIEWPORT.width);
    await drive(page, 0, "push", "Partial before leaving.");
    await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${SECOND_CONVERSATION}"]`).click();
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await expect(message(page, "Partial before leaving.")).toHaveCount(0);
    await drive(page, 0, "push", " More while away.");
    await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${CONVERSATION}"]`).click();
    await expect(message(page, "Partial before leaving.")).toContainText("More while away.");
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    await drive(page, 0, "finish");
    await expect(page.getByTestId("chat-textarea")).toBeEnabled();
    expect(await requests(page)).toHaveLength(1);
  });

  test("an account change drops the previous identity's transcript and aborts its stream", async ({ page }) => {
    const state = await openChat(page);
    await submitComposer(page, "Private question from account A.", DESKTOP_VIEWPORT.width);
    await drive(page, 0, "push", "Private partial from account A.");
    state.hidePreviousAccount();
    await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
      user: { id: "qa-user-b", name: "QA B", email: "qa-b@example.test" },
      expires: "2099-01-01T00:00:00.000Z",
    } }));
    // NextAuth's existing visibility-change session refresh; no production
    // authentication is bypassed by this browser-only fabricated session.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(message(page, "Private partial from account A.")).toHaveCount(0);
    await expect(message(page, FIRST_ANSWER)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __unifiedChatControls: Array<{ aborted: boolean }> }).__unifiedChatControls[0].aborted)).toBe(true);
    await drive(page, 0, "push", "Late private chunk after sign-in change.");
    await expect(message(page, "Late private chunk after sign-in change.")).toHaveCount(0);
    expect(await requests(page)).toHaveLength(1);
  });

  test("an account change never exposes the previous account's unsent draft", async ({ page }) => {
    const state = await openChat(page);
    const privateDraft = "Account A unsent private draft.";
    await page.getByTestId("chat-textarea").fill(privateDraft);
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(privateDraft);

    state.hidePreviousAccount();
    await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
      user: { id: "qa-user-b", name: "QA B", email: "qa-b@example.test" },
      expires: "2099-01-01T00:00:00.000Z",
    } }));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(message(page, FIRST_ANSWER)).toHaveCount(0);
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    await expect(page.getByText(privateDraft, { exact: true })).toHaveCount(0);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("an account switch cancels the previous identity's pending draft debounce", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, { viewport });
    const privateDraft = "Account A debounce must never run with account B authority.";
    await page.getByTestId("chat-textarea").fill(privateDraft);
    await switchToFixtureAccountB(page, state);
    await page.waitForTimeout(700);

    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    expect(state.writes.filter((write) =>
      write.method === "PUT" && write.body.text === privateDraft
    )).toEqual([]);
    expect(await persistentChatPostCount(page)).toBe(0);

    await switchToFixtureAccountA(page, state);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(privateDraft);
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(privateDraft);
    await page.reload();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(privateDraft);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a committed first Message cannot resurrect its consumed draft across A-to-B-to-A before the response", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, { fresh: true, viewport });
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    await page.route("**/api/conversations/qa-chat-created/messages", async (route) => {
      if (route.request().method() === "POST") {
        const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
        state.writes.push({
          method: "POST",
          path: "/api/conversations/qa-chat-created/messages",
          body,
        });
        // The database transaction has committed. Only delivery of the HTTP
        // response is delayed, which is the crash window this test owns.
        state.drafts.delete("new");
        held = true;
        await gate;
        await route.fulfill({
          status: 201,
          json: {
            success: true,
            created: 1,
            attachments: [],
            draftConsumed: true,
            messageMappings: [{
              requestId: ((body.messages as Array<{ clientRequestId: string }>)[0]).clientRequestId,
              messageId: qaMessageId("qa-chat-created", ((body.messages as Array<{ clientRequestId: string }>)[0]).clientRequestId),
            }],
          },
        });
        return;
      }
      await route.fallback();
    });
    const privateDraft = "Account A pending Message must not migrate into account B.";
    await submitComposer(page, privateDraft, viewport.width);
    await expect.poll(() => held).toBe(true);
    await switchToFixtureAccountB(page, state);
    await switchToFixtureAccountA(page, state);
    // A's pending question is echoed above, not repeated in the locked composer.
    await expect(page.getByTestId("chat-send-echo")).toContainText(privateDraft);
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    const writesAtSwitch = state.writes.length;
    await page.waitForTimeout(700);
    expect(state.writes.slice(writesAtSwitch).filter((write) =>
      write.method === "PUT" && write.path.endsWith("/drafts/new")
    )).toEqual([]);
    release();
    await page.waitForTimeout(700);

    await expect(page).not.toHaveURL(/conversation=qa-chat-created/);
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    expect(await requests(page)).toHaveLength(0);
    expect(state.writes.slice(writesAtSwitch).filter((write) =>
      write.path.includes("/api/products/chat/drafts/")
    )).toEqual([]);

    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
    expect(state.drafts.has("new")).toBe(false);
    await page.reload();
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    await expect(page.getByTestId("draft-conflict-dialog")).toHaveCount(0);
  });

  test("account B can own a submit while A is pending and A's stale finally cannot unlock B", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, { viewport });
    let releaseA = () => {};
    let releaseB = () => {};
    const gateA = new Promise<void>((resolve) => { releaseA = resolve; });
    const gateB = new Promise<void>((resolve) => { releaseB = resolve; });
    let heldA = false;
    let heldB = false;
    await page.route("**/api/conversations/*/messages", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const path = new URL(route.request().url()).pathname;
      if (path === `/api/conversations/${CONVERSATION}/messages`) {
        const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
        state.writes.push({ method: "POST", path, body });
        state.drafts.delete(CONVERSATION);
        heldA = true;
        await gateA;
        return route.fulfill({
          status: 201,
          json: {
            success: true,
            created: 1,
            attachments: [],
            draftConsumed: true,
            messageMappings: [{
              requestId: (((body as { messages: Array<{ clientRequestId: string }> }).messages)[0]).clientRequestId,
              messageId: qaMessageId(CONVERSATION, (((body as { messages: Array<{ clientRequestId: string }> }).messages)[0]).clientRequestId),
            }],
          },
        });
      }
      if (path === "/api/conversations/qa-chat-created-b/messages") {
        heldB = true;
        await gateB;
      }
      return route.fallback();
    });

    await submitComposer(page, "Account A pending submit.", viewport.width);
    await expect.poll(() => heldA).toBe(true);
    await switchToFixtureAccountB(page, state);
    const bDraft = "Account B owns an independent submit.";
    await page.getByTestId("chat-textarea").fill(bDraft);
    await expect(page.getByTestId("chat-send-button")).toBeEnabled();
    await page.getByTestId("chat-send-button").click();
    await expect.poll(() => heldB).toBe(true);
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");

    releaseA();
    await page.waitForTimeout(300);
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    // B's pending question stays echoed; A's stale finally did not end it.
    await expect(page.getByTestId("chat-send-echo")).toContainText(bDraft);
    await expect(page.getByTestId("chat-textarea")).toHaveValue("");
    expect(await requests(page)).toHaveLength(0);

    releaseB();
    await expect.poll(async () => (await requests(page)).length).toBe(1);
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    expect(JSON.stringify((await requests(page))[0].messages)).toContain(bDraft);
  });

  test("a stale preparation from the first A epoch cannot unfreeze or save the A draft after A-to-B-to-A", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, { viewport });
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    await page.route("**/api/chat/context", async (route) => {
      if (route.request().method() === "POST") {
        held = true;
        await gate;
      }
      await route.fallback();
    });
    const prompt = "The returning A epoch keeps this exact draft.";
    await submitComposer(page, prompt, viewport.width);
    await expect.poll(() => held).toBe(true);
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");

    await switchToFixtureAccountB(page, state);
    await switchToFixtureAccountA(page, state);
    await chooseConversation(page, CONVERSATION);
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    release();
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    // The detached A continuation is intentionally silent as well as
    // mutation-free. A toast from that continuation could overwrite feedback
    // owned by the current A epoch just as surely as a stale draft write.
    await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
    expect(await requests(page)).toHaveLength(0);

    await page.getByTestId("chat-textarea").fill(`${prompt} Still current.`);
    await expect.poll(() => state.drafts.get(CONVERSATION)?.text).toBe(`${prompt} Still current.`);
    await page.reload();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(`${prompt} Still current.`);
    expect(await persistentChatPostCount(page)).toBe(0);
  });

  test("a same-account conversation switch during first Message persistence remains selected", async ({ page }, testInfo) => {
    const viewport = testInfo.project.name.includes("mobile")
      ? MOBILE_VIEWPORT
      : DESKTOP_VIEWPORT;
    const state = await openChat(page, { fresh: true, viewport });
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    await page.route("**/api/conversations/qa-chat-created/messages", async (route) => {
      if (route.request().method() === "POST") {
        held = true;
        await gate;
      }
      await route.fallback();
    });
    await submitComposer(page, "A pending first turn must not reclaim the screen.", viewport.width);
    await expect.poll(() => held).toBe(true);
    await chooseConversation(page, SECOND_CONVERSATION);
    const secondDraft = "The explicitly selected conversation keeps this draft.";
    await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
    release();
    await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
    await page.getByTestId("chat-textarea").fill(secondDraft);
    await page.waitForTimeout(700);

    await expect(page).toHaveURL(new RegExp(`conversation=${SECOND_CONVERSATION}`));
    await expect(message(page, SECOND_ANSWER)).toBeVisible();
    await expect(page.getByTestId("chat-textarea")).toHaveValue(secondDraft);
    expect(await requests(page)).toHaveLength(0);
    expect(state.drafts.get(SECOND_CONVERSATION)?.text).toBe(secondDraft);
  });

  test("a restored attached question sends ordered references and keeps both turns' file cards after reload", async ({ page }) => {
    const attachment = {
      id: "qa-original-attachment", attachmentId: "qa-original-attachment", ordinal: 0,
      name: "recovered-question.pdf", mediaType: "application/pdf", size: 1024, kind: "file" as const,
    };
    const secondAttachment = {
      id: "qa-second-attachment", attachmentId: "qa-second-attachment", ordinal: 1,
      name: "recovered-notes.txt", mediaType: "text/plain", size: 128, kind: "file" as const,
    };
    const prompt = "Please inspect this restored attachment.";
    const state = await openChat(page, { messages: [
      { id: "attached-user", role: "user", content: prompt, attachments: [attachment, secondAttachment] },
      { id: "attached-error", role: "assistant", content: "", modelId: MODEL_A, status: "error" },
    ] });
    await expect(page.getByTestId("chat-attachment-card")).toHaveCount(2);
    await page.getByTestId("restore-chat-question").click();
    await expect(page.getByTestId("attachment-complete")).toHaveCount(2);
    await expect(page.getByTestId("attachment-complete").first()).toContainText(attachment.name);
    expect(await requests(page)).toHaveLength(0);
    await page.getByTestId("chat-send-button").click();
    await drive(page, 0, "push", "Restored attachment answered.");
    await drive(page, 0, "finish");
    await expect(message(page, "Restored attachment answered.")).toBeVisible();
    const savedUser = state.writes.flatMap((write) => (
      write.method === "POST" && write.path.endsWith("/messages")
        ? (write.body.messages ?? []) as Array<Record<string, unknown>> : []
    )).find((saved) => saved.role === "user" && saved.clientRequestId)!;
    expect(savedUser.attachmentReferences).toEqual([{ attachmentId: attachment.id }, { attachmentId: secondAttachment.id }]);
    expect(savedUser).not.toHaveProperty("attachmentUploadIds");
    const rebound = state.conversations[0].messages.find((saved) =>
      saved.role === "user" && saved.content === savedUser.content && saved.id !== "attached-user"
    )!.attachments!;
    expect(rebound.map((item) => item.name)).toEqual([attachment.name, secondAttachment.name]);
    expect(rebound[0].id).not.toBe(attachment.id);
    const sent = (await requests(page))[0];
    const userMessages = sent.messages?.filter((item) => item.role === "user") as Array<{
      content: string; attachments?: Array<{ attachmentId?: string; uploadId?: string }>;
    }>;
    expect(userMessages.at(-1)?.attachments?.map((item) => item.attachmentId)).toEqual(rebound.map((item) => item.id));
    expect(userMessages.at(-1)?.attachments?.every((item) => item.uploadId === undefined)).toBe(true);
    await page.reload();
    await expect(page.getByTestId("chat-attachment-card")).toHaveCount(4);
    await expect(page.getByTestId("chat-attachment-card").nth(2)).toContainText(attachment.name);
    await expect(page.getByTestId("chat-attachment-card").nth(3)).toContainText(secondAttachment.name);
    expect(await requests(page)).toHaveLength(0);
  });

  for (const failure of ["missing-file-410", "storage-503", "invalid-success-map"] as const) {
    test(`a restored attachment save ${failure} retains the question and file without sending an answer`, async ({ page }) => {
      const prompt = "Keep this attached question until it can be saved.";
      const attachment = {
        id: "qa-retained-attachment", attachmentId: "qa-retained-attachment", ordinal: 0,
        name: "retained-document.pdf", mediaType: "application/pdf", size: 1024, kind: "file" as const,
      };
      await openChat(page, { messages: [
        { id: "retained-u", role: "user", content: prompt, attachments: [attachment] },
        { id: "retained-a", role: "assistant", content: "", modelId: MODEL_A, status: "error" },
      ] });
      const savedBodies: Array<Record<string, unknown>> = [];
      await page.route(`**/api/conversations/${CONVERSATION}/messages`, async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const body = route.request().postDataJSON() as { messages: Array<Record<string, unknown>> };
        savedBodies.push(...body.messages);
        if (failure === "invalid-success-map") {
          const requestId = String(body.messages[0].clientRequestId);
          const messageId = qaMessageId(CONVERSATION, requestId);
          return route.fulfill({ status: 200, json: {
            success: true,
            created: 1,
            draftConsumed: true,
            messageMappings: [{ requestId, messageId }],
            attachments: [{ messageId, id: "qa-invalid-ordinal", ordinal: 8 }],
          } });
        }
        return route.fulfill({ status: failure === "missing-file-410" ? 410 : 503, json: {
          code: failure === "missing-file-410" ? "ATTACHMENT_UNAVAILABLE" : "ATTACHMENT_STORAGE_UNAVAILABLE",
        } });
      });
      await page.getByTestId("restore-chat-question").click();
      await page.getByTestId("chat-send-button").click();
      if (failure === "missing-file-410") {
        await expect(page.getByText(
          "This file is no longer stored and could not be read. Attach it again to continue.",
          { exact: true }
        )).toBeVisible();
        await expect(page.getByTestId("chat-textarea")).not.toHaveAttribute("readonly", "");
      } else {
        // An unmarked 5xx and a malformed 2xx are both total-state
        // ambiguity. Neither may turn an unchanged receipt into resend
        // authority.
        await expect(page.getByTestId("message-receipt-recovery-dialog")).toBeVisible();
        await expect(page.getByTestId("chat-textarea")).toHaveAttribute("readonly", "");
      }
      expect(savedBodies).toHaveLength(1);
      expect(savedBodies[0].attachmentReferences).toEqual([{ attachmentId: attachment.id }]);
      expect(await requests(page)).toHaveLength(0);
      await expect(page.getByTestId("chat-textarea")).toHaveValue(prompt);
      await expect(page.getByTestId("attachment-complete")).toContainText(attachment.name);
      await expect(page.getByTestId("chat-attachment-card")).toHaveCount(1);
    });
  }

  for (const change of ["conversation", "account"] as const) {
    test(`a late unclassified conversation lookup cannot overwrite a newer ${change}`, async ({ page }) => {
      const state = await openChat(page, { unclassifiedThird: true });
      let release = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      let held = false;
      await page.route(`**/api/conversations/${UNCLASSIFIED_CONVERSATION}`, async (route) => {
        // Snapshot the first identity's owned response before the later change.
        const detail = state.detail(UNCLASSIFIED_CONVERSATION);
        held = true;
        await gate;
        await route.fulfill({ json: detail });
      });
      await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${UNCLASSIFIED_CONVERSATION}"]`).click();
      await expect.poll(() => held).toBe(true);
      if (change === "conversation") {
        await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${SECOND_CONVERSATION}"]`).click();
        await expect(message(page, SECOND_ANSWER)).toBeVisible();
      } else {
        state.hidePreviousAccount();
        await page.route("**/api/auth/session**", (route) => route.fulfill({ json: {
          user: { id: "qa-user-b", name: "QA B", email: "qa-b@example.test" },
          expires: "2099-01-01T00:00:00.000Z",
        } }));
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect(message(page, FIRST_ANSWER)).toHaveCount(0);
      }
      const response = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/conversations/${UNCLASSIFIED_CONVERSATION}`);
      release();
      await response;
      await page.waitForTimeout(300);
      await expect(message(page, UNCLASSIFIED_ANSWER)).toHaveCount(0);
      if (change === "conversation") {
        await expect(message(page, SECOND_ANSWER)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`conversation=${SECOND_CONVERSATION}`));
      } else await expect(message(page, FIRST_ANSWER)).toHaveCount(0);
      expect(await requests(page)).toHaveLength(0);
    });
  }

  for (const failure of ["server-500", "network-reject"] as const) {
    test(`an unclassified lookup ${failure} describes failure without claiming or creating a new conversation`, async ({ page }) => {
      const state = await openChat(page, { unclassifiedThird: true });
      await page.route(`**/api/conversations/${UNCLASSIFIED_CONVERSATION}`, async (route) => {
        if (failure === "network-reject") await route.abort("failed");
        else await route.fulfill({ status: 500, json: { error: "QA detail temporarily unavailable" } });
      });
      await page.locator(`[data-testid="sidebar-conversation-item"][data-conversation-id="${UNCLASSIFIED_CONVERSATION}"]`).click();
      await expect(page.getByText("This conversation could not be opened. Your current conversation has not changed.", { exact: true })).toBeVisible();
      await expect(page.getByText("This conversation cannot be opened with the current account, so a new conversation was safely started instead.", { exact: true })).toHaveCount(0);
      await expect(message(page, FIRST_ANSWER)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`conversation=${CONVERSATION}`));
      expect(state.writes.filter((write) => write.method === "POST")).toEqual([]);
      expect(await requests(page)).toHaveLength(0);
    });
  }
});

test.describe("Chat single-transcript mobile composer", { tag: "@ui-risk" }, () => {
  test.use({ hasTouch: true });
  for (const width of [320, 390]) {
    test(`${width}px and 200% text preserve the textarea row and Korean composition`, async ({ page }, testInfo) => {
      await openChat(page, { viewport: { ...MOBILE_VIEWPORT, width } });
      await expect(page.getByTestId("mobile-chat-shell")).toBeVisible();
      await expect(page.getByTestId("chat-message-list")).toHaveCount(1);
      const textarea = page.getByTestId("chat-textarea");
      for (const fontSize of [16, 32] as const) {
        await setRootFontSize(page, fontSize);
        await textarea.fill("");
        const before = await textarea.boundingBox();
        await textarea.focus();
        await textarea.dispatchEvent("compositionstart", { data: "" });
        await textarea.fill("한국어 조합");
        await textarea.dispatchEvent("compositionupdate", { data: "한국어 조합" });
        await textarea.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true, keyCode: 229 });
        expect(await requests(page)).toHaveLength(0);
        const geometry = await textarea.evaluate((input) => {
          const textarea = input as HTMLTextAreaElement;
          const composer = textarea.closest<HTMLElement>('[data-testid="chat-input"]')!;
          const rect = textarea.getBoundingClientRect();
          const style = getComputedStyle(textarea);
          const px = (value: string) => Number.parseFloat(value) || 0;
          const cs = getComputedStyle(composer);
          const innerWidth = composer.getBoundingClientRect().width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth);
          const overlaps = [...composer.querySelectorAll<HTMLElement>("[data-testid]")].filter((node) => node !== textarea && !node.contains(textarea)).filter((node) => {
            const box = node.getBoundingClientRect();
            return Math.min(box.right, rect.right) > Math.max(box.left, rect.left) && Math.min(box.bottom, rect.bottom) > Math.max(box.top, rect.top);
          }).map((node) => node.dataset.testid);
          return {
            x: rect.x, width: rect.width, ratio: rect.width / innerWidth, height: rect.height,
            line: px(style.lineHeight) + px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth),
            overflow: composer.scrollWidth - composer.clientWidth,
            clipped: textarea.scrollHeight - textarea.clientHeight, scrollLeft: textarea.scrollLeft, overlaps,
          };
        });
        expect(geometry.ratio).toBeGreaterThanOrEqual(0.9);
        expect(geometry.height).toBeGreaterThanOrEqual(geometry.line - 0.5);
        expect(geometry.overlaps).toEqual([]);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        expect(geometry.clipped).toBeLessThanOrEqual(1);
        expect(geometry.scrollLeft).toBe(0);
        expect(geometry.x).toBeCloseTo(before!.x, 0);
        expect(geometry.width).toBeCloseTo(before!.width, 0);
        await expectNoHorizontalOverflow(page);
        if (width === 390 && fontSize === 16) {
          await page.screenshot({ path: testInfo.outputPath("chat-mobile-390-transcript.png"), fullPage: true });
        }
        await textarea.dispatchEvent("compositionend", { data: "한국어 조합" });
      }
    });
  }
});

test("an image model picked in Chat answers the send with an image in the same conversation", { tag: "@ui-risk" }, async ({ page }) => {
  // Owner direction 2026-11-25: no image mode. The picked image model answers
  // in this conversation even when the triage says the text is not an image.
  await page.context().addCookies([
    { name: "__tomverse_e2e_image_generation", value: "1", url: "http://127.0.0.1:3100" },
  ]);
  await openChat(page, { fresh: true });
  // Registered after the fixture so these answer instead of its catch-all.
  const turns: Array<Record<string, unknown>> = [];
  await page.route("**/api/chat/image-intent", route => route.fulfill({ json: { image: false } }));
  await page.route("**/api/conversations/*/image-turn", route => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    turns.push(body);
    return route.fulfill({ status: 202, json: { content: "[Image generated] a lighthouse at dusk",
      imageTurn: { groupId: "qa-chat-image-group", modelIds: body.imageModelIds } } });
  });
  await page.route("**/api/images/groups/qa-chat-image-group", route => route.fulfill({ json: {
    status: "succeeded",
    targets: [{ targetId: "qa-target", modelId: "gpt-image-2", currentGenerationId: "qa-chat-generation" }],
    generations: [{ generationId: "qa-chat-generation", modelId: "gpt-image-2", status: "succeeded", prompt: "a lighthouse at dusk",
      assets: [{ role: "original", url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1sAAAAASUVORK5CYII=" }] }],
  } }));

  await page.getByTestId("composer-model-select").click();
  await page.getByTestId("model-picker-tab-image").click();
  await page.getByTestId("image-model-tab-panel")
    .locator('[data-testid="image-model-option"][data-model-id="gpt-image-2"]').click();
  await expect(page.getByTestId("composer-model-select")).toContainText("GPT Image 2");
  await page.getByTestId("chat-textarea").fill("a lighthouse at dusk");
  await page.getByTestId("chat-send-button").click();

  await expect(page.getByTestId("chat-image-turn")).toBeVisible({ timeout: 15_000 });
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({ imageModelIds: ["gpt-image-2"] });
  await expect(page.getByTestId("image-generation-prompt")).toHaveCount(0);
  // The image model stays selected for the next send, like any model.
  await expect(page.getByTestId("composer-model-select")).toContainText("GPT Image 2");
});

test("Chat image Smart Adaptive keeps the draft when routing cannot suggest an image model", { tag: "@ui-risk" }, async ({ page }) => {
  await page.context().addCookies([
    { name: "__tomverse_e2e_image_generation", value: "1", url: "http://127.0.0.1:3100" },
    { name: "__tomverse_e2e_chat_image_intent", value: "1", url: "http://127.0.0.1:3100" },
  ]);
  await openChat(page, { fresh: true });
  let requests = 0;
  await page.route("**/api/chat/image-intent", (route) => {
    requests++;
    expect(route.request().postDataJSON()).toMatchObject({ text: "a lighthouse at dusk", explicitImageRequest: true });
    return route.fulfill({ json: { image: false } });
  });
  const fallbackCalls: string[] = [];
  for (const path of ["**/api/conversations/*/image-turn", "**/api/chat"]) {
    await page.route(path, (route) => {
      fallbackCalls.push(route.request().url());
      return route.abort();
    });
  }

  const draft = page.getByTestId("chat-textarea");
  await draft.fill("a lighthouse at dusk");
  await page.getByTestId("composer-model-select").click();
  await page.getByTestId("model-picker-tab-image").click();
  const toggle = page.getByTestId("image-auto-routing-toggle").getByRole("switch");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("image-model-credit-badge").first()).toHaveAttribute("data-usage-level", /^[1-5]$/);
  expect(requests).toBe(0);
  await page.getByTestId("model-picker-done").click();
  await expect(page.getByTestId("composer-model-select")).toContainText("Smart Adaptive");
  await page.getByTestId("chat-send-button").click();
  await expect(page.getByTestId("app-toast")).toContainText("No image model was selected");
  await expect(draft).toHaveValue("a lighthouse at dusk");
  expect(requests).toBe(1);
  expect(fallbackCalls).toEqual([]);

  const imageTurns: Array<{ imageModelIds?: string[] }> = [];
  await page.route("**/api/chat/image-intent", (route) =>
    route.fulfill({ json: { image: true, modelId: "gpt-image-2", preset: "standard" } }));
  await page.route("**/api/conversations/*/image-turn", (route) => {
    imageTurns.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { content: "[Image generated]",
      imageTurn: { groupId: "qa-auto-image-group", modelIds: ["gpt-image-2"] } } });
  });
  await page.getByTestId("chat-send-button").click();
  await expect.poll(() => imageTurns).toEqual([expect.objectContaining({ imageModelIds: ["gpt-image-2"] })]);
  expect(fallbackCalls).toEqual([]);
});
