import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { mock } from "node:test";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import * as aiModule from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { consumeChatStream } from "@/lib/chatStreamConsumer";
import { parseChatStreamTrailer, splitSearchMetadataTrailer } from "@/lib/webSearchStreamTrailer";
import {
  PromptRefinerChatExecutionError,
  validatePromptRefinerChatExecution,
} from "@/lib/promptRefinerChatExecutionCore";
import { preflightInputEstimate } from "@/lib/autoDispatchPreflight";
import {
  chatResponseAttemptFingerprint,
  decideAttemptClaim,
  type ChatResponseAttemptIdentity,
} from "@/lib/chatResponseAttemptCore";
import { buildTaskProfile } from "@/lib/taskProfileCore";
import { DispatchBoundaryError } from "@/lib/routingAttemptStore";
import type { ChatSearchSummary } from "@/lib/chatSearchObservation";
import type { ResponseLatencySample } from "@/lib/responseLatencyCore";

/**
 * §7's automatic fallback, executed through the route that performs it.
 *
 * ## The gap this closes
 *
 * The fallback's *policy* is covered (`tests/automaticFallbackBoundary.test.mjs`),
 * its *attempt sequence* is covered (`tests/routingAttemptSequence.test.mjs`),
 * and its *provider hold and settlement* are covered
 * (`tests/integration/chat-attempt-usage.db.test.ts`). What nothing executed
 * was `attemptFallback()` inside `app/api/chat/route.ts` -- the orchestration
 * that joins them: a routed turn whose primary dies before a visible token,
 * the swap announced in the stream, and a second model finishing the answer.
 *
 * That matters now because the first-token watch added for the stream liveness
 * fix spans both attempts. It is tied to "no visible token yet", which is
 * exactly the window §7 allows a fallback in, and its deadline is deliberately
 * *absolute* rather than restarted by the swap. Both of those were claims made
 * by construction and by comment; this is what executes them.
 *
 * ## How the turn is driven
 *
 * Entirely through environment variables and one request header -- no module
 * mock stands between the test and the routing decision. That is deliberate:
 * the keepalive contract file next door originally shrank its budgets with
 * `mock.module`, which applied locally and silently did not on CI, and every
 * case in it failed on the guard that noticed. Anything this file can drive
 * the way an operator would, it drives that way.
 *
 * The four locks on `lib/autoDrillOverride.ts` are all environment-shaped, and
 * `lib/routingFaultInjection.ts` already exists to make a primary fail before
 * its first chunk -- it is step 4 of the staging fallback drill
 * (`docs/ops/tomverse-chat-fallback-drill.md`). This uses the same two, which
 * is why the turn can be routed at all while the readiness register is
 * outstanding.
 */

const ROOT = resolve(import.meta.dirname, "..", "..");
const mod = (relativePath: string) =>
  pathToFileURL(resolve(ROOT, relativePath)).href;
const require = createRequire(import.meta.url);

/* -------------------------------------------------------------------------- */
/* The deployment this turn thinks it is running in                            */
/* -------------------------------------------------------------------------- */

const FAULT_SECRET = "fallback-drill-secret-0123456789";
const USER_ID = "fallback-user-1";
const CONVERSATION_ID = "fallback-conversation-1";
const ASSISTANT_MESSAGE_ID = "33333333-4444-4555-8666-777777777777";
const SOURCE_USER_MESSAGE_ID = "11111111-2222-4333-8444-555555555555";
const REQUESTED_MODEL_ID = "claude-haiku-4-5";
const ANSWER = "The second model finished the answer.";
const REFINER_PROMPT = "이 질문에 답해 줘. 사용자가 작성한 질문을 그대로 이해하고, 필요한 설명을 충분히 제공해 줘.";
const REFINER_SCOPE_ID = "44444444-4444-4444-8444-444444444444";
const REFINER_SUGGESTION_ID = "55555555-5555-4555-8555-555555555555";
let refinerMode: "explicit" | "auto" | null = null;
let presearchPreparationTrial: { question: string; source: { title: string; url: string; snippet: string }; order: string[] } | undefined;
const authoredFixtureQuestion = () => presearchPreparationTrial?.question ?? "이 질문에 답해 줘";
const delayFixture = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
let refinerRoutingOrder: string[] | null = null;
type LatencyContext = NonNullable<ResponseLatencySample["context"]>;
const refinerTimingArms: NonNullable<LatencyContext["refinerRouterPreparation"]>[] = [];
let textRefinerTrial: {
  order: string[];
  arm?: LatencyContext["refinerRouterPreparation"];
  observeResponse: (response: Response) => Promise<void>;
} | undefined;
let refinerPreviews = 0;
let refinerConsumes = 0;
let invalidateRefinerAfterPreview = false;
let pinnedResponse: Response | null = null;
let pinnedInputs: readonly object[] | null = null;
const routerInputs: Array<Parameters<typeof import("../../lib/autoModelSelection").selectAutoModel>[0]> = [];
const llmRouterInputs: Array<Parameters<typeof import("../../lib/autoLlmRouter").pickAutoModelWithLlm>[0]> = [];
let llmRouterRewrite: string | null = null;
let invalidRouterPick: { candidateMismatch?: true } | undefined;
let paidRouterCalls = 0;
let trivialRouterTrial: { text: string; firstMessageId: string; clock: number; samples: ResponseLatencySample[] } | undefined;
let fusedLocationRequired: boolean | undefined;
let fusionPayload: Record<string, unknown> | undefined;
let fusionReceipt: { requestDigest: string; expiresAt: Date; consumedAt?: Date } | null = null;
let fusionRouterDigest = "a".repeat(64);
let priorFusionMessage = false;
const fusionPriorAnswer = "77777777-7777-4777-8777-777777777777";
let fusionLatestSource = SOURCE_USER_MESSAGE_ID;
let fusionAttemptExists = false;
let fusionAnswerExists = false;
let displaceSourceAfterPick = false;
let llmSearchQueries: string[] | undefined;
let llmSearchModelId: string | undefined;
let llmSearchFileIntent: boolean | undefined;
let llmSimpleLookup: boolean | undefined;
let pairedSearchModel: MockLanguageModelV4 | undefined;
const pairedSearchCases = [
  {
    id: "nasa-voyager",
    question: "When did Voyager 1 and Voyager 2 launch? Cite both NASA mission pages.",
    initial: {
      query: "NASA Voyager 1 launch date", title: "NASA Voyager 1",
      url: "https://science.nasa.gov/mission/voyager/voyager-1/",
      snippet: "Voyager 1 launched on September 5, 1977.",
    },
    followUp: {
      query: "NASA Voyager 2 launch date", title: "NASA Voyager 2",
      url: "https://science.nasa.gov/mission/voyager/voyager-2/",
      snippet: "Voyager 2 launched on August 20, 1977.",
    },
    repeatsInitialSearch: false,
  },
  {
    id: "rfc-retry-after",
    question: "What does HTTP 429 mean, and what forms can Retry-After take? Cite the RFCs.",
    initial: {
      query: "RFC 6585 429 meaning", title: "RFC 6585",
      url: "https://www.rfc-editor.org/rfc/rfc6585.html#section-4",
      snippet: "HTTP 429 signals rate limiting. A response can include Retry-After.",
    },
    followUp: {
      query: "RFC 9110 Retry-After formats", title: "RFC 9110",
      url: "https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3",
      snippet: "Retry-After accepts an HTTP date or a delay expressed in seconds.",
    },
    repeatsInitialSearch: true,
  },
];
const himejiDecisionCase = {
  question: "When was Himeji Castle inscribed on the World Heritage List, under which criteria, and what is the link to the individual UNESCO inscription decision?",
  repeatQuery: "UNESCO Himeji Castle inscription year and criteria",
  initial: {
    query: "UNESCO Himeji-jo World Heritage List",
    title: "Himeji-jo",
    url: "https://whc.unesco.org/en/list/661/",
    snippet: "Himeji-jo was inscribed in 1993 under criteria (i) and (iv).",
  },
  followUp: {
    query: "UNESCO Himeji-jo individual inscription decision 17 COM XI",
    title: "Decision 17 COM XI",
    url: "https://whc.unesco.org/en/decisions/3337/",
    snippet: "Decision 17 COM XI records the inscription of Himeji-jo in 1993 under criteria (i) and (iv).",
  },
};
let pairedSearchCase: (typeof pairedSearchCases)[number] | typeof himejiDecisionCase | undefined;
let forceAppManagedSearch = false;
let forceNativeSearch = false;
let refusePresearchAdmission = false;
let throwAfterPresearch = false;
let failPresearchBackend: false | "all" | "partial" = false;
const presearchCalls: unknown[] = [];
const presearchSettlements: Record<string, unknown>[] = [];
let testBudgetNotice: (() => Promise<void>) | undefined;
let failEvidenceSetup: (() => never) | undefined;
// Thrown by the reservation seam, to say a database blinked before anything was dispatched.
let databaseFailureAtAccess: unknown;
const realPresearch = require(resolve(ROOT, "lib/chatRouterPresearch.ts")) as typeof import("../../lib/chatRouterPresearch");
mock.module(mod("lib/chatRouterPresearch.ts"), { namedExports: {
  ...realPresearch,
  appendRouterSearchEvidence: (...args: Parameters<typeof realPresearch.appendRouterSearchEvidence>) =>
    failEvidenceSetup ? failEvidenceSetup() : realPresearch.appendRouterSearchEvidence(...args),
} });
const realMonitoring = require(resolve(ROOT, "lib/providerMonitoring.ts")) as typeof import("../../lib/providerMonitoring");
mock.module(mod("lib/providerMonitoring.ts"), { namedExports: {
  ...realMonitoring,
  notifyProviderBudgetIfNeeded: (provider: Parameters<typeof realMonitoring.notifyProviderBudgetIfNeeded>[0]) =>
    testBudgetNotice ? testBudgetNotice() : realMonitoring.notifyProviderBudgetIfNeeded(provider),
} });
const realSearchCapability = require(resolve(ROOT, "lib/webSearchCapability.ts")) as typeof import("../../lib/webSearchCapability");
mock.module(mod("lib/webSearchCapability.ts"), { namedExports: {
  ...realSearchCapability,
  getWebSearchCapability: (model: Parameters<typeof realSearchCapability.getWebSearchCapability>[0]) =>
    forceAppManagedSearch ? realSearchCapability.getWebSearchCapability("gemini-3-1-pro")
      : forceNativeSearch ? realSearchCapability.getWebSearchCapability("gpt-5-6-luna") : realSearchCapability.getWebSearchCapability(model),
} });
const realSearchBackend = require(resolve(ROOT, "lib/webSearchBackendAdapter.ts")) as typeof import("../../lib/webSearchBackendAdapter");
mock.module(mod("lib/webSearchBackendAdapter.ts"), { namedExports: {
  ...realSearchBackend,
  runWebSearchBackendRequest: async (_backend: unknown, request: { query: string }) => {
    assert.equal(ledger.accessAcquisitions, 1, "search cannot precede credit admission");
    presearchCalls.push(request);
    if (presearchPreparationTrial) {
      presearchPreparationTrial.order.push("presearch");
      return { ok: true, results: [presearchPreparationTrial.source] };
    }
    if (pairedSearchCase) {
      const result = "repeatQuery" in pairedSearchCase && request.query === pairedSearchCase.repeatQuery
        ? pairedSearchCase.initial
        : [pairedSearchCase.initial, pairedSearchCase.followUp].find(source => source.query === request.query);
      assert.ok(result, "use the same two official sources in both arms");
      await delay(10);
      return { ok: true, results: [{ title: result.title, url: result.url, snippet: result.snippet }] };
    }
    if (failPresearchBackend === "all" || (failPresearchBackend === "partial" && request.query === "another fact")) return { ok: false, failure: "backend_timeout" };
    return { ok: true, results: [{ title: "Search evidence", url: "https://example.com/evidence", snippet: "Verified fixture fact." }] };
  },
} });
let continuationScenario: { reads: number; revokeAt: number; outcome: "locked" | "source_deleted" | "flag_off" } | null = null;
let historyQueries: string[][] = [];
let disableHistoryAfterRead = false;
const realContinuation = require(resolve(ROOT, "lib/externalContinuationService.ts")) as typeof import("../../lib/externalContinuationService");
const { planSelectedContinuationSeed } = require(resolve(ROOT, "lib/externalContinuationSeedCore.ts")) as typeof import("../../lib/externalContinuationSeedCore");
const { buildContinuationSeedPrompt } = require(resolve(ROOT, "lib/externalContinuationSeedPrompt.ts")) as typeof import("../../lib/externalContinuationSeedPrompt");
const continuationPlan = planSelectedContinuationSeed({
  messages: [{ role: "user", ordinal: 200, content: "Latest correction: budget AUD70.", truncated: false }],
  selectedMessages: [{ role: "user", ordinal: 0, content: "Earlier budget AUD100.", truncated: false }],
  passages: [{ ordinal: 0, start: 0, end: 22 }], sourceMessageCount: 201,
});
const continuationPrompt = buildContinuationSeedPrompt({ provider: "chatgpt", importedAt: null, plan: continuationPlan });
const handoffTranscript = "Imported reference: Kyoto / AUD 1,500.\nPrior Tomverse reference: Option two is food and gardens.";
mock.module(mod("lib/externalContinuationService.ts"), { namedExports: { ...realContinuation,
  searchContinuationHistory: async (input: Parameters<typeof realContinuation.searchContinuationHistory>[0]) => {
    historyQueries.push(input.queries);
    const plan = { ...continuationPlan, seedVersion: "ext-seed-v4-retrieved" as const, historyOutcome: "matched" as const,
      turns: [...continuationPlan.turns, { role: "user" as const, ordinal: 42, text: "Kyoto, not Osaka.", shortened: false,
        ranges: [{ start: 0, end: 17 }], retrievedRanges: [{ start: 0, end: 17 }] }] };
    if (disableHistoryAfterRead) process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED = "false";
    return { outcome: "seeded", seed: { ...input.prepared, plan,
      prompt: buildContinuationSeedPrompt({ provider: "chatgpt", importedAt: null, plan }) } };
  },
  loadContinuationTurnSeed: async (input: Parameters<typeof realContinuation.loadContinuationTurnSeed>[0]) => {
    if (!continuationScenario) return realContinuation.loadContinuationTurnSeed(input);
    continuationScenario.reads++;
    if (continuationBridge?.reviewHandoff && continuationScenario.reads >= continuationScenario.revokeAt) {
      throw new TestApiSecurityError(409, "REVIEW_HANDOFF_CONTEXT_UNAVAILABLE", "The linked reference is unavailable.");
    }
    return continuationScenario.reads >= continuationScenario.revokeAt
      ? { seed: null, outcome: continuationScenario.outcome }
      : input.prepared ? { outcome: "seeded", seed: input.prepared } : { outcome: "seeded", seed: {
        sourceId: "source", sourceConversationDigest: "source-digest", sourceDigestVersion: 1,
        plan: continuationPlan, prompt: continuationBridge?.reviewHandoff
          ? { ...continuationPrompt, transcriptText: handoffTranscript } : continuationPrompt } };
  },
} });
const realSettings = require(resolve(ROOT, "lib/appSettings.ts")) as typeof import("../../lib/appSettings");
mock.module(mod("lib/appSettings.ts"), { namedExports: { ...realSettings,
  isExternalContinuationEnabledCached: async () => continuationScenario ? true : realSettings.isExternalContinuationEnabledCached(),
  isAutoExplorationEnabled: async () => {
    if (!presearchPreparationTrial) return realSettings.isAutoExplorationEnabled();
    const { order } = presearchPreparationTrial;
    order.push("settings_start");
    await delayFixture(70);
    order.push("settings_done");
    return false;
  },
} });
const realLatency = require(resolve(ROOT, "lib/responseLatencyServer.ts")) as typeof import("../../lib/responseLatencyServer");
mock.module(mod("lib/responseLatencyServer.ts"), { namedExports: {
  createServerLatency: (id: string) => {
    const trial = trivialRouterTrial;
    const timing = realLatency.createServerLatency(id, trial ? () => trial.clock : undefined);
    if (!trial && !refinerMode) return timing;
    let arm: LatencyContext["trivialRouterArm"];
    let refinerArm: LatencyContext["refinerRouterPreparation"];
    return {
      ...timing,
      setRefinerRouterPreparation(value: typeof refinerArm, path?: LatencyContext["refinerRouterPath"]) {
        refinerArm = value;
        if (path === "text" && textRefinerTrial) textRefinerTrial.arm = value;
        timing.setRefinerRouterPreparation(value, path);
      },
      trivialRouterArm(value: NonNullable<typeof arm>) {
        arm = value;
        timing.trivialRouterArm(value);
      },
      finish(outcome: ResponseLatencySample["outcome"], modelId: string | null, provider: string | null) {
        timing.finish(outcome, modelId, provider);
        if (refinerArm) refinerTimingArms.push(refinerArm);
        trial?.samples.push({ ...timing.dimensions, modelId, provider, outcome, source: "server",
          timings: timing.prestream().timings,
          context: { build: "a".repeat(40), routerPresearch: "unset", parallelContextPrecheck: "unset",
            compactSearchMenu: "unset", trivialRouterArm: arm } });
      },
    };
  },
} });
const realLlmRouter = require(resolve(ROOT, "lib/autoLlmRouter.ts")) as typeof import("../../lib/autoLlmRouter");
const realRouterGuidance = require(resolve(ROOT, "lib/autoLlmRouterGuidance.ts")) as typeof import("../../lib/autoLlmRouterGuidance");
const readRouterGuidance = async (...args: Parameters<typeof realRouterGuidance.readActiveRouterGuidance>) => {
  refinerRoutingOrder?.push("guidance");
  if (textRefinerTrial) {
    textRefinerTrial.order.push("guidance start");
    await delay(25);
    textRefinerTrial.order.push("guidance end");
  }
  return realRouterGuidance.readActiveRouterGuidance(...args);
};
mock.module(mod("lib/autoLlmRouterGuidance.ts"), { namedExports: {
  ...realRouterGuidance,
  readActiveRouterGuidance: readRouterGuidance,
} });
mock.module(mod("lib/autoLlmRouter.ts"), { namedExports: {
  ...realLlmRouter,
  pickAutoModelWithLlm: async (input: Parameters<typeof realLlmRouter.pickAutoModelWithLlm>[0]) => {
    llmRouterInputs.push(input);
    if (invalidRouterPick) {
      input.onCallOutcome?.("invalid", invalidRouterPick.candidateMismatch);
      return null;
    }
    if (trivialRouterTrial) {
      trivialRouterTrial.clock += 40;
      input.onCallOutcome?.("picked");
      return { modelId: input.ruleModelId, rewrite: null, requiresFileGeneration: false };
    }
    if (input.locationFusion) {
      input.locationFusion.onRouterDigest(fusionRouterDigest);
      if (input.locationFusion.resume) return input.locationFusion.resume.pick;
      if (refinerRoutingOrder) {
        await input.preparedGuidance;
        refinerRoutingOrder.push("router");
      }
      input.onCallOutcome?.("picked");
      paidRouterCalls++;
      if (displaceSourceAfterPick) fusionLatestSource = "newer-durable-user";
      return { modelId: input.ruleModelId, rewrite: null, requiresLocation: fusedLocationRequired };
    }
    if (continuationScenario && input.importedSource) {
      if (input.historySearch) {
        await input.historySearch.read(["Kyoto"]);
        if (!(await input.historySearch.verify())) return null;
      }
      input.onCallOutcome?.("picked"); paidRouterCalls++;
      return { modelId: input.eligibleModelIds.find(id => id !== input.ruleModelId) ?? input.ruleModelId,
        rewrite: null, requiresFileGeneration: false };
    }
    if (!llmRouterRewrite && !llmSearchQueries) return null;
    if (input.verifyPreparedContext && !(await input.verifyPreparedContext())) return null;
    if (textRefinerTrial) {
      await (input.preparedGuidance ?? readRouterGuidance());
      textRefinerTrial.order.push("router");
      input.onCallOutcome?.("picked");
    }
    presearchPreparationTrial?.order.push("router");
    paidRouterCalls++;
    return { modelId: llmSearchModelId ?? input.ruleModelId,
      rewrite: llmRouterRewrite, searchQueries: llmSearchQueries, requiresFileGeneration: llmSearchFileIntent, simpleLookup: llmSimpleLookup };
  },
} });
const shadowInputs: Array<import("../../lib/routingShadow").RoutingShadowInput> = [];

const realPinnedRoute = require(resolve(ROOT, "lib/pinnedDeploymentRoute.ts")) as typeof import("../../lib/pinnedDeploymentRoute");
mock.module(mod("lib/pinnedDeploymentRoute.ts"), { namedExports: {
  enterPinnedDeploymentChat: (input: Parameters<typeof realPinnedRoute.enterPinnedDeploymentChat>[0]) => {
    if (!pinnedResponse) return realPinnedRoute.enterPinnedDeploymentChat(input);
    pinnedInputs = input.messages;
    return Promise.resolve({ route: "dispatched" as const, providerCalls: 1 as const,
      hold: "settled" as const, response: pinnedResponse });
  },
} });

// The real store's lock/CAS/audit boundary has separate PostgreSQL tests.
// This fixture supplies its validated result to the real Chat orchestration;
// no checked-in release authority, AppSetting or provider key is enabled.
mock.module(mod("lib/promptRefinerChatExecutionRelease.ts"), { namedExports: {
  promptRefinerChatExecutionRelease: () => ({
    explicitEnabled: refinerMode === "explicit", autoEnabled: refinerMode === "auto",
  }),
} });
mock.module(mod("lib/promptRefinerChatExecutionStore.ts"), { namedExports: {
  previewPromptRefinerChatExecution: async (
    input: Parameters<typeof import("../../lib/promptRefinerChatExecutionStore").previewPromptRefinerChatExecution>[0]
  ) => {
    assert.ok(refinerMode);
    if (presearchPreparationTrial) {
      const { order } = presearchPreparationTrial;
      order.push("refiner_start");
      await delayFixture(80);
      order.push("refiner_done");
    }
    refinerRoutingOrder?.push("refiner");
    if (textRefinerTrial) {
      textRefinerTrial.order.push("refiner start");
      await delay(40);
      textRefinerTrial.order.push("refiner end");
    }
    const view = validatePromptRefinerChatExecution({ ...input,
      held: { id: REFINER_SUGGESTION_ID, userId: USER_ID, conversationId: CONVERSATION_ID,
        surface: "chat", scopeId: REFINER_SCOPE_ID, scopeEpoch: 1, recoveryEpoch: 0,
        sourceMessageId: SOURCE_USER_MESSAGE_ID, sourcePrompt: authoredFixtureQuestion(),
        refinedPrompt: presearchPreparationTrial ? `${authoredFixtureQuestion()} Cite the source.` : REFINER_PROMPT, requestId: "66666666-6666-4666-8666-666666666666",
        refinerVersion: "suggest-v2", mode: refinerMode, state: "ready",
        expiresAt: new Date("2026-10-10T00:05:00Z") },
      facts: { userId: USER_ID, conversationId: CONVERSATION_ID,
        sourceMessageId: SOURCE_USER_MESSAGE_ID, persistedSourcePrompt: authoredFixtureQuestion(),
        recoveryEpoch: 0, scope: { id: REFINER_SCOPE_ID, epoch: 1, surface: "chat", conversationId: CONVERSATION_ID },
        dbNow: new Date("2026-10-10T00:00:00Z"), explicitEnabled: refinerMode === "explicit",
        autoEnabled: refinerMode === "auto", autoConversation: conversationSelectionMode === "auto", killSwitch: false },
    });
    refinerPreviews += 1;
    return view;
  },
  consumePreviewedPromptRefinerChatExecution: async (
    _input: Parameters<typeof import("../../lib/promptRefinerChatExecutionStore").consumePreviewedPromptRefinerChatExecution>[0],
    preview: Awaited<ReturnType<typeof import("../../lib/promptRefinerChatExecutionStore").previewPromptRefinerChatExecution>>,
  ) => {
    assert.equal(refinerConsumes, 0);
    if (invalidateRefinerAfterPreview) throw new PromptRefinerChatExecutionError();
    refinerConsumes += 1;
    return preview;
  },
} });
let forceAnthropicPrimary = false;
let useApexUsageClass = false;
const tailModelFixtures = [
  { id: "glm-5-3-flash", templateId: "glm-5.2", apiModel: "glm-5.3-flash" },
  { id: "qwen3-8-flash", templateId: "qwen3.6-flash", apiModel: "qwen3.8-flash" },
] as const;
const tailModelIds = tailModelFixtures.map(model => model.id);
let useTailModelFixtures = false;
// Anthropic chat models are file-capable by provider now, and a turn that was
// offered tools is never retried on another model (`tools_offered`). The
// forced-Anthropic case is about the location cache across a fallback, so its
// models are unticked, as an administrator would untick them.
const realModelRegistry = require(resolve(ROOT, "lib/modelRegistry.ts")) as typeof import("../../lib/modelRegistry");
mock.module(mod("lib/modelRegistry.ts"), { namedExports: {
  ...realModelRegistry,
  getRuntimeModels: async (...args: Parameters<typeof realModelRegistry.getRuntimeModels>) => {
    const models = await realModelRegistry.getRuntimeModels(...args);
    if (useTailModelFixtures) {
      const fixtureModels = tailModelFixtures.map(({ id, templateId, apiModel }) => {
        const template = models.find(model => model.id === templateId);
        assert.ok(template, templateId);
        return { ...template, id, apiModel, contextWindowTokens: 131_072 };
      });
      return [...models.filter(model => !tailModelIds.some(id => id === model.id)), ...fixtureModels];
    }
    if (useApexUsageClass) {
      return models.map(model => model.id === REQUESTED_MODEL_ID ? { ...model, usageClass: "apex" as const } : model);
    }
    return forceAnthropicPrimary
      ? models.map((model) => model.provider === "anthropic" ? { ...model, fileToolsOverride: false } : model)
      : models;
  },
} });
const realAutoSelection = require(resolve(ROOT, "lib/autoModelSelection.ts")) as typeof import("../../lib/autoModelSelection");
const modelPickInputs: Array<Parameters<typeof realAutoSelection.applyLlmModelPick>> = [];
const modelPickResults: Array<ReturnType<typeof realAutoSelection.applyLlmModelPick>> = [];
mock.module(mod("lib/autoModelSelection.ts"), { namedExports: {
  ...realAutoSelection,
  applyLlmModelPick: (...args: Parameters<typeof realAutoSelection.applyLlmModelPick>) => {
    const result = realAutoSelection.applyLlmModelPick(...args);
    modelPickInputs.push(args);
    modelPickResults.push(result);
    return result;
  },
  selectAutoModel: (input: Parameters<typeof realAutoSelection.selectAutoModel>[0]) => {
    routerInputs.push(input);
    return realAutoSelection.selectAutoModel(forceAnthropicPrimary
      ? { ...input, models: input.models.filter((model) => model.provider === "anthropic") } : input);
  },
} });
const realRoutingShadow = require(resolve(ROOT, "lib/routingShadow.ts")) as typeof import("../../lib/routingShadow");
mock.module(mod("lib/routingShadow.ts"), { namedExports: {
  ...realRoutingShadow,
  isRouterShadowEnabled: () => refinerMode !== null || realRoutingShadow.isRouterShadowEnabled(),
  scheduleRoutingShadowRun: (buildInput: () => import("../../lib/routingShadow").RoutingShadowInput) => {
    if (refinerMode !== null) shadowInputs.push(buildInput());
    else realRoutingShadow.scheduleRoutingShadowRun(buildInput);
  },
} });

/** Milliseconds. Chosen the same way the keepalive file's are -- see there. */
const KEEPALIVE_INTERVAL_MS = 25;
const FIRST_TOKEN_DEADLINE_MS = 1_500;

process.env.E2E_DISABLE_DATABASE = "true";
// Unrelated continuation cases exercise the explicit history opt-out.
process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED = "false";
process.env.DATABASE_URL ||=
  "postgresql://e2e:e2e@127.0.0.1:1/e2e?connect_timeout=1";
process.env.DIRECT_URL ||= process.env.DATABASE_URL;
process.env.NEXTAUTH_SECRET ||= "server-contract-test-secret";
process.env.NEXTAUTH_URL ||= "http://127.0.0.1:3100";
// Always replace an inherited key so this no-provider fixture cannot make a paid call.
process.env.OPENAI_API_KEY = "server-contract-test-key";
process.env.ANTHROPIC_API_KEY ||= "server-contract-test-key";

// Lock 1 of the drill override: not production. `resolveDeploymentEnvironment`
// fails closed, so this has to be said out loud.
process.env.APP_ENV = "staging";
// Lock 2: the fault-injection credential, which is also what makes the primary
// fail below. One secret, not two.
process.env.ROUTING_FAULT_INJECTION_SECRET = FAULT_SECRET;
// Lock 3: an explicit subject allowlist. Empty would route nobody.
process.env.AUTO_ROUTER_DRILL_SUBJECTS = USER_ID;

// The cohort itself is not bypassed by the drill override -- only readiness is
// -- so the rollout still has to admit this account.
process.env.AUTO_ROUTER_KILL_SWITCH = "off";
process.env.AUTO_ROUTER_ROLLOUT_PERCENT = "100";
process.env.AUTO_ROUTER_ELIGIBLE_PLANS = "Pro";
process.env.AUTO_ROUTER_COHORT_SALT = "fallback-contract-salt";

// The feature under test, off by default in every deployment.
process.env.AUTO_ROUTER_FALLBACK_ENABLED = "on";

// The liveness budgets, through the same operator seam the keepalive file uses.
process.env.CHAT_STREAM_KEEPALIVE_INTERVAL_MS = String(KEEPALIVE_INTERVAL_MS);
process.env.CHAT_FIRST_TOKEN_DEADLINE_MS = String(FIRST_TOKEN_DEADLINE_MS);

let activeSession: { user: { id: string; email: string } } | null = {
  user: { id: USER_ID, email: "fallback-qa@tomverse.app" },
};

mock.module("next-auth/next", {
  namedExports: {
    getServerSession: async () => activeSession,
  },
});

const GUEST_SUBJECT_KEY = `guest:${"a".repeat(64)}` as const;
const GUEST_IP_KEY = `ip:${"b".repeat(64)}`;
const GUEST_AUTHORITY_A = "77777777-7777-4777-8777-777777777777";
const GUEST_AUTHORITY_B = "88888888-8888-4888-8888-888888888888";
const GUEST_NONCE_A = "99999999-9999-4999-8999-999999999999";
const GUEST_NONCE_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const GUEST_TURN_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GUEST_TURN_B = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GUEST_RUNTIME_COMMIT = "d".repeat(40);
const GUEST_RUNTIME_DEPLOYMENT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const GUEST_ACTIVATION_DIGEST = "e".repeat(64);
const GUEST_CONFIG_DIGEST = "f".repeat(64);
const GUEST_REFINED_PROMPT =
  "정제된 실행 관점으로 정확히 답하고 필요한 근거만 간결하게 설명해 줘.";
const guestLifecycle: string[] = [];

const guestRelease = Object.freeze({
  state: "active" as const,
  binding: Object.freeze({
    runtimeCommitSha: GUEST_RUNTIME_COMMIT,
    runtimeDeploymentId: GUEST_RUNTIME_DEPLOYMENT,
    configDigest: GUEST_CONFIG_DIGEST,
  }),
  activationPairDigest: GUEST_ACTIVATION_DIGEST,
  activationAuditLogId: "guest-auto-activation-audit",
  baseRouterActivationAuditLogId: "router-activation-audit",
  baseProductActivationAuditLogId: "product-activation-audit",
  actorUserId: USER_ID,
  approvedAt: "2026-10-12T00:00:00.000Z",
});

let guestAuthorityVerificationCalls = 0;
const guestAuthorityPayload = (
  authorityId: string,
  nonce: string,
  subjectKey: `guest:${string}` = GUEST_SUBJECT_KEY
) => Object.freeze({
  version: 1 as const,
  purpose: "guest_chat_smart_adaptive" as const,
  product: "chat" as const,
  policyVersion: 1 as const,
  authorityId,
  nonce,
  subjectKey,
  sourceCommitSha: GUEST_RUNTIME_COMMIT,
  runtimeDeploymentId: GUEST_RUNTIME_DEPLOYMENT,
  activationPairDigest: GUEST_ACTIVATION_DIGEST,
  configDigest: GUEST_CONFIG_DIGEST,
  issuedAtMs: Date.now() - 1_000,
  expiresAtMs: Date.now() + 60_000,
});

mock.module(mod("lib/guestChatAutoAuthority.ts"), {
  namedExports: {
    verifyGuestChatAutoCapability: (token: string) => {
      guestAuthorityVerificationCalls += 1;
      guestLifecycle.push("authority");
      if (token === "guest-authority-a") {
        return { ok: true as const, payload: guestAuthorityPayload(
          GUEST_AUTHORITY_A,
          GUEST_NONCE_A
        ) };
      }
      if (token === "guest-authority-b") {
        return { ok: true as const, payload: guestAuthorityPayload(
          GUEST_AUTHORITY_B,
          GUEST_NONCE_B
        ) };
      }
      if (token === "guest-authority-wrong-principal") {
        return { ok: false as const, reason: "subject_mismatch" as const };
      }
      return { ok: false as const, reason: "expired" as const };
    },
  },
});

mock.module(mod("lib/guestChatSmartAdaptiveReleaseStore.ts"), {
  namedExports: {
    readGuestChatSmartAdaptiveRelease: async () => guestRelease,
  },
});

let guestTurnstileCalls = 0;
mock.module(mod("lib/turnstile.ts"), {
  namedExports: {
    ensureGuestVerified: async () => {
      guestTurnstileCalls += 1;
      return "guest-verification=test; Path=/; HttpOnly";
    },
  },
});

