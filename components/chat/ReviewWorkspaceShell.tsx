/**
 * The Tomverse Review workspace, rendered by two routes.
 *
 * Product boundary decision record v1.2 §7 and §8. `/review` is being prepared
 * as the canonical Review URL while `/chat` stays the compatibility path, and
 * "prepared" has to mean the *same* shell rather than a second one that drifts:
 * a duplicate would be a second place to fix every time the workspace changes,
 * and the parity job would be comparing two implementations rather than two
 * URLs.
 *
 * Neither route is public today. `/review` is a private alias, both are
 * `noindex`, and nothing about `/chat` has changed meaning: it is still the
 * Review-compatible path, and Tomverse Chat is still not exposed.
 *
 * The work this file does is server-side and per-request, which is why both
 * routes carry `dynamic = "force-dynamic"` rather than inheriting it -- a
 * route segment config export has to be in the route's own file.
 */

import { chooseDefaultImageQuote } from "@/lib/imageModelRegistry";
import { refreshImageModelCatalog } from "@/lib/modelCatalog";
import { chatRouterLocationFusionEnabled, existingChatRouterLocationFusionEnabled } from "@/lib/chatRouterLocationFusionEnabled";
import { cookies } from "next/headers";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import type { ConversationSurface } from "@/lib/continuationRoutes";
import { APP_DEFAULTS } from "@/lib/appDefaults";
import { isE2EFixtureMode } from "@/lib/e2eTestMode";
import {
  getPublicAppSettings,
  isChatStarterEnabled,
  isExternalContinuationEnabledCached,
  isExternalImportEnabled,
  isImageGenerationEnabled,
  isPromptRefinerEnabled,
  isVoiceInputEnabled,
} from "@/lib/appSettings";
import { IMAGE_GENERATION_FLAG_KEY } from "@/lib/imageGenerationAccess";
import {
  VOICE_INPUT_FLAG_KEY,
  voiceInputKillSwitchEngaged,
} from "@/lib/voiceInputAccess";
import { chatStarterEnabledWithFixtureOverride } from "@/lib/chatStarterAccess";
import { CHAT_STARTER_FLAG_KEYS } from "@/lib/chatStarterCatalog";
import {
  parseStarterOrderSeed,
  STARTER_ORDER_COOKIE,
  STARTER_ORDER_SEED_LIMIT,
} from "@/lib/chatStarterAvailability";
import { randomInt } from "node:crypto";
import { resolveChatStarterCapabilities } from "@/lib/chatStarterCapabilityResolution";
import {
  promptRefinerAvailable,
  promptRefinerOfferDecision,
  promptRefinerProductAdapterReady,
} from "@/lib/promptRefinerAccess";
import {
  imageGroupMaxModels,
  resolveImageGroupMaxModels,
} from "@/lib/imageGroupLimits";
import { resolveWebSearchBackendReadiness } from "@/lib/webSearchBackendRuntime";
import { GuestVerificationProvider } from "@/components/chat/GuestVerificationProvider";
import { ChatPageClient } from "@/app/(site)/(application)/chat/ChatPageClient";
import { ImageModelCatalogProvider } from "@/components/images/ImageModelCatalogProvider";
import { PromptRefinerFixtureRefreshLoader } from "@/components/chat/PromptRefinerFixtureRefreshLoader";
import { promptRefinerChatExecutionRelease } from
  "@/lib/promptRefinerChatExecutionRelease";
import { HelpGuideAccessProvider } from "@/components/chat/HelpGuideAccess";
import { HELP_FLAG_KEYS } from "@/lib/helpNavigationIntents";
import { reviewEasyEnabled } from "@/lib/reviewRouting";
import { chatImageTriageModelId } from "@/lib/chatImageIntent";
import { imageEditEnabled } from "@/lib/imageEditSource";
import { generatedArtifactRevisionEnabled } from "@/lib/generatedArtifactRevisionCore";
import { voiceConversationConfig } from "@tomverse/chat-core";
import { ChatAudioAttachmentProvider } from "@/components/chat/ChatAudioAttachmentContext";
import { chatAudioAttachmentEnabled } from "@/lib/chatAudioAttachment";
import { ChatServerReadoutProvider } from "@/components/chat/ChatServerReadoutContext";
import { chatServerReadoutOffered } from "@/lib/chatReadoutServer";
import { chatCodeRunEnabled } from "@/lib/chatCodeRun";