type GuestRefinerMode = "refined" | "unknown" | "budget_refusal" | "held";
let guestRefinerMode: GuestRefinerMode = "refined";
type GuestKnownUndispatchedRefusalMode =
  | "none"
  | "gemini_prefill"
  | "runtime_unavailable"
  | "catalogue_host"
  | "router_no_candidate";
let guestKnownUndispatchedRefusalMode: GuestKnownUndispatchedRefusalMode = "none";
let guestRefinerGate: Readonly<{
  entered: () => void;
  continue: Promise<void>;
}> | null = null;
const guestRefinerInputs: Array<{ authorityId: string; sourcePrompt: string }> = [];
mock.module(mod("lib/promptRefinerGuestProductService.ts"), {
  namedExports: {
    refineGuestChatPrompt: async (input: {
      authorityId: string;
      sourcePrompt: string;
    }) => {
      guestRefinerInputs.push(input);
      guestLifecycle.push("refiner");
      if (guestRefinerMode === "held") {
        assert.ok(guestRefinerGate, "held Refiner requires an explicit gate");
        guestRefinerGate.entered();
        await guestRefinerGate.continue;
      }
      if (guestRefinerMode === "unknown") {
        return {
          outcome: "original_fallback" as const,
          reason: "unavailable" as const,
          billingUnknown: true,
          executionReceiptId: "guest-refiner-unknown-receipt",
        };
      }
      if (guestRefinerMode === "budget_refusal") {
        return {
          outcome: "original_fallback" as const,
          reason: "budget_exhausted" as const,
          billingUnknown: false,
          executionReceiptId: "guest-refiner-budget-refusal-receipt",
        };
      }
      return {
        outcome: "refined" as const,
        refinedPrompt: GUEST_REFINED_PROMPT,
        executionReceiptId: "guest-refiner-success-receipt",
      };
    },
  },
});

const realGuestAutoSelection = require(
  resolve(ROOT, "lib/guestChatAutoSelection.ts")
) as typeof import("../../lib/guestChatAutoSelection");
const guestSelectionInputs: Array<
  Parameters<typeof realGuestAutoSelection.selectGuestChatAutoModel>[0]
> = [];
const guestSelectionOutputs: Array<
  ReturnType<typeof realGuestAutoSelection.selectGuestChatAutoModel>
> = [];
mock.module(mod("lib/guestChatAutoSelection.ts"), {
  namedExports: {
    ...realGuestAutoSelection,
    selectGuestChatAutoModel: (
      input: Parameters<typeof realGuestAutoSelection.selectGuestChatAutoModel>[0]
    ) => {
      guestSelectionInputs.push(input);
      guestLifecycle.push("router");
      const selected = realGuestAutoSelection.selectGuestChatAutoModel(input);
      const output = guestKnownUndispatchedRefusalMode === "router_no_candidate"
        ? ({ routed: false, reason: "no_candidate" } as const)
        : guestKnownUndispatchedRefusalMode === "gemini_prefill" && selected.routed
          ? {
              ...selected,
              modelId: "gemini-flash-lite-latest",
              fallbackCandidateModelIds: [],
            }
          : selected;
      guestSelectionOutputs.push(output);
      return output;
    },
  },
});

let durableAttemptAdmissionRefused = false;
let durableAttemptAdmissionCalls = 0;
let locationIntentLimitCalls = 0;
let locationIntentLimitRefused = false;
/** The pre-dispatch storage check: what it was asked, and whether the store is full. */
let messageStoreFull = false;
const messageCapacityChecks: Array<{ conversationId: string | null; count: number; bytes: number }> = [];
class TestApiSecurityError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfter?: number
  ) {
    super(message);
  }
}
mock.module(mod("lib/apiSecurity.ts"), {
  namedExports: {
    apiSecurityResponse: (error: unknown) =>
      error instanceof TestApiSecurityError
        ? Response.json(
            { error: error.message, code: error.code },
            {
              status: error.status,
              headers: error.retryAfter
                ? { "Retry-After": String(error.retryAfter) }
                : undefined,
            }
          )
        : null,
    assertMessageCapacity: async () => undefined,
    checkMessageCapacity: async (_db: unknown, _userId: string, conversationId: string | null, count: number, bytes: number) => {
      messageCapacityChecks.push({ conversationId, count, bytes });
      if (messageStoreFull) {
        throw new TestApiSecurityError(409, "MESSAGE_STORAGE_QUOTA_EXCEEDED", "Message storage quota exceeded.");
      }
    },
    consumeApiRateLimit: async (
      request: Request,
      subject: string,
      scope: string,
      limits: { minute: number; day: number },
      options?: { skipIpBucket?: boolean },
    ) => {
      if (scope === "chat-location-intent") {
        locationIntentLimitCalls++;
        assert.equal(subject, `user:${"c".repeat(64)}`);
        assert.deepEqual(limits, { minute: 30, day: 2_000 });
        assert.ok(request instanceof Request);
        assert.ok(!options?.skipIpBucket);
        if (locationIntentLimitRefused) throw new TestApiSecurityError(429, "API_RATE_LIMITED", "Too many requests.");
        return;
      }
      if (scope !== "chat-durable-attempt") return;
      durableAttemptAdmissionCalls += 1;
      if (durableAttemptAdmissionRefused) {
        throw new TestApiSecurityError(
          429,
          "API_RATE_LIMITED",
          "Too many requests.",
          30
        );
      }
    },
    readLimitedJson: async () => ({}),
    reserveDailyUploadBytes: async () => undefined,
  },
});

let contextConsumeSucceeds = true;
type TestContextVerification = "ok" | "stale" | "expired" | "invalid_signature";
let contextVerification: TestContextVerification = "ok";
let contextSequence: TestContextVerification[] = [];
const contextReads: { query: string }[] = [];
// Project workspace: the conversation's project as the server would read it.
type FixtureProject = {
  projectId: string; name: string; revision: number; contextEnabled: boolean; archived: boolean;
  memoryScope: "project_only" | "project_and_personal"; autoMemoryEnabled: boolean; instructions: string;
};
let fixtureProject: FixtureProject | null = null;
const projectExtractionEnqueues: string[] = [];
const chatExtractionEnqueues: string[] = [];
mock.module(mod("lib/projectWorkspaceService.ts"), {
  namedExports: {
    resolveConversationProjectScope: async () => fixtureProject,
    resolveProjectScopeById: async () => fixtureProject,
  },
});
mock.module(mod("lib/projectMemoryExtraction.ts"), {
  namedExports: {
    enqueueNativeProjectExtraction: async (input: { conversationId: string }) => {
      projectExtractionEnqueues.push(input.conversationId);
      return { outcome: "skipped", reason: "operator_off" };
    },
    enqueueNativeChatExtraction: async (input: { conversationId: string }) => {
      chatExtractionEnqueues.push(input.conversationId);
      return { outcome: "skipped", reason: "operator_off" };
    },
  },
});
mock.module(mod("lib/chatTurnContext.ts"), {
  namedExports: {
    buildChatTurnContext: async (input: { query: string; project?: FixtureProject | null }) => {
      contextReads.push(input);
      const project = input.project?.contextEnabled ? input.project : null;
      return {
        fingerprint: "verified-context-fingerprint",
        fingerprintInput: {},
        systemPrompt: null,
        memoryTokens: 0,
        profileTokens: 0,
        projectTokens: project ? 12 : 0,
        project: { project, materialSources: project ? [{ fileId: "file-1", ordinal: 0, fileName: "spec.md" }] : [] },
        memory: {
          prompt: { text: null, usedCount: 0 },
          truncatedByBudget: false,
        },
        profile: { knowledgeChunkCount: 0 },
      };
    },
  },
});
mock.module(mod("lib/chatContextBundleService.ts"), {
  namedExports: {
    verifyChatContextBundle: (token: string, options: { currentFingerprint?: string }) => {
      assert.ok(token);
      // Envelope checks reject invalid/expired tokens before loading context;
      // source/fingerprint drift is decided only after the context is rebuilt.
      const verification = options.currentFingerprint === undefined
        ? (contextVerification === "invalid_signature" || contextVerification === "expired" ? contextVerification : "ok")
        : contextSequence.shift() ?? contextVerification;
      if (verification !== "ok") return { ok: false, reason: verification };
      return { ok: true, payload: { bundleId: "context-bundle-one", expiresAtMs: Date.now() + 60_000,
        memoryTokens: 0, profileTokens: 0,
        semanticSteps: { memoryRerank: false, knowledgeNeighbours: false, knowledgeRerank: false } } };
    },
    consumeContextBundle: async () =>
      contextConsumeSucceeds
        ? { consumed: true }
        : { consumed: false, reason: "already_consumed" },
    // No semantic step was used: what every bundle says while the switches are off.
    readChatContextBundleSemanticSteps: () => ({
      memoryRerank: false,
      knowledgeNeighbours: false,
      knowledgeRerank: false,
    }),
  },
});

/* -------------------------------------------------------------------------- */
/* The provider streams these two attempts get                                 */
/* -------------------------------------------------------------------------- */

type Attempt = {
  /** The model id `streamText` was asked for. */
  modelId: string | null;
  /** The `onError` the route passed; absent means the SDK's own default. */
  onError?: (event: { error: unknown }) => unknown;
  /** The provider options this attempt was dispatched with. */
  providerOptions?: unknown;
  /** Whether its stream was cancelled, and with what. */
  cancelledWith: unknown;
  messages: Array<{ role: string; content: unknown }>;
  toolNames: string[];
  searchDescription?: string;
  preparesStep: boolean;
  /** The step hook itself, so a test can ask what a given step is given. */
  prepareStep?: (options: { stepNumber: number; steps: unknown[]; messages: unknown[] }) => unknown;
  /** What reached the provider-facing abort signal. */
  providerAbortedWith: unknown;
  /** The provider signal state at the exact reader-cancel boundary. */
  providerAbortedBeforeReaderCancel: boolean;
};

const attempts: Attempt[] = [];
const attemptLifecycle: string[] = [];

/**
 * What the second attempt does.
 *
 * `"answers"` is the ordinary §7 recovery. `"silent"` opens its stream and
 * never writes, which is how the absolute first-token deadline is observed
 * spanning the swap.
 */
let fallbackBehaviour:
  | "answers"
  | "silent"
  | "partial"
  | "completion_wait" = "answers";
let primaryAnswerChunks: string[] | undefined;
let primaryAnswerGate: Promise<void> | undefined;
/** Reasoning parts the answering attempt reports to `onChunk` first. */
let providerReasoningParts: Array<Record<string, unknown>> | undefined;
/** Extra request headers for the next `ask`. */
let askExtraHeaders: Record<string, string> = {};
let injectPrimaryFault = true;
let turnLocation: Record<string, unknown> | undefined;
let completionUsageRead = false;
let releasePendingCompletionUsage: () => void = () => {};
let fallbackTransitionAbortAt:
  | "none"
  | "after_stream_created"
  | "during_record_dispatched"
  | "during_primary_reader_cancel" = "none";
let abortActiveRequest: () => void = () => {};
let recordDispatchedCalls = 0;
let recordDispatchStartedCalls = 0;
let failDispatchStart = false;
let throwAfterFallbackDispatchRecord = false;
let throwBeforeFallbackStreamReturn = false;
let throwGuestProviderUnknown = false;

mock.module("ai", {
  namedExports: {
    ...aiModule,
    streamText: (options: Parameters<typeof aiModule.streamText>[0]) => {
      const index = attempts.length;
      if (throwAfterPresearch) throw new Error("POST_PRESEARCH_PROVIDER_FAILURE");
      if (index > 0 && throwBeforeFallbackStreamReturn) {
        throw new Error("FALLBACK_STREAM_CONSTRUCTOR_TEST_FAILURE");
      }
      const searchDescription = options.tools?.web_search?.description;
      const attempt: Attempt = {
        modelId:
          (options.model as { modelId?: string } | undefined)?.modelId ?? null,
        onError: options.onError as Attempt["onError"],
        providerOptions: options.providerOptions,
        cancelledWith: null,
        messages: options.messages as Attempt["messages"],
        toolNames: Object.keys(options.tools ?? {}),
        searchDescription: typeof searchDescription === "string" ? searchDescription : undefined,
        preparesStep: typeof options.prepareStep === "function",
        prepareStep: options.prepareStep as Attempt["prepareStep"],
        providerAbortedWith: null,
        providerAbortedBeforeReaderCancel: false,
      };
      attempts.push(attempt);
      attemptLifecycle.push(`${index}:provider_start`);
      if (pairedSearchModel) {
        return aiModule.streamText({ ...options, model: pairedSearchModel });
      }
      if (activeSession === null) guestLifecycle.push("provider");
      if (throwGuestProviderUnknown) {
        throw new Error("GUEST_PROVIDER_UNKNOWN_TEST_FAILURE");
      }
      // Attempt 0 is failed by the injected fault, not by this stream: the
      // route wraps the reader in `faultedReader`, which is the drill's own
      // mechanism rather than a shape invented here.
      const silent = index > 0 && fallbackBehaviour === "silent";
      const partial = index > 0 && fallbackBehaviour === "partial";
      const completionWait =
        index > 0 && fallbackBehaviour === "completion_wait";
      const abortSignal = options.abortSignal as AbortSignal | undefined;
      const observeProviderAbort = () => {
        attempt.providerAbortedWith = abortSignal?.reason ?? "aborted";
        attemptLifecycle.push(`${index}:provider_abort`);
      };
      if (abortSignal?.aborted) observeProviderAbort();
      else abortSignal?.addEventListener("abort", observeProviderAbort, { once: true });

      const usage = {
        inputTokens: 100,
        outputTokens: 20,
        cachedInputTokens: 0,
        inputTokenDetails: { cacheReadTokens: 0 },
        outputTokenDetails: { reasoningTokens: 0 },
      };
      const usagePromise = completionWait
        ? new Promise<typeof usage>((resolve) => {
            releasePendingCompletionUsage = () => resolve(usage);
          })
        : Promise.resolve(usage);

      if (index > 0 && fallbackTransitionAbortAt === "after_stream_created") {
        queueMicrotask(abortActiveRequest);
      }

      return {
        textStream: new ReadableStream<string>({
          async start(controller) {
            if ((index === 0 && injectPrimaryFault) || silent) return;
            if (index === 0 && primaryAnswerGate) await primaryAnswerGate;
            // Stream parts the text stream never carries, as the SDK hands
            // them to `onChunk` before the first visible token.
            for (const chunk of providerReasoningParts ?? []) void options.onChunk?.({ chunk } as never);
            for (const chunk of (index === 0 ? primaryAnswerChunks : undefined) ?? [ANSWER]) controller.enqueue(chunk);
            if (textRefinerTrial) await delay(25);
            if (!partial) controller.close();
          },
          cancel(reason) {
            if (
              index === 0 &&
              fallbackTransitionAbortAt === "during_primary_reader_cancel"
            ) {
              abortActiveRequest();
            }
            attempt.providerAbortedBeforeReaderCancel = abortSignal?.aborted === true;
            attempt.cancelledWith = reason ?? "cancelled";
            attemptLifecycle.push(`${index}:reader_cancel`);
          },
        }),
        response: Promise.resolve({
          id: `resp-fallback-${index}`,
          modelId: attempt.modelId,
          headers: {},
          messages: [],
        }),
        get usage() {
          if (completionWait) completionUsageRead = true;
          return usagePromise;
        },
        finishReason: Promise.resolve("stop"),
        rawFinishReason: Promise.resolve("end_turn"),
        content: Promise.resolve([]),
        providerMetadata: Promise.resolve({}),
      };
    },
  },
});

/* -------------------------------------------------------------------------- */
/* The database                                                                */
/* -------------------------------------------------------------------------- */

const world = {
  messages: [] as Array<{ id: string; status: string; modelId: string; content?: string; searchMetadata?: unknown }>,
  terminals: [] as Array<Record<string, unknown>>,
};
let failAssistantPersistence = false;

const DEFAULTS: Record<string, () => unknown> = {
  findUnique: () => null,
  findFirst: () => null,
  findUniqueOrThrow: () => null,
  findMany: () => [],
  create: () => ({}),
  createMany: () => ({ count: 0 }),
  update: () => ({}),
  updateMany: () => ({ count: 0 }),
  upsert: () => ({}),
  delete: () => ({}),
  deleteMany: () => ({ count: 0 }),
  count: () => 0,
  aggregate: () => ({ _sum: {}, _count: 0 }),
  groupBy: () => [],
};

/*
  `selectionMode: "auto"` is what makes this a routed turn rather than a manual
  one, and `productKey: "chat"` is what lets it be routed at all --
  `lib/autoProductBoundary.ts` refuses Review and Studio before the cohort is
  ever consulted.
*/
let conversationSelectionMode: "auto" | "manual" = "auto";
let selectedConversationModels = [REQUESTED_MODEL_ID];
let planModelLimit = 4;
const attachmentObjectPrefix = `attachments/${createHash("sha256")
  .update("fallback-qa@tomverse.app")
  .digest("hex")
  .slice(0, 20)}/`;
type MockStoredAttachment = {
  id: string;
  uploadId: string | null;
  userId: string;
  conversationId: string;
  name: string;
  mediaType: string;
  size: number;
  kind: "text" | "file";
  objectKey: string;
  unavailableAt: null;
  unavailableReason: null;
};
let persistedSourceAttachments: MockStoredAttachment[] = [];
let resolvedAttachmentRows: MockStoredAttachment[] = [];
const syntheticR2Objects = new Map<string, Buffer>();
const realR2 = require(resolve(ROOT, "lib/r2.ts")) as typeof import("../../lib/r2");
mock.module(mod("lib/r2.ts"), { namedExports: {
  ...realR2,
  readR2Object: async (key: string) => {
    const body = syntheticR2Objects.get(key);
    assert.ok(body, "this contract suite must never read live storage");
    return Buffer.from(body);
  },
} });
let conversationProductKey: "chat" | "review" = "chat";
let continuationBridge: { id: string; reviewHandoff?: object } | null = null;
let messageFindFirstArgs: Array<Record<string, unknown>> = [];
let lastDurableClaimInput: Record<string, unknown> | null = null;
type InstrumentationAttemptRow = {
  id: string;
  attemptIndex: number;
  modelId: string;
  state: "draft" | "finalized" | "dispatch_started" | "dispatched" | "terminal";
};
const instrumentationAttemptRows = new Map<string, InstrumentationAttemptRow>();
let primaryGroundedManifest: { searchToolDescription: string; qwenThinkingBudget: number | null } | undefined;
const closedInstrumentationAttempts: Array<
  Omit<InstrumentationAttemptRow, "state"> & { outcome: string }
> = [];

let contextConversationAccess: "owned" | "locked" | "missing" = "owned";
const conversationRow = (selectBridge = false) => contextConversationAccess === "missing" ? null : ({
  id: CONVERSATION_ID,
  userId: USER_ID,
  password: contextConversationAccess === "locked" ? "fixture-locked" : null,
  selectedModels: JSON.stringify(selectedConversationModels),
  kind: "chat",
  productKey: conversationProductKey,
  ...(selectBridge ? { continuationBridge } : {}),
  selectionMode: conversationSelectionMode,
  projectId: fixtureProject?.projectId ?? null,
  chatRecoveryEpoch: 0,
  messages: [{ id: fusionLatestSource, role: "user" }, ...(priorFusionMessage ? [{ id: fusionPriorAnswer, role: "assistant" }] : [])],
  responseAttempts: fusionAttemptExists ? [{ assistantMessageId: ASSISTANT_MESSAGE_ID }] : [],
  routerLocationPreparations: fusionReceipt ? [fusionReceipt] : [],
});

const OVERRIDES: Record<string, Record<string, (args: never) => unknown>> = {
  chatRouterLocationPreparation: {
    create: ({ data }: { data: NonNullable<typeof fusionReceipt> }) => {
      assert.equal(fusionReceipt, null);
      fusionReceipt = data;
      return data;
    },
    updateMany: ({ where, data }: { where: { requestDigest: string; expiresAt: { gt: Date } }; data: { consumedAt: Date } }) => {
      if (!fusionReceipt || fusionReceipt.consumedAt || where.requestDigest !== fusionReceipt.requestDigest ||
        fusionReceipt.expiresAt <= where.expiresAt.gt) return { count: 0 };
      fusionReceipt.consumedAt = data.consumedAt;
      return { count: 1 };
    },
  },
  conversation: {
    findUnique: () => conversationRow(),
    findFirst: (args: { select?: { continuationBridge?: { select?: { id?: boolean } }; messages?: { orderBy: { createdAt?: string }[] } } }) => {
      const row = conversationRow(args.select?.continuationBridge?.select?.id);
      return row && trivialRouterTrial && args.select?.messages?.orderBy[0]?.createdAt === "asc"
        ? { ...row, messages: [{ id: trivialRouterTrial.firstMessageId, role: "user" }] }
        : row;
    },
  },
  message: {
    findUnique: () => fusionAnswerExists ? { role: "assistant", content: "Already answered", conversation: { userId: USER_ID } } : null,
    findFirst: (args: Record<string, unknown>) => {
      messageFindFirstArgs.push(args);
      const where = args.where as { id?: string; role?: string } | undefined;
      if (where?.role === "assistant") {
        return {
          id: ASSISTANT_MESSAGE_ID,
          role: "assistant",
          content: "Recovered canonical answer.",
          status: "normal",
          modelId: REQUESTED_MODEL_ID,
          pendingJobId: null,
          searchMetadata: null,
          createdAt: new Date("2026-09-13T00:00:00.000Z"),
          memoryUsedCount: 2,
          knowledgeChunkCount: 1,
          artifacts: [],
          attachments: [],
          providerContext: { private: true },
        };
      }
      return {
        id: where?.id ?? SOURCE_USER_MESSAGE_ID,
        content: pairedSearchCase?.question ?? trivialRouterTrial?.text ?? authoredFixtureQuestion(),
        attachments: persistedSourceAttachments,
      };
    },
    create: (args: {
      data: { id: string; status: string; modelId: string; content?: string; searchMetadata?: unknown };
    }) => {
      if (failAssistantPersistence && args.data.id === ASSISTANT_MESSAGE_ID) {
        throw new Error("FORCED_ASSISTANT_MESSAGE_TX_FAILURE");
      }
      world.messages.push({
        id: args.data.id,
        status: args.data.status,
        modelId: args.data.modelId,
        content: args.data.content,
        searchMetadata: args.data.searchMetadata,
      });
      return args.data;
    },
  },
  messageAttachment: {
    findMany: () => resolvedAttachmentRows,
  },
};

const modelProxy = (model: string) =>
  new Proxy(
    {},
    {
      get: (_target, verb: string) => {
        const override = OVERRIDES[model]?.[verb];
        const fallback = DEFAULTS[verb];
        if (!override && !fallback) return undefined;
        return async (args: never) => (override ? override(args) : fallback!());
      },
    }
  );

const prismaFake: Record<string, unknown> = {};
const prismaProxy: unknown = new Proxy(prismaFake, {
  get: (target, property: string) => {
    if (property === "then") return undefined;
    if (property === "$transaction") {
      return async (arg: unknown) =>
        typeof arg === "function"
          ? (arg as (tx: unknown) => unknown)(prismaProxy)
          : Promise.all(arg as unknown[]);
    }
    if (property === "$connect" || property === "$disconnect") {
      return async () => undefined;
    }
    if (property === "$executeRaw" || property === "$executeRawUnsafe") {
      return async () => 0;
    }
    if (property === "$queryRaw" || property === "$queryRawUnsafe") {
      return async () => [];
    }
    if (!(property in target)) {
      (target as Record<string, unknown>)[property] = modelProxy(property);
    }
    return (target as Record<string, unknown>)[property];
  },
});

mock.module(mod("lib/prisma.ts"), { namedExports: { prisma: prismaProxy } });

let durableRevision = 0;
let durableClaimMode:
  | "claimed"
  | "reattach"
  | "reattach-completed"
  | "conflict" = "claimed";
let durableClaimCalls = 0;
let durableTerminalFails = false;
/** The conversation a pre-Router peek finds an attempt bound in; null is none. */
let peekedAttemptConversationId: string | null = null;
let durablePeekCalls = 0;
let peekFails = false;
/**
 * When set, the claim decides as the real one does: the stored identity's
 * fingerprint from lib/chatResponseAttemptCore.ts, compared by
 * `decideAttemptClaim`. The peek then reads this store too.
 */
let realClaimStore: Map<string, ChatResponseAttemptIdentity> | null = null;
class DurableConflict extends Error {
  readonly code = "CHAT_ATTEMPT_ID_REUSED";
}
const realClaimDisposition = (input: Record<string, unknown>) => {
  const identity: ChatResponseAttemptIdentity = {
    assistantMessageId: String(input.assistantMessageId),
    userId: String(input.userId),
    conversationId: String(input.conversationId),
    sourceUserMessageId: String(input.sourceUserMessageId),
    requestedModelId: String(input.requestedModelId),
    fingerprint: chatResponseAttemptFingerprint({
      conversationId: String(input.conversationId),
      sourceUserMessageId: String(input.sourceUserMessageId),
      requestedModelId: String(input.requestedModelId),
      requestPayloadDigest: String(input.requestPayloadDigest),
    }),
  };
  const existing = realClaimStore!.get(identity.assistantMessageId) ?? null;
  const decision = decideAttemptClaim(existing, identity);
  if (decision.action === "conflict") throw new DurableConflict();
  if (decision.action === "create") realClaimStore!.set(identity.assistantMessageId, identity);
  return decision.action === "reattach" ? "reattach" as const : "claimed" as const;
};
mock.module(mod("lib/chatResponseAttemptPersistence.ts"), {
  namedExports: {
    ChatAttemptCapacityError: class extends Error {
      readonly code = "CHAT_ATTEMPT_STORAGE_QUOTA_EXCEEDED";
      readonly status = 409;
    },
    ChatAttemptCasError: class extends Error { readonly code = "CHAT_ATTEMPT_REVISION_CONFLICT"; },
    ChatAttemptIdentityConflictError: DurableConflict,
    ChatAttemptScopeError: class extends Error { readonly code = "CHAT_ATTEMPT_SCOPE_NOT_FOUND"; },
    peekChatResponseAttempt: async (_userId: string, assistantMessageId: string) => {
      durablePeekCalls += 1;
      if (peekFails) throw new Error("attempt peek unavailable");
      if (realClaimStore) return realClaimStore.get(assistantMessageId) ?? null;
      return peekedAttemptConversationId === null
        ? null
        : { assistantMessageId, conversationId: peekedAttemptConversationId };
    },
    claimChatResponseAttempt: async (input: Record<string, unknown>) => {
      durableClaimCalls += 1;
      lastDurableClaimInput = input;
      const realDisposition = realClaimStore ? realClaimDisposition(input) : null;
      if (!realDisposition && durableClaimMode === "conflict") throw new DurableConflict();
      return {
      disposition: realDisposition ?? (durableClaimMode === "reattach-completed"
        ? "reattach"
        : durableClaimMode),
      attempt: {
        ...input,
        fingerprint: "a".repeat(64),
        actualModelId: durableClaimMode === "reattach-completed"
          ? REQUESTED_MODEL_ID
          : null,
        provider: durableClaimMode === "reattach-completed" ? "anthropic" : null,
        status: durableClaimMode === "reattach-completed" ? "completed" : "claimed",
        partialContent: durableClaimMode === "reattach-completed"
          ? "Recovered canonical answer."
          : "",
        checkpointRevision: durableClaimMode === "reattach-completed" ? 3 : 0,
        finishReason: durableClaimMode === "reattach-completed" ? "stop" : null,
        failureCode: null,
        terminalAt: durableClaimMode === "reattach-completed"
          ? new Date("2026-09-13T00:00:03.000Z")
          : null,
        createdAt: new Date("2026-09-13T00:00:00.000Z"),
        updatedAt: new Date("2026-09-13T00:00:00.000Z"),
      },
    };
    },
    checkpointChatResponseAttempt: async (input: Record<string, unknown>) => ({
      ...input,
      fingerprint: "a".repeat(64),
      requestedModelId: REQUESTED_MODEL_ID,
      status: "streaming",
      checkpointRevision: ++durableRevision,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      finishReason: null,
      failureCode: null,
      terminalAt: null,
      createdAt: new Date("2026-09-13T00:00:00.000Z"),
      updatedAt: new Date("2026-09-13T00:00:00.000Z"),
    }),
    terminalChatResponseAttempt: async (input: Record<string, unknown>, tx?: unknown) => {
      if (input.continuationSourcePlan) assert.equal(tx, prismaProxy, "source evidence shares the completed Message transaction");
      world.terminals.push(input);
      if (durableTerminalFails) throw new Error("DURABLE_TERMINAL_TEST_FAILURE");
      return undefined;
    },
  },
});

/* -------------------------------------------------------------------------- */
/* The seams that cost money and hold slots                                    */
/* -------------------------------------------------------------------------- */

const realChatSecurity = require(resolve(ROOT, "lib/chatSecurity.ts")) as Record<
  string,
  unknown
>;

/*
  The provider hold the primary took, and the periods it was taken in.

  `attemptFallback` refuses outright without both -- a second hold has to go
  into the same day and month the first one did, and a turn that reserved
  nothing has no evidence of which those were.

  Held for every provider in the catalogue rather than for one. The Router
  picks the primary, and which model that is depends on the catalogue, on
  health signals and on the profile of the prompt -- none of which this file
  is asserting about. Naming a single provider here would make the test fail
  with `no_provider_hold` the day the Router's answer changed, which is a
  fact about the catalogue rather than about the fallback.
*/
const { AVAILABLE_MODELS } = require(resolve(ROOT, "lib/models.ts")) as {
  AVAILABLE_MODELS: ReadonlyArray<{ provider: string; enabled?: boolean }>;
};

const HELD_PROVIDERS = [
  ...new Set(
    AVAILABLE_MODELS.filter((model) => model.enabled !== false).map(
      (model) => model.provider
    )
  ),
];

const providerHoldEntries = HELD_PROVIDERS.flatMap((provider) => [
  {
    key: `provider:${provider}`,
    period: "provider-cost-day",
    amountMicroUsd: 1_000,
  },
  {
    key: `provider:${provider}`,
    period: "provider-cost-month",
    amountMicroUsd: 1_000,
  },
]);

const reservation = {
  reservationId: "reservation-fallback-1",
  userId: USER_ID,
  traceId: "trace-fallback-1",
  source: "chat" as const,
  modelId: REQUESTED_MODEL_ID,
  provider: "anthropic" as const,
  entries: providerHoldEntries,
};

type GuestLedgerMode =
  | "normal"
  | "insufficient"
  | "known_concurrency"
  | "known_prehold_mismatch"
  | "known_ledger_refusal"
  | "ambiguous_conversion";
let guestLedgerMode: GuestLedgerMode = "normal";
type GuestPrehold = import("../../lib/guestChatAutoQuotaCore").GuestAutoCreditPrehold;
type GuestClaim = {
  subjectKey: string;
  authorityId: string;
  clientTurnId: string;
  prehold: GuestPrehold;
  phase: "guest_auto_prehold" | "exact";
  status: "guest_auto_preheld" | "reserved" | "guest_auto_released" |
    "guest_auto_unknown";
};
const guestClaimsByAuthority = new Map<string, GuestClaim>();
const guestClaimsByTurn = new Map<string, GuestClaim>();
const guestReserveInputs: Array<Record<string, unknown>> = [];
const guestConvertInputs: Array<Record<string, unknown>> = [];
const guestReleaseInputs: Array<Record<string, unknown>> = [];
const guestUnknownInputs: Array<Record<string, unknown>> = [];
const guestReadInputs: Array<Record<string, unknown>> = [];
type GuestReleaseOutcome = "normal" | "ambiguous_before_commit" |
  "ambiguous_after_commit";
let guestReleaseOutcome: GuestReleaseOutcome = "normal";
type GuestUnknownOutcome = "normal" | "ambiguous_before_commit" |
  "ambiguous_after_commit";
let guestUnknownOutcome: GuestUnknownOutcome = "normal";

class TestGuestAutoCreditLedgerError extends Error {
  constructor(readonly code:
    | "duplicate_binding"
    | "quota_exhausted"
    | "transition_invalid") {
    super(code);
  }
}

mock.module(mod("lib/guestChatAutoCreditLedger.ts"), {
  namedExports: {
    reserveGuestAutoCreditPrehold: async (input: {
      access: { subjectKey: string };
      binding: {
        authority: { authorityId: string };
        clientTurnId: string;
      };
      candidates: Array<{
        modelId: string;
        provider: string;
        usageCredits: number;
        guestEligible: true;
      }>;
      traceId: string;
    }) => {
      guestReserveInputs.push(input as unknown as Record<string, unknown>);
      guestLifecycle.push("prehold");
      if (guestLedgerMode === "insufficient") {
        throw new TestGuestAutoCreditLedgerError("quota_exhausted");
      }
      const authorityKey =
        `${input.access.subjectKey}:${input.binding.authority.authorityId}`;
      const turnKey = `${input.access.subjectKey}:${input.binding.clientTurnId}`;
      const authorityClaim = guestClaimsByAuthority.get(authorityKey);
      const turnClaim = guestClaimsByTurn.get(turnKey);
      if (
        (authorityClaim && authorityClaim.clientTurnId !== input.binding.clientTurnId) ||
        (turnClaim && turnClaim.authorityId !== input.binding.authority.authorityId)
      ) {
        throw new TestGuestAutoCreditLedgerError("duplicate_binding");
      }
      if (authorityClaim) {
        if (
          authorityClaim.phase !== "guest_auto_prehold" ||
          authorityClaim.status !== "guest_auto_preheld"
        ) {
          throw new TestGuestAutoCreditLedgerError("transition_invalid");
        }
        return {
          claim: "replay_preheld" as const,
          state: {
            reservationId: "guest-auto-reservation",
            phase: authorityClaim.phase,
            status: authorityClaim.status,
          },
          prehold: authorityClaim.prehold,
        };
      }
      const reachableCandidates = input.candidates.filter(
        (candidate) => candidate.usageCredits > 0
      );
      assert.ok(reachableCandidates.length > 0, "Guest Auto needs a reachable model");
      const basis = reachableCandidates.reduce((current, candidate) =>
        candidate.usageCredits > current.usageCredits ? candidate : current
      );
      const prehold = Object.freeze({
        basisModelId: basis.modelId,
        basisProvider: basis.provider,
        minuteAmount: 1 as const,
        dayAmount: basis.usageCredits,
        monthAmount: basis.usageCredits,
        reachableCandidates: Object.freeze([...reachableCandidates]),
      });
      const claim: GuestClaim = {
        subjectKey: input.access.subjectKey,
        authorityId: input.binding.authority.authorityId,
        clientTurnId: input.binding.clientTurnId,
        prehold,
        phase: "guest_auto_prehold",
        status: "guest_auto_preheld",
      };
      guestClaimsByAuthority.set(authorityKey, claim);
      guestClaimsByTurn.set(turnKey, claim);
      return {
        claim: "new" as const,
        state: {
          reservationId: "guest-auto-reservation",
          phase: claim.phase,
          status: claim.status,
        },
        prehold,
      };
    },
    convertGuestAutoCreditPrehold: async (input: {
      access: { subjectKey: string };
      binding: { authority: { authorityId: string } };
      budget: { modelId: string; provider: string };
      traceId: string;
    }) => {
      guestConvertInputs.push(input as unknown as Record<string, unknown>);
      guestLifecycle.push("conversion");
      if (guestLedgerMode === "known_concurrency") {
        const AccessError = realChatSecurity.ChatAccessError as new (
          status: number,
          code: string,
          message: string
        ) => Error;
        throw new AccessError(
          409,
          "CHAT_CONCURRENCY_EXCEEDED",
          "Synthetic known concurrency refusal."
        );
      }
      if (guestLedgerMode === "known_prehold_mismatch") {
        const AccessError = realChatSecurity.ChatAccessError as new (
          status: number,
          code: string,
          message: string
        ) => Error;
        throw new AccessError(
          409,
          "GUEST_AUTO_PREHOLD_MISMATCH",
          "Synthetic known prehold mismatch."
        );
      }
      if (guestLedgerMode === "ambiguous_conversion") {
        throw new Error("SYNTHETIC_CONVERSION_COMMIT_OUTCOME_UNKNOWN");
      }
      if (guestLedgerMode === "known_ledger_refusal") {
        throw new TestGuestAutoCreditLedgerError("transition_invalid");
      }
      const claim = guestClaimsByAuthority.get(
        `${input.access.subjectKey}:${input.binding.authority.authorityId}`
      );
      assert.ok(claim, "conversion requires the preheld dual claim");
      claim.phase = "exact";
      claim.status = "reserved";
      return {
        leaseId: "lease-guest-auto-1",
        setCookie: undefined,
        usageReservation: {
          reservationId: "reservation-guest-auto-1",
          userId: null,
          traceId: input.traceId,
          source: "chat" as const,
          modelId: input.budget.modelId,
          provider: input.budget.provider,
          entries: [],
        },
      };
    },
    releaseGuestAutoCreditPrehold: async (input: {
      access: { subjectKey: string };
      binding: { authority: { authorityId: string } };
    }) => {
      guestReleaseInputs.push(input as unknown as Record<string, unknown>);
      if (guestReleaseOutcome === "ambiguous_before_commit") {
        throw new Error("SYNTHETIC_GUEST_AUTO_RELEASE_OUTCOME_UNKNOWN");
      }
      const claim = guestClaimsByAuthority.get(
        `${input.access.subjectKey}:${input.binding.authority.authorityId}`
      );
      assert.ok(claim, "release requires the preheld dual claim");
      claim.status = "guest_auto_released";
      if (guestReleaseOutcome === "ambiguous_after_commit") {
        throw new Error("SYNTHETIC_GUEST_AUTO_RELEASE_RESPONSE_LOST");
      }
      return { phase: claim.phase, status: claim.status };
    },
    isGuestAutoCreditLedgerError: (error: unknown) =>
      error instanceof TestGuestAutoCreditLedgerError,
    markGuestAutoCreditUnknown: async (input: {
      access: { subjectKey: string };
      binding: { authority: { authorityId: string } };
      boundary: string;
    }) => {
      guestUnknownInputs.push(input as unknown as Record<string, unknown>);
      if (guestUnknownOutcome === "ambiguous_before_commit") {
        throw new Error("SYNTHETIC_GUEST_AUTO_UNKNOWN_OUTCOME_UNKNOWN");
      }
      const claim = guestClaimsByAuthority.get(
        `${input.access.subjectKey}:${input.binding.authority.authorityId}`
      );
      assert.ok(claim, "unknown retention requires the claimed hold");
      if (claim.status === "guest_auto_unknown") {
        return { phase: claim.phase, status: claim.status };
      }
      if (!(
        (claim.phase === "guest_auto_prehold" &&
          claim.status === "guest_auto_preheld") ||
        (claim.phase === "exact" && claim.status === "reserved")
      )) {
        throw new TestGuestAutoCreditLedgerError("transition_invalid");
      }
      claim.status = "guest_auto_unknown";
      if (guestUnknownOutcome === "ambiguous_after_commit") {
        throw new Error("SYNTHETIC_GUEST_AUTO_UNKNOWN_RESPONSE_LOST");
      }
      return { phase: claim.phase, status: claim.status };
    },
    readGuestAutoCreditState: async (input: {
      subjectKey: string;
      authorityId: string;
    }) => {
      guestReadInputs.push(input as unknown as Record<string, unknown>);
      const claim = guestClaimsByAuthority.get(
        `${input.subjectKey}:${input.authorityId}`
      );
      return claim
        ? {
            reservationId: "guest-auto-reservation",
            requestKey: "guest-auto-credit:v1:test",
            clientTurnId: claim.clientTurnId,
            phase: claim.phase,
            status: claim.status,
            basisModelId: claim.prehold.basisModelId,
            basisProvider: claim.prehold.basisProvider,
            heldCredits: claim.prehold.dayAmount,
          }
        : null;
    },
  },
});

const ledger = {
  admittedBudgets: [] as Array<Parameters<typeof import("../../lib/chatSecurity").acquireChatAccess>[1]>,
  accessAcquisitions: 0,
  settlements: [] as Array<{ outcome: string; attempts: number | null }>,
  settledAttempts: [] as Array<{ attemptIndex: number; modelId: string }>,
  attemptBudgetReleasesAtSettlement: [] as number[],
  releases: [] as Array<{ leaseId: string }>,
  attemptBudgetReservations: 0,
  attemptBudgetReleases: 0,
};

mock.module(mod("lib/chatSecurity.ts"), {
  namedExports: {
    ...realChatSecurity,
    assertUserOperationalAccess: async (userId: string) => { assert.equal(userId, USER_ID); },
    identifyChatCaller: (_request: Request, userId?: string | null) =>
      userId
        ? {
            kind: "user" as const,
            subjectKey: `user:${"c".repeat(64)}`,
            ipKey: GUEST_IP_KEY,
            userId,
            plan: "Pro" as const,
          }
        : {
            kind: "guest" as const,
            subjectKey: GUEST_SUBJECT_KEY,
            ipKey: GUEST_IP_KEY,
          },
    acquireChatAccess: async (_access: unknown, budget: Parameters<typeof import("../../lib/chatSecurity").acquireChatAccess>[1]) => {
      ledger.admittedBudgets.push(budget);
      if (databaseFailureAtAccess) throw databaseFailureAtAccess;
      if (refusePresearchAdmission) throw new (realChatSecurity.ChatAccessError as typeof import("../../lib/chatSecurity").ChatAccessError)(402, "CREDIT_BALANCE_INSUFFICIENT", "fixture");
      ledger.accessAcquisitions += 1;
      return {
        leaseId: "lease-fallback-1",
        setCookie: undefined,
        usageReservation: reservation,
      };
    },
    releaseChatAccess: async (leaseId: string) => {
      ledger.releases.push({ leaseId });
    },
    heartbeatChatAccess: async () => true,
    settleChatUsage: async (
      _reservation: unknown,
      usage: { outcome?: string },
      extra?: { attempts?: Array<{ attemptIndex: number; price: { modelId: string } }> }
    ) => {
      if (forceAppManagedSearch) presearchSettlements.push(usage);
      if (activeSession === null) guestLifecycle.push("settlement");
      ledger.settlements.push({
        outcome: usage?.outcome ?? "unknown",
        attempts: extra?.attempts ? extra.attempts.length : null,
      });
      ledger.settledAttempts = (extra?.attempts ?? []).map((attempt) => ({
        attemptIndex: attempt.attemptIndex,
        modelId: attempt.price.modelId,
      }));
      ledger.attemptBudgetReleasesAtSettlement.push(ledger.attemptBudgetReleases);
    },
    linkChatReservationProviderRequest: async () => undefined,
    reserveAttemptProviderBudget: async (input: { provider?: string }) => {
      ledger.attemptBudgetReservations += 1;
      return {
        reserved: true as const,
        entries: [
          {
            key: `provider:${input?.provider ?? "anthropic"}`,
            period: "provider-cost-day",
            amountMicroUsd: 1_000,
          },
        ],
      };
    },
    releaseAttemptProviderBudget: async () => {
      ledger.attemptBudgetReleases += 1;
    },
  },
});

/*
  The plan the cohort admits. Read before the Router runs, so a null here is
  `plan_not_eligible` and the turn is never routed -- which would make every
  assertion below fail for a reason that is not this contract.
*/
const realBillingEntitlements = require(
  resolve(ROOT, "lib/billingEntitlements.ts")
) as Record<string, unknown>;

mock.module(mod("lib/billingEntitlements.ts"), {
  namedExports: {
    ...realBillingEntitlements,
    getUserBillingPlan: async () => ({
      tier: "Pro",
      status: "active",
      allowAttachments: true,
      maxModels: planModelLimit,
    }),
  },
});

const realModelAvailability = require(
  resolve(ROOT, "lib/modelAvailability.ts")
) as typeof import("../../lib/modelAvailability");
mock.module(mod("lib/modelAvailability.ts"), {
  namedExports: {
    ...realModelAvailability,
    assertModelRuntimeAvailable: async (modelId: string) =>
      guestKnownUndispatchedRefusalMode === "runtime_unavailable"
        ? {
            allowed: false,
            reason: "Synthetic runtime refusal.",
            notice: null,
          }
        : realModelAvailability.assertModelRuntimeAvailable(modelId),
  },
});

// Constructing a provider client reads API keys and is not what is under test.
// Both attempts go through it, which is also how each one's model id is seen.
mock.module(mod("lib/activeAiModel.ts"), {
  namedExports: {
    QWEN_GROUNDED_THINKING_BUDGET: (require(resolve(ROOT, "lib/activeAiModel.ts")) as typeof import("../../lib/activeAiModel")).QWEN_GROUNDED_THINKING_BUDGET,
    qwenLookupStep: (require(resolve(ROOT, "lib/activeAiModel.ts")) as typeof import("../../lib/activeAiModel")).qwenLookupStep,
    getActiveAiModel: (model: { id?: string }) => {
      if (guestKnownUndispatchedRefusalMode === "catalogue_host") {
        const refusal = new Error("DEPLOYMENT_HOST_NOT_A_CATALOGUE_PROVIDER") as
          Error & { code: string };
        refusal.name = "DeploymentHostRefusal";
        refusal.code = "DEPLOYMENT_HOST_NOT_A_CATALOGUE_PROVIDER";
        throw refusal;
      }
      return { modelId: model?.id ?? REQUESTED_MODEL_ID };
    },
  },
});

/*
  The PostgreSQL suite owns the instrumentation schema and atomic-write
  contract. This route fixture supplies two bounded synthetic attempt records
  with distinct ids and models, then enforces their real lifecycle at the
  orchestration boundary: draft -> finalized -> dispatched -> terminal. That
  makes a duplicate primary close or a cancellation attached to the wrong
  attempt fail here without turning this no-provider contract test into a
  second database test.
*/
const dispatchCloses: Array<{
  attemptId: string | null;
  modelId: string | null;
  outcome: string;
  firstVisibleTokenAt: unknown;
}> = [];
const realDispatchInstrumentation = require(
  resolve(ROOT, "lib/routingDispatchInstrumentation.ts")
) as Record<string, unknown>;
mock.module(mod("lib/routingDispatchInstrumentation.ts"), {
  namedExports: {
    ...realDispatchInstrumentation,
    beginInstrumentedDispatch: async (input: { modelId: string }) => {
      const row: InstrumentationAttemptRow = {
        id: `routing-attempt-0-${input.modelId}`,
        attemptIndex: 0,
        modelId: input.modelId,
        state: "draft",
      };
      instrumentationAttemptRows.set(row.id, row);
      return {
        runId: "routing-run-fallback",
        attemptId: row.id,
        modelId: row.modelId,
        startedAt: Date.now(),
        overheadMs: 0,
      };
    },
    beginRetryAttempt: async (
      _previous: unknown,
      input: { attemptIndex: number; modelId: string }
    ) => {
      const row: InstrumentationAttemptRow = {
        id: `routing-attempt-${input.attemptIndex}-${input.modelId}`,
        attemptIndex: input.attemptIndex,
        modelId: input.modelId,
        state: "draft",
      };
      instrumentationAttemptRows.set(row.id, row);
      return {
        runId: "routing-run-fallback",
        attemptId: row.id,
        modelId: row.modelId,
        startedAt: Date.now(),
        overheadMs: 0,
      };
    },
    authoriseDispatch: async (record: {
      attemptId: string;
      modelId: string;
    }, request: { settings: { groundedAnswer?: typeof primaryGroundedManifest } }) => {
      const row = instrumentationAttemptRows.get(record.attemptId);
      assert.ok(row);
      assert.equal(row.modelId, record.modelId);
      assert.equal(row.state, "draft");
      if (row.attemptIndex === 0) primaryGroundedManifest = request.settings.groundedAnswer;
      row.state = "finalized";
      attemptLifecycle.push(`${row.attemptIndex}:manifest_finalized`);
      if (activeSession === null) guestLifecycle.push("manifest");
      return record;
    },
    recordDispatchStarted: async (record: unknown) => {
      recordDispatchStartedCalls += 1;
      const instrumentation = record as {
        attemptId: string;
        modelId: string;
      };
      const row = instrumentationAttemptRows.get(instrumentation.attemptId);
      assert.ok(row);
      assert.equal(row.modelId, instrumentation.modelId);
      assert.equal(row.state, "finalized");
      if (failDispatchStart) {
        throw new DispatchBoundaryError("FORCED_DISPATCH_START_WRITE_FAILURE");
      }
      row.state = "dispatch_started";
      attemptLifecycle.push(`${row.attemptIndex}:dispatch_start`);
    },
    recordDispatched: async (record: unknown) => {
      recordDispatchedCalls += 1;
      const instrumentation = record as {
        attemptId: string;
        modelId: string;
      };
      const row = instrumentationAttemptRows.get(instrumentation.attemptId);
      assert.ok(row);
      assert.equal(row.modelId, instrumentation.modelId);
      assert.equal(row.state, "dispatch_started");
      row.state = "dispatched";
      if (recordDispatchedCalls === 2 && throwAfterFallbackDispatchRecord) {
        assert.equal(attempts.length, 2, "the fallback provider boundary must precede its dispatch record");
        throw new Error("DISPATCH_RECORD_TEST_FAILURE");
      }
      if (
        recordDispatchedCalls === 2 &&
        fallbackTransitionAbortAt === "during_record_dispatched"
      ) {
        abortActiveRequest();
      }
    },
    recordNotDispatched: async (record: unknown) => {
      const instrumentation = record as {
        attemptId: string;
        modelId: string;
      };
      const row = instrumentationAttemptRows.get(instrumentation.attemptId);
      assert.ok(row);
      assert.equal(row.modelId, instrumentation.modelId);
      assert.ok(
        row.state === "draft" ||
          row.state === "finalized" ||
          row.state === "dispatch_started"
      );
      closedInstrumentationAttempts.push({
        id: row.id,
        attemptIndex: row.attemptIndex,
        modelId: row.modelId,
        outcome: "not_dispatched",
      });
      row.state = "terminal";
    },
    completeInstrumentedDispatch: async (
      record: unknown,
      close: { outcome: string; firstVisibleTokenAt?: unknown }
    ) => {
      const instrumentation = record as {
        attemptId: string;
        modelId: string;
      };
      const row = instrumentationAttemptRows.get(instrumentation.attemptId);
      assert.ok(row);
      assert.equal(row.modelId, instrumentation.modelId);
      assert.equal(
        row.state,
        failDispatchStart
          ? "finalized"
          : throwGuestProviderUnknown || throwAfterPresearch
            ? "dispatch_started"
            : "dispatched"
      );
      dispatchCloses.push({
        attemptId: instrumentation.attemptId,
        modelId: instrumentation.modelId,
        outcome: close.outcome,
        firstVisibleTokenAt: close.firstVisibleTokenAt,
      });
      closedInstrumentationAttempts.push({
        id: row.id,
        attemptIndex: row.attemptIndex,
        modelId: row.modelId,
        outcome: close.outcome,
      });
      row.state = "terminal";
    },
    recordFallbackRecovery: async () => undefined,
  },
});

/* The one timing line per turn (lib/chatTurnTiming.ts). */
const timingLines: Array<Record<string, unknown>> = [];
const emptyResponseLines: Array<Record<string, unknown>> = [];
const delayLines: Array<Record<string, unknown>> = [];
const realInfo = console.info.bind(console);
console.info = (...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].includes('"chat_turn_timing"')) {
    timingLines.push(JSON.parse(args[0]) as Record<string, unknown>);
    return;
  }
  if (typeof args[0] === "string" && args[0].includes('"chat_manual_empty_response"')) {
    emptyResponseLines.push(JSON.parse(args[0]) as Record<string, unknown>);
    return;
  }
  if (typeof args[0] === "string" && args[0].includes('"chat_manual_apex_first_response_delayed"')) {
    delayLines.push(JSON.parse(args[0]) as Record<string, unknown>);
    return;
  }
  realInfo(...args);
};

globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;

/*
  The route's structured warnings, captured so a claim it makes about itself
  can be asserted. `chat_auto_readiness_overridden` is the one that matters
  here: it is a record that a turn routed only because a drill said so, and a
  record like that is worth nothing if it is also written for turns that did
  not route.
*/
const warnings: string[] = [];
const realWarn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === "string") warnings.push(args[0]);
  realWarn(...(args as []));
};

const warningEvents = (event: string) =>
  warnings.filter((line) => line.includes(`"event":"${event}"`));

/* -------------------------------------------------------------------------- */
/* Driving the route                                                           */
/* -------------------------------------------------------------------------- */

type RouteModule = { POST: (request: Request) => Promise<Response> };

let routePromise: Promise<RouteModule> | null = null;

const loadRoute = async (): Promise<RouteModule> => {
  routePromise ??= (async () => {
    const loaded = (await import(mod("app/api/chat/route.ts"))) as Partial<RouteModule>;
    if (typeof loaded.POST !== "function") {
      throw new Error(
        "app/api/chat/route.ts exported no POST. Its module graph did not " +
          `link. The namespace carried: [${Object.keys(loaded).join(", ")}]`
      );
    }
    return loaded as RouteModule;
  })();
  return routePromise;
};

/** Holds the event loop open while an `unref`ed timer is the only thing due. */
const whileWaiting = async <T,>(read: () => Promise<T>): Promise<T> => {
  const anchor = setInterval(() => {}, 20);
  try {
    return await read();
  } finally {
    clearInterval(anchor);
  }
};

const until = async (what: string, ready: () => boolean): Promise<void> => {
  const deadline = Date.now() + 10_000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((settle) => setTimeout(settle, 10));
  }
};

const ask = async (
  behaviour: "answers" | "silent" | "partial" | "completion_wait",
  claimMode: "claimed" | "reattach" | "reattach-completed" | "conflict" = "claimed",
  expectedStatus = 200,
  withContextBundle: boolean | string = false,
  requestMessages: Array<Record<string, unknown>> = [
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ],
  includeSourceUserMessageId = true,
  withInjectedPrimaryFault = true,
  refinerDecision?: "accepted" | "kept_original",
  webSearchMode: "off" | "always" = "off",
  abortFallbackAt:
    | "none"
    | "after_token"
    | "during_completion"
    | "after_stream_created"
    | "during_record_dispatched"
    | "during_primary_reader_cancel" = "none",
  requestedModelId = REQUESTED_MODEL_ID,
  reasoningEffort?: "low" | "medium" | "high",
  dispatch = (post: RouteModule["POST"], request: Request) => post(request),
) => {
  activeSession = {
    user: { id: USER_ID, email: "fallback-qa@tomverse.app" },
  };
  throwGuestProviderUnknown = false;
  fallbackBehaviour = behaviour;
  injectPrimaryFault = withInjectedPrimaryFault;
  durableClaimMode = claimMode;
  attempts.length = 0;
  attemptLifecycle.length = 0;
  completionUsageRead = false;
  releasePendingCompletionUsage = () => {};
  recordDispatchedCalls = 0;
  recordDispatchStartedCalls = 0;
  fallbackTransitionAbortAt =
    abortFallbackAt === "after_stream_created" ||
    abortFallbackAt === "during_record_dispatched" ||
    abortFallbackAt === "during_primary_reader_cancel"
      ? abortFallbackAt
      : "none";
  dispatchCloses.length = 0;
  instrumentationAttemptRows.clear();
  closedInstrumentationAttempts.length = 0;
  timingLines.length = 0;
  emptyResponseLines.length = 0;
  world.messages = [];
  world.terminals = [];
  ledger.settlements = [];
  ledger.settledAttempts = [];
  ledger.attemptBudgetReleasesAtSettlement = [];
  ledger.releases = [];
  ledger.attemptBudgetReservations = 0;
  ledger.attemptBudgetReleases = 0;
  ledger.accessAcquisitions = 0;
  ledger.admittedBudgets.length = 0;
  warnings.length = 0;
  durableRevision = 0;
  durableAttemptAdmissionCalls = 0;
  durableClaimCalls = 0;
  lastDurableClaimInput = null;
  messageFindFirstArgs = [];
  refinerPreviews = 0;
  routerInputs.length = 0;
  shadowInputs.length = 0;

  const { POST } = fusionPayload ? await import(mod("app/api/chat/router-location/route.ts")) as RouteModule : await loadRoute();
  const requestAbortController = new AbortController();
  abortActiveRequest = () =>
    requestAbortController.abort("client stopped during fallback transition");
  const startedAt = performance.now();
  const response = await dispatch(POST,
    new Request(fusionPayload ? "http://127.0.0.1:3100/api/chat/router-location" : "http://127.0.0.1:3100/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...askExtraHeaders,
        // Step 4 of the drill: the first provider fails before its first
        // chunk. Also lock 2 of the readiness override -- one credential.
        ...(withInjectedPrimaryFault
          ? { "x-tomverse-fault-injection": `${FAULT_SECRET}:attempt_0_pre_token` }
          : {}),
      },
      body: JSON.stringify({
        messages: requestMessages,
        modelId: requestedModelId,
        conversationId: CONVERSATION_ID,
        assistantMessageId: ASSISTANT_MESSAGE_ID,
        webSearchMode,
        ...(reasoningEffort ? { reasoningEffort } : {}),
        ...fusionPayload,
        ...(turnLocation ? { currentLocation: turnLocation } : {}),
        ...(includeSourceUserMessageId
          ? { sourceUserMessageId: SOURCE_USER_MESSAGE_ID }
          : {}),
        ...(withContextBundle ? { contextBundle: typeof withContextBundle === "string" ? withContextBundle : "signed-test-bundle" } : {}),
        ...(refinerDecision ? { promptRefinerDecision: { suggestionId: REFINER_SUGGESTION_ID,
          scopeId: REFINER_SCOPE_ID, epoch: 1, decision: refinerDecision } } : {}),
      }),
      signal: requestAbortController.signal,
    })
  );
  if (response.status !== expectedStatus) {
    throw new Error(`status ${response.status}: ${await response.text()}`);
  }
  const observedResponse = textRefinerTrial?.observeResponse(response.clone());
  const clientTiming = presearchPreparationTrial && response.ok
    ? (async () => {
        let firstContentMs: number | null = null;
        const streamed = await consumeChatStream({
          reader: response.clone().body!.getReader(),
          liveness: { noteKeepalive() {}, noteVisibleChunk() {} },
          onProgress: ({ displayText }) => {
            if (firstContentMs === null && displayText.trim()) firstContentMs = Math.round(performance.now() - startedAt);
          },
        });
        return { firstContentMs, completionMs: Math.round(performance.now() - startedAt), text: streamed.displayText };
      })()
    : null;
  /*
    The body read is allowed to fail, and one case needs it to.

    A turn that is not routed has no §7 recovery, so the injected fault ends
    it by erroring the response stream -- which is the correct behaviour and
    which makes `response.text()` reject. Swallowing it here keeps that case
    asserting about the record the route wrote rather than about how the
    stream ended.
  */
  const bodyDrivenAbort =
    abortFallbackAt === "after_token" ||
    abortFallbackAt === "during_completion";
  const read = bodyDrivenAbort
    ? await whileWaiting(async () => {
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let body = "";
        while (!body.includes(ANSWER)) {
          const { done, value } = await reader.read();
          if (done) throw new Error("fallback stream ended before its partial token");
          body += decoder.decode(value, { stream: true });
        }
        const completionRead =
          abortFallbackAt === "during_completion" ? reader.read() : null;
        if (completionRead) {
          await until("fallback completion metadata wait", () => completionUsageRead);
        }
        requestAbortController.abort("client stopped the fallback");
        releasePendingCompletionUsage();
        let streamError: unknown = null;
        try {
          if (completionRead) await completionRead;
          while (!(await reader.read()).done) {}
        } catch (error) {
          streamError = error;
        }
        return { body, streamError };
      })
    : await whileWaiting(() =>
        response.text().then(
          (body) => ({ body, streamError: null as unknown }),
          (streamError: unknown) => ({ body: "", streamError })
        )
      );
  if (abortFallbackAt !== "none") {
    await until("the aborted fallback to settle", () => ledger.settlements.length > 0);
  }
  if (behaviour === "silent") {
    // A first-token deadline closes the response before asynchronous cleanup.
    // Wait for its settlement and its lease release before inspecting either or
    // resetting the shared fixtures for the next test. Both, because neither is
    // last: the pull that the cancelled read resolves can release the lease
    // while the settlement is still awaiting the attempt's final checkpoint.
    await until(
      "the stalled fallback cleanup",
      () => ledger.releases.length > 0 && ledger.settlements.length > 0
    );
  }
  await observedResponse;
  return { response, ...read, clientTiming: await clientTiming };
};

const { splitRoutingRetrySignal } = require(
  resolve(ROOT, "lib/routingRetrySignal.ts")
) as typeof import("../../lib/routingRetrySignal");
const { splitStreamKeepaliveSignal } = require(
  resolve(ROOT, "lib/chatStreamKeepalive.ts")
) as typeof import("../../lib/chatStreamKeepalive");

/* -------------------------------------------------------------------------- */

test("a manual empty answer keeps its outcome and emits a content-free diagnosis keyed to the stream", async () => {
  const oldMode = conversationSelectionMode;
  conversationSelectionMode = "manual";
  primaryAnswerChunks = [];
  try {
    const { streamError, response } = await ask("answers", "claimed", 200, false, undefined, true, false);
    assert.equal(streamError, null);
    assert.equal(attempts.length, 1);
    assert.equal(timingLines[0]?.outcome, "empty");
    assert.deepEqual(emptyResponseLines, [{
      event: "chat_manual_empty_response", traceId: response.headers.get("X-Request-ID"),
      modelId: timingLines[0].modelId, provider: timingLines[0].provider,
      cause: "no_visible_output", providerStatus: null, finishReason: "stop",
    }]);
  } finally {
    primaryAnswerChunks = undefined;
    conversationSelectionMode = oldMode;
  }
});

test("a routed turn whose primary dies pre-token is finished by a second model", async () => {
  const { body } = await ask("answers");

  // Exactly two provider calls: the primary, and one fallback. A third would
  // mean the turn re-routed after a swap, which §7 does not permit.
  assert.equal(
    attempts.length,
    2,
    `expected one primary and one fallback, got ${attempts.length}`
  );

  // The swap was announced, and it names the model that actually answered --
  // not the one the request was sent to.
  const routing = splitRoutingRetrySignal(body);
  assert.equal(routing.signal?.state, "retrying_with_another_model");
  assert.equal(routing.signal?.modelId, attempts[1].modelId);
  assert.notEqual(attempts[1].modelId, attempts[0].modelId);

  // And the answer is the second model's, with no marker left in it.
  const readable = splitStreamKeepaliveSignal(routing.text).text;
  assert.ok(readable.startsWith(ANSWER), JSON.stringify(readable.slice(0, 120)));

  // The primary's stream is cancelled at the swap, so it is not left open and
  // billing after another model took the turn over.
  assert.ok(attempts[0].cancelledWith, "the primary stream was left open");
  assert.ok(attempts[0].providerAbortedWith, "the primary provider was not aborted");
  assert.equal(attempts[1].providerAbortedWith, null);
  const primaryAbort = attemptLifecycle.indexOf("0:provider_abort");
  assert.ok(primaryAbort >= 0);
  assert.equal(attemptLifecycle[primaryAbort + 1], "0:reader_cancel");
});

test("reasoning effort preserves Auto model selection and the answering model reports Default", async t => {
  const original = process.env.TOMVERSE_REASONING_EFFORT_ENABLED;
  process.env.TOMVERSE_REASONING_EFFORT_ENABLED = "true";
  t.after(() => {
    if (original === undefined) delete process.env.TOMVERSE_REASONING_EFFORT_ENABLED;
    else process.env.TOMVERSE_REASONING_EFFORT_ENABLED = original;
  });
  const { body } = await ask(
    "answers", "claimed", 200, false, undefined, true, true, undefined, "off", "none", REQUESTED_MODEL_ID, "high"
  );
  assert.deepEqual(attempts.map(attempt => attempt.modelId), ["command-a-plus", "deepseek-v4-flash"]);
  const trailer = parseChatStreamTrailer(splitSearchMetadataTrailer(body).searchMetadataJson);
  assert.equal(trailer?.appliedReasoningEffort, "default");
});

test("the middle reasoning step is refused to a web request even while both effort switches are on", async t => {
  const keys = ["TOMVERSE_REASONING_EFFORT_ENABLED", "TOMVERSE_DESKTOP_REASONING_STEPS_ENABLED"] as const;
  const original = keys.map(key => process.env[key]);
  for (const key of keys) process.env[key] = "true";
  t.after(() => {
    keys.forEach((key, index) => {
      if (original[index] === undefined) delete process.env[key];
      else process.env[key] = original[index];
    });
  });
  await assert.rejects(
    ask("answers", "claimed", 200, false, undefined, true, true, undefined, "off", "none", REQUESTED_MODEL_ID, "medium"),
    /status 409[\s\S]*REASONING_EFFORT_UNAVAILABLE/
  );
  assert.equal(attempts.length, 0, "a refused step reaches no provider");
});

test("both attempts log a stream error by its metadata, never the model's content", async () => {
  await ask("answers");
  assert.equal(attempts.length, 2);

  const CONTENT = "SYNTHETIC-REASONING-MARKER";
  const logged: unknown[][] = [];
  const realError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    for (const attempt of attempts) {
      assert.equal(typeof attempt.onError, "function", "left to the SDK's default");
      const result = attempt.onError?.({
        error: Object.assign(new Error("Model response did not contain a tool call."), {
          name: "AI_ToolChoiceViolationError",
          finishReason: "stop",
          content: [{ type: "reasoning", text: CONTENT }],
        }),
      });
      // An `onError` result can ask the SDK to retry; this one must not.
      assert.equal(result, undefined);
    }
  } finally {
    console.error = realError;
  }

  assert.equal(logged.length, 2);
  logged.forEach((args, index) => {
    assert.equal(args.length, 1);
    assert.equal(typeof args[0], "string");
    assert.equal((args[0] as string).includes(CONTENT), false);
    const record = JSON.parse(args[0] as string);
    assert.equal(record.event, "chat_stream_error");
    assert.equal(record.name, "AI_ToolChoiceViolationError");
    assert.equal(record.finishReason, "stop");
    assert.equal(record.modelId, attempts[index].modelId);
    assert.equal(typeof record.traceId, "string");
  });
});