// The chat UI itself is a Client Component (state, storage, streaming), so
// this Server Component exists for one reason: to hand it the guest default
// lead model as an initial prop.
//
// It used to be fetched from /api/app-settings after mount, which meant the
// composer's first painted frame had no idea a guest defaults to three models
// and rendered a single-model "1 credit" estimate that jumped to 3 credits
// once the response landed (STG-F006). Resolving it here puts the value in
// the initial RSC payload, so the client's first render already agrees with
// the server -- no extra request, and nothing left to correct afterwards.
export async function ReviewWorkspaceShell({
  initialConversationId = null,
  mountedSurface = "workspace",
  continuationProduct,
}: {
  /**
   * The conversation this mount opens with, when the route named one.
   *
   * `/continuations/[conversationId]` is the caller. Everything else about the
   * shell is identical, which is the point: a continuation is an ordinary
   * Tomverse conversation with an imported transcript above it, so it gets the
   * ordinary workspace rather than a second, thinner one
   * (docs/policy/external-conversation-continuation.md §8.2).
   */
  initialConversationId?: string | null;
  /** Which surface this mount is, so selecting across surfaces navigates. */
  mountedSurface?: ConversationSurface;
  /**
   * The stored product of a continuation mount, read by its route from the
   * owned row: which workspace renders under `/continuations/[id]`.
   */
  continuationProduct?: "chat" | "review";
} = {}) {
  // The workspace this mount renders. A continuation keeps its own route
  // surface for navigation but is the Chat or Review product underneath.
  const productSurface: ConversationSurface =
    mountedSurface === "continuation"
      ? continuationProduct === "chat" ? "chat" : "workspace"
      : mountedSurface;
  let guestDefaultModelId: string = APP_DEFAULTS.guestDefaultModelId;
  // The lineup that lead orders (lib/appSettings). A read failure keeps the
  // compiled trio, which is what the client defaults to as well.
  let guestBrandTrioModelIds: string[] | undefined;
  // Default-off opt-in (lib/imageGenerationAccess.ts): a read failure keeps
  // the entry points hidden, exactly like a missing flag row.
  let imageGenerationEnabled = false;
  /*
    Voice input's one boolean (docs/policy/voice-input.md §3).

    Three facts folded here and nowhere else: the rollout flag, the kill switch
    (`isVoiceInputEnabled` consults it without a database round trip, so it
    still answers when the database is the thing that is unwell), and the
    signed-in requirement docs/policy/voice-input.md §4 records.

    Resolved on the server for the same reason `imageGroupMaxModels` is: a
    Client Component cannot read the process environment, so a client-side copy
    of the kill switch would keep rendering a microphone after an operator
    pulled it. A read failure leaves it false, exactly like a missing flag row.
  */
  let voiceInputEnabled = false;
  const voiceConfig = voiceConversationConfig(process.env);
  let voiceConversationEnabled = Boolean(voiceConfig);
  // Availability and the final offer are deliberately separate. The stored
  // flag may authorize a rollout only after an adapter exists; until then the
  // final server-owned decision remains false and the composer renders no
  // inert promise. The only adapter in this change is the loopback fixture
  // below, so production cannot offer or call a Refiner yet.
  let promptRefinerAvailableToDeployment = false;
  let promptRefinerFixtureAdapterEnabled = false;
  let promptRefinerFixtureModeRefreshEnabled = false;
  let promptRefinerProductRelease = {
    explicitEnabled: false,
    autoEnabled: false,
  };
  /*
    Whether the welcome screen offers the starter catalogue at all
    (docs/ui-contracts/chat-starter-catalog.md section 5).

    Default-off opt-in with a kill switch, read here rather than in the client
    for the reason `voiceInputEnabled` is: a Client Component cannot read the
    process environment, so a client-side copy would keep painting the gallery
    after an operator pulled the switch. A read failure leaves it false.
  */
  let chatStarterEnabled = false;
  /*
    HELP-NAV-01. The flags the guided help reads, resolved here for the reason
    the props above are: a Client Component cannot read AppSetting rows. Kept
    out of the try block below so a failure here leaves only these off (the
    guide then says "not available right now") without touching anything else.
  */
  const helpGuideEnabledFlagKeys: string[] = [];
  try {
    if (await isExternalImportEnabled()) helpGuideEnabledFlagKeys.push(HELP_FLAG_KEYS.externalImport);
    if (await isExternalContinuationEnabledCached()) {
      helpGuideEnabledFlagKeys.push(HELP_FLAG_KEYS.externalContinuation);
    }
  } catch (error) {
    console.error("Failed to load help guide flags for chat:", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
  try {
    const publicSettings = await getPublicAppSettings();
    guestDefaultModelId = publicSettings.guestDefaultModelId;
    guestBrandTrioModelIds = publicSettings.guestBrandTrioModelIds;
    imageGenerationEnabled = await isImageGenerationEnabled();
    // Guests included since 2026-09-10 (docs/policy/voice-input.md §4), so the
    // flag and the kill switch are the whole answer and the session is not
    // consulted. The microphone is offered to whoever the endpoint would
    // serve -- a composer that offered it to a caller the route refuses is the
    // mismatch this prop exists to prevent.
    voiceInputEnabled = await isVoiceInputEnabled();
    // There is deliberately no product adapter in this slice. The conditional
    // caller keeps the AppSetting reader wired to the one readiness boundary
    // that may use it later while making today's zero-query behavior explicit.
    if (promptRefinerProductAdapterReady()) {
      promptRefinerAvailableToDeployment = await isPromptRefinerEnabled();
    }
    chatStarterEnabled = await isChatStarterEnabled();
  } catch (error) {
    // A settings read failure must not change what the guest sees: the
    // compiled-in default resolves to the same brand trio, so the count and
    // price are unchanged and only the lead model's ordering could differ.
    console.error("Failed to load public app settings for chat:", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }

  // The comparison limit this process is running with. Resolved here, per
  // request, from the same function `requestImageGeneration` enforces -- a
  // composer offering more models than admission accepts is a request the UI
  // presented as valid and the server can only refuse, which is what this
  // prop exists to prevent.
  let maxImageModels = imageGroupMaxModels();

  // Whether a chat send asks the Auto router's model to triage image requests
  // first (lib/chatImageIntent.ts): on when Admin Console › Routing names a
  // router model and turns image triage on. Never throws; unreadable is off.
  const chatImageIntentEnabled =
    imageGenerationEnabled && (await chatImageTriageModelId()) !== null;
  // Whether a send with a photo asks the same call whether to edit it
  // (IMAGE_EDIT_ENABLED, default off). Off, a photo is never held for a check.
  const chatImageEditEnabled = chatImageIntentEnabled && imageEditEnabled();

  // The image catalogue an operator may have changed at runtime, resolved
  // once here so the composer quotes the prices admission will charge
  // (lib/modelCatalog.ts). Code seed when the database cannot be read.
  const imageModels = imageGenerationEnabled ? await refreshImageModelCatalog() : undefined;
  const editQuotes = mountedSurface === "chat" && chatImageEditEnabled && imageModels ? Object.fromEntries(imageModels.flatMap(model => {
    const quote = chooseDefaultImageQuote(model, true, "1024x1024");
    return quote ? [[model.id, { credits: quote.credits, size: quote.size }] as const] : [];
  })) : undefined;

  // Which application-managed search backends this process can reach, resolved
  // here for the same reason the image limit is: the client cannot answer it.
  // The only client-side signal would be a public environment variable, and a
  // public variable that says whether a search API key is set is a public
  // variable that says whether a search API key is set. What crosses is one
  // boolean per backend -- never the key, never its name, never the budget.
  const webSearchBackendReadiness = resolveWebSearchBackendReadiness();

  // Playwright override, mirroring the __tomverse_e2e_auth pattern in the
  // application layout: with the database disabled the opt-in flag can never
  // read true, so a test opts in per-context with a cookie. Only honoured in
  // fixture mode (loopback origin + both E2E env vars), and production
  // readiness fails outright if those vars are ever set there
  // (lib/securityEnvironment.ts e2eBypassDisabled).
  const fixtureMode = isE2EFixtureMode();
  let reviewEasyFixtureOffered = false;
  let imageTriageFixtureOffered = false;
  let artifactRevisionFixtureOffered = false;
  if (fixtureMode) {
    const jar = await cookies();
    artifactRevisionFixtureOffered = jar.get("__tomverse_e2e_artifact_revision")?.value === "1";
    if (!process.env.VOICE_CONVERSATION_KILL_SWITCH) {
      voiceConversationEnabled ||= jar.get("__tomverse_e2e_voice_conversation")?.value === "1";
    }
    reviewEasyFixtureOffered = jar.get("__tomverse_e2e_review_easy")?.value === "1";
    imageTriageFixtureOffered = jar.get("__tomverse_e2e_chat_image_intent")?.value === "1";
    if (!imageGenerationEnabled) {
      imageGenerationEnabled =
        jar.get("__tomverse_e2e_image_generation")?.value === "1";
    }
    // Same shape, same guard. With the database disabled the voice flag can
    // never read true and there is no session to sign in to, so a spec opts in
    // per-context. The cookie stands in for *both* facts the shell folds
    // together above, which is why the composer specs can drive the microphone
    // without an account.
    //
    // The kill switch is asked here for the reason written out below the
    // starter override: `isVoiceInputEnabled()` folds the pulled switch and the
    // stored off into one false, and this cookie may only stand in for the
    // second. Pre-existing rather than introduced by this change, and included
    // because it is the same line three lines away -- left alone, this file
    // teaches the wrong pattern to whoever adds the fourth flag.
    // `isImageGenerationEnabled()` has no kill switch, so its override has
    // nothing to bypass and is unchanged.
    if (!voiceInputEnabled && !voiceInputKillSwitchEngaged(process.env)) {
      voiceInputEnabled = jar.get("__tomverse_e2e_voice_input")?.value === "1";
    }
    // A deterministic, no-cost adapter for actual ChatInput browser coverage.
    // Its cookie is accepted only inside full fixture mode. The pure rollout
    // helper is still used so PROMPT_REFINER_KILL_SWITCH wins even in tests.
    promptRefinerFixtureAdapterEnabled =
      jar.get("__tomverse_e2e_prompt_refiner")?.value === "1";
    promptRefinerFixtureModeRefreshEnabled =
      jar.get("__tomverse_e2e_prompt_refiner_mode_refresh")?.value === "1";
    if (promptRefinerFixtureAdapterEnabled) {
      promptRefinerAvailableToDeployment = promptRefinerAvailable({
        storedFlagValue: "true",
        env: process.env,
      });
    }
    // The limit comes from an environment variable read at boot, and the e2e
    // suite runs one server for every test, so a spec cannot restart it to
    // exercise both sides of the limit. The override goes through the same
    // parser rather than trusting the cookie's digits: a test must not be able
    // to reach a value a deployment could not.
    const overrideRaw = jar.get("__tomverse_e2e_image_group_max_models")?.value;
    if (overrideRaw) maxImageModels = resolveImageGroupMaxModels(overrideRaw);
    /*
      Same shape as the two above, and the kill switch is asked again here.

      "The cookie stands in for the stored flag" is the whole of what this
      override may do, and `isChatStarterEnabled()` folds two different reasons
      for false into one boolean -- the row says off, or an operator pulled the
      switch. Testing `!chatStarterEnabled` cannot tell them apart, so the
      cookie turned the gallery back on against a pulled switch. The comment
      that used to sit here claimed the switch still won; it did not.

      Cross review round 1, 2026-09-15 found it. Fixture mode is loopback-only
      and production readiness refuses to boot with its variables set
      (lib/securityEnvironment.ts), so no deployment could serve this -- but a
      spec that passes while the switch is engaged is a spec that would not
      notice the switch breaking, and the switch is this surface's whole
      recovery path.
    */
    chatStarterEnabled = chatStarterEnabledWithFixtureOverride({
      enabledFromSettings: chatStarterEnabled,
      fixtureCookieValue: jar.get("__tomverse_e2e_chat_starter")?.value,
      env: process.env,
    });
  }

  // Loopback-only browser fixture. All scope/prepare responses are mocked;
  // this capability hint cannot authorize the server's Refiner endpoint.
  if (fixtureMode && productSurface === "chat" &&
      (await cookies()).get("__tomverse_e2e_parallel_preparation")?.value === "1") {
    promptRefinerProductRelease = { explicitEnabled: false, autoEnabled: true };
  }

  if (productSurface === "chat" && !fixtureMode) {
    try {
      const session = await getServerSession(authOptions);
      if (session?.user?.id) {
        const release = await promptRefinerChatExecutionRelease();
        // This read-only view exposes capabilities, never execution authority.
        // The authenticated API revalidates the exact release at admission.
        promptRefinerProductRelease = {
          explicitEnabled: release.explicitEnabled,
          autoEnabled: release.autoEnabled,
        };
      }
    } catch (error) {
      console.error("Failed to load prompt refiner capabilities for chat:", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }

  const promptRefinerOffered = promptRefinerOfferDecision({
    available: promptRefinerAvailableToDeployment,
    adapterReady: promptRefinerFixtureAdapterEnabled,
  });
  const promptRefinerMode = promptRefinerOffered ? "e2e_fixture" : "off";

  /*
    What the starter catalogue is allowed to promise on this request.

    Two lists rather than one, because "this flag is off" and "nobody here
    reads that flag" are different answers and only the first is a rollout
    state (`StarterViewer.knownFlags`). `CHAT_STARTER_FLAG_KEYS` is derived
    from the catalogue itself, so a card that starts naming a third flag makes
    this resolver's omission visible as a hidden card rather than as a card
    that quietly stopped being gated.
  */
  const starterFlagAnswers: Record<string, boolean> = {
    [IMAGE_GENERATION_FLAG_KEY]: imageGenerationEnabled,
    [VOICE_INPUT_FLAG_KEY]: voiceInputEnabled,
  };
  const starterKnownFlagKeys = CHAT_STARTER_FLAG_KEYS.filter((key) =>
    Object.prototype.hasOwnProperty.call(starterFlagAnswers, key)
  );
  const starterEnabledFlagKeys = starterKnownFlagKeys.filter(
    (key) => starterFlagAnswers[key]
  );
  // Capabilities cross as ids only -- never a key, a backend name or a budget.
  const starterCapabilities = resolveChatStarterCapabilities({
    webSearchBackendReadiness,
    chatImageAnswers: chatImageIntentEnabled || imageTriageFixtureOffered,
  });
  // Chat's starter order for this browser session (owner decision
  // 2026-11-13). Read here and handed down, so the server render and the
  // hydrating client order the cards alike; the client stores a new seed in
  // the session cookie. The E2E fixture keeps registry order unless a spec
  // sets the cookie, so card assertions stay deterministic.
  const starterOrderSeed =
    parseStarterOrderSeed((await cookies()).get(STARTER_ORDER_COOKIE)?.value) ??
    (fixtureMode ? null : randomInt(STARTER_ORDER_SEED_LIMIT));

  // The verification coordinator wraps the page rather than living inside it,
  // so ChatPageClient itself can ask for a token for a user-initiated action
  // while both shells (and every model panel below them) share the one widget.
  return (
    <GuestVerificationProvider
      siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    >
      <HelpGuideAccessProvider enabledFlagKeys={helpGuideEnabledFlagKeys}>
      {promptRefinerFixtureModeRefreshEnabled ? (
        <PromptRefinerFixtureRefreshLoader mode={promptRefinerMode} />
      ) : null}
      {/* The catalogue crosses as context, not as a module global (see the provider). */}
      <ImageModelCatalogProvider models={imageModels} editQuotes={editQuotes}>
      <ChatAudioAttachmentProvider enabled={chatAudioAttachmentEnabled()}>
      {/* Server "Read aloud" (docs/policy/voice-input.md §6.4); guests are excluded where the answer is drawn. */}
      <ChatServerReadoutProvider enabled={chatServerReadoutOffered()}>
      <ChatPageClient
        reviewEasyAvailable={reviewEasyEnabled() || reviewEasyFixtureOffered}
        guestDefaultModelId={guestDefaultModelId}
        guestBrandTrioModelIds={guestBrandTrioModelIds}
        imageGenerationEnabled={imageGenerationEnabled}
        generatedArtifactRevisionEnabled={generatedArtifactRevisionEnabled() || artifactRevisionFixtureOffered}
        chatImageIntentEnabled={chatImageIntentEnabled || imageTriageFixtureOffered}
        chatLocationIntentEnabled={process.env.TOMVERSE_CHAT_LOCATION_INTENT_ENABLED === "true"}
        chatArtifactWorkspaceEnabled={process.env.TOMVERSE_CHAT_ARTIFACT_WORKSPACE_ENABLED === "true"}
        chatCodeRunEnabled={chatCodeRunEnabled()}
        chatParallelPreparationEnabled={process.env.CHAT_PARALLEL_PREPARATION_ENABLED === "true"}
        chatRouterLocationFusion={chatRouterLocationFusionEnabled()}
        existingChatRouterLocationFusion={existingChatRouterLocationFusionEnabled()}
        chatFreshLocationPreparationEnabled={process.env.CHAT_FRESH_LOCATION_PREPARATION_ENABLED === "true"}
        chatImageEditEnabled={chatImageEditEnabled}
        voiceInputEnabled={voiceInputEnabled}
        voiceConversationEnabled={voiceConversationEnabled}
        voiceConversationMaxSeconds={voiceConfig ? voiceConfig.maxSeconds : 300}
        promptRefinerMode={promptRefinerMode}
        promptRefinerProductRelease={promptRefinerProductRelease}
        // The composer cannot read this itself: `process.env` in a Client
        // Component is substituted at build time, so a client-side copy would
        // keep offering yesterday's limit after a deployment changed it. This
        // page is `force-dynamic`, so the value is the running process's.
        imageGroupMaxModels={maxImageModels}
        webSearchBackendReadiness={webSearchBackendReadiness}
        chatStarterEnabled={chatStarterEnabled}
        chatStarterKnownFlagKeys={starterKnownFlagKeys}
        chatStarterEnabledFlagKeys={starterEnabledFlagKeys}
        chatStarterCapabilities={starterCapabilities}
        chatStarterOrderSeed={starterOrderSeed}
        initialConversationId={initialConversationId}
        mountedSurface={mountedSurface}
        continuationProduct={continuationProduct}
      />
      </ChatServerReadoutProvider>
      </ChatAudioAttachmentProvider>
      </ImageModelCatalogProvider>
      </HelpGuideAccessProvider>
    </GuestVerificationProvider>
  );
}