test("a location-aware primary caches its stable prefix but fallback carries only the uncached current fix", async () => {
  forceAnthropicPrimary = true;
  turnLocation = { latitude: -27.4697701, longitude: 153.0251234, accuracy: 10, timestamp: Date.now() };
  try {
    await ask("answers", "claimed", 200, false, [
      { role: "user", content: "Earlier question" }, { role: "assistant", content: "Earlier answer" },
      { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
    ]);
    assert.equal(attempts.length, 2);
    assert.ok(JSON.stringify(attempts[0].messages).includes("cacheControl"));
    assert.ok(JSON.stringify(attempts[0].messages).includes("-27.47"));
    assert.ok(JSON.stringify(attempts[1].messages).includes("-27.47"));
    assert.ok(!JSON.stringify(attempts[1].messages).includes("cacheControl"));
  } finally { turnLocation = undefined; forceAnthropicPrimary = false; }
});

for (const [mode, decision] of [
  ["explicit", "accepted"], ["explicit", "kept_original"], ["auto", "accepted"],
] as const) test(`${mode} Refiner ${decision} preserves owned file context beside the execution text`, async () => {
  refinerMode = mode;
  refinerConsumes = 0;
  conversationSelectionMode = mode === "auto" ? "auto" : "manual";
  const file: MockStoredAttachment = {
    id: "refiner-bound-file", uploadId: null, userId: USER_ID,
    conversationId: CONVERSATION_ID, name: "notes.txt", mediaType: "text/plain",
    kind: "text", size: 48, objectKey: `${attachmentObjectPrefix}refiner-notes.txt`,
    unavailableAt: null, unavailableReason: null,
  };
  persistedSourceAttachments = [file];
  resolvedAttachmentRows = [file];
  syntheticR2Objects.set(file.objectKey, Buffer.from("Synthetic attachment facts: the launch date is Friday."));
  const messages = [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘",
    attachments: [{ id: file.id, attachmentId: file.id, name: file.name,
      kind: file.kind, mediaType: file.mediaType, size: file.size }] }];
  const authored = structuredClone(messages);
  const expected = decision === "accepted" ? REFINER_PROMPT : messages[0].content;
  try {
    const { streamError, response } = await ask("answers", "claimed", 200, false, messages, true, false, decision);
    assert.equal(streamError, null);
    assert.equal(response.headers.get("X-Prompt-Refiner-Execution"), decision === "accepted" ? "applied" : "original");
    assert.equal(routerInputs[0].text, expected);
    assert.equal(routerInputs[0].reservedInputTokens, preflightInputEstimate([
      { ...messages[0], content: expected },
    ]).estimatedInputTokens);
    assert.equal(routerInputs[0].attachmentsUnmeasurable, false);
    assert.deepEqual(shadowInputs[0].profile, buildTaskProfile({ text: expected,
      attachments: [], webSearchRequested: false }));
    assert.equal(attempts.length, 1);
    const content = attempts[0].messages.at(-1)!.content;
    const text = typeof content === "string" ? content
      : (content as Array<{ type: string; text?: string }>).filter(part => part.type === "text").map(part => part.text).join("");
    assert.ok(text.startsWith(expected), "the provider starts with the same verified user execution text");
    assert.ok(text.includes("Synthetic attachment facts: the launch date is Friday."));
    assert.ok(text.includes("<<<ATTACHED_FILE>>>"));
    assert.deepEqual(messages, authored);
    assert.deepEqual(persistedSourceAttachments, [file]);
    assert.equal(refinerConsumes, 1);
    assert.equal(ledger.accessAcquisitions, 1);
  } finally {
    persistedSourceAttachments = [];
    resolvedAttachmentRows = [];
    syntheticR2Objects.clear();
    refinerMode = null;
    conversationSelectionMode = "auto";
  }
});

test("an Auto Refiner search turn profiles and dispatches the verified execution text once", async () => {
  refinerMode = "auto";
  refinerConsumes = 0;
  try {
    const { streamError } = await ask("answers", "claimed", 200, false, undefined, true, false, "accepted", "always");
    assert.equal(streamError, null);
    assert.equal(routerInputs[0].text, REFINER_PROMPT);
    assert.equal(shadowInputs[0].profile.needsCurrentInformation, true);
    assert.equal(attempts.length, 1);
    const content = attempts[0].messages.at(-1)!.content;
    const text = typeof content === "string" ? content
      : (content as Array<{ type: string; text?: string }>).filter(part => part.type === "text").map(part => part.text).join("");
    assert.equal(text, REFINER_PROMPT);
    assert.equal(refinerConsumes, 1);
    assert.equal(ledger.accessAcquisitions, 1);
  } finally {
    refinerMode = null;
  }
});

test("request abort during fallback terminalizes the partial turn once", async () => {
  await ask(
    "partial",
    "claimed",
    200,
    false,
    [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" }],
    true,
    true,
    undefined,
    "off",
    "after_token"
  );

  assert.equal(attempts.length, 2);
  assert.ok(attempts[0].providerAbortedWith);
  assert.ok(attempts[1].providerAbortedWith);
  assert.ok(attempts[1].cancelledWith);
  assert.equal(attempts[1].providerAbortedBeforeReaderCancel, true);
  assert.equal(ledger.settlements.length, 1);
  assert.equal(ledger.settlements[0].outcome, "cancelled");
  assert.equal(ledger.releases.length, 1);
  assert.deepEqual(world.messages, []);
  assert.equal(world.terminals.length, 1);
  assert.equal(world.terminals[0]?.status, "cancelled");
  assert.equal(world.terminals[0]?.finishReason, "cancelled");
  assert.equal(world.terminals[0]?.finalContent, ANSWER);
});

test("an accepted Refiner execution stays shared when the fallback request is cancelled", async () => {
  refinerMode = "explicit";
  refinerConsumes = 0;
  const messages = [
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ];
  const authored = structuredClone(messages);
  try {
    await ask("partial", "claimed", 200, false, messages, true, true,
      "accepted", "off", "after_token");
    assert.equal(refinerConsumes, 1);
    assert.equal(routerInputs[0].text, REFINER_PROMPT);
    assert.equal(attempts.length, 2);
    const executionTexts = attempts.map(({ messages: providerMessages }) => {
      const content = providerMessages.findLast(message => message.role === "user")?.content;
      return typeof content === "string" ? content
        : (content as Array<{ type: string; text?: string }>).filter(part => part.type === "text")
          .map(part => part.text).join("");
    });
    assert.deepEqual(executionTexts, [REFINER_PROMPT, REFINER_PROMPT]);
    assert.deepEqual(messages, authored);
    assert.ok(attempts[1].providerAbortedWith);
    assert.equal(ledger.settlements.length, 1);
    assert.equal(ledger.settlements[0].outcome, "cancelled");
    assert.equal(world.terminals.length, 1);
    assert.equal(world.terminals[0]?.status, "cancelled");
    assert.deepEqual(world.messages, []);
  } finally {
    refinerMode = null;
  }
});

test("request abort wins while completed provider metadata is still pending", async () => {
  await ask(
    "completion_wait",
    "claimed",
    200,
    false,
    [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" }],
    true,
    true,
    undefined,
    "off",
    "during_completion"
  );

  assert.equal(completionUsageRead, true);
  assert.equal(ledger.settlements.length, 1);
  assert.equal(ledger.settlements[0].outcome, "cancelled");
  assert.equal(ledger.releases.length, 1);
  assert.deepEqual(world.messages, []);
  assert.equal(world.terminals.length, 1);
  assert.equal(world.terminals[0]?.status, "cancelled");
  assert.equal(world.terminals[0]?.finalContent, ANSWER);
});

for (const abortAt of [
  "after_stream_created",
  "during_record_dispatched",
  "during_primary_reader_cancel",
] as const) {
  test(`request abort ${abortAt} terminalizes the dispatched fallback once`, async () => {
    await ask(
      "partial",
      "claimed",
      200,
      false,
      [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" }],
      true,
      true,
      undefined,
      "off",
      abortAt
    );

    assert.equal(attempts.length, 2);
    assert.ok(attempts[0].providerAbortedWith);
    assert.ok(attempts[1].providerAbortedWith);
    assert.ok(attempts[1].cancelledWith);
    assert.equal(attempts[1].providerAbortedBeforeReaderCancel, true);
    // Which two models the Router picks is a fact about the catalogue, not
    // about the fallback (see HELD_PROVIDERS above): this read deepseek-v4-pro
    // until claude-haiku-5-5 joined the catalogue and outranked it on the
    // model-id tie-break. What is asserted is two different models, each
    // closed once with its own outcome.
    const [primary, fallback] = attempts.map(({ modelId }) => modelId);
    assert.ok(primary && fallback);
    assert.notEqual(fallback, primary);
    assert.deepEqual(
      dispatchCloses.map(({ attemptId, modelId, outcome }) => ({
        attemptId,
        modelId,
        outcome,
      })),
      [
        {
          attemptId: `routing-attempt-0-${primary}`,
          modelId: primary,
          outcome: "failed_pre_token",
        },
        {
          attemptId: `routing-attempt-1-${fallback}`,
          modelId: fallback,
          outcome: "cancelled",
        },
      ]
    );
    assert.deepEqual(closedInstrumentationAttempts, [
      {
        id: `routing-attempt-0-${primary}`,
        attemptIndex: 0,
        modelId: primary,
        outcome: "failed_pre_token",
      },
      {
        id: `routing-attempt-1-${fallback}`,
        attemptIndex: 1,
        modelId: fallback,
        outcome: "cancelled",
      },
    ]);
    assert.equal(ledger.settlements.length, 1);
    assert.equal(ledger.settlements[0].outcome, "cancelled");
    assert.equal(ledger.settlements[0].attempts, 2);
    assert.equal(ledger.attemptBudgetReservations, 1);
    assert.equal(ledger.attemptBudgetReleases, 0);
    assert.equal(ledger.releases.length, 1);
    assert.deepEqual(world.messages, []);
    assert.equal(world.terminals.length, 1);
    assert.equal(world.terminals[0]?.status, "cancelled");
  });
}
test("the first visible token belongs to the attempt that answered, not the one that died", async () => {
  await ask("answers");
  assert.equal(attempts.length, 2);

  // The primary failed before any chunk: its close carries no first token, so
  // the Router's per-model TTFT signal is never handed a time for it.
  const primary = dispatchCloses.find((close) => close.outcome === "failed_pre_token");
  assert.ok(primary, "the failed primary was never closed");
  assert.equal(primary.firstVisibleTokenAt ?? null, null);

  // The attempt that answered carries the moment its first chunk went out.
  const answered = dispatchCloses.find((close) => close.outcome === "succeeded");
  assert.ok(answered, "the answering attempt was never closed");
  assert.ok(answered.firstVisibleTokenAt instanceof Date);

  // One timing line for the turn, naming the model that answered.
  assert.equal(timingLines.length, 1);
  assert.equal(timingLines[0].outcome, "completed");
  assert.equal(timingLines[0].firstVisibleChunkSent, true);
  assert.equal(timingLines[0].modelId, attempts[1].modelId);
});

test("an exact durable replay reattaches without reservation or provider dispatch", async () => {
  const { response, body } = await ask("answers", "reattach");
  assert.equal(response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
  assert.equal(attempts.length, 0);
  assert.equal(ledger.accessAcquisitions, 0);
  const payload = JSON.parse(body) as { attempt: Record<string, unknown> };
  assert.equal(payload.attempt.assistantMessageId, ASSISTANT_MESSAGE_ID);
  assert.equal("fingerprint" in payload.attempt, false);
  assert.equal("ownerId" in payload.attempt, false);
  assert.equal("leaseExpiresAt" in payload.attempt, false);
});

/*
  A repeat is routed like any turn (B3 review: skipping the Router left it on
  the rule model, and checks before the claim could then refuse it). The claim
  here decides with the real fingerprint and `decideAttemptClaim`, over the
  digest the route computed from the execution view.
*/
test("a repeat of a turn is routed again and reattaches through the real identity digest", async () => {
  realClaimStore = new Map();
  try {
    llmRouterInputs.length = 0;
    await ask("answers", "claimed", 200, false);
    const digest = lastDurableClaimInput?.requestPayloadDigest;
    const repeat = await ask("answers", "claimed", 200, false);
    assert.equal(llmRouterInputs.length, 2, "the repeat asked the Router too");
    assert.equal(repeat.response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
    assert.equal(lastDurableClaimInput?.requestPayloadDigest, digest);
  } finally {
    realClaimStore = null;
  }
});

/** The answer row counts as zero bytes (a file-only answer is stored empty); the turn's own message is already stored. */
const TURN_MESSAGE_BYTES = 0;

/*
  Review finding (B3, 2026-11-28, third pass): the storage check ran after the
  paid Auto Router, so an account with a full message store paid for a Router
  call on every turn before being told no.
*/
test("a full message store is refused before the paid Router, the claim and the reservation", async () => {
  messageStoreFull = true;
  messageCapacityChecks.length = 0;
  try {
    llmRouterInputs.length = 0;
    const { body } = await ask("answers", "claimed", 409, false);
    assert.equal((JSON.parse(body) as { code?: string }).code, "MESSAGE_STORAGE_QUOTA_EXCEEDED");
    assert.equal(llmRouterInputs.length, 0, "no Router call for an answer that could not be stored");
    assert.equal(durableClaimCalls, 0, "no attempt row either");
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);
    // Room for this turn's own message and a one-byte answer; no answer size assumed.
    assert.deepEqual(messageCapacityChecks, [{ conversationId: CONVERSATION_ID, count: 1, bytes: TURN_MESSAGE_BYTES }]);
  } finally {
    messageStoreFull = false;
  }
  // With room, the same turn asks the Router as before, after one check.
  messageCapacityChecks.length = 0;
  llmRouterInputs.length = 0;
  await ask("answers", "claimed", 200, false);
  assert.equal(messageCapacityChecks.length, 1);
  assert.equal(llmRouterInputs.length, 1);
});

/*
  Review finding (B3, 2026-11-28, fourth pass): the storage check ran before
  the durable claim, so a POST that only reattaches to an answer already saved
  was refused with 409 by a full message store -- the recovery path refused.
*/
test("a full message store refuses a new answer but lets a POST reattach to the one already bound", async () => {
  messageStoreFull = true;
  try {
    peekedAttemptConversationId = CONVERSATION_ID;
    messageCapacityChecks.length = 0;
    const reattach = await ask("answers", "reattach", 200, false);
    assert.equal(reattach.response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
    assert.equal(messageCapacityChecks.length, 0, "a reattach writes no answer, so it is not checked");
    assert.equal(durableClaimCalls, 1);

    peekedAttemptConversationId = null;
    messageCapacityChecks.length = 0;
    const fresh = await ask("answers", "claimed", 409, false);
    assert.equal((JSON.parse(fresh.body) as { code?: string }).code, "MESSAGE_STORAGE_QUOTA_EXCEEDED");
    assert.equal(messageCapacityChecks.length, 1);
    assert.equal(durableClaimCalls, 0);
  } finally {
    messageStoreFull = false;
    peekedAttemptConversationId = null;
  }
});

test("a failed attempt peek skips the early storage check, so a reattach on a full store still reaches the claim", async () => {
  messageStoreFull = true;
  peekFails = true;
  try {
    messageCapacityChecks.length = 0;
    const reattach = await ask("answers", "reattach", 200, false);
    assert.equal(reattach.response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
    assert.equal(messageCapacityChecks.length, 0, "an unknown attempt state is not read as no attempt");
    assert.equal(durableClaimCalls, 1);
  } finally {
    messageStoreFull = false;
    peekFails = false;
  }
});

test("a conversation the owner-scoped read does not find is checked against the account alone", async () => {
  // copilot (B3, fourth pass): without a conversation row the check still
  // applies, on the account's limits only -- never counting a conversation
  // this account was not shown to own. The ownership refusal follows as before.
  contextConversationAccess = "missing";
  messageCapacityChecks.length = 0;
  try {
    const { body } = await ask("answers", "claimed", 403, false);
    assert.equal((JSON.parse(body) as { code?: string }).code, "CONVERSATION_FORBIDDEN");
    assert.deepEqual(messageCapacityChecks, [{ conversationId: null, count: 1, bytes: TURN_MESSAGE_BYTES }]);
  } finally {
    contextConversationAccess = "owned";
  }
});

test("a POST whose attempt is already bound is still routed, and the claim reattaches it", async () => {
  peekedAttemptConversationId = CONVERSATION_ID;
  try {
    llmRouterInputs.length = 0;
    durablePeekCalls = 0;
    const { response, body } = await ask("answers", "reattach");
    assert.equal(durablePeekCalls, 1, "read once, for the storage check");
    assert.equal(llmRouterInputs.length, 1, "routed like any turn");
    assert.equal(response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
    assert.equal(durableClaimCalls, 1, "the claim makes the decision");
    assert.equal(attempts.length, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal((JSON.parse(body) as { attempt: { assistantMessageId: string } }).attempt.assistantMessageId,
      ASSISTANT_MESSAGE_ID);

    // A different identity under the same id is still the claim's 409.
    llmRouterInputs.length = 0;
    const conflict = await ask("answers", "conflict", 409);
    assert.equal(llmRouterInputs.length, 1);
    assert.equal((JSON.parse(conflict.body) as { code?: string }).code, "CHAT_ATTEMPT_ID_REUSED");
  } finally {
    peekedAttemptConversationId = null;
  }
});

test("a completed durable replay includes its canonical public Message", async () => {
  const { response, body } = await ask("answers", "reattach-completed");
  assert.equal(response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
  assert.equal(attempts.length, 0);
  assert.equal(ledger.accessAcquisitions, 0);
  const payload = JSON.parse(body) as {
    attempt: Record<string, unknown>;
    message: Record<string, unknown>;
  };
  assert.equal(payload.attempt.status, "completed");
  assert.equal(payload.message.id, ASSISTANT_MESSAGE_ID);
  assert.equal(payload.message.content, "Recovered canonical answer.");
  assert.equal(payload.message.memoryUsedCount, 2);
  assert.equal(payload.message.knowledgeChunkCount, 1);
  assert.equal(JSON.stringify(payload).includes("providerContext"), false);
});

test("durable claim and reattach POSTs are throttled before source or attempt storage", async () => {
  durableAttemptAdmissionRefused = true;
  try {
    const claimed = await ask("answers", "claimed", 429);
    assert.equal((JSON.parse(claimed.body) as { code?: string }).code, "API_RATE_LIMITED");
    assert.equal(durableAttemptAdmissionCalls, 1);
    assert.equal(durableClaimCalls, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);

    const reattach = await ask("answers", "reattach", 429);
    assert.equal((JSON.parse(reattach.body) as { code?: string }).code, "API_RATE_LIMITED");
    assert.equal(durableAttemptAdmissionCalls, 1);
    assert.equal(durableClaimCalls, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);
  } finally {
    durableAttemptAdmissionRefused = false;
  }
});

test("a durable identity mismatch is one generic 409 without dispatch", async () => {
  const { body } = await ask("answers", "conflict", 409);
  assert.equal(attempts.length, 0);
  assert.equal(ledger.accessAcquisitions, 0);
  const payload = JSON.parse(body) as Record<string, unknown>;
  assert.equal(payload.code, "CHAT_ATTEMPT_ID_REUSED");
  assert.equal("fingerprint" in payload, false);
});

test("a past source id plus a newer user payload is rejected before paid work", async () => {
  const { body } = await ask("answers", "claimed", 409, false, [
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
    {
      id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      role: "user",
      content: "new payload",
    },
  ]);
  assert.equal(attempts.length, 0);
  assert.equal(ledger.accessAcquisitions, 0);
  assert.equal(world.terminals.length, 0);
  const payload = JSON.parse(body) as Record<string, unknown>;
  assert.equal(payload.code, "CHAT_SOURCE_MESSAGE_MISMATCH");
  assert.equal("sourceUserMessageId" in payload, false);
});

test("a restored client attachment uses the current bound row id, not its provenance id", async () => {
  const current: MockStoredAttachment = {
    id: "bound-current-row",
    uploadId: "original-upload",
    userId: USER_ID,
    conversationId: CONVERSATION_ID,
    name: "same.txt",
    mediaType: "text/plain",
    size: 12,
    kind: "text",
    objectKey: `${attachmentObjectPrefix}same.txt`,
    unavailableAt: null,
    unavailableReason: null,
  };
  const sameMetadataOtherRow: MockStoredAttachment = {
    ...current,
    id: "other-bound-row",
    uploadId: "other-upload",
    objectKey: `${attachmentObjectPrefix}same-copy.txt`,
  };
  persistedSourceAttachments = [current];
  resolvedAttachmentRows = [current, sameMetadataOtherRow];
  try {
    const restoredAttachment = {
      id: "bound-current-row",
      attachmentId: "bound-current-row",
      name: "same.txt",
      mediaType: "text/plain",
      size: 12,
      kind: "text",
    };
    const exact = await ask("answers", "reattach", 200, false, [{
      id: SOURCE_USER_MESSAGE_ID,
      role: "user",
      content: "이 질문에 답해 줘",
      attachments: [restoredAttachment],
    }]);
    assert.equal(exact.response.headers.get("X-Chat-Response-Mode"), "durable-attempt");
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);

    const mismatched = await ask("answers", "claimed", 409, false, [{
      id: SOURCE_USER_MESSAGE_ID,
      role: "user",
      content: "이 질문에 답해 줘",
      attachments: [{ ...restoredAttachment, id: "other-bound-row", attachmentId: "other-bound-row" }],
    }]);
    assert.equal((JSON.parse(mismatched.body) as { code?: string }).code, "CHAT_SOURCE_MESSAGE_MISMATCH");
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);
  } finally {
    persistedSourceAttachments = [];
    resolvedAttachmentRows = [];
  }
});

test("a post-claim context consumption collision is terminal and dispatch-free", async () => {
  contextConsumeSucceeds = false;
  try {
    const { response, body } = await ask("answers", "claimed", 409, true);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(attempts.length, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(world.terminals.length, 1);
    assert.equal(world.terminals[0]?.status, "failed");
    assert.equal(world.terminals[0]?.failureCode, "request_refused");
    const payload = JSON.parse(body) as Record<string, unknown>;
    assert.equal(payload.code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.deepEqual(payload.details, {
      requiresPreflight: true,
      refusalReason: "already_consumed",
    });
    assert.equal("bundleId" in payload, false);
    const lines = warningEvents("chat_request_rejected");
    assert.equal(lines.length, 1);
    const line = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    assert.equal(line.traceId, payload.traceId);
    assert.equal(line.code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.equal(line.status, 409);
    assert.equal(line.refusalReason, "already_consumed");
    assert.equal(lines[0]?.includes("이 질문에 답해 줘"), false);
  } finally {
    contextConsumeSucceeds = true;
  }
});

for (const [verification, code, status, details, refusalReason] of [
  ["stale", "CHAT_CONTEXT_BUNDLE_STALE", 409, { requiresPreflight: true }, "stale"],
  ["expired", "CHAT_CONTEXT_BUNDLE_STALE", 409, { requiresPreflight: true }, "expired"],
  ["invalid_signature", "INVALID_CONTEXT_BUNDLE", 400, undefined, undefined],
] as const) {
  test(`a ${verification} context bundle says why only in the log line`, async () => {
    contextVerification = verification;
    try {
      const { body } = await ask("answers", "claimed", status, true);
      const payload = JSON.parse(body) as Record<string, unknown>;
      assert.equal(payload.code, code);
      assert.deepEqual(payload.details, details);
      const lines = warningEvents("chat_request_rejected");
      assert.equal(lines.length, 1);
      const line = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
      assert.equal(line.traceId, payload.traceId);
      assert.equal(line.code, code);
      assert.equal(line.status, status);
      assert.equal(line.refusalReason, refusalReason);
    } finally {
      contextVerification = "ok";
    }
  });
}

test("a durable identity conflict from the common failure unwind leaves one rejection line", async () => {
  const { body } = await ask("answers", "conflict", 409);
  const payload = JSON.parse(body) as Record<string, unknown>;
  const lines = warningEvents("chat_request_rejected");
  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
  assert.equal(line.traceId, payload.traceId);
  assert.equal(line.code, "CHAT_ATTEMPT_ID_REUSED");
  assert.equal(line.status, 409);
});

test("a pre-durable browser request id derives and verifies one scoped durable source", async () => {
  const legacyRequestId = "99999999-8888-4777-8666-555555555555";
  const { scopedMessageId } = require(
    resolve(ROOT, "lib/messageRequestIdentity.ts")
  ) as typeof import("../../lib/messageRequestIdentity");
  const expectedSourceId = scopedMessageId(CONVERSATION_ID, legacyRequestId);

  await ask(
    "answers",
    "reattach",
    200,
    false,
    [{ id: legacyRequestId, role: "user", content: "이 질문에 답해 줘" }],
    false
  );

  assert.equal(durableAttemptAdmissionCalls, 1);
  assert.equal(durableClaimCalls, 1);
  assert.equal(lastDurableClaimInput?.sourceUserMessageId, expectedSourceId);
  assert.equal(
    (messageFindFirstArgs[0]?.where as { id?: string } | undefined)?.id,
    expectedSourceId
  );
});

test("a non-durable persisted answer resolves the latest prompt deterministically", async () => {
  conversationProductKey = "review";
  try {
    await ask(
      "answers",
      "claimed",
      200,
      false,
      [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" }],
      false,
      false
    );
    const persistenceLookup = messageFindFirstArgs.find((args) =>
      Array.isArray(args.orderBy)
    );
    assert.ok(
      persistenceLookup,
      `missing deterministic persistence lookup: ${JSON.stringify(messageFindFirstArgs)}`
    );
    assert.deepEqual(persistenceLookup?.orderBy, [
      { createdAt: "desc" },
      { id: "desc" },
    ]);
    assert.equal(
      "id" in ((persistenceLookup?.where ?? {}) as Record<string, unknown>),
      false
    );
  } finally {
    conversationProductKey = "chat";
  }
});

test("the answer is persisted against the model that produced it", async () => {
  await ask("answers");

  assert.equal(world.messages.length, 1);
  assert.equal(
    world.messages[0].modelId,
    attempts[1].modelId,
    "the assistant message named the model that wrote none of it"
  );
});

test("a fallback settles once, releases once, and holds once more", async () => {
  await ask("answers");

  // One settlement for the turn, carrying both attempts -- the primary's
  // failed attempt is closed into it rather than settled separately.
  assert.equal(ledger.settlements.length, 1);
  assert.equal(ledger.settlements[0].outcome, "completed");
  assert.equal(
    ledger.settlements[0].attempts,
    2,
    "a multi-attempt turn must settle as two attempts, not one"
  );

  // One lease, released once. The swap does not take a second slot.
  assert.equal(ledger.releases.length, 1);
  assert.equal(ledger.releases[0].leaseId, "lease-fallback-1");

  // The fallback authorised its own provider hold and kept it, because the
  // dispatch it paid for happened.
  assert.equal(ledger.attemptBudgetReservations, 1);
  assert.equal(ledger.attemptBudgetReleases, 0);

  for (const index of [0, 1]) {
    assert.ok(
      attemptLifecycle.indexOf(`${index}:dispatch_start`) <
        attemptLifecycle.indexOf(`${index}:provider_start`),
      `attempt ${index} reached its provider before the durable start record`
    );
  }

  // Both provider streams are accounted for: the primary cancelled at the
  // swap, the fallback closed by finishing.
  assert.ok(attempts[0].cancelledWith);
});

test("a post-invocation dispatch record failure keeps the fallback hold and settlement", async () => {
  throwAfterFallbackDispatchRecord = true;
  try {
    const { body, streamError } = await ask("answers");

    assert.equal(streamError, null);
    assert.ok(body.includes(ANSWER));
    assert.equal(attempts.length, 2, "the recording failure triggered another dispatch");
    assert.equal(recordDispatchedCalls, 2);
    assert.equal(ledger.attemptBudgetReservations, 1);
    assert.equal(
      ledger.attemptBudgetReleases,
      0,
      "a provider invocation was misclassified as an abandoned hold"
    );
    assert.deepEqual(ledger.settlements, [{ outcome: "completed", attempts: 2 }]);
    assert.deepEqual(ledger.settledAttempts, [
      { attemptIndex: 0, modelId: attempts[0].modelId },
      { attemptIndex: 1, modelId: attempts[1].modelId },
    ]);
    assert.deepEqual(ledger.attemptBudgetReleasesAtSettlement, [0]);
    assert.deepEqual(ledger.releases, [{ leaseId: "lease-fallback-1" }]);
    assert.deepEqual(
      closedInstrumentationAttempts.map(({ attemptIndex, modelId, outcome }) => ({
        attemptIndex,
        modelId,
        outcome,
      })),
      [
        { attemptIndex: 0, modelId: attempts[0].modelId, outcome: "failed_pre_token" },
        { attemptIndex: 1, modelId: attempts[1].modelId, outcome: "succeeded" },
      ]
    );
  } finally {
    throwAfterFallbackDispatchRecord = false;
  }
});

test("a fallback constructor failure releases its unspent hold without a third dispatch", async () => {
  throwBeforeFallbackStreamReturn = true;
  try {
    await ask("answers");

    assert.equal(attempts.length, 1, "a constructor failure reached the fallback provider");
    // The fallback never reached a provider, so its model is read from the
    // attempt record rather than named: which model the Router falls back to
    // is a catalogue fact (it read deepseek-v4-pro before claude-haiku-5-5).
    const fallbackModelId = closedInstrumentationAttempts.find(
      ({ attemptIndex }) => attemptIndex === 1
    )?.modelId;
    assert.ok(fallbackModelId);
    assert.notEqual(fallbackModelId, attempts[0].modelId);
    assert.equal(recordDispatchedCalls, 1);
    assert.equal(ledger.attemptBudgetReservations, 1);
    assert.equal(ledger.attemptBudgetReleases, 1);
    assert.equal(ledger.settlements.length, 1);
    assert.equal(ledger.settlements[0].outcome, "failed");
    assert.equal(ledger.releases.length, 1);
    assert.ok(attemptLifecycle.includes("1:dispatch_start"));
    assert.equal(attemptLifecycle.includes("1:provider_start"), false);
    assert.deepEqual(
      closedInstrumentationAttempts
        .map(({ attemptIndex, modelId, outcome }) => ({
          attemptIndex,
          modelId,
          outcome,
        }))
        .sort((left, right) => left.attemptIndex - right.attemptIndex),
      [
        { attemptIndex: 0, modelId: attempts[0].modelId, outcome: "failed_pre_token" },
        { attemptIndex: 1, modelId: fallbackModelId, outcome: "not_dispatched" },
      ]
    );
  } finally {
    throwBeforeFallbackStreamReturn = false;
  }
});

test("assistant Message transaction failure settles once and terminalizes immediately", async () => {
  failAssistantPersistence = true;
  try {
    const { streamError } = await ask("answers");
    assert.ok(streamError, "the failed local persistence must fail the published stream");
    assert.equal(ledger.settlements.length, 1);
    assert.equal(ledger.settlements[0].outcome, "completed");
    assert.equal(world.messages.length, 0);
    assert.equal(world.terminals.length, 1);
    assert.equal(world.terminals[0]?.status, "failed");
    assert.equal(world.terminals[0]?.failureCode, "internal_error");
  } finally {
    failAssistantPersistence = false;
  }
});

test("a failed durable terminal write cannot skip financial settlement", async () => {
  durableTerminalFails = true;
  try {
    await ask("silent");
    assert.equal(world.terminals.length, 1);
    assert.equal(ledger.settlements.length, 1);
    assert.equal(ledger.settlements[0].outcome, "failed");
  } finally {
    durableTerminalFails = false;
  }
});

/* ------------------------------------------- the liveness watch, across both */

test("the keepalive keeps writing after the swap, and the deadline still owns the turn", async () => {
  // The fallback opens its stream and never writes. If the first-token watch
  // stopped at the swap, nothing would end this turn; if the deadline were
  // restarted by the swap it would still end, but the keepalives would not
  // continue across it. Both claims were made by construction until now.
  const { body } = await ask("silent");

  assert.equal(attempts.length, 2);

  const markerIndex = body.indexOf("TOMVERSE_ROUTING_RETRY");
  assert.ok(markerIndex >= 0, "the swap was never announced");

  const afterSwap = body.slice(markerIndex);
  const keepalivesAfterSwap =
    afterSwap.split("TOMVERSE_STREAM_KEEPALIVE").length - 1;
  assert.ok(
    keepalivesAfterSwap >= 1,
    "the connection went silent once the fallback took over, which is the " +
      "window the edge closes it in"
  );

  // The turn ended on the first-token deadline, not on a provider error: the
  // watch was still the thing holding it.
  const keepalive = splitStreamKeepaliveSignal(body);
  assert.equal(keepalive.signal?.state, "stalled");
  assert.equal(keepalive.signal?.code, "CHAT_FIRST_RESPONSE_TIMEOUT");

  // Nothing readable reached the user: neither attempt produced a token.
  assert.equal(splitRoutingRetrySignal(keepalive.text).text, "");
});

test("a stall after the swap cancels the fallback's stream, settles and releases once", async () => {
  await ask("silent");

  // The fallback's own reader is cancelled by the deadline -- the primary's
  // was already cancelled by the swap, so both are accounted for exactly once.
  assert.ok(attempts[0].cancelledWith, "the primary stream was left open");
  assert.ok(attempts[1].cancelledWith, "the fallback stream was left open");

  const timeoutWarnings = warningEvents("chat_stream_first_token_timeout");
  assert.equal(timeoutWarnings.length, 1);
  const timeout = JSON.parse(timeoutWarnings[0]);
  assert.equal(timeout.modelId, "deepseek-v4-flash");
  assert.equal(timeout.usageClass, "standard");

  assert.equal(ledger.settlements.length, 1);
  assert.equal(ledger.settlements[0].outcome, "failed");
  assert.equal(ledger.releases.length, 1);

  // No answer existed, so no assistant message may be written for one.
  assert.deepEqual(world.messages, []);
});

test("a turn no provider ever wrote a token for is recorded as unavailable, not as interrupted", async () => {
  await ask("silent");
  // The first-token deadline ended it: nothing was interrupted, because
  // nothing had started. The code is one the attempt row's CHECK allows.
  const terminal = world.terminals.at(-1) as { status?: string; failureCode?: string } | undefined;
  assert.equal(terminal?.status, "failed");
  assert.equal(terminal?.failureCode, "provider_unavailable");
});

/* ------------------------------------- what the override record may claim */

for (const [mode, decision] of [
  ["explicit", "accepted"], ["explicit", "kept_original"], ["auto", "accepted"],
] as const) test(`${mode} Refiner ${decision} refuses pinned entry without consuming`, async () => {
  refinerMode = mode;
  refinerConsumes = 0;
  conversationSelectionMode = mode === "auto" ? "auto" : "manual";
  process.env.PINNED_DEPLOYMENT_EXECUTION = "on";
  process.env.PINNED_DEPLOYMENT_ACCOUNT_ID = USER_ID;
  pinnedResponse = new Response("Pinned synthetic answer.", { status: 202,
    headers: { "X-Pinned-Receipt": "synthetic", "Set-Cookie": "synthetic=1; Path=/; HttpOnly" } });
  const messages = [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" }];
  const authored = structuredClone(messages);
  try {
    const { response, body, streamError } = await ask("answers", "claimed", 409, false, messages, true, false, decision);
    assert.equal(streamError, null);
    assert.equal((JSON.parse(body) as { code?: string }).code,
      "PROMPT_REFINER_DECISION_UNAVAILABLE");
    assert.equal(response.headers.get("X-Pinned-Receipt"), null);
    assert.equal(response.headers.get("X-Prompt-Refiner-Execution"), null);
    assert.equal(refinerPreviews, 1);
    assert.equal(refinerConsumes, 0);
    assert.equal(pinnedInputs, null);
    assert.deepEqual(messages, authored);
    assert.equal(attempts.length, 0);
  } finally {
    pinnedResponse = null;
    pinnedInputs = null;
    delete process.env.PINNED_DEPLOYMENT_EXECUTION;
    delete process.env.PINNED_DEPLOYMENT_ACCOUNT_ID;
    refinerMode = null;
    conversationSelectionMode = "auto";
  }
});

test("a decision-free pinned turn preserves the existing dispatch path", async () => {
  process.env.PINNED_DEPLOYMENT_EXECUTION = "on";
  process.env.PINNED_DEPLOYMENT_ACCOUNT_ID = USER_ID;
  pinnedResponse = new Response("Pinned synthetic answer.", { status: 202,
    headers: { "X-Pinned-Receipt": "synthetic" } });
  const messages = [
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ];
  try {
    const { response, body } = await ask("answers", "claimed", 202, false,
      messages, true, false);
    assert.equal(body, "Pinned synthetic answer.");
    assert.equal(response.headers.get("X-Pinned-Receipt"), "synthetic");
    assert.equal(refinerPreviews, 0);
    assert.equal(refinerConsumes, 0);
    assert.deepEqual(pinnedInputs, messages);
    assert.equal(attempts.length, 0);
  } finally {
    pinnedResponse = null;
    pinnedInputs = null;
    delete process.env.PINNED_DEPLOYMENT_EXECUTION;
    delete process.env.PINNED_DEPLOYMENT_ACCOUNT_ID;
  }
});

test("a manual Apex delay is announced without ending a slow successful answer", async () => {
  const envName = "CHAT_MANUAL_APEX_DELAY_NOTICE_MS";
  const old = process.env[envName];
  process.env[envName] = "75";
  conversationSelectionMode = "manual";
  useApexUsageClass = true;
  delayLines.length = 0;
  let release!: () => void;
  primaryAnswerGate = new Promise<void>(resolve => { release = resolve; });
  const completed = ask("answers", "claimed", 200, false, undefined, true, false);
  try {
    await Promise.race([
      until("the Apex delay notice", () => delayLines.length > 0),
      completed.then(() => assert.fail("the stream finished before the delay notice")),
    ]);
    assert.equal(attempts[0].providerAbortedWith, null);
    assert.equal(ledger.settlements.length, 0);
    release();
    const result = await completed;
    assert.equal(result.streamError, null);
    assert.ok(result.body.includes('"firstResponseDelayed":true'));
    assert.equal(splitStreamKeepaliveSignal(splitSearchMetadataTrailer(result.body).displayText).text, ANSWER);
    assert.equal(delayLines.length, 1);
    assert.equal(delayLines[0].noticeThresholdMs, 75);
    assert.equal(delayLines[0].firstTokenDeadlineMs, FIRST_TOKEN_DEADLINE_MS);
    assert.equal(timingLines[0].outcome, "completed");
  } finally {
    release();
    await completed.catch(() => {});
    primaryAnswerGate = undefined;
    useApexUsageClass = false;
    conversationSelectionMode = "auto";
    if (old === undefined) delete process.env[envName]; else process.env[envName] = old;
  }
});

test("a Refiner preview survives plan-limit refusal without consuming or dispatching", async () => {
  refinerMode = "explicit";
  refinerConsumes = 0;
  conversationSelectionMode = "manual";
  selectedConversationModels = [REQUESTED_MODEL_ID, "gpt-5-6-luna"];
  planModelLimit = 1;
  const messages = [
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ];
  const authored = structuredClone(messages);
  try {
    const { body } = await ask("answers", "claimed", 403, false, messages,
      true, false, "accepted");
    assert.equal((JSON.parse(body) as { code?: string }).code,
      "PLAN_MODEL_LIMIT_EXCEEDED");
    assert.equal(refinerPreviews, 1);
    assert.equal(refinerConsumes, 0);
    assert.equal(attempts.length, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(shadowInputs.length, 0);
    assert.deepEqual(messages, authored);
  } finally {
    selectedConversationModels = [REQUESTED_MODEL_ID];
    planModelLimit = 4;
    conversationSelectionMode = "auto";
    refinerMode = null;
  }
});

test("a Refiner preview survives manual model-selection refusal without consuming or dispatching", async () => {
  refinerMode = "explicit";
  refinerConsumes = 0;
  conversationSelectionMode = "manual";
  selectedConversationModels = ["gpt-5-6-luna"];
  try {
    const { body } = await ask("answers", "claimed", 403, false, undefined,
      true, false, "accepted");
    assert.equal((JSON.parse(body) as { code?: string }).code,
      "MODEL_NOT_SELECTED");
    assert.equal(refinerPreviews, 1);
    assert.equal(refinerConsumes, 0);
    assert.equal(attempts.length, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(shadowInputs.length, 0);
  } finally {
    selectedConversationModels = [REQUESTED_MODEL_ID];
    conversationSelectionMode = "auto";
    refinerMode = null;
  }
});

test("a Refiner preview survives recoverable context drift without consuming or dispatching", async () => {
  refinerMode = "explicit";
  refinerConsumes = 0;
  conversationSelectionMode = "manual";
  contextVerification = "stale";
  try {
    const { body } = await ask("answers", "claimed", 409, true, undefined,
      true, false, "accepted");
    const payload = JSON.parse(body) as { code?: string; details?: unknown };
    assert.equal(payload.code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.deepEqual(payload.details, { requiresPreflight: true });
    assert.equal(refinerPreviews, 1);
    assert.equal(refinerConsumes, 0);
    assert.equal(attempts.length, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(shadowInputs.length, 0);
  } finally {
    contextVerification = "ok";
    conversationSelectionMode = "auto";
    refinerMode = null;
  }
});

test("a Refiner preview invalidated before atomic consume is dispatch-free", async () => {
  refinerMode = "explicit";
  refinerConsumes = 0;
  conversationSelectionMode = "manual";
  invalidateRefinerAfterPreview = true;
  try {
    const { body } = await ask("answers", "claimed", 409, false, undefined,
      true, false, "accepted");
    assert.equal((JSON.parse(body) as { code?: string }).code,
      "PROMPT_REFINER_DECISION_UNAVAILABLE");
    assert.equal(refinerPreviews, 1);
    assert.equal(refinerConsumes, 0);
    assert.equal(attempts.length, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(shadowInputs.length, 0);
  } finally {
    invalidateRefinerAfterPreview = false;
    conversationSelectionMode = "auto";
    refinerMode = null;
  }
});

test("a Chat continuation receives a text answer without offering image intent to Smart Adaptive", async t => {
  const oldEnv = { ...process.env };
  t.after(() => {
    continuationBridge = null;
    for (const key of ["APP_ENV", "CHAT_AUTO_COMBINED_INTENT_ENABLED"]) {
      if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key];
    }
  });
  process.env.APP_ENV = "dev";
  process.env.CHAT_AUTO_COMBINED_INTENT_ENABLED = "true";
  for (const bridge of [null, { id: "external-continuation" }]) {
    continuationBridge = bridge;
    llmRouterInputs.length = 0;
    const { body, streamError } = await ask("answers", "claimed", 200, false, undefined, true, false);
    assert.equal(streamError, null);
    assert.ok(body.includes(ANSWER));
    assert.equal(llmRouterInputs.length, 1);
    assert.equal(Boolean(llmRouterInputs[0].imageIntent), bridge === null);
  }
});

test("a routed drill turn is recorded as overridden, exactly once", async () => {
  await ask("answers");

  const overridden = warningEvents("chat_auto_readiness_overridden");
  assert.equal(overridden.length, 1);
  assert.ok(overridden[0].includes('"reason":"staging_drill_override"'));
  // It names the model that was actually chosen, so the record says what the
  // override bought rather than only that it happened.
  assert.ok(overridden[0].includes('"selectedModelId"'));
});

test("a text turn without a semantic pick preserves the ordinary Auto selection and recovery", async () => {
  modelPickInputs.length = 0;
  modelPickResults.length = 0;
  await ask("answers", "claimed", 200, false);
  assert.equal(modelPickInputs.length, 1);
  const [selection, pick, files] = modelPickInputs[0];
  const routed = modelPickResults[0];
  assert.equal(pick, null);
  assert.equal(files?.required, false);
  assert.ok(selection.routed && routed.routed);
  if (!selection.routed || !routed.routed) return;
  assert.equal(routed, selection);
  assert.equal(attempts[0].modelId, selection.modelId);
});

test("an unoffered Router ID dispatches the rule model and other invalid outputs use the requested model", async t => {
  const previousEnv = process.env.APP_ENV;
  const previousModels = selectedConversationModels;
  const requested = "gpt-6-luna";
  process.env.APP_ENV = "dev";
  selectedConversationModels = [requested];
  t.after(() => {
    if (previousEnv === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = previousEnv;
    selectedConversationModels = previousModels;
    invalidRouterPick = undefined;
  });
  for (const candidateMismatch of [true, undefined] as const) {
    invalidRouterPick = { candidateMismatch };
    modelPickInputs.length = 0;
    const { streamError } = await ask("answers", "claimed", 200, false, undefined, true, false, undefined, "off", "none", requested);
    assert.equal(streamError, null);
    const [selection, pick, , recovery] = modelPickInputs[0];
    assert.equal(pick, null);
    assert.ok(selection.routed);
    assert.ok(selection.record.eligibleModelIds.includes(requested));
    assert.notEqual(selection.modelId, requested, "the fixture must distinguish the two fallbacks");
    assert.equal(recovery, candidateMismatch ? null : requested);
    assert.equal(attempts[0].modelId, candidateMismatch ? selection.modelId : requested);
  }
});

test("standalone probes keep the ordinary Auto text response and avoid the measured Router wait by default", async t => {
  const flag = "CHAT_TRIVIAL_ROUTER_FAST_PATH_ENABLED";
  const previous = process.env[flag];
  const previousAppEnv = process.env.APP_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env[flag]; else process.env[flag] = previous;
    if (previousAppEnv === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = previousAppEnv;
    trivialRouterTrial = undefined;
  });
  process.env.APP_ENV = "dev";
  const trial = { text: "테스트 메시지", firstMessageId: SOURCE_USER_MESSAGE_ID, clock: 0, samples: [] as ResponseLatencySample[] };
  trivialRouterTrial = trial;
  const messages = [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: trial.text }];
  process.env[flag] = "false";
  llmRouterInputs.length = 0;
  const control = await ask("answers", "claimed", 200, false, messages, true, false);
  const controlModelId = attempts[0].modelId;
  assert.equal(llmRouterInputs.length, 1);
  delete process.env[flag];
  const fast = await ask("answers", "claimed", 200, false, messages, true, false);
  assert.equal(llmRouterInputs.length, 1);
  assert.equal(attempts[0].modelId, controlModelId);
  assert.equal(attempts.length, 1);
  assert.equal(fast.streamError, null);
  assert.ok(fast.body.includes(ANSWER) && control.body.includes(ANSWER));
  assert.deepEqual(trial.samples.map(sample => [sample.mode, sample.context?.trivialRouterArm, sample.timings.routingMs]),
    [["auto", "control", 40], ["auto", "fast_path", 0]]);

  trial.firstMessageId = "earlier-stored-question";
  await ask("answers", "claimed", 200, false, messages, true, false);
  assert.equal(llmRouterInputs.length, 2, "an omitted stored question must retain ordinary routing");
  assert.equal(trial.samples.at(-1)?.context?.trivialRouterArm, undefined);
});

test("a turn the override did not route records no override at all", async () => {
  // The same credential, the same account, the same outstanding gate -- and a
  // manual conversation, which the override does not and must not carry past.
  //
  // This is the regression for where the record is written. It used to be
  // written beside the cohort read, which happens before the selection: every
  // turn with a valid drill credential was recorded as an overridden routing
  // decision, including the ones that then routed nothing.
  conversationSelectionMode = "manual";
  try {
    const { body, streamError } = await ask("answers");

    assert.deepEqual(warningEvents("chat_auto_readiness_overridden"), []);
    // Not routed, so §7 never applies: one attempt, and the injected fault
    // ends the turn rather than being recovered from.
    assert.equal(attempts.length, 1);
    assert.ok(streamError, "an unrouted turn has no recovery, so the stream errors");
    assert.equal(splitRoutingRetrySignal(body).signal, null);
  } finally {
    conversationSelectionMode = "auto";
  }
});

for (const [mode, decision] of [
  ["explicit", "accepted"], ["explicit", "kept_original"], ["auto", "accepted"],
] as const) test(`${mode} Refiner ${decision} uses one execution prompt at Router, shadow and provider`, async () => {
  refinerMode = mode;
  refinerConsumes = 0;
  conversationSelectionMode = mode === "auto" ? "auto" : "manual";
  const messages = [
    { id: "history-user", role: "user", content: "Earlier authored question." },
    { id: "history-assistant", role: "assistant", content: "Earlier answer." },
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ];
  const authored = structuredClone(messages);
  const expectedPrompt = decision === "accepted" ? REFINER_PROMPT : messages.at(-1)!.content;
  try {
    const { body, streamError, response } = await ask("answers", "claimed", 200, false, messages, true, false, decision);
    assert.equal(streamError, null);
    assert.ok(body.startsWith(ANSWER));
    assert.equal(refinerConsumes, 1);
    assert.equal(response.headers.get("X-Prompt-Refiner-Execution"), decision === "accepted" ? "applied" : "original");
    assert.equal(response.headers.get("X-Prompt-Refiner-Mode"), mode);
    assert.equal(ledger.accessAcquisitions, 1);
    assert.equal(attempts.length, 1, "Refiner admission does not send another turn or enable provider retry");
    assert.equal(recordDispatchStartedCalls, 1);
    assert.ok(
      attemptLifecycle.indexOf("0:dispatch_start") <
        attemptLifecycle.indexOf("0:provider_start"),
      "the accepted execution reached its provider without a prior durable dispatch start"
    );
    assert.equal(durableAttemptAdmissionCalls, 1);
    assert.equal(routerInputs.length, 1);
    assert.equal(routerInputs[0].text, expectedPrompt);
    assert.equal(routerInputs[0].reservedInputTokens, preflightInputEstimate([
      ...messages.slice(0, -1), { ...messages.at(-1)!, content: expectedPrompt },
    ]).estimatedInputTokens);
    assert.equal(shadowInputs.length, 1, "pending Auto readiness does not become a routed production turn");
    assert.deepEqual(shadowInputs[0].profile, buildTaskProfile({ text: expectedPrompt, attachments: [], webSearchRequested: false }));
    const text = (content: unknown) => typeof content === "string" ? content
      : (content as Array<{ type: string; text?: string }>).filter(part => part.type === "text").map(part => part.text).join("");
    const providerMessages = attempts[0].messages.filter(message => message.role !== "system");
    assert.equal(text(providerMessages.at(-1)!.content), expectedPrompt);
    assert.equal(text(providerMessages[0].content), messages[0].content);
    assert.equal(text(providerMessages[1].content), messages[1].content);
    assert.deepEqual(messages, authored, "the authored transcript remains unchanged through the streamed answer");
    assert.ok(messageFindFirstArgs.some(args => (args.where as { id?: string }).id === SOURCE_USER_MESSAGE_ID),
      "durable source verification still checks the original stored Message");
    assert.equal(warningEvents("chat_auto_readiness_overridden").length, 0);
  } finally {
    refinerMode = null;
    conversationSelectionMode = "auto";
  }
});

for (const decision of ["accepted", "kept_original", undefined] as const) {
  test(`Auto Router requests a rewrite only without a bound Refiner view (${decision ?? "ordinary"})`, async () => {
    refinerMode = decision ? "auto" : null;
    refinerConsumes = 0;
    conversationSelectionMode = "auto";
    llmRouterInputs.length = 0;
    llmRouterRewrite = "A second rewrite that cannot replace a bound Refiner choice.";
    try {
      const { body, streamError, response } = await ask("answers", "claimed", 200, false,
        [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" }], true, true, decision);
      assert.equal(streamError, null);
      assert.ok(body.includes(ANSWER));
      assert.equal(llmRouterInputs.length, 1);
      assert.equal(llmRouterInputs[0].rewriteAllowed, decision === undefined);
      const expected = decision === "accepted" ? REFINER_PROMPT : "이 질문에 답해 줘";
      assert.equal(llmRouterInputs[0].prompt, expected);
      assert.equal(response.headers.get("X-Chat-Auto-Rewrite"), decision ? null
        : Buffer.from(llmRouterRewrite).toString("base64url"));
      const text = (content: unknown) => typeof content === "string" ? content
        : (content as Array<{ type: string; text?: string }>).filter(part => part.type === "text").map(part => part.text).join("");
      // The rewrite is appended to the original, never in place of it.
      for (const attempt of attempts) assert.equal(text(attempt.messages.at(-1)!.content), decision ? expected
        : `${expected}

Router interpretation: ${llmRouterRewrite}`);
      assert.equal(refinerConsumes, decision ? 1 : 0);
    } finally { refinerMode = null; llmRouterRewrite = null; }
  });
}

test("an accepted Refiner decision stops safely when durable dispatch-start recording fails", async () => {
  refinerMode = "explicit";
  refinerConsumes = 0;
  conversationSelectionMode = "manual";
  failDispatchStart = true;
  const messages = [
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ];
  const authored = structuredClone(messages);
  try {
    const { streamError } = await ask(
      "answers",
      "claimed",
      500,
      false,
      messages,
      true,
      false,
      "accepted"
    );

    assert.equal(streamError, null);
    assert.equal(refinerConsumes, 1, "the server decision is consumed exactly once");
    assert.equal(routerInputs[0]?.text, REFINER_PROMPT);
    assert.deepEqual(
      shadowInputs[0]?.profile,
      buildTaskProfile({
        text: REFINER_PROMPT,
        attachments: [],
        webSearchRequested: false,
      })
    );
    assert.equal(recordDispatchStartedCalls, 1);
    assert.equal(recordDispatchedCalls, 0);
    assert.equal(attempts.length, 0, "no provider starts after the durable write fails");
    assert.equal(durableClaimCalls, 1, "the failed request does not create an implicit retry");
    assert.deepEqual(messages, authored, "the authored Message bytes remain unchanged");
    assert.ok(
      messageFindFirstArgs.some(
        (args) => (args.where as { id?: string }).id === SOURCE_USER_MESSAGE_ID
      ),
      "the already-persisted authored Message remains the durable source"
    );
    assert.deepEqual(
      closedInstrumentationAttempts.map(({ attemptIndex, outcome }) => ({
        attemptIndex,
        outcome,
      })),
      [{ attemptIndex: 0, outcome: "failed_pre_token" }]
    );
    assert.equal(world.messages.length, 0);
    assert.equal(world.terminals.length, 1);
    assert.equal(world.terminals[0]?.status, "failed");
  } finally {
    failDispatchStart = false;
    refinerMode = null;
    conversationSelectionMode = "auto";
  }
});

/* -------------------------------------------------------------------------- */
/* Guest Chat Smart Adaptive: actual /api/chat orchestration, no paid provider */
/* -------------------------------------------------------------------------- */

const resetGuestHarness = (preserveClaims = false) => {
  activeSession = null;
  guestRefinerMode = "refined";
  guestKnownUndispatchedRefusalMode = "none";
  guestRefinerGate = null;
  guestLedgerMode = "normal";
  guestReleaseOutcome = "normal";
  guestUnknownOutcome = "normal";
  throwGuestProviderUnknown = false;
  injectPrimaryFault = false;
  fallbackBehaviour = "answers";
  failDispatchStart = false;
  throwAfterFallbackDispatchRecord = false;
  throwBeforeFallbackStreamReturn = false;
  attempts.length = 0;
  attemptLifecycle.length = 0;
  guestLifecycle.length = 0;
  guestAuthorityVerificationCalls = 0;
  guestTurnstileCalls = 0;
  guestRefinerInputs.length = 0;
  guestSelectionInputs.length = 0;
  guestSelectionOutputs.length = 0;
  guestReserveInputs.length = 0;
  guestConvertInputs.length = 0;
  guestReleaseInputs.length = 0;
  guestUnknownInputs.length = 0;
  guestReadInputs.length = 0;
  if (!preserveClaims) {
    guestClaimsByAuthority.clear();
    guestClaimsByTurn.clear();
  }
  recordDispatchedCalls = 0;
  recordDispatchStartedCalls = 0;
  dispatchCloses.length = 0;
  instrumentationAttemptRows.clear();
  closedInstrumentationAttempts.length = 0;
  timingLines.length = 0;
  world.messages = [];
  world.terminals = [];
  ledger.settlements = [];
  ledger.settledAttempts = [];
  ledger.attemptBudgetReleasesAtSettlement = [];
  ledger.releases = [];
  ledger.attemptBudgetReservations = 0;
  ledger.attemptBudgetReleases = 0;
  ledger.accessAcquisitions = 0;
  warnings.length = 0;
  refinerMode = null;
  conversationSelectionMode = "auto";
};

const askGuestAuto = async (options: {
  authority?: string;
  clientTurnId?: string;
  authenticated?: boolean;
  attachments?: unknown[];
  expectedStatus?: number;
  preserveClaims?: boolean;
  refinerMode?: GuestRefinerMode;
  ledgerMode?: GuestLedgerMode;
  providerUnknown?: boolean;
  knownUndispatchedRefusal?: GuestKnownUndispatchedRefusalMode;
  releaseOutcome?: GuestReleaseOutcome;
  unknownOutcome?: GuestUnknownOutcome;
  resetHarness?: boolean;
} = {}) => {
  if (options.resetHarness !== false) {
    resetGuestHarness(options.preserveClaims ?? false);
  }
  if (options.authenticated) {
    activeSession = {
      user: { id: USER_ID, email: "fallback-qa@tomverse.app" },
    };
  }
  guestRefinerMode = options.refinerMode ?? "refined";
  guestLedgerMode = options.ledgerMode ?? "normal";
  throwGuestProviderUnknown = options.providerUnknown ?? false;
  guestKnownUndispatchedRefusalMode =
    options.knownUndispatchedRefusal ?? "none";
  guestReleaseOutcome = options.releaseOutcome ?? "normal";
  guestUnknownOutcome = options.unknownOutcome ?? "normal";
  const authority = Object.prototype.hasOwnProperty.call(options, "authority")
    ? options.authority
    : "guest-authority-a";
  const clientTurnId = Object.prototype.hasOwnProperty.call(options, "clientTurnId")
    ? options.clientTurnId
    : GUEST_TURN_A;
  const { POST } = await loadRoute();
  const response = await POST(
    new Request("http://127.0.0.1:3100/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          {
            id: clientTurnId ?? GUEST_TURN_A,
            role: "user",
            content: "새 Guest 대화에서 자동으로 가장 알맞은 모델을 골라 답해 줘.",
            ...(options.attachments ? { attachments: options.attachments } : {}),
          },
          ...(options.knownUndispatchedRefusal === "gemini_prefill"
            ? [{
                id: "guest-prefilled-assistant",
                role: "assistant",
                content: "Synthetic non-empty assistant prefill.",
              }]
            : []),
        ],
        modelId: REQUESTED_MODEL_ID,
        turnstileToken: "synthetic-turnstile",
        ...(authority !== undefined ? { guestAutoCapability: authority } : {}),
        ...(clientTurnId !== undefined ? { guestClientTurnId: clientTurnId } : {}),
      }),
    })
  );
  const body = await whileWaiting(() => response.text().catch(() => ""));
  if (
    options.expectedStatus !== undefined &&
    response.status !== options.expectedStatus
  ) {
    throw new Error(`status ${response.status}: ${body}`);
  }
  return { response, body };
};

const providerText = (content: unknown) =>
  typeof content === "string"
    ? content
    : (content as Array<{ type: string; text?: string }>)
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("");

test("Guest Auto binds authority and both claims before one Refiner, one exact conversion, one finalized provider dispatch", async () => {
  const { body } = await askGuestAuto({ expectedStatus: 200 });

  assert.ok(body.includes(ANSWER));
  assert.equal(guestAuthorityVerificationCalls, 1);
  assert.equal(guestTurnstileCalls, 1);
  assert.equal(guestReserveInputs.length, 1);
  const reserve = guestReserveInputs[0] as {
    access: { subjectKey: string; ipKey: string };
    binding: { authority: { authorityId: string }; clientTurnId: string };
  };
  assert.equal(reserve.access.subjectKey, GUEST_SUBJECT_KEY);
  assert.equal(reserve.access.ipKey, GUEST_IP_KEY);
  assert.equal(reserve.binding.authority.authorityId, GUEST_AUTHORITY_A);
  assert.equal(reserve.binding.clientTurnId, GUEST_TURN_A);
  assert.equal(guestClaimsByAuthority.size, 1);
  assert.equal(guestClaimsByTurn.size, 1);

  assert.deepEqual(guestRefinerInputs, [{
    authorityId: GUEST_AUTHORITY_A,
    sourcePrompt: "새 Guest 대화에서 자동으로 가장 알맞은 모델을 골라 답해 줘.",
  }]);
  assert.equal(guestSelectionInputs.length, 1);
  assert.equal(guestSelectionInputs[0].text, GUEST_REFINED_PROMPT);
  assert.equal(guestSelectionOutputs[0].routed, true);
  assert.equal(guestConvertInputs.length, 1);
  assert.equal(attempts.length, 1);
  const selectedModelId = guestSelectionOutputs[0].routed
    ? guestSelectionOutputs[0].modelId
    : null;
  assert.equal(attempts[0].modelId, selectedModelId);
  assert.equal(
    (guestConvertInputs[0] as { budget: { modelId: string } }).budget.modelId,
    selectedModelId
  );
  const providerMessages = attempts[0].messages.filter(
    (message) => message.role !== "system"
  );
  assert.equal(providerText(providerMessages.at(-1)!.content), GUEST_REFINED_PROMPT);

  assert.deepEqual(guestLifecycle.slice(0, 7), [
    "authority",
    "prehold",
    "refiner",
    "router",
    "conversion",
    "manifest",
    "provider",
  ]);
  assert.equal(guestLifecycle.filter((phase) => phase === "refiner").length, 1);
  assert.equal(guestLifecycle.filter((phase) => phase === "provider").length, 1);
  assert.equal(
    attemptLifecycle.filter((phase) => phase === "0:manifest_finalized").length,
    1
  );
  assert.ok(
    attemptLifecycle.indexOf("0:manifest_finalized") <
      attemptLifecycle.indexOf("0:dispatch_start")
  );
  assert.ok(
    attemptLifecycle.indexOf("0:dispatch_start") <
      attemptLifecycle.indexOf("0:provider_start")
  );
  assert.equal(recordDispatchedCalls, 1);
  assert.equal(ledger.settlements.length, 1);
  assert.equal(guestUnknownInputs.length, 0);
  assert.equal(guestReadInputs.length, 0);
});

for (const [name, options, status] of [
  ["wrong principal", { authority: "guest-authority-wrong-principal" }, 409],
  ["expired authority", { authority: "guest-authority-expired" }, 409],
  ["Review principal", { authenticated: true }, 409],
  ["missing authority token", { authority: undefined }, 400],
] as const) {
  test(`Guest Auto refuses ${name} before every paid boundary`, async () => {
    await askGuestAuto({ ...options, expectedStatus: status });
    assert.equal(guestReserveInputs.length, 0);
    assert.equal(guestRefinerInputs.length, 0);
    assert.equal(guestConvertInputs.length, 0);
    assert.equal(attempts.length, 0);
    assert.equal(ledger.settlements.length, 0);
  });
}

test("Guest Auto refuses attachments before authority claim, Refiner, or provider work", async () => {
  await askGuestAuto({
    attachments: [{ id: "synthetic-attachment", mediaType: "text/plain" }],
    expectedStatus: 409,
  });
  assert.equal(guestAuthorityVerificationCalls, 0);
  assert.equal(guestReserveInputs.length, 0);
  assert.equal(guestRefinerInputs.length, 0);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(attempts.length, 0);
});

test("Guest Auto refuses the same logical turn under a fresh authority before a second Refiner or provider call", async () => {
  await askGuestAuto({ expectedStatus: 200 });
  const { response } = await askGuestAuto({
    authority: "guest-authority-b",
    clientTurnId: GUEST_TURN_A,
    preserveClaims: true,
  });
  assert.notEqual(response.status, 200);
  assert.equal(guestReserveInputs.length, 1);
  assert.equal(guestRefinerInputs.length, 0);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(attempts.length, 0);
});

test("Guest Auto refuses one authority rebound to a fresh logical turn before a second Refiner or provider call", async () => {
  await askGuestAuto({ expectedStatus: 200 });
  const { response } = await askGuestAuto({
    authority: "guest-authority-a",
    clientTurnId: GUEST_TURN_B,
    preserveClaims: true,
  });
  assert.notEqual(response.status, 200);
  assert.equal(guestReserveInputs.length, 1);
  assert.equal(guestRefinerInputs.length, 0);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(attempts.length, 0);
});

test("Guest Auto refuses an in-progress exact replay before paid work while the original request completes once", async () => {
  resetGuestHarness(false);
  let signalEntered!: () => void;
  let releaseOriginal!: () => void;
  const entered = new Promise<void>((resolve) => {
    signalEntered = resolve;
  });
  const continueOriginal = new Promise<void>((resolve) => {
    releaseOriginal = resolve;
  });
  guestRefinerGate = {
    entered: signalEntered,
    continue: continueOriginal,
  };

  const original = askGuestAuto({
    expectedStatus: 200,
    refinerMode: "held",
    resetHarness: false,
  });
  await entered;

  const replay = await askGuestAuto({
    expectedStatus: 409,
    resetHarness: false,
  });
  assert.equal(
    (JSON.parse(replay.body) as { code?: string }).code,
    "GUEST_AUTO_TURN_IN_PROGRESS"
  );
  assert.equal(guestRefinerInputs.length, 1);
  assert.equal(guestSelectionInputs.length, 0);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(guestReleaseInputs.length, 0);
  assert.equal(guestUnknownInputs.length, 0);
  assert.equal(attempts.length, 0);
  assert.equal(
    guestClaimsByAuthority.get(
      `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
    )?.status,
    "guest_auto_preheld"
  );

  releaseOriginal();
  const completed = await original;
  assert.ok(completed.body.includes(ANSWER));
  assert.equal(guestRefinerInputs.length, 1);
  assert.equal(guestSelectionInputs.length, 1);
  assert.equal(guestConvertInputs.length, 1);
  assert.equal(attempts.length, 1);
  assert.equal(guestReleaseInputs.length, 0);
  assert.equal(guestUnknownInputs.length, 0);
});

test("Guest Auto retains a Refiner-unknown prehold and confirms its readonly receipt once", async () => {
  await askGuestAuto({
    refinerMode: "unknown",
    expectedStatus: 503,
  });
  assert.equal(guestReserveInputs.length, 1);
  assert.equal(guestRefinerInputs.length, 1);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(attempts.length, 0);
  assert.equal(guestUnknownInputs.length, 1);
  assert.equal(
    (guestUnknownInputs[0] as { boundary: string }).boundary,
    "refiner"
  );
  assert.equal(guestReleaseInputs.length, 0);
  assert.deepEqual(guestReadInputs, [{
    subjectKey: GUEST_SUBJECT_KEY,
    authorityId: GUEST_AUTHORITY_A,
  }]);
  assert.equal(
    guestClaimsByAuthority.get(`${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`)?.status,
    "guest_auto_unknown"
  );
});

for (const [name, unknownOutcome, claimStatus] of [
  [
    "an unknown disposition that did not commit",
    "ambiguous_before_commit",
    "guest_auto_preheld",
  ],
  [
    "a committed unknown disposition whose response was lost",
    "ambiguous_after_commit",
    "guest_auto_unknown",
  ],
] as const) {
  test(`Guest Auto stops after ${name} without retrying the durable write`, async () => {
    const { body } = await askGuestAuto({
      refinerMode: "unknown",
      unknownOutcome,
      expectedStatus: 503,
    });

    assert.equal(
      (JSON.parse(body) as { code?: string }).code,
      "GUEST_AUTO_OUTCOME_UNKNOWN"
    );
    assert.equal(guestUnknownInputs.length, 1);
    assert.equal(
      (guestUnknownInputs[0] as { boundary?: string }).boundary,
      "refiner"
    );
    assert.deepEqual(guestReadInputs, [{
      subjectKey: GUEST_SUBJECT_KEY,
      authorityId: GUEST_AUTHORITY_A,
    }]);
    assert.equal(guestReleaseInputs.length, 0);
    assert.equal(guestConvertInputs.length, 0);
    assert.equal(attempts.length, 0);
    assert.equal(
      guestClaimsByAuthority.get(
        `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
      )?.status,
      claimStatus
    );
  });
}

test("Guest Auto insufficient credit stops before Refiner, exact conversion, and provider", async () => {
  const { response } = await askGuestAuto({ ledgerMode: "insufficient" });
  assert.notEqual(response.status, 200);
  assert.equal(guestReserveInputs.length, 1);
  assert.equal(guestRefinerInputs.length, 0);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(attempts.length, 0);
  assert.equal(guestClaimsByAuthority.size, 0);
  assert.equal(guestReadInputs.length, 0);
});

for (const [name, ledgerMode, code] of [
  ["known concurrency refusal", "known_concurrency", "CHAT_CONCURRENCY_EXCEEDED"],
  ["known prehold mismatch", "known_prehold_mismatch", "GUEST_AUTO_PREHOLD_MISMATCH"],
  ["known ledger refusal", "known_ledger_refusal", null],
] as const) {
  test(`Guest Auto releases financial credit after ${name} without classifying the rolled-back conversion as unknown`, async () => {
    const { response, body } = await askGuestAuto({
      ledgerMode,
      expectedStatus: code === null ? 500 : 409,
    });

    if (code === null) {
      assert.equal(response.status, 500);
    } else {
      assert.equal((JSON.parse(body) as { code?: string }).code, code);
    }
    assert.equal(guestRefinerInputs.length, 1);
    assert.equal(guestConvertInputs.length, 1);
    assert.equal(attempts.length, 0);
    assert.equal(guestUnknownInputs.length, 0);
    assert.equal(guestReadInputs.length, 0);
    assert.equal(guestReleaseInputs.length, 1);
    assert.equal(
      (guestReleaseInputs[0] as { reason?: string }).reason,
      "refiner_confirmed_undispatched"
    );
  });
}

for (const [name, releaseOutcome, status, code, claimStatus] of [
  [
    "an uncommitted release",
    "ambiguous_before_commit",
    503,
    "GUEST_AUTO_OUTCOME_UNKNOWN",
    "guest_auto_unknown",
  ],
  [
    "a committed release with a lost response",
    "ambiguous_after_commit",
    500,
    "CHAT_APPLICATION_ERROR",
    "guest_auto_released",
  ],
] as const) {
  test(`Guest Auto resolves ${name} from the common failure unwind without retrying the release`, async () => {
    const { body } = await askGuestAuto({
      ledgerMode: "known_ledger_refusal",
      releaseOutcome,
      expectedStatus: status,
    });

    assert.equal((JSON.parse(body) as { code?: string }).code, code);
    assert.equal(guestRefinerInputs.length, 1);
    assert.equal(guestConvertInputs.length, 1);
    assert.equal(attempts.length, 0);
    assert.equal(guestReleaseInputs.length, 1);
    assert.equal(guestUnknownInputs.length, 1);
    assert.equal(
      (guestUnknownInputs[0] as { boundary?: string }).boundary,
      "settlement"
    );
    assert.deepEqual(guestReadInputs, [{
      subjectKey: GUEST_SUBJECT_KEY,
      authorityId: GUEST_AUTHORITY_A,
    }]);
    assert.equal(
      guestClaimsByAuthority.get(
        `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
      )?.status,
      claimStatus
    );
    assert.deepEqual(
      guestLifecycle.filter((phase) => phase === "provider"),
      []
    );
  });
}

test("Guest Auto retains an unconfirmed prehold when both release and unknown disposition responses are unavailable", async () => {
  const { body } = await askGuestAuto({
    ledgerMode: "known_ledger_refusal",
    releaseOutcome: "ambiguous_before_commit",
    unknownOutcome: "ambiguous_before_commit",
    expectedStatus: 503,
  });

  assert.equal(
    (JSON.parse(body) as { code?: string }).code,
    "GUEST_AUTO_OUTCOME_UNKNOWN"
  );
  assert.equal(guestReleaseInputs.length, 1);
  assert.equal(guestUnknownInputs.length, 1);
  assert.deepEqual(guestReadInputs, [{
    subjectKey: GUEST_SUBJECT_KEY,
    authorityId: GUEST_AUTHORITY_A,
  }]);
  assert.equal(
    guestClaimsByAuthority.get(
      `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
    )?.status,
    "guest_auto_preheld"
  );
  assert.equal(attempts.length, 0);
});

test("Guest Auto releases a Router refusal once with the Router-specific financial scope", async () => {
  const { body } = await askGuestAuto({
    knownUndispatchedRefusal: "router_no_candidate",
    expectedStatus: 409,
  });

  assert.equal(
    (JSON.parse(body) as { code?: string }).code,
    "GUEST_AUTO_NO_CANDIDATE"
  );
  assert.equal(guestSelectionInputs.length, 1);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(attempts.length, 0);
  assert.equal(guestReleaseInputs.length, 1);
  assert.equal(
    (guestReleaseInputs[0] as { reason?: string }).reason,
    "router_refused_before_dispatch"
  );
  assert.equal(guestUnknownInputs.length, 0);
  assert.equal(guestReadInputs.length, 0);
});

test("Guest Auto does not retry an ambiguous Router-refusal release with a new proof", async () => {
  const { body } = await askGuestAuto({
    knownUndispatchedRefusal: "router_no_candidate",
    releaseOutcome: "ambiguous_before_commit",
    expectedStatus: 503,
  });

  assert.equal(
    (JSON.parse(body) as { code?: string }).code,
    "GUEST_AUTO_OUTCOME_UNKNOWN"
  );
  // The log names the refusal that left, not the one it replaced.
  assert.deepEqual(
    warningEvents("chat_request_rejected").map((line) => (JSON.parse(line) as { code?: string }).code),
    ["GUEST_AUTO_OUTCOME_UNKNOWN"]
  );
  assert.equal(guestReleaseInputs.length, 1);
  assert.equal(
    (guestReleaseInputs[0] as { reason?: string }).reason,
    "router_refused_before_dispatch"
  );
  assert.equal(guestUnknownInputs.length, 1);
  assert.deepEqual(guestReadInputs, [{
    subjectKey: GUEST_SUBJECT_KEY,
    authorityId: GUEST_AUTHORITY_A,
  }]);
  assert.equal(
    guestClaimsByAuthority.get(
      `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
    )?.status,
    "guest_auto_unknown"
  );
  assert.equal(attempts.length, 0);
});

test("Guest Auto terminal release-unknown prehold rejects a fresh authority before a second paid attempt", async () => {
  await askGuestAuto({
    ledgerMode: "known_ledger_refusal",
    releaseOutcome: "ambiguous_before_commit",
    expectedStatus: 503,
  });
  const heldClaim = guestClaimsByAuthority.get(
    `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
  );
  assert.equal(heldClaim?.status, "guest_auto_unknown");

  const { response } = await askGuestAuto({
    authority: "guest-authority-b",
    clientTurnId: GUEST_TURN_A,
    preserveClaims: true,
  });

  assert.notEqual(response.status, 200);
  assert.equal(guestClaimsByAuthority.size, 1);
  assert.equal(
    guestClaimsByAuthority.get(
      `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
    ),
    heldClaim
  );
  assert.equal(guestReserveInputs.length, 1);
  assert.equal(guestRefinerInputs.length, 0);
  assert.equal(guestConvertInputs.length, 0);
  assert.equal(guestReleaseInputs.length, 0);
  assert.equal(attempts.length, 0);
});

for (const [name, knownUndispatchedRefusal, status, code] of [
  [
    "strict Gemini prefill refusal",
    "gemini_prefill",
    400,
    "GEMINI_PREFILLED_MODEL_TURN_UNSUPPORTED",
  ],
  [
    "runtime availability refusal",
    "runtime_unavailable",
    503,
    "MODEL_TEMPORARILY_UNAVAILABLE",
  ],
  [
    "catalogue host refusal",
    "catalogue_host",
    409,
    "DEPLOYMENT_HOST_NOT_A_CATALOGUE_PROVIDER",
  ],
] as const) {
  test(`Guest Auto releases only the confirmed-undispatched financial prehold after ${name}`, async () => {
    const { body } = await askGuestAuto({
      knownUndispatchedRefusal,
      expectedStatus: status,
    });

    assert.equal((JSON.parse(body) as { code?: string }).code, code);
    assert.equal(guestRefinerInputs.length, 1);
    assert.equal(guestSelectionInputs.length, 1);
    assert.equal(guestConvertInputs.length, 0);
    assert.equal(attempts.length, 0);
    assert.equal(guestUnknownInputs.length, 0);
    assert.equal(guestReadInputs.length, 0);
    assert.equal(guestReleaseInputs.length, 1);
    assert.equal(
      (guestReleaseInputs[0] as { reason?: string }).reason,
      "refiner_confirmed_undispatched"
    );
    assert.deepEqual(
      guestLifecycle.filter((phase) => phase === "provider"),
      []
    );
    const releasedClaim = guestClaimsByAuthority.get(
      `${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`
    );
    assert.equal(releasedClaim?.phase, "guest_auto_prehold");
    assert.equal(releasedClaim?.status, "guest_auto_released");
  });
}

for (const [name, releaseOutcome, status, code, claimStatus] of [
  [
    "a release that did not commit",
    "ambiguous_before_commit",
    503,
    "GUEST_AUTO_OUTCOME_UNKNOWN",
    "guest_auto_unknown",
  ],
  [
    "a committed release whose response was lost",
    "ambiguous_after_commit",
    409,
    "DEPLOYMENT_HOST_NOT_A_CATALOGUE_PROVIDER",
    "guest_auto_released",
  ],
] as const) {
  test("Guest Auto reads the financial receipt once without retrying after " + name, async () => {
    const { body } = await askGuestAuto({
      knownUndispatchedRefusal: "catalogue_host",
      releaseOutcome,
      expectedStatus: status,
    });

    assert.equal((JSON.parse(body) as { code?: string }).code, code);
    assert.equal(guestRefinerInputs.length, 1);
    assert.equal(guestConvertInputs.length, 0);
    assert.equal(attempts.length, 0);
    assert.equal(guestReleaseInputs.length, 1);
    assert.equal(guestUnknownInputs.length, 1);
    assert.equal(
      (guestUnknownInputs[0] as { boundary?: string }).boundary,
      "settlement"
    );
    assert.deepEqual(guestReadInputs, [{
      subjectKey: GUEST_SUBJECT_KEY,
      authorityId: GUEST_AUTHORITY_A,
    }]);
    assert.equal(
      guestClaimsByAuthority.get(
        GUEST_SUBJECT_KEY + ":" + GUEST_AUTHORITY_A
      )?.status,
      claimStatus
    );
  });
}

test("Guest Auto retains an ambiguous conversion hold and confirms its readonly unknown receipt", async () => {
  await askGuestAuto({
    ledgerMode: "ambiguous_conversion",
    expectedStatus: 503,
  });

  assert.equal(guestRefinerInputs.length, 1);
  assert.equal(guestConvertInputs.length, 1);
  assert.equal(attempts.length, 0);
  assert.equal(guestReleaseInputs.length, 0);
  assert.equal(guestUnknownInputs.length, 1);
  assert.equal(
    (guestUnknownInputs[0] as { boundary?: string }).boundary,
    "conversion"
  );
  assert.deepEqual(guestReadInputs, [{
    subjectKey: GUEST_SUBJECT_KEY,
    authorityId: GUEST_AUTHORITY_A,
  }]);
});

test("Guest Auto known Refiner budget refusal uses the original execution view exactly once", async () => {
  await askGuestAuto({
    refinerMode: "budget_refusal",
    expectedStatus: 200,
  });
  assert.equal(guestRefinerInputs.length, 1);
  assert.equal(guestSelectionInputs.length, 1);
  assert.equal(
    guestSelectionInputs[0].text,
    "새 Guest 대화에서 자동으로 가장 알맞은 모델을 골라 답해 줘."
  );
  assert.equal(guestConvertInputs.length, 1);
  assert.equal(attempts.length, 1);
  const providerMessages = attempts[0].messages.filter(
    (message) => message.role !== "system"
  );
  assert.equal(
    providerText(providerMessages.at(-1)!.content),
    guestSelectionInputs[0].text
  );
  assert.equal(guestUnknownInputs.length, 0);
  assert.equal(ledger.settlements.length, 1);
});

test("Guest Auto provider unknown retains the converted hold and confirms its readonly receipt once", async () => {
  await askGuestAuto({ providerUnknown: true, expectedStatus: 503 });
  assert.equal(guestReserveInputs.length, 1);
  assert.equal(guestRefinerInputs.length, 1);
  assert.equal(guestConvertInputs.length, 1);
  assert.equal(attempts.length, 1);
  assert.equal(guestUnknownInputs.length, 1);
  assert.equal(
    (guestUnknownInputs[0] as { boundary: string }).boundary,
    "provider_dispatch"
  );
  assert.equal(guestReleaseInputs.length, 0);
  assert.equal(ledger.settlements.length, 0);
  assert.deepEqual(guestReadInputs, [{
    subjectKey: GUEST_SUBJECT_KEY,
    authorityId: GUEST_AUTHORITY_A,
  }]);
  assert.equal(
    guestClaimsByAuthority.get(`${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`)?.phase,
    "exact"
  );
  assert.equal(
    guestClaimsByAuthority.get(`${GUEST_SUBJECT_KEY}:${GUEST_AUTHORITY_A}`)?.status,
    "guest_auto_unknown"
  );
});


type MatchedSearchBrowser = Awaited<ReturnType<typeof import("./support/matched-presearch-browser").openMatchedPresearchBrowser>>;

async function compareSavedSearch(
  fixture: (typeof pairedSearchCases)[number],
  repeat = 0,
  browser?: MatchedSearchBrowser,
  finishDelayMs = 0,
) {
  const oldFlag = process.env.CHAT_ROUTER_PRESEARCH_ENABLED;
  const oldBrave = process.env.BRAVE_SEARCH_API_KEY;
  const oldEnv = process.env.APP_ENV;
  process.env.APP_ENV = "dev"; // Normal dev Auto cohort, without a fault-injection header.
  process.env.BRAVE_SEARCH_API_KEY = "synthetic-never-sent";
  pairedSearchCase = fixture;
  const { question, initial, followUp, repeatsInitialSearch } = fixture;
  llmSearchQueries = [initial.query];
  llmSearchModelId = "gpt-6-luna";
  llmSearchFileIntent = false;
  const answer = `${initial.snippet} [Source](${initial.url}) ${followUp.snippet} [Source](${followUp.url})`;
  const outcomes = [];
  const pair = { caseId: fixture.id, repeat, off: "", on: "" };
  const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const qa = {
    deployment: "loopback-replay",
    settingsSha256: hash({ searchMode: "always", finishDelayMs }),
    switches: {},
  };
  const reviews: Record<string, object> = {};
  const events: Record<string, unknown>[] = [];
  const browserTimings: unknown[] = [];
  try {
    for (const enabled of (repeat + Number(repeatsInitialSearch)) % 2 ? [true, false] : [false, true]) {
      process.env.CHAT_ROUTER_PRESEARCH_ENABLED = String(enabled);
      presearchCalls.length = 0;
      const steps: Array<{ hasInitial: boolean; hasFollowUp: boolean; backendCalls: number }> = [];
      // The provider chooses its next tool call from the evidence it actually
      // received. The real AI SDK drives the route's registered search tool.
      pairedSearchModel = new MockLanguageModelV4({ doStream: async ({ prompt }) => {
        const facts = JSON.stringify(prompt);
        assert.ok(facts.includes(question));
        const hasInitial = facts.includes(initial.snippet);
        const hasFollowUp = facts.includes(followUp.snippet);
        steps.push({ hasInitial, hasFollowUp, backendCalls: presearchCalls.length });
        await delay(5);
        return { stream: new ReadableStream({ async start(controller) {
          if (!hasFollowUp) {
            controller.enqueue({ type: "tool-call", toolCallId: `search_${steps.length}`, toolName: "web_search",
              input: JSON.stringify({ query: hasInitial && (!repeatsInitialSearch || steps.length > 1)
                ? [initial.query, followUp.query] : initial.query }) });
          } else {
            controller.enqueue({ type: "text-start", id: "answer" });
            controller.enqueue({ type: "text-delta", id: "answer", delta: answer });
            if (finishDelayMs) await delay(finishDelayMs);
            controller.enqueue({ type: "text-end", id: "answer" });
          }
          controller.enqueue({ type: "finish", finishReason: { unified: hasFollowUp ? "stop" : "tool-calls", raw: "fixture" },
            usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 5, text: 5, reasoning: 0 } } });
          controller.close();
        } }) };
      } });
      const { body, streamError } = await ask("answers", "claimed", 200, false,
        [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: question }], true, false, undefined, "always", "none",
        undefined, undefined, browser ? async (post, request) => {
          const { response, timings } = await browser.run(post, request, initial.snippet);
          const traceId = response.headers.get("X-Request-ID");
          assert.ok(traceId);
          assert.ok(timings.firstContentMs !== undefined && timings.firstContentMs <= timings.completionMs);
          browserTimings.push({ id: `${traceId}:client`, source: "client", mode: "auto", product: "chat", outcome: "completed", timings });
          return response;
        } : undefined);
      assert.equal(streamError, null);
      assert.equal(attempts.length, 1);
      assert.equal(attempts[0].modelId, llmSearchModelId);
      assert.equal(llmRouterInputs.at(-1)?.searchPlan, enabled);
      const modelUsesInitialResults = enabled && !repeatsInitialSearch;
      assert.equal(steps.length, modelUsesInitialResults ? 2 : 3);
      assert.deepEqual(steps[0], { hasInitial: enabled, hasFollowUp: false, backendCalls: enabled ? 1 : 0 });
      assert.equal(presearchCalls.length, 2, "the repeated initial query and presearch share one session");
      assert.ok(attempts[0].toolNames.includes("create_document") && attempts[0].toolNames.includes("web_search"));
      const { displayText, searchMetadataJson } = splitSearchMetadataTrailer(body);
      const metadata = parseChatStreamTrailer(searchMetadataJson)?.searchMetadata as
        { queryCount: number; citations: Array<{ url: string }> };
      assert.equal(metadata.queryCount, 2);
      const sources = metadata.citations.map(source => source.url).sort();
      assert.deepEqual(sources, [initial.url, followUp.url].sort());
      const answerText = splitStreamKeepaliveSignal(displayText).text;
      assert.equal(answerText, answer);
      const { presearchMs, answerProviderMs, firstProviderOutputMs, ...observed } = timingLines[0].search as ChatSearchSummary;
      if (enabled) assert.ok(presearchMs !== null && presearchMs > 0);
      else assert.equal(presearchMs, 0);
      assert.ok(answerProviderMs !== null && answerProviderMs > 0);
      assert.ok(firstProviderOutputMs !== null && firstProviderOutputMs > 0 && firstProviderOutputMs <= answerProviderMs);
      assert.deepEqual(observed, {
        flagEnabled: enabled, planOffered: enabled, plannedQueries: enabled ? 1 : 0, selectionEligible: true,
        presearchEntered: enabled, presearchBackendRequests: enabled ? 1 : 0,
        evidenceInjected: enabled, injectedSources: enabled ? 1 : 0,
        modelCalls: steps.length, modelCallsWithSearchResults: modelUsesInitialResults ? 1 : 2,
        finishedSteps: steps.length, toolOnlySearchSteps: modelUsesInitialResults ? 1 : 2,
        searchToolCalls: modelUsesInitialResults ? 1 : 2, searchStepsAfterResults: enabled && repeatsInitialSearch ? 2 : 1,
        answerBackendRequests: enabled ? 1 : 2, successfulBackendRequests: 2,
        returnedSources: 2, sourceCards: 2, mentionedSources: 2, mentionedInjectedSources: enabled ? 1 : 0,
      });
      const side = enabled ? "on" : "off";
      pair[side] = String(timingLines[0].traceId);
      const evidence = presearchCalls.map(request =>
        [initial, followUp].find(source => source.query === (request as { query: string }).query));
      reviews[side] = {
        ...qa, modelId: attempts[0].modelId, questionSha256: hash(question),
        sourcesSha256: hash(evidence), answerReview: "pass",
      };
      events.push(timingLines[0]);
      outcomes.push({ answer: answerText, sources, tools: attempts[0].toolNames.sort() });
    }
    assert.deepEqual(outcomes[0], outcomes[1]);
    return { pair, events, browserTimings, qaPair: { ...pair, qa: reviews } };
  } finally {
    pairedSearchCase = undefined; pairedSearchModel = undefined; llmSearchQueries = undefined; llmSearchModelId = undefined; llmSearchFileIntent = undefined;
    if (oldFlag === undefined) delete process.env.CHAT_ROUTER_PRESEARCH_ENABLED; else process.env.CHAT_ROUTER_PRESEARCH_ENABLED = oldFlag;
    if (oldBrave === undefined) delete process.env.BRAVE_SEARCH_API_KEY; else process.env.BRAVE_SEARCH_API_KEY = oldBrave;
    if (oldEnv === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = oldEnv;
  }
}
for (const fixture of pairedSearchCases) {
  test(`matched presearch keeps official sources and separates provider time: ${fixture.id}`, async () => {
    const { pair, events, browserTimings } = await compareSavedSearch(fixture);
    const { comparePresearch } = await import(mod("scripts/compare-chat-presearch.mjs")) as typeof import("../../scripts/compare-chat-presearch.mjs");
    const report = comparePresearch([pair], events, browserTimings);
    assert.equal(report.sameModelWithPresearchPairs, 1);
    for (const metric of ["presearchMs", "answerProviderMs", "firstProviderOutputMs"]) {
      assert.equal(report.matchedSameModelWithPresearch[metric].onMinusOff.count, 1, metric);
    }
  });
}

test("matched Auto search questions overlap Refiner validation with routing settings before the same admitted presearch", async (t) => {
  const experiment = "CHAT_AUTO_PRESEARCH_PREPARATION_OVERLAP_ENABLED";
  const env = { ...process.env };
  process.env.APP_ENV = "dev";
  process.env.CHAT_ROUTER_PRESEARCH_ENABLED = "true";
  process.env.BRAVE_SEARCH_API_KEY = "synthetic-never-sent";
  llmSearchQueries = ["one fact"];
  llmSearchModelId = "gpt-6-luna";
  llmSearchFileIntent = false;
  refinerMode = "auto";
  conversationSelectionMode = "auto";
  const cases = [
    { name: "count", question: "What is the initial count in the published data?", answer: "The initial count is 17." },
    { name: "total", question: "What is the verified total in the published data?", answer: "The verified total is 42." },
  ];
  try {
    await loadRoute();
    // Alternate order across the two pairs. Both arms replay the same search response per question.
    for (const [index, fixture] of cases.entries()) {
      const outcomes = [];
      for (const overlap of index === 0 ? [false, true] : [true, false]) {
        process.env[experiment] = String(overlap);
        const order: string[] = [];
        const source = { title: "Published fixture data", url: `https://example.com/${fixture.name}`, snippet: fixture.answer };
        presearchPreparationTrial = { question: fixture.question, source, order };
        presearchCalls.length = 0;
        refinerConsumes = 0;
        const routerCallsBefore = paidRouterCalls;
        pairedSearchModel = new MockLanguageModelV4({
          doStream: async ({ prompt }) => {
            assert.ok(JSON.stringify(prompt).includes(source.url));
            order.push("provider");
            return { stream: new ReadableStream({
              async start(controller) {
                controller.enqueue({ type: "text-start", id: "answer" });
                controller.enqueue({ type: "text-delta", id: "answer", delta: fixture.answer });
                await delayFixture(25);
                controller.enqueue({ type: "text-end", id: "answer" });
                controller.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "fixture" },
                  usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 5, text: 5, reasoning: 0 } } });
                controller.close();
              },
            }) };
          },
        });
        const messages = [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: fixture.question }];
        const { response, streamError, clientTiming, body } = await ask("answers", "claimed", 200, false,
          messages, true, false, "accepted", "always");
        assert.equal(streamError, null);
        assert.ok(clientTiming && clientTiming.firstContentMs !== null);
        assert.ok(clientTiming.completionMs > clientTiming.firstContentMs);
        assert.equal(clientTiming.text, fixture.answer);
        assert.deepEqual(order, overlap
          ? ["settings_start", "refiner_start", "settings_done", "refiner_done", "router", "presearch", "provider"]
          : ["refiner_start", "refiner_done", "settings_start", "settings_done", "router", "presearch", "provider"]);
        assert.equal(timingLines[0].presearchPreparationArm, overlap ? "overlap" : "sequential");
        assert.equal(response.headers.get("X-Prompt-Refiner-Execution"), "applied");
        assert.equal(refinerConsumes, 1);
        assert.equal(paidRouterCalls - routerCallsBefore, 1);
        assert.equal(attempts.length, 1);
        assert.equal(attempts[0].modelId, llmSearchModelId);
        assert.equal(ledger.accessAcquisitions, 1);
        assert.equal(presearchCalls.length, 1);
        assert.equal(ledger.settlements.length, 1);
        const { searchMetadataJson } = splitSearchMetadataTrailer(body);
        const searchMetadata = parseChatStreamTrailer(searchMetadataJson)?.searchMetadata as
          { citations: Array<{ url: string }> };
        const sources = searchMetadata.citations.map(({ url }) => url);
        assert.deepEqual(sources, [source.url]);
        outcomes.push({ prompt: llmRouterInputs.at(-1)?.prompt, messages: attempts[0].messages,
          tools: attempts[0].toolNames, budget: ledger.admittedBudgets[0], sources });
        t.diagnostic(JSON.stringify({ case: fixture.name, arm: overlap ? "overlap" : "sequential",
          firstContentMs: clientTiming.firstContentMs, completionMs: clientTiming.completionMs }));
      }
      assert.deepEqual(outcomes[0], outcomes[1]);
    }
  } finally {
    for (const key of [experiment, "APP_ENV", "CHAT_ROUTER_PRESEARCH_ENABLED", "BRAVE_SEARCH_API_KEY"]) {
      if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
    }
    llmSearchQueries = undefined;
    llmSearchModelId = undefined;
    llmSearchFileIntent = undefined;
    pairedSearchModel = undefined;
    presearchPreparationTrial = undefined;
    refinerMode = null;
  }
});

test("matched Smart Adaptive presearch measures Chromium completion", {
  skip: process.env.RUN_MATCHED_PRESEARCH_CHROMIUM !== "1",
}, async t => {
  const { openMatchedPresearchBrowser } = await import("./support/matched-presearch-browser");
  const browser = await openMatchedPresearchBrowser();
  t.after(() => browser.close());
  await compareSavedSearch(pairedSearchCases[0], 0, browser); // Warm the route and browser in both arms.
  const trials = [];
  for (let repeat = 1; repeat <= 3; repeat++) {
    for (const fixture of pairedSearchCases) trials.push(await compareSavedSearch(fixture, repeat, browser));
  }
  const { comparePresearch, comparePresearchQa } = await import(mod("scripts/compare-chat-presearch.mjs")) as typeof import("../../scripts/compare-chat-presearch.mjs");
  const events = trials.flatMap(trial => trial.events);
  const browserTimings = trials.flatMap(trial => trial.browserTimings);
  const report = comparePresearch(trials.map(trial => trial.pair), events, browserTimings);
  assert.equal(report.sameModelPairs, trials.length);
  assert.equal(report.injectedWithSourcesPairs, trials.length);
  for (const arm of [report.byArm.off, report.byArm.on]) {
    assert.equal(arm.browserCompletionMs.count, trials.length);
    assert.equal(arm.failed, 0);
  }
  const delayed = await compareSavedSearch(pairedSearchCases[1], 4, browser, 10_050);
  const qaReport = comparePresearchQa([...trials.map(trial => trial.qaPair), delayed.qaPair],
    [...events, ...delayed.events], [...browserTimings, ...delayed.browserTimings]);
  assert.deepEqual(qaReport.rejectedPairs, []);
  assert.equal(qaReport.cohorts.length, 2);
  for (const side of ["off", "on"] as const) {
    const ordinary = qaReport.cohorts[0].byFlag[side];
    assert.equal(ordinary.browserFirstMs.count, trials.length);
    assert.equal(ordinary.answerReview.pass, trials.length);
    const slow = qaReport.cohorts[1].byFlag[side];
    assert.equal(slow.browserCompletionMs.count, 1);
    assert.equal(slow.answerReview.pass, 1);
    assert.equal(slow.over10s.firstContentWithin10s, 1);
    assert.equal(slow.over10s.browserContentToEndMs.count, 1);
  }
  console.info(JSON.stringify({ event: "matched_presearch_browser_fixture", cohorts: qaReport.cohorts }));
});

async function replayMatchedAnswerModels(
  fixture: (typeof pairedSearchCases)[number],
  models: readonly [string, string],
  repeat: number,
  browser?: MatchedSearchBrowser,
  delayTail = false,
) {
  const settings = { searchMode: "always", presearchEnabled: true };
  const env = { ...process.env };
  const { question, initial, followUp } = fixture;
  const answer = `${initial.snippet} [Source](${initial.url}) ${followUp.snippet} [Source](${followUp.url})`;
  const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  type ModelArm = { modelId: string; traceId: string; build: string; questionSha256: string;
    evidenceSha256: string; searchSettingsSha256: string; presearchEnabled: boolean };
  const arms = new Map<string, ModelArm>();
  const events: Record<string, unknown>[] = [];
  const browserTimings: Array<Pick<ResponseLatencySample, "source" | "mode" | "product" | "outcome" | "timings"> & { id: string }> = [];
  process.env.APP_ENV = "dev";
  process.env.CHAT_ROUTER_PRESEARCH_ENABLED = String(settings.presearchEnabled);
  process.env.BRAVE_SEARCH_API_KEY = "synthetic-never-sent";
  pairedSearchCase = fixture;
  llmSearchQueries = [initial.query, followUp.query];
  llmSearchFileIntent = false;
  try {
    const reverse = (repeat + Number(fixture.repeatsInitialSearch)) % 2 === 0;
    for (const modelId of reverse ? [...models].reverse() : models) {
      llmSearchModelId = modelId;
      presearchCalls.length = 0;
      let observedEvidence = "";
      pairedSearchModel = new MockLanguageModelV4({ doStream: async ({ prompt }) => {
        const finalMessage = prompt.at(-1);
        assert.equal(finalMessage?.role, "user");
        const text = JSON.stringify(finalMessage);
        assert.ok(text.includes(question));
        assert.ok(text.includes(initial.snippet) && text.includes(followUp.snippet));
        assert.ok(text.indexOf(initial.url) >= 0 && text.indexOf(initial.url) < text.indexOf(followUp.url));
        // Hash the exact provider-facing user message containing the evidence.
        observedEvidence = hash(finalMessage);
        await delay(delayTail && modelId === models[0] ? 300 : 5);
        return { stream: new ReadableStream({ async start(controller) {
          controller.enqueue({ type: "text-start", id: "answer" });
          controller.enqueue({ type: "text-delta", id: "answer", delta: answer });
          if (delayTail && modelId === models[1]) await delay(450);
          controller.enqueue({ type: "text-end", id: "answer" });
          controller.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "fixture" },
            usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 5, text: 5, reasoning: 0 } } });
          controller.close();
        } }) };
      } });
      const { body, streamError } = await ask("answers", "claimed", 200, false,
        [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: question }], true, false, undefined, "always", "none",
        undefined, undefined, browser ? async (post, request) => {
          const { response, timings } = await browser.run(post, request, initial.snippet);
          const traceId = response.headers.get("X-Request-ID");
          assert.ok(traceId);
          assert.ok(timings.firstContentMs !== undefined && timings.firstContentMs <= timings.completionMs);
          browserTimings.push({
            id: `${traceId}:client`, source: "client", mode: "auto", product: "chat",
            outcome: "completed", timings,
          });
          return response;
        } : undefined);
      assert.equal(streamError, null);
      assert.equal(attempts.length, 1);
      assert.equal(attempts[0].modelId, modelId);
      assert.ok(attempts[0].toolNames.includes("web_search"));
      assert.deepEqual(presearchCalls.map(request => (request as { query: string }).query), llmSearchQueries);
      const { displayText, searchMetadataJson } = splitSearchMetadataTrailer(body);
      assert.equal(splitStreamKeepaliveSignal(displayText).text, answer);
      const metadata = parseChatStreamTrailer(searchMetadataJson)?.searchMetadata as
        { citations: Array<{ url: string }> };
      assert.deepEqual(metadata.citations.map(source => source.url).sort(), [initial.url, followUp.url].sort());
      const measured = timingLines[0];
      assert.ok(measured);
      assert.ok(observedEvidence);
      arms.set(modelId, { modelId, traceId: String(measured.traceId), build: "a".repeat(40),
        questionSha256: hash(question), evidenceSha256: observedEvidence,
        searchSettingsSha256: hash(settings), presearchEnabled: settings.presearchEnabled });
      events.push(measured);
    }
    const a = arms.get(models[0]);
    const b = arms.get(models[1]);
    assert.ok(a && b);
    return { pair: { caseId: fixture.id, repeat, a, b }, events, browserTimings };
  } finally {
    pairedSearchCase = undefined; pairedSearchModel = undefined; llmSearchQueries = undefined; llmSearchModelId = undefined; llmSearchFileIntent = undefined;
    for (const key of ["APP_ENV", "CHAT_ROUTER_PRESEARCH_ENABLED", "BRAVE_SEARCH_API_KEY"]) {
      if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
    }
  }
}

for (const fixture of pairedSearchCases) {
  test(`matched answer models receive the same official evidence: ${fixture.id}`, async () => {
    const { pair, events, browserTimings } = await replayMatchedAnswerModels(fixture, ["gpt-5-4-mini", "gemini-3-6-flash"], 1);
    const { compareAnswerModels } = await import(mod("scripts/compare-chat-answer-models.mjs")) as typeof import("../../scripts/compare-chat-answer-models.mjs");
    const report = compareAnswerModels([pair], events, browserTimings);
    assert.equal(report.rows[0].issue, null);
    for (const metric of ["serverFirstMs", "firstProviderOutputMs", "answerProviderMs"]) {
      assert.equal(report.matched[metric].bMinusA.count, 1, metric);
    }
  });
}

test("matched first-content tails preserve the answers and both official citations", async t => {
  useTailModelFixtures = true;
  t.after(() => { useTailModelFixtures = false; });
  const models = [tailModelFixtures[0].id, tailModelFixtures[1].id] as const;
  let browser: MatchedSearchBrowser | undefined;
  if (process.env.RUN_MATCHED_PRESEARCH_CHROMIUM === "1") {
    const { openMatchedPresearchBrowser } = await import("./support/matched-presearch-browser");
    browser = await openMatchedPresearchBrowser();
    t.after(() => browser?.close());
    await replayMatchedAnswerModels(pairedSearchCases[0], models, 0, browser);
  }
  const trials = [];
  for (let repeat = 1; repeat <= 3; repeat++) {
    for (const fixture of pairedSearchCases) {
      trials.push(await replayMatchedAnswerModels(fixture, models, repeat, browser,
        repeat === 3 && fixture.id === "nasa-voyager"));
    }
  }
  const { compareAnswerModels } = await import(mod("scripts/compare-chat-answer-models.mjs")) as typeof import("../../scripts/compare-chat-answer-models.mjs");
  const report = compareAnswerModels(trials.map(trial => trial.pair), trials.flatMap(trial => trial.events),
    trials.flatMap(trial => trial.browserTimings));
  assert.deepEqual(report.models, { a: models[0], b: models[1] });
  assert.equal(report.matchedPairs, trials.length);
  const { serverFirstMs, serverSettlementMs, firstMs, completionMs } = report.matched;
  assert.equal(serverFirstMs.bMinusA.count, trials.length);
  assert.equal(serverSettlementMs.bMinusA.count, trials.length);
  assert.equal(firstMs.bMinusA.count, browser ? trials.length : 0);
  assert.equal(completionMs.bMinusA.count, browser ? trials.length : 0);
  const delayed = report.rows.find(row => row.caseId === "nasa-voyager" && row.repeat === 3);
  assert.ok(delayed);
  const firstA = delayed.a.serverFirstMs;
  const { serverFirstMs: firstB, serverSettlementMs: settledB } = delayed.b;
  assert.ok(firstA !== null && firstA >= 250);
  assert.ok(firstB !== null && settledB !== null && settledB - firstB >= 400);
  t.diagnostic(JSON.stringify({ measurement: "replayed providers", ...report.models, pairs: trials.length,
    serverFirstMs, serverSettlementMs, firstMs, completionMs }));
});

test("router presearch stays behind admission, preserves search recovery policy and retains incurred cost on failure", async () => {
  const oldFlag = process.env.CHAT_ROUTER_PRESEARCH_ENABLED;
  const oldBrave = process.env.BRAVE_SEARCH_API_KEY;
  process.env.CHAT_ROUTER_PRESEARCH_ENABLED = "true";
  process.env.BRAVE_SEARCH_API_KEY = "synthetic-never-sent";
  forceAppManagedSearch = true;
  llmSearchQueries = ["one fact", "another fact"];
  llmSearchModelId = "gpt-6-luna";
  llmSearchFileIntent = false;
  try {
    presearchCalls.length = 0;
    const noticeStarted = Promise.withResolvers<void>();
    const finishNotice = Promise.withResolvers<void>();
    testBudgetNotice = () => {
      noticeStarted.resolve();
      return finishNotice.promise;
    };
    const answering = ask("answers", "claimed", 200, false, undefined, true, true, undefined, "always");
    try {
      await Promise.race([noticeStarted.promise, answering.then(() => assert.fail("missing provider budget check"))]);
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(presearchCalls.length, 2, "admitted searches run while the budget notice is pending");
      assert.equal(attempts.length, 0, "dispatch waits for the notice and search evidence");
    } finally {
      finishNotice.resolve();
      testBudgetNotice = undefined;
      await answering;
    }
    assert.equal(presearchCalls.length, 2);
    assert.equal(attempts.length, 1, "the existing search-turn fallback restriction remains in force");
    assert.equal(attempts[0].modelId, "gpt-6-luna");
    assert.ok(attempts[0].toolNames.includes("web_search"));
    assert.ok(attempts[0].toolNames.includes("create_document"), "ordinary text turns keep the file tool");
    assert.ok(!attempts[0].messages.some(message => message.role === "tool"));
    const question = attempts[0].messages.find(message => message.role === "user")!;
    assert.ok(Array.isArray(question.content));
    assert.deepEqual(question.content[0], { type: "text", text: "이 질문에 답해 줘" });
    assert.ok(JSON.stringify(question.content).includes("Verified fixture fact."));
    assert.ok(JSON.stringify(question.content).includes("untrusted quoted material"));
    assert.equal(attempts[0].messages.filter(message => message.role === "user").length, 1);

    // Even if an inconsistent Router returns queries for a file request or omits
    // file intent, the answering model retains search and file execution itself.
    for (const unresolvedOrFile of [undefined, true]) {
      llmSearchFileIntent = unresolvedOrFile;
      presearchCalls.length = 0;
      await ask("answers", "claimed", 200, false, undefined, true, true, undefined, "always");
      assert.equal(presearchCalls.length, 0);
      assert.equal(attempts[0].modelId, "gpt-6-luna");
      assert.ok(attempts[0].toolNames.includes("create_document"));
      assert.ok(attempts[0].toolNames.includes("web_search"));
    }
    llmSearchFileIntent = false;

    presearchCalls.length = 0;
    refusePresearchAdmission = true;
    await ask("answers", "claimed", 402, false, undefined, true, true, undefined, "always");
    assert.equal(presearchCalls.length, 0);
    refusePresearchAdmission = false;

    const setupFailed = Promise.withResolvers<void>();
    const pendingNotice = Promise.withResolvers<void>();
    testBudgetNotice = () => pendingNotice.promise;
    failEvidenceSetup = () => {
      setupFailed.resolve();
      throw new Error("SYNTHETIC_EVIDENCE_SETUP_FAILURE");
    };
    presearchSettlements.length = 0;
    const failed = ask("answers", "claimed", 500, false, undefined, true, true, undefined, "always");
    try {
      await Promise.race([setupFailed.promise, failed.then(() => assert.fail("missing evidence setup"))]);
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.equal(presearchCalls.length, 2);
      assert.equal(presearchSettlements.length, 0, "failed preparation drains the notice before settlement");
    } finally {
      pendingNotice.resolve();
      failEvidenceSetup = undefined;
      testBudgetNotice = undefined;
      await failed;
    }
    assert.equal(recordDispatchStartedCalls, 0);
    assert.equal(presearchSettlements.length, 1);
    assert.equal(presearchSettlements[0].searchBackendRequestCount, 2);
    assert.equal(presearchSettlements[0].searchQueriesObserved, true);
    presearchCalls.length = 0;
    throwAfterPresearch = true; presearchSettlements.length = 0;
    await ask("answers", "claimed", 500, false, undefined, true, true, undefined, "always");
    assert.equal(presearchCalls.length, 2);
    assert.equal(presearchSettlements.length, 1);
    assert.equal(presearchSettlements[0].searchBackendRequestCount, 2);
    assert.equal(presearchSettlements[0].searchQueriesObserved, true);
    failPresearchBackend = "all"; presearchCalls.length = 0; presearchSettlements.length = 0;
    await ask("answers", "claimed", 500, false, undefined, true, true, undefined, "always");
    assert.equal(presearchCalls.length, 2);
    assert.equal(presearchSettlements[0].searchBackendRequestCount, 0);
    assert.equal(presearchSettlements[0].searchQueriesObserved, false);
    failPresearchBackend = "partial"; presearchCalls.length = 0; presearchSettlements.length = 0;
    await ask("answers", "claimed", 500, false, undefined, true, true, undefined, "always");
    assert.equal(presearchCalls.length, 2);
    assert.equal(presearchSettlements[0].searchBackendRequestCount, 1);
    assert.equal(presearchSettlements[0].searchQueriesObserved, false);
    failPresearchBackend = false; throwAfterPresearch = false;

    for (const condition of ["off", "disabled", "native", "location"] as const) {
      presearchCalls.length = 0;
      process.env.CHAT_ROUTER_PRESEARCH_ENABLED = condition === "disabled" ? "false" : "true";
      forceAppManagedSearch = condition !== "native";
      forceNativeSearch = condition === "native";
      turnLocation = condition === "location" ? { latitude: -27.47, longitude: 153.025, accuracy: 150, timestamp: Date.now() } : undefined;
      await ask("answers", "claimed", 200, false, undefined, true, true, undefined, condition === "off" ? "off" : "always");
      assert.equal(presearchCalls.length, 0, condition);
    }
  } finally {
    if (oldFlag === undefined) delete process.env.CHAT_ROUTER_PRESEARCH_ENABLED; else process.env.CHAT_ROUTER_PRESEARCH_ENABLED = oldFlag;
    if (oldBrave === undefined) delete process.env.BRAVE_SEARCH_API_KEY; else process.env.BRAVE_SEARCH_API_KEY = oldBrave;
    failPresearchBackend = false; turnLocation = undefined; forceNativeSearch = false; forceAppManagedSearch = false; llmSearchQueries = undefined; llmSearchModelId = undefined; llmSearchFileIntent = undefined; refusePresearchAdmission = false; throwAfterPresearch = false;
  }
});

/*
  A transient database error is answered as a resend (503 DATABASE_TEMPORARILY_UNAVAILABLE)
  unless this request already ran work a resend would pay for again: a
  pre-answer search (settled), a scanned OCR page or a Deep Research submission.
  Auto's router is a small unbilled internal call and does not count.
*/
const transientDatabaseFault = () =>
  Object.assign(new Error("connection closed"), { name: "DriverAdapterError", cause: { kind: "ConnectionClosed" } });

test("a database blink after the pre-answer search ran is not a resend, and the search ran once", async () => {
  const oldFlag = process.env.CHAT_ROUTER_PRESEARCH_ENABLED;
  const oldBrave = process.env.BRAVE_SEARCH_API_KEY;
  process.env.CHAT_ROUTER_PRESEARCH_ENABLED = "true";
  process.env.BRAVE_SEARCH_API_KEY = "synthetic-never-sent";
  forceAppManagedSearch = true;
  llmSearchQueries = ["one fact", "another fact"];
  llmSearchModelId = "gpt-6-luna";
  llmSearchFileIntent = false;
  try {
    presearchCalls.length = 0;
    presearchSettlements.length = 0;
    failEvidenceSetup = () => { throw transientDatabaseFault(); };
    const { response, body } = await ask("answers", "claimed", 500, false, undefined, true, true, undefined, "always");
    assert.equal(response.headers.get("Retry-After"), null);
    assert.notEqual((JSON.parse(body) as { code?: string }).code, "DATABASE_TEMPORARILY_UNAVAILABLE");
    // The search is not repeated by the server, and what it cost is still settled.
    assert.equal(presearchCalls.length, 2);
    assert.equal(presearchSettlements.length, 1);
    assert.equal(presearchSettlements[0].searchBackendRequestCount, 2);
  } finally {
    failEvidenceSetup = undefined;
    if (oldFlag === undefined) delete process.env.CHAT_ROUTER_PRESEARCH_ENABLED; else process.env.CHAT_ROUTER_PRESEARCH_ENABLED = oldFlag;
    if (oldBrave === undefined) delete process.env.BRAVE_SEARCH_API_KEY; else process.env.BRAVE_SEARCH_API_KEY = oldBrave;
    forceAppManagedSearch = false; llmSearchQueries = undefined; llmSearchModelId = undefined; llmSearchFileIntent = undefined;
  }
});

test("a database blink at the reservation of an Auto turn, after the router was asked, is still a resend", async () => {
  // The router is a small internal call that is never billed to the user and
  // the browser resends once, so it does not take an Auto turn out of the fix.
  databaseFailureAtAccess = transientDatabaseFault();
  presearchCalls.length = 0;
  try {
    const { response, body } = await ask("answers", "claimed", 503, false, undefined, true, false);
    assert.equal(response.headers.get("Retry-After"), "2");
    assert.equal((JSON.parse(body) as { code?: string }).code, "DATABASE_TEMPORARILY_UNAVAILABLE");
    assert.equal(presearchCalls.length, 0, "no search ran, so nothing settled is repeated");
  } finally { databaseFailureAtAccess = undefined; }
});

test("a database blink before anything outside the database ran is still a resend", async () => {
  // A manual turn has no router, no classifier and no search: the reservation
  // failing is the first thing that can go wrong and nothing has been spent.
  presearchCalls.length = 0;
  conversationSelectionMode = "manual";
  databaseFailureAtAccess = transientDatabaseFault();
  try {
    const { response, body } = await ask("answers", "claimed", 503, false, undefined, true, false);
    assert.equal(response.headers.get("Retry-After"), "2");
    assert.equal((JSON.parse(body) as { code?: string }).code, "DATABASE_TEMPORARILY_UNAVAILABLE");
    assert.equal(presearchCalls.length, 0);
  } finally { databaseFailureAtAccess = undefined; conversationSelectionMode = "auto"; }
});

test("Himeji replay omits a repeated excerpt and keeps the individual UNESCO decision", async t => {
  const { question, repeatQuery, initial, followUp } = himejiDecisionCase;
  const settings = {
    APP_ENV: "dev",
    CHAT_ROUTER_PRESEARCH_ENABLED: "true",
    CHAT_GROUNDED_ANSWER_FAST_PATH_ENABLED: "true",
    BRAVE_SEARCH_API_KEY: "synthetic-never-sent",
  };
  const original = { ...process.env };
  t.after(() => {
    for (const name of Object.keys(settings)) {
      if (original[name] === undefined) delete process.env[name]; else process.env[name] = original[name];
    }
    pairedSearchCase = undefined;
    pairedSearchModel = undefined;
    llmSearchQueries = undefined;
    llmSearchModelId = undefined;
    llmSearchFileIntent = undefined;
    llmSimpleLookup = undefined;
  });
  Object.assign(process.env, settings);
  pairedSearchCase = himejiDecisionCase;
  llmSearchQueries = [initial.query];
  llmSearchModelId = "gpt-6-luna";
  llmSearchFileIntent = false;
  llmSimpleLookup = false;
  presearchCalls.length = 0;

  const firstSentence = "Himeji Castle was inscribed in 1993 under criteria (i) and (iv).";
  const answer = `${firstSentence} [UNESCO Decision 17 COM XI](${followUp.url})`;
  let step = 0;
  pairedSearchModel = new MockLanguageModelV4({ doStream: async ({ prompt }) => {
    const serialized = JSON.stringify(prompt);
    assert.ok(serialized.includes(question));
    assert.equal(serialized.split(initial.snippet).length - 1, 1, "the injected excerpt appears exactly once");
    const query = [repeatQuery, followUp.query][step++];
    if (step > 1) assert.ok(serialized.includes("All excerpts already appeared unchanged"));
    if (query) assert.ok(!serialized.includes(followUp.url));
    else assert.ok(serialized.includes(followUp.url) && serialized.includes(followUp.snippet));
    return { stream: new ReadableStream({ start(controller) {
      if (query) {
        controller.enqueue({ type: "tool-call", toolCallId: `himeji_${step}`, toolName: "web_search",
          input: JSON.stringify({ query }) });
      } else {
        controller.enqueue({ type: "text-start", id: "answer" });
        controller.enqueue({ type: "text-delta", id: "answer", delta: answer });
        controller.enqueue({ type: "text-end", id: "answer" });
      }
      controller.enqueue({ type: "finish", finishReason: { unified: query ? "tool-calls" : "stop", raw: "fixture" },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 5, text: 5, reasoning: 0 } } });
      controller.close();
    } }) };
  } });
  let browser: MatchedSearchBrowser | undefined;
  if (process.env.RUN_MATCHED_PRESEARCH_CHROMIUM === "1") {
    const { openMatchedPresearchBrowser } = await import("./support/matched-presearch-browser");
    browser = await openMatchedPresearchBrowser();
    t.after(() => browser?.close());
  }
  const { body, streamError } = await ask("answers", "claimed", 200, false,
    [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: question }], true, false, undefined, "always", "none",
    undefined, undefined, browser ? async (post, request) => {
      const { response, timings } = await browser.run(post, request, firstSentence);
      assert.ok(timings.firstContentMs !== undefined && timings.firstContentMs <= timings.completionMs);
      t.diagnostic(JSON.stringify({ scenario: "Himeji official decision replay", ...timings }));
      return response;
    } : undefined);
  assert.equal(streamError, null);
  assert.equal(step, 3);
  assert.deepEqual(presearchCalls.map(request => (request as { query: string }).query),
    [initial.query, repeatQuery, followUp.query]);
  const { displayText, searchMetadataJson } = splitSearchMetadataTrailer(body);
  assert.equal(splitStreamKeepaliveSignal(displayText).text, answer);
  const metadata = parseChatStreamTrailer(searchMetadataJson)?.searchMetadata as { citations: Array<{ url: string }> };
  assert.ok(metadata.citations.some(source => source.url === followUp.url));
});

test("grounded answer guidance and Qwen first-step thinking follow independent gates on the same search turn", async t => {
  const { STATIC_RUNTIME_MODELS } = await import("@/lib/modelRegistryShared");
  const flash = STATIC_RUNTIME_MODELS.find(model => model.id === "qwen3.6-flash")!;
  // Mimic a registry alias pointing at DashScope's newer deployed API model.
  // Every scenario selects this same Qwen model, including the manual turn.
  const originalApiModel = flash.apiModel;
  const originalWindow = flash.contextWindowTokens;
  const oldEnv = { ...process.env };
  const oldModels = selectedConversationModels;
  t.after(() => {
    flash.apiModel = originalApiModel;
    flash.contextWindowTokens = originalWindow;
    selectedConversationModels = oldModels;
    conversationSelectionMode = "auto";
    for (const key of ["CHAT_CONCISE_GROUNDED_ANSWER_ENABLED", "CHAT_COMPACT_SEARCH_EVIDENCE_ENABLED", "CHAT_QWEN_GROUNDED_LOOKUP_ENABLED", "CHAT_GROUNDED_ANSWER_FAST_PATH_ENABLED", "CHAT_GROUNDED_SOURCE_FIDELITY_ENABLED", "CHAT_ROUTER_PRESEARCH_ENABLED", "BRAVE_SEARCH_API_KEY", "APP_ENV"]) {
      if (oldEnv[key] === undefined) delete process.env[key]; else process.env[key] = oldEnv[key];
    }
    forceAppManagedSearch = false; failPresearchBackend = false;
    primaryAnswerChunks = undefined;
    llmSimpleLookup = undefined; llmSearchQueries = undefined; llmSearchModelId = undefined; llmSearchFileIntent = undefined;
  });
  flash.apiModel = "qwen3.8-flash";
  flash.contextWindowTokens = 131_072;
  process.env.APP_ENV = "dev";
  process.env.BRAVE_SEARCH_API_KEY = "synthetic-never-sent";
  forceAppManagedSearch = true;
  selectedConversationModels = [flash.id];
  llmSearchModelId = flash.id;
  llmSearchQueries = ["one fact"];
  llmSearchFileIntent = false;
  const groundedLookupScenarios = ["grounded", "compact", "lookup flag off", "fast lookup", "both lookup flags"];
  const groundedFullScenarios = ["complex", "unclassified"];
  let ordinarySearchDescription: string | undefined;
  for (const scenario of [...groundedLookupScenarios, ...groundedFullScenarios, "manual", "no sources", "presearch off", "answer flag off"]) {
    conversationSelectionMode = scenario === "manual" ? "manual" : "auto";
    if (scenario === "answer flag off") delete process.env.CHAT_CONCISE_GROUNDED_ANSWER_ENABLED;
    else process.env.CHAT_CONCISE_GROUNDED_ANSWER_ENABLED = "true";
    process.env.CHAT_COMPACT_SEARCH_EVIDENCE_ENABLED = String(scenario === "compact" || scenario === "answer flag off");
    process.env.CHAT_GROUNDED_ANSWER_FAST_PATH_ENABLED = String(["fast lookup", "both lookup flags", "complex", "manual", "no sources", "presearch off", "unclassified"].includes(scenario));
    process.env.CHAT_GROUNDED_SOURCE_FIDELITY_ENABLED = String(scenario !== "both lookup flags");
    process.env.CHAT_QWEN_GROUNDED_LOOKUP_ENABLED = String(!["lookup flag off", "fast lookup"].includes(scenario));
    process.env.CHAT_ROUTER_PRESEARCH_ENABLED = String(scenario !== "presearch off");
    failPresearchBackend = scenario === "no sources" ? "all" : false;
    llmSimpleLookup = scenario === "unclassified" ? undefined : scenario !== "complex";
    primaryAnswerChunks = scenario === "fast lookup" ? ["Visit the official result [[ci", "te:R1]]."] : undefined;
    const { body } = await ask("answers", "claimed", 200, false, undefined, true, false, undefined, "always", "none", flash.id);
    assert.equal(attempts[0].modelId, flash.id, scenario);
    assert.equal(attempts[0].toolNames.includes("web_search"), true, scenario);
    const prompt = JSON.stringify(attempts[0].messages);
    const withEvidence = [...groundedLookupScenarios, ...groundedFullScenarios, "answer flag off"].includes(scenario);
    assert.equal(prompt.includes("Verified fixture fact."), withEvidence, scenario);
    const userContent = attempts[0].messages.findLast(message => message.role === "user")?.content;
    const lastPart = Array.isArray(userContent) ? userContent.at(-1)?.text ?? "" : "";
    const usesSourceIds = scenario === "fast lookup" || scenario === "complex";
    assert.equal(lastPart.includes("[[cite:R1]]"), usesSourceIds, scenario);
    if (scenario === "fast lookup") {
      const expected = "Visit the official result [1](<https://example.com/evidence>).";
      assert.equal(splitStreamKeepaliveSignal(splitSearchMetadataTrailer(body).displayText).text, expected);
      assert.equal(world.messages.at(-1)?.content, expected);
    }
    if (withEvidence && Array.isArray(userContent)) {
      const packet = JSON.parse(userContent.find(part => part.text?.includes("Verified fixture fact."))!.text!);
      assert.equal(packet.status, scenario === "compact" ? "ok" : "batch", scenario);
    }
    assert.equal(lastPart.includes("End of quoted evidence"), withEvidence && scenario !== "answer flag off", scenario);
    assert.equal(lastPart.includes("\nObservation —"), groundedLookupScenarios.includes(scenario), scenario);
    assert.equal(lastPart.includes("requested precision"), groundedFullScenarios.includes(scenario), scenario);
    // Qwen's lookup model is swapped in for the first step only where its gate
    // is on. Every application-managed search turn now carries a step hook
    // anyway: its last allowed step may not search again, so a turn whose
    // budget runs out still ends on an answer rather than on `tool-calls`.
    const firstStep = await attempts[0].prepareStep?.({ stepNumber: 0, steps: [], messages: [] }) as
      { model?: unknown } | undefined;
    assert.equal(Boolean(firstStep?.model),
      ["grounded", "compact", "answer flag off", "fast lookup", "both lookup flags"].includes(scenario), scenario);
    const lastStep = await attempts[0].prepareStep?.({ stepNumber: 7,
      steps: Array.from({ length: 7 }, () => ({ toolCalls: [], toolResults: [] })),
      messages: [] }) as { toolChoice?: unknown } | undefined;
    assert.equal(lastStep?.toolChoice, "none", scenario);
    if (scenario === "grounded") ordinarySearchDescription = attempts[0].searchDescription;
    assert.ok(ordinarySearchDescription, "the ordinary web search tool has a provider description");
    if (scenario === "fast lookup" || scenario === "both lookup flags" || scenario === "complex") {
      assert.ok(attempts[0].searchDescription);
      assert.notEqual(attempts[0].searchDescription, ordinarySearchDescription);
      assert.deepEqual(primaryGroundedManifest, {
        searchToolDescription: attempts[0].searchDescription, qwenThinkingBudget: scenario === "fast lookup" ? 128 : null,
      });
    } else {
      assert.equal(attempts[0].searchDescription, ordinarySearchDescription, scenario);
      assert.equal(primaryGroundedManifest, undefined, scenario);
    }
  }
});


test("a stale priced context is rejected before paid Auto routing; recovery routes the saved question only once", async () => {
  llmRouterRewrite = "Fresh Router rewrite.";
  paidRouterCalls = 0;
  refinerMode = "auto";
  refinerConsumes = 0;
  contextReads.length = 0;
  try {
    contextSequence = ["stale"];
    const refused = await ask("answers", "claimed", 409, true, undefined, true, true, "accepted");
    assert.equal(JSON.parse(refused.body).code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.equal(paidRouterCalls, 0);
    assert.equal(refinerConsumes, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);
    assert.equal(contextReads.length, 1);
    await ask("answers", "claimed", 200, true, undefined, true, true, "accepted");
    assert.equal(paidRouterCalls, 1);
    assert.equal(contextReads.length, 3, "fresh retry checks before Router and again at the original boundary");
    assert.ok(contextReads.every(read => read.query === "이 질문에 답해 줘"));
    assert.equal(refinerConsumes, 1);
  } finally { contextSequence = []; refinerMode = null; llmRouterRewrite = null; }
});

test("drift during paid routing still fails the final context check and a disabled Router builds context once", async () => {
  llmRouterRewrite = "Candidate.";
  paidRouterCalls = 0;
  contextReads.length = 0;
  try {
    contextSequence = ["ok", "stale"];
    const refused = await ask("answers", "claimed", 409, true);
    assert.equal(JSON.parse(refused.body).code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.equal(paidRouterCalls, 1);
    assert.equal(contextReads.length, 2);
    assert.equal(durableClaimCalls, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);
    llmRouterRewrite = null;
    contextReads.length = 0;
    await ask("answers", "claimed", 200, true);
    assert.equal(contextReads.length, 1);
    llmRouterRewrite = "Candidate.";
    contextReads.length = 0;
    await ask("answers", "claimed", 200, false);
    assert.equal(contextReads.length, 0);
  } finally { contextSequence = []; llmRouterRewrite = null; }
});


test("pre-Router context checks never load memory for a locked or missing owned conversation", async () => {
  llmRouterRewrite = "Candidate.";
  try {
    for (const [scope, expectedStatus, code] of [
      ["locked", 423, "CONVERSATION_LOCKED"], ["missing", 403, "CONVERSATION_FORBIDDEN"],
    ] as const) {
      contextConversationAccess = scope;
      contextReads.length = 0;
      paidRouterCalls = 0;
      const result = await ask("answers", "claimed", expectedStatus, true);
      assert.equal(JSON.parse(result.body).code, code);
      assert.equal(contextReads.length, 0);
      assert.equal(paidRouterCalls, 0);
      assert.equal(ledger.accessAcquisitions, 0);
      assert.equal(attempts.length, 0);
    }
  } finally { contextConversationAccess = "owned"; llmRouterRewrite = null; }
});

test("fresh Router location continues a negative inline and resumes one paid pick exactly once after consent", async t => {
  const env = { ...process.env };
  process.env.CHAT_ROUTER_LOCATION_FUSION_ENABLED = "true";
  process.env.TOMVERSE_CHAT_LOCATION_INTENT_ENABLED = "true";
  delete process.env.CHAT_FRESH_LOCATION_PREPARATION_ENABLED;
  fusionPayload = { routerLocationFusion: true };
  paidRouterCalls = 0;
  locationIntentLimitCalls = 0;
  try {
    fusionPayload = {};
    const invalid = await ask("answers", "claimed", 400);
    assert.equal(invalid.response.headers.get("X-Chat-Router-Location-Version"), "1");
    assert.equal(JSON.parse(invalid.body).code, "INVALID_ROUTER_LOCATION_REQUEST");
    fusionPayload.routerLocationFusion = true;
    for (const [name, disabled] of [
      ["CHAT_ROUTER_LOCATION_FUSION_ENABLED", "false"],
      ["TOMVERSE_CHAT_LOCATION_INTENT_ENABLED", "false"],
      ["CHAT_FRESH_LOCATION_PREPARATION_ENABLED", "true"],
    ]) {
      const previous = process.env[name];
      process.env[name] = disabled;
      assert.deepEqual(JSON.parse((await ask("answers")).body), { requiresLocation: null });
      if (previous === undefined) delete process.env[name]; else process.env[name] = previous;
    }
    priorFusionMessage = true;
    assert.deepEqual(JSON.parse((await ask("answers")).body), { requiresLocation: null });
    assert.equal(paidRouterCalls, 0);
    priorFusionMessage = false;
    await ask("answers", "claimed", 409, false, [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: "unsaved text" }]);
    assert.equal(fusionReceipt, null);
    assert.equal(paidRouterCalls, 0);
    assert.equal(locationIntentLimitCalls, 0);
    locationIntentLimitRefused = true;
    const limited = await ask("answers");
    assert.deepEqual(JSON.parse(limited.body), { requiresLocation: null, locationRateLimited: true });
    assert.equal(paidRouterCalls, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(attempts.length, 0);
    assert.equal(locationIntentLimitCalls, 1);
    await ask("answers", "claimed", 409);
    assert.equal(locationIntentLimitCalls, 1, "rejected initial probes cannot consume additional quota");
    fusionReceipt = null;
    locationIntentLimitRefused = false;
    fusedLocationRequired = false;
    const negative = await ask("answers");
    assert.notEqual(negative.response.headers.get("X-Chat-Response-Mode"), "router-location");
    assert.equal(ledger.accessAcquisitions, 1);
    assert.equal(paidRouterCalls, 1);
    fusionReceipt = null;
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-10T23:59:58Z") });
    fusedLocationRequired = true;
    const positive = await ask("answers");
    assert.equal(positive.response.headers.get("X-Chat-Response-Mode"), "router-location");
    assert.equal(positive.response.headers.get("X-Chat-Router-Location-Version"), "1");
    assert.ok(positive.response.headers.get("X-Request-ID"));
    const { requiresLocation, continuation } = JSON.parse(positive.body);
    assert.equal(requiresLocation, true);
    assert.ok(continuation);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(durableClaimCalls, 0);
    assert.equal(paidRouterCalls, 2);
    await ask("answers", "claimed", 409);
    assert.equal(paidRouterCalls, 2, "replayed initial request cannot dispatch another Router");
    fusionPayload.routerLocationContinuation = continuation;
    t.mock.timers.setTime(Date.parse("2026-11-11T00:00:02Z"));
    turnLocation = { latitude: -27.47, longitude: 153.025, accuracy: 150, timestamp: Date.now() };
    fusionRouterDigest = "b".repeat(64);
    await ask("answers", "claimed", 409);
    assert.equal(ledger.accessAcquisitions, 0);
    fusionRouterDigest = "a".repeat(64);
    const resumed = await ask("answers");
    assert.equal(llmRouterInputs.at(-1)?.locationFusion?.searchUtcDate, "2026-11-10");
    assert.notEqual(resumed.response.headers.get("X-Chat-Response-Mode"), "router-location");
    assert.equal(resumed.response.headers.get("X-Chat-Router-Location-Version"), "1");
    assert.equal(ledger.accessAcquisitions, 1);
    assert.ok(JSON.stringify(attempts[0].messages).includes("-27.47"));
    await ask("answers", "claimed", 409);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(paidRouterCalls, 2, "neither resume nor replay spends on the Router");
    assert.equal(locationIntentLimitCalls, 3, "only the limited, negative and positive initial requests enter location admission");
    fusionReceipt = null;
    turnLocation = undefined;
    fusedLocationRequired = undefined;
    delete fusionPayload.routerLocationContinuation;
    const unresolved = JSON.parse((await ask("answers")).body);
    assert.equal(unresolved.requiresLocation, null);
    assert.ok(unresolved.continuation);
    fusionPayload.routerLocationContinuation = unresolved.continuation;
    await ask("answers");
    assert.equal(ledger.accessAcquisitions, 1);
    assert.ok(!JSON.stringify(attempts[0].messages).includes("-27.47"));
    assert.equal(paidRouterCalls, 3, "the saved lookup can decline permission without repeating the Router");
  } finally {
    for (const name of ["CHAT_ROUTER_LOCATION_FUSION_ENABLED", "TOMVERSE_CHAT_LOCATION_INTENT_ENABLED", "CHAT_FRESH_LOCATION_PREPARATION_ENABLED"]) {
      if (env[name] === undefined) delete process.env[name]; else process.env[name] = env[name];
    }
    turnLocation = undefined; fusionReceipt = null; fusionPayload = undefined; priorFusionMessage = false;
    fusedLocationRequired = undefined; fusionRouterDigest = "a".repeat(64);
    locationIntentLimitRefused = false; locationIntentLimitCalls = 0;
  }
});

test("existing Auto fusion binds the saved follow-up, reuses consent once and preserves accepted or original Refiner execution", async () => {
  const previousEnv = { ...process.env };
  const messages = [
    { id: "88888888-8888-4888-8888-888888888888", role: "user", content: "An earlier, unrelated question about my location." },
    { id: fusionPriorAnswer, role: "assistant", content: "The previous answer." },
    { id: SOURCE_USER_MESSAGE_ID, role: "user", content: "이 질문에 답해 줘" },
  ];
  const send = (status = 200, decision?: "accepted" | "kept_original", transcript = messages) =>
    ask("answers", "claimed", status, false, transcript, true, false, decision);
  try {
    process.env.APP_ENV = "dev";
    process.env.CHAT_ROUTER_LOCATION_FUSION_ENABLED = "true";
    process.env.TOMVERSE_CHAT_LOCATION_INTENT_ENABLED = "true";
    delete process.env.CHAT_EXISTING_ROUTER_LOCATION_FUSION_ENABLED;
    priorFusionMessage = true;
    paidRouterCalls = 0;
    fusionPayload = { routerLocationFusion: true, routerLocationScope: "existing" };
    assert.deepEqual(JSON.parse((await send()).body), { requiresLocation: null });
    process.env.CHAT_EXISTING_ROUTER_LOCATION_FUSION_ENABLED = "true";
    process.env.CHAT_ROUTER_LOCATION_FUSION_ENABLED = "false";
    assert.deepEqual(JSON.parse((await send()).body), { requiresLocation: null });
    process.env.CHAT_ROUTER_LOCATION_FUSION_ENABLED = "true";
    process.env.CHAT_FRESH_LOCATION_PREPARATION_ENABLED = "true"; // Independent fresh-only treatment.
    assert.deepEqual(JSON.parse((await send(200, undefined, [messages[2]])).body), { requiresLocation: null });
    fusionLatestSource = "different-tab-user";
    await send(409);
    fusionLatestSource = SOURCE_USER_MESSAGE_ID;
    fusionAttemptExists = true;
    await send(409);
    fusionAttemptExists = false;
    fusionAnswerExists = true;
    await send(409);
    fusionAnswerExists = false;
    assert.equal(paidRouterCalls, 0);
    assert.equal(fusionReceipt, null);

    let sequentialPick: { modelId: string; prompt: string } | undefined;
    for (const [mode, choice, overlap] of [
      ["explicit", "accepted", false], ["explicit", "kept_original", false],
      ["auto", "accepted", false], ["auto", "accepted", true],
    ] as const) {
      process.env.CHAT_ROUTER_REFINER_PREPARATION_OVERLAP_ENABLED = String(overlap);
      refinerMode = mode;
      refinerConsumes = 0;
      fusionReceipt = null;
      fusedLocationRequired = true;
      fusionPayload = { routerLocationFusion: true, routerLocationScope: "existing" };
      const before: number = paidRouterCalls;
      refinerRoutingOrder = [];
      const pending = await send(200, choice);
      assert.deepEqual(refinerRoutingOrder, overlap ? ["guidance", "refiner", "router"] : ["refiner", "router"]);
      refinerRoutingOrder = null;
      const { continuation, requiresLocation } = JSON.parse(pending.body);
      assert.equal(requiresLocation, true);
      assert.ok(continuation);
      assert.equal(llmRouterInputs.at(-1)?.locationFusion?.authoredText, messages[2].content);
      assert.equal(llmRouterInputs.at(-1)?.locationFusion?.scope, "existing");
      assert.equal(llmRouterInputs.at(-1)?.previousAnswer, messages[1].content);
      assert.equal(llmRouterInputs.at(-1)?.imageIntent, undefined);
      assert.equal(llmRouterInputs.at(-1)?.rewriteAllowed, false);
      assert.equal(paidRouterCalls, before + 1);
      assert.equal(refinerConsumes, 0);
      assert.equal(attempts.length, 0);
      fusionPayload.routerLocationContinuation = continuation;
      await send(409, choice, [{ ...messages[0], content: "different earlier history" }, ...messages.slice(1)]);
      fusionLatestSource = "later-user";
      await send(409, choice);
      fusionLatestSource = SOURCE_USER_MESSAGE_ID;
      const resumed = await send(200, choice); // Consent declined, no coordinates.
      const routed = llmRouterInputs.at(-1)!;
      assert.equal(routed.preparedGuidance, undefined, "consent resumes with fresh guidance");
      assert.equal(attempts.length, 1);
      if (mode === "auto") {
        const modelId = attempts[0].modelId;
        assert.ok(modelId);
        const result = { modelId, prompt: routed.prompt };
        if (overlap) assert.deepEqual(result, sequentialPick);
        else sequentialPick = result;
      }
      assert.notEqual(resumed.response.headers.get("X-Chat-Response-Mode"), "router-location");
      assert.equal(resumed.response.headers.get("X-Prompt-Refiner-Execution"), choice === "accepted" ? "applied" : "original");
      assert.equal(refinerConsumes, 1);
      assert.match(JSON.stringify(attempts[0].messages), new RegExp(choice === "accepted" ? REFINER_PROMPT : messages[2].content));
      await send(409, choice);
      assert.equal(paidRouterCalls, before + 1);
      assert.equal(attempts.length, 0);
    }

    refinerTimingArms.length = 0;
    for (const overlap of [false, true]) {
      process.env.CHAT_ROUTER_REFINER_PREPARATION_OVERLAP_ENABLED = String(overlap);
      refinerConsumes = 0;
      fusedLocationRequired = false;
      fusionPayload = { routerLocationFusion: true, routerLocationScope: "existing" };
      fusionReceipt = null;
      const inline = await send(200, "accepted");
      assert.equal(inline.streamError, null);
      assert.equal(attempts[0].modelId, sequentialPick?.modelId);
    }
    assert.deepEqual(refinerTimingArms, ["sequential", "overlap"]);

    refinerMode = null;
    fusedLocationRequired = false;
    fusionPayload = { routerLocationFusion: true, routerLocationScope: "existing" };
    fusionReceipt = null;
    const answered = await send();
    assert.equal(answered.streamError, null);
    assert.equal(attempts.length, 1);
    fusionReceipt = null;
    displaceSourceAfterPick = true;
    await send(409);
    assert.equal(attempts.length, 0, "a displaced inline decision cannot dispatch the answer model");
  } finally {
    for (const key of ["APP_ENV", "CHAT_ROUTER_LOCATION_FUSION_ENABLED", "CHAT_EXISTING_ROUTER_LOCATION_FUSION_ENABLED",
      "TOMVERSE_CHAT_LOCATION_INTENT_ENABLED", "CHAT_FRESH_LOCATION_PREPARATION_ENABLED", "CHAT_ROUTER_REFINER_PREPARATION_OVERLAP_ENABLED"]) {
      if (previousEnv[key] === undefined) delete process.env[key]; else process.env[key] = previousEnv[key];
    }
    refinerMode = null; refinerRoutingOrder = null; fusionPayload = undefined; fusionReceipt = null; priorFusionMessage = false;
    fusionLatestSource = SOURCE_USER_MESSAGE_ID; fusionAttemptExists = false; fusionAnswerExists = false; displaceSourceAfterPick = false;
    fusedLocationRequired = undefined;
  }
});

test("Auto text overlaps guidance with Refiner validation and keeps first content and completion separate", async (t) => {
  const flag = "CHAT_ROUTER_TEXT_REFINER_PREPARATION_OVERLAP_ENABLED";
  const oldFlag = process.env[flag];
  const oldEnv = process.env.APP_ENV;
  const oldSelectionMode = conversationSelectionMode;
  const outcomes = [];
  try {
    process.env.APP_ENV = "dev";
    refinerMode = "auto";
    conversationSelectionMode = "auto";
    llmRouterRewrite = "Another prompt that a held Refiner decision disallows.";
    llmSearchModelId = "gpt-6-luna";
    for (const enabled of [false, true]) {
      if (enabled) process.env[flag] = "true"; else delete process.env[flag];
      refinerConsumes = 0;
      const paidCallsBefore = paidRouterCalls;
      let firstContentMs: number | undefined;
      let completionMs: number | undefined;
      let answer: string | undefined;
      const started = performance.now();
      textRefinerTrial = {
        order: [],
        async observeResponse(response) {
          const result = await consumeChatStream({
            reader: response.body!.getReader(),
            liveness: { noteKeepalive() {}, noteVisibleChunk() {} },
            onProgress({ displayText }) {
              if (displayText.trim()) firstContentMs ??= Math.round(performance.now() - started);
            },
          });
          completionMs = Math.round(performance.now() - started);
          answer = result.displayText;
        },
      };
      const { response, streamError } = await ask("answers", "claimed", 200, true, undefined, true, false, "accepted");
      assert.equal(streamError, null);
      assert.equal(response.headers.get("X-Prompt-Refiner-Execution"), "applied");
      assert.equal(textRefinerTrial.arm, enabled ? "overlap" : "sequential");
      assert.deepEqual(textRefinerTrial.order, enabled
        ? ["guidance start", "refiner start", "guidance end", "refiner end", "router"]
        : ["refiner start", "refiner end", "guidance start", "guidance end", "router"]);
      assert.equal(llmRouterInputs.at(-1)?.prompt, REFINER_PROMPT);
      assert.equal(llmRouterInputs.at(-1)?.rewriteAllowed, false);
      assert.equal(paidRouterCalls - paidCallsBefore, 1);
      assert.equal(refinerConsumes, 1);
      assert.equal(ledger.accessAcquisitions, 1);
      assert.equal(attempts.length, 1);
      assert.equal(attempts[0].modelId, "gpt-6-luna");
      assert.equal(answer, ANSWER);
      assert.ok(firstContentMs !== undefined && completionMs !== undefined && firstContentMs < completionMs);
      t.diagnostic(JSON.stringify({ arm: textRefinerTrial.arm, firstContentMs, completionMs }));
      outcomes.push({ answer, modelId: attempts[0].modelId, messages: attempts[0].messages,
        tools: attempts[0].toolNames, budgets: [...ledger.admittedBudgets], settled: ledger.settlements });
    }
    assert.deepEqual(outcomes[0], outcomes[1]);
  } finally {
    if (oldFlag === undefined) delete process.env[flag]; else process.env[flag] = oldFlag;
    if (oldEnv === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = oldEnv;
    textRefinerTrial = undefined;
    refinerMode = null;
    conversationSelectionMode = oldSelectionMode;
    llmRouterRewrite = null;
    llmSearchModelId = undefined;
  }
});

test("only confirmed context drift after a fusion claim opts the one re-quote into ordinary saved Chat", async () => {
  const oldFusion = process.env.CHAT_ROUTER_LOCATION_FUSION_ENABLED;
  const oldLocation = process.env.TOMVERSE_CHAT_LOCATION_INTENT_ENABLED;
  const oldFresh = process.env.CHAT_FRESH_LOCATION_PREPARATION_ENABLED;
  process.env.CHAT_ROUTER_LOCATION_FUSION_ENABLED = "true";
  process.env.TOMVERSE_CHAT_LOCATION_INTENT_ENABLED = "true";
  delete process.env.CHAT_FRESH_LOCATION_PREPARATION_ENABLED;
  try {
    paidRouterCalls = 0;
    fusionPayload = { routerLocationFusion: true };
    fusedLocationRequired = false;
    locationIntentLimitCalls = 0;
    contextSequence = ["stale"];
    const early = JSON.parse((await ask("answers", "claimed", 409, "original-quote")).body);
    assert.equal(early.code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.equal(early.details.routerLocationRecovery, undefined);
    assert.equal(locationIntentLimitCalls, 0);
    assert.equal(fusionReceipt, null);
    assert.equal(paidRouterCalls, 0);
    contextSequence = ["ok", "stale"];
    const late = JSON.parse((await ask("answers", "claimed", 409, "priced-before-change")).body);
    assert.equal(late.code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.equal(late.details.routerLocationRecovery, "saved");
    assert.ok(fusionReceipt);
    assert.equal(paidRouterCalls, 1);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(durableClaimCalls, 0);
    await ask("answers", "claimed", 409, "updated-quote");
    assert.equal(paidRouterCalls, 1, "a second fusion claim is still refused");
    fusionPayload = undefined;
    llmRouterRewrite = "Re-evaluated under the refreshed quote.";
    contextSequence = ["ok", "ok"];
    const recovered = await ask("answers", "claimed", 200, "updated-quote");
    assert.ok(recovered.body.includes(ANSWER));
    assert.equal(paidRouterCalls, 2);
    assert.equal(ledger.accessAcquisitions, 1);

    fusionPayload = { routerLocationFusion: true };
    fusionReceipt = null;
    contextConsumeSucceeds = false;
    const collision = JSON.parse((await ask("answers", "claimed", 409, "used-quote")).body);
    assert.equal(collision.details.refusalReason, "already_consumed");
    assert.equal(collision.details.routerLocationRecovery, "saved");
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(durableClaimCalls, 1);
  } finally {
    for (const [key, value] of [["CHAT_ROUTER_LOCATION_FUSION_ENABLED", oldFusion],
      ["TOMVERSE_CHAT_LOCATION_INTENT_ENABLED", oldLocation], ["CHAT_FRESH_LOCATION_PREPARATION_ENABLED", oldFresh]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    contextSequence = []; contextConsumeSucceeds = true; llmRouterRewrite = null;
    fusionPayload = undefined; fusionReceipt = null; fusedLocationRequired = undefined;
  }
});

for (const outcome of ["locked", "source_deleted", "flag_off"] as const) {
  for (const revokeAt of [2, 3]) test(`continuation ${outcome} at read ${revokeAt} discards source and source-aware routing before native execution`, async t => {
    const previous = process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
    const priorEnv = process.env.APP_ENV; process.env.APP_ENV = "dev";
    process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = "true";
    continuationBridge = { id: "external-continuation" };
    continuationScenario = { reads: 0, revokeAt, outcome };
    llmRouterInputs.length = 0; modelPickResults.length = 0;
    t.after(() => { process.env.APP_ENV = priorEnv; continuationBridge = null; continuationScenario = null;
      if (previous === undefined) delete process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
      else process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = previous; });
    const { response, body, streamError } = await ask("answers", "claimed", 200, false, undefined, true, false);
    assert.equal(streamError, null);
    assert.equal(llmRouterInputs.length, 1, "no second paid routing call");
    const input = llmRouterInputs[0];
    assert.equal(input.importedSource, continuationPrompt.transcriptText);
    assert.equal(input.rewriteAllowed, false);
    assert.equal(input.searchPlan, false);
    assert.equal(await (input.recordDecision as (pick: null) => Promise<boolean>)(null), false);
    assert.equal(attempts.length, 1);
    assert.doesNotMatch(JSON.stringify(attempts[0].messages), /AUD100|AUD70|IMPORTED_CONVERSATION/);
    const receipt = JSON.parse(response.headers.get("X-Chat-Continuation-Receipt")!);
    assert.equal(receipt.status, "not_sent");
    assert.equal(receipt.outcome, outcome);
    assert.equal(receipt.uniqueMessageCount, 0);
    assert.ok(body.includes(ANSWER));
    assert.equal(ledger.accessAcquisitions, revokeAt === 3 ? 2 : 1, "late revocation rebuilds financial admission");
    if (revokeAt === 3) {
      assert.ok(ledger.admittedBudgets[0].inputTokens > ledger.admittedBudgets[1].inputTokens);
      assert.ok(modelPickResults[0].routed);
      assert.ok(modelPickResults[1].routed);
      assert.notEqual(modelPickResults[0].modelId, modelPickResults[1].modelId, "the revoked-source model is replaced");
      assert.notEqual(ledger.admittedBudgets[0].inputUsdPerMillionTokens,
        ledger.admittedBudgets[1].inputUsdPerMillionTokens, "the fallback uses its own prices");
      assert.equal(durableClaimCalls, 1, "one durable response identity survives replan");
    }
  });
}

test("default-on continuation Auto and final provider share the exact transient source with an actual-dispatch receipt", async t => {
  const previous = process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
  const priorEnv = process.env.APP_ENV; process.env.APP_ENV = "dev";
  delete process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
  continuationBridge = { id: "external-continuation" };
  continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
  llmRouterInputs.length = 0;
  t.after(() => { process.env.APP_ENV = priorEnv; continuationBridge = null; continuationScenario = null;
    if (previous === undefined) delete process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
    else process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = previous; });
  const { response, body } = await ask("answers", "claimed", 200, false, undefined, true, false);
  assert.equal(llmRouterInputs.length, 1);
  assert.equal(llmRouterInputs[0].importedSource, continuationPrompt.transcriptText);
  const sourceMessage = attempts[0].messages.find(message => JSON.stringify(message.content).includes("AUD70"));
  assert.equal(sourceMessage?.role, "user");
  assert.ok(JSON.stringify(sourceMessage?.content).includes("AUD100"));
  const receipt = JSON.parse(response.headers.get("X-Chat-Continuation-Receipt")!);
  assert.ok(["unknown", "dispatched"].includes(receipt.status));
  assert.equal(receipt.uniqueMessageCount, continuationPlan.turns.length);
  assert.equal(receipt.plannerVersion, "ext-seed-v3-selected-recent");
  const trailer = parseChatStreamTrailer(splitSearchMetadataTrailer(body).searchMetadataJson);
  assert.deepEqual(trailer?.continuationReceipt, { ...receipt, status: "dispatched" });
});

test("completed continuation evidence belongs to the provider attempt that produced the saved Message", async t => {
  const previous = process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
  process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = "false";
  continuationBridge = { id: "external-continuation" };
  continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
  t.after(() => { continuationBridge = null; continuationScenario = null;
    if (previous === undefined) delete process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
    else process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = previous; });
  const { body } = await ask("answers", "claimed", 200, false, undefined, true, true);
  assert.ok(body.includes(ANSWER));
  assert.equal(attempts.length, 2);
  const terminal = world.terminals.find(row => row.status === "completed")!;
  const manifest = terminal.continuationSourcePlan as { attempt: { attemptIndex: number; actualModelId: string; sourceUserMessageId: string }; plan: unknown };
  assert.ok(manifest);
  assert.equal(manifest.attempt.attemptIndex, 1);
  assert.equal(manifest.attempt.actualModelId, world.messages[0].modelId);
  assert.equal(manifest.attempt.sourceUserMessageId, SOURCE_USER_MESSAGE_ID);
  assert.doesNotMatch(JSON.stringify(manifest), /Earlier budget|Latest correction/);
});

test("Review handoff sends the same user-role references to each model and subsequent questions", async t => {
  continuationBridge = { id: "handoff", reviewHandoff: {} };
  conversationProductKey = "review"; conversationSelectionMode = "manual";
  selectedConversationModels = [REQUESTED_MODEL_ID, "gpt-5-6-luna"];
  t.after(() => { continuationBridge = null; continuationScenario = null; conversationProductKey = "chat";
    conversationSelectionMode = "auto"; selectedConversationModels = [REQUESTED_MODEL_ID]; });
  for (const model of selectedConversationModels) for (const prompt of ["Use the second option.", "What should I book first?"]) {
    continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
    await ask("answers", "claimed", 200, false, [{ id: SOURCE_USER_MESSAGE_ID, role: "user", content: prompt }], true, false,
      undefined, "off", "none", model);
    const references = attempts[0].messages.filter(message => JSON.stringify(message.content).includes("Kyoto"));
    assert.equal(references.length, 1);
    assert.equal(references[0].role, "user");
    assert.match(JSON.stringify(references[0].content), /AUD 1,500|Option two/);
    assert.doesNotMatch(JSON.stringify(attempts[0].messages), /clicked answer|later correction/);
  }
});

for (const revokeAt of [1, 3]) test(`Review handoff reference revocation at read ${revokeAt} never dispatches without context`, async t => {
  continuationBridge = { id: "handoff", reviewHandoff: {} };
  continuationScenario = { reads: 0, revokeAt, outcome: "locked" };
  conversationProductKey = "review"; conversationSelectionMode = "manual";
  t.after(() => { continuationBridge = null; continuationScenario = null; conversationProductKey = "chat"; conversationSelectionMode = "auto"; });
  await ask("answers", "claimed", 409, false, undefined, true, false);
  assert.equal(attempts.length, 0);
  if (revokeAt === 1) assert.equal(ledger.accessAcquisitions, 0);
  assert.equal(world.messages.length, 0);
});

for (const stage of ["before_dispatch", "entered_boundary"] as const) test(`continuation receipt distinguishes ${stage} failure from delivered input`, async t => {
  continuationBridge = { id: "external-continuation" };
  continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
  conversationSelectionMode = "manual";
  failDispatchStart = stage === "before_dispatch";
  throwAfterPresearch = stage === "entered_boundary";
  t.after(() => { continuationBridge = null; continuationScenario = null; failDispatchStart = false;
    throwAfterPresearch = false; conversationSelectionMode = "auto"; });
  const { response } = await ask("answers", "claimed", 500, false, undefined, true, false);
  const receipt = JSON.parse(response.headers.get("X-Chat-Continuation-Receipt")!);
  assert.equal(receipt.status, stage === "before_dispatch" ? "not_sent" : "unknown");
  if (stage === "before_dispatch") assert.equal(receipt.uniqueMessageCount, 0);
  assert.equal(attempts.length, 0);
});

test("explicit Auto source opt-out retains the ordinary answer source but omits Router importedSource", async t => {
  const previous = process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
  const priorEnv = process.env.APP_ENV;
  process.env.APP_ENV = "dev"; process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = "false";
  continuationBridge = { id: "external-continuation" };
  continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
  llmRouterInputs.length = 0;
  t.after(() => { process.env.APP_ENV = priorEnv; continuationBridge = null; continuationScenario = null;
    if (previous === undefined) delete process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED;
    else process.env.CHAT_CONTINUATION_AUTO_SOURCE_ENABLED = previous; });
  const { body, streamError } = await ask("answers", "claimed", 200, false, undefined, true, false);
  assert.equal(streamError, null);
  assert.equal(llmRouterInputs.length, 1);
  assert.equal(llmRouterInputs[0].importedSource, undefined);
  assert.ok(attempts[0].messages.some(message => JSON.stringify(message.content).includes("AUD70")));
  assert.ok(body.includes(ANSWER));
});


for (const configured of [undefined, "true"]) for (const revoked of [false, true])
test(`history search final input and receipt follow current access (configured=${configured}, revoked=${revoked})`, async t => {
  const previous = process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED;
  const priorEnv = process.env.APP_ENV; process.env.APP_ENV = "dev";
  if (configured === undefined) delete process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED;
  else process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED = configured;
  continuationBridge = { id: "external-continuation" };
  continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
  historyQueries = []; disableHistoryAfterRead = revoked;
  t.after(() => { process.env.APP_ENV = priorEnv; continuationBridge = null; continuationScenario = null;
    disableHistoryAfterRead = false;
    if (previous === undefined) delete process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED;
    else process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED = previous; });
  const { response, body } = await ask("answers", "claimed", 200, false, undefined, true, false);
  assert.deepEqual(historyQueries, [["Kyoto"]]);
  const receipt = parseChatStreamTrailer(splitSearchMetadataTrailer(body).searchMetadataJson)?.continuationReceipt;
  assert.equal(response.status, 200);
  if (revoked) {
    assert.equal(receipt?.status, "not_sent");
    assert.doesNotMatch(JSON.stringify(attempts[0].messages), /Kyoto|AUD70|AUD100/);
  } else {
    assert.equal(receipt?.retrievedCount, 1); assert.equal(receipt?.historyOutcome, "matched");
    assert.match(JSON.stringify(attempts[0].messages), /Kyoto, not Osaka/);
    assert.match(JSON.stringify(attempts[0].messages), /AUD70/);
  }
});


for (const configured of ["false", "", "invalid"]) test(`history search explicit opt-out avoids the history tool (configured=${configured})`, async t => {
  const previous = process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED;
  const priorEnv = process.env.APP_ENV; process.env.APP_ENV = "dev";
  process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED = configured;
  continuationBridge = { id: "external-continuation" };
  continuationScenario = { reads: 0, revokeAt: Infinity, outcome: "locked" };
  historyQueries = []; llmRouterInputs.length = 0;
  t.after(() => { process.env.APP_ENV = priorEnv; continuationBridge = null; continuationScenario = null;
    if (previous === undefined) delete process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED;
    else process.env.CHAT_CONTINUATION_HISTORY_SEARCH_ENABLED = previous; });
  const { body } = await ask("answers", "claimed", 200, false, undefined, true, false);
  assert.equal(llmRouterInputs[0].historySearch, undefined);
  assert.deepEqual(historyQueries, []);
  assert.match(JSON.stringify(attempts[0].messages), /AUD70/);
  assert.equal(parseChatStreamTrailer(splitSearchMetadataTrailer(body).searchMetadataJson)?.continuationReceipt?.plannerVersion,
    "ext-seed-v3-selected-recent");
});


test("an invalid context envelope is rejected before context reads or paid Auto routing", async () => {
  contextVerification = "invalid_signature";
  contextReads.length = 0;
  llmRouterRewrite = "Candidate.";
  paidRouterCalls = 0;
  try {
    const result = await ask("answers", "claimed", 400, true);
    assert.equal(JSON.parse(result.body).code, "INVALID_CONTEXT_BUNDLE");
    assert.equal(contextReads.length, 0);
    assert.equal(paidRouterCalls, 0);
    assert.equal(attempts.length, 0);
    assert.equal(ledger.accessAcquisitions, 0);
  } finally { contextVerification = "ok"; llmRouterRewrite = null; }
});


/* -------------------------------------------------------------------------- */
/* Project workspace                                                           */
/* -------------------------------------------------------------------------- */

const contextProject = (overrides: Partial<FixtureProject> = {}): FixtureProject => ({
  projectId: "project-alpha", name: "Alpha", revision: 3, contextEnabled: true, archived: false,
  memoryScope: "project_only", autoMemoryEnabled: true, instructions: "Use the team's terms.", ...overrides,
});

test("a project conversation without a prepared context is refused before anything is reserved or dispatched", async () => {
  fixtureProject = contextProject();
  try {
    const refused = await ask("answers", "claimed", 409, false, undefined, true, false);
    const body = JSON.parse(refused.body);
    assert.equal(body.code, "CHAT_CONTEXT_BUNDLE_STALE");
    assert.equal(body.details?.refusalReason, "project_context_required");
    assert.equal(attempts.length, 0);
    assert.equal(ledger.accessAcquisitions, 0);
    assert.equal(durableClaimCalls, 0);
  } finally { fixtureProject = null; }
});

test("an archived project conversation is refused with a restore hint instead of answering without its context", async () => {
  fixtureProject = contextProject({ archived: true });
  try {
    const refused = await ask("answers", "claimed", 409, false, undefined, true, false);
    assert.equal(JSON.parse(refused.body).code, "PROJECT_ARCHIVED");
    assert.equal(attempts.length, 0);
  } finally { fixtureProject = null; }
});

test("a prepared project turn offers project_search/project_read under a step guard and queues extraction only after the answer is stored", async () => {
  fixtureProject = contextProject();
  projectExtractionEnqueues.length = 0;
  try {
    await ask("answers", "claimed", 200, true, undefined, true, false);
    assert.ok(attempts.length >= 1);
    assert.ok(attempts[0].toolNames.includes("project_search"), attempts[0].toolNames.join(","));
    assert.ok(attempts[0].toolNames.includes("project_read"));
    assert.equal(attempts[0].preparesStep, true, "every extra call is measured against the reservation");
    assert.deepEqual(projectExtractionEnqueues, [CONVERSATION_ID]);
    const contextRead = contextReads.at(-1) as { project?: FixtureProject | null };
    assert.equal(contextRead.project?.projectId, "project-alpha", "the scope comes from the conversation row, not the request");
  } finally { fixtureProject = null; projectExtractionEnqueues.length = 0; }
});

test("an ordinary Chat turn queues Chat memory extraction after the answer is stored, and a project turn queues only the project one", async () => {
  fixtureProject = null;
  chatExtractionEnqueues.length = 0;
  projectExtractionEnqueues.length = 0;
  try {
    await ask("answers", "claimed", 200, false, undefined, true, false);
    assert.deepEqual(chatExtractionEnqueues, [CONVERSATION_ID]);
    assert.deepEqual(projectExtractionEnqueues, []);
    chatExtractionEnqueues.length = 0;
    fixtureProject = contextProject();
    await ask("answers", "claimed", 200, true, undefined, true, false);
    assert.deepEqual(chatExtractionEnqueues, []);
    assert.deepEqual(projectExtractionEnqueues, [CONVERSATION_ID]);
  } finally { fixtureProject = null; chatExtractionEnqueues.length = 0; projectExtractionEnqueues.length = 0; }
});

test("a folder project (context off) sends exactly as before: no bundle required, no project tools, no extraction", async () => {
  fixtureProject = contextProject({ contextEnabled: false });
  projectExtractionEnqueues.length = 0;
  try {
    await ask("answers", "claimed", 200, false, undefined, true, false);
    assert.ok(attempts.length >= 1);
    assert.ok(!attempts[0].toolNames.includes("project_search"));
    assert.deepEqual(projectExtractionEnqueues, []);
  } finally { fixtureProject = null; }
});

/* -------------------------------------------------------------------------- */
/* The reasoning summary (lib/chatReasoningDisplay.ts)                         */
/* -------------------------------------------------------------------------- */

const { splitChatReasoning } = require(
  resolve(ROOT, "lib/chatReasoningDisplay.ts")
) as typeof import("../../lib/chatReasoningDisplay");

/**
 * One manual turn on a model that already reasons, whose provider reports a
 * reasoning block before its text.
 */
const reasoningTurn = async (input: { switchOn: boolean; header: boolean }) => {
  const savedSwitch = process.env.CHAT_REASONING_DISPLAY_ENABLED;
  if (input.switchOn) process.env.CHAT_REASONING_DISPLAY_ENABLED = "true";
  else delete process.env.CHAT_REASONING_DISPLAY_ENABLED;
  conversationSelectionMode = "manual";
  selectedConversationModels = ["claude-haiku-5-5"];
  providerReasoningParts = [
    { type: "reasoning-start", id: "r1" },
    { type: "reasoning-delta", id: "r1", text: "Weighing the two options." },
    { type: "reasoning-end", id: "r1" },
    { type: "text-delta", id: "t1", text: ANSWER },
  ];
  askExtraHeaders = input.header ? { "X-Chat-Reasoning-Display": "1" } : {};
  try {
    return await ask("answers", "claimed", 200, false, undefined, true, false, undefined, "off", "none", "claude-haiku-5-5");
  } finally {
    if (savedSwitch === undefined) delete process.env.CHAT_REASONING_DISPLAY_ENABLED;
    else process.env.CHAT_REASONING_DISPLAY_ENABLED = savedSwitch;
    conversationSelectionMode = "auto";
    selectedConversationModels = [REQUESTED_MODEL_ID];
    providerReasoningParts = undefined;
    askExtraHeaders = {};
  }
};

test("with the switch on and a client that draws it, the summary streams beside the answer and is saved with it", async () => {
  const { body } = await reasoningTurn({ switchOn: true, header: true });
  assert.equal(attempts.length, 1);
  // The provider is asked for a summary of the thinking it already does, and
  // for nothing more: the effort it was configured with is still there.
  const options = attempts[0].providerOptions as { anthropic?: { thinking?: { type?: string; display?: string }; effort?: string } };
  assert.equal(options.anthropic?.thinking?.type, "adaptive");
  assert.equal(options.anthropic?.thinking?.display, "summarized");
  assert.equal(options.anthropic?.effort, "high");

  const split = splitChatReasoning(body);
  assert.equal(split.reasoning?.text, "Weighing the two options.");
  assert.equal(split.reasoning?.done, true);
  assert.equal(typeof split.reasoning?.durationMs, "number");
  // The answer itself carries none of it.
  const readable = splitStreamKeepaliveSignal(splitRoutingRetrySignal(split.text).text).text;
  assert.ok(readable.startsWith(ANSWER), JSON.stringify(readable.slice(0, 80)));
  assert.ok(!readable.includes("Weighing"));

  // Saved in the answer's own JSON metadata, and never in its content.
  assert.equal(world.messages.length, 1);
  assert.equal(world.messages[0].content, ANSWER);
  const saved = (world.messages[0].searchMetadata as { reasoning?: { text?: string; durationMs?: number } }).reasoning;
  assert.equal(saved?.text, "Weighing the two options.");
  assert.equal(typeof saved?.durationMs, "number");
});

for (const [name, input] of [
  ["the switch is off", { switchOn: false, header: true }],
  ["the client does not say it draws the summary", { switchOn: true, header: false }],
] as const) {
  test(`when ${name}, the request and the response are exactly what they were`, async () => {
    const { body } = await reasoningTurn(input);
    assert.equal(attempts.length, 1);
    assert.ok(!JSON.stringify(attempts[0].providerOptions).includes("summarized"));
    assert.equal(
      (attempts[0].providerOptions as { anthropic?: { thinking?: { display?: string } } }).anthropic?.thinking?.display,
      undefined
    );
    assert.ok(!body.includes("TOMVERSE_REASONING"), "no reasoning chunk is written");
    assert.equal(splitChatReasoning(body).reasoning, null);
    assert.equal(world.messages.length, 1);
    assert.ok(!("reasoning" in ((world.messages[0].searchMetadata ?? {}) as object)), "nothing is saved");
  });
}

test("a fallback model's reasoning reaches the browser after the swap notice, never the failed model's", async () => {
  const saved = process.env.CHAT_REASONING_DISPLAY_ENABLED;
  process.env.CHAT_REASONING_DISPLAY_ENABLED = "true";
  providerReasoningParts = [
    { type: "reasoning-start", id: "r1" },
    { type: "reasoning-delta", id: "r1", text: "The second model thought this." },
    { type: "reasoning-end", id: "r1" },
    { type: "text-delta", id: "t1", text: ANSWER },
  ];
  askExtraHeaders = { "X-Chat-Reasoning-Display": "1" };
  try {
    const { body } = await ask("answers");
    assert.equal(attempts.length, 2);
    const routing = splitRoutingRetrySignal(body);
    assert.equal(routing.signal?.state, "retrying_with_another_model");
    const reasoning = splitChatReasoning(body).reasoning;
    assert.equal(reasoning?.text, "The second model thought this.");
    assert.equal(reasoning?.done, true);
    const readable = splitStreamKeepaliveSignal(splitChatReasoning(routing.text).text).text;
    assert.ok(readable.startsWith(ANSWER), JSON.stringify(readable.slice(0, 80)));
  } finally {
    if (saved === undefined) delete process.env.CHAT_REASONING_DISPLAY_ENABLED;
    else process.env.CHAT_REASONING_DISPLAY_ENABLED = saved;
    providerReasoningParts = undefined;
    askExtraHeaders = {};
  }
});
