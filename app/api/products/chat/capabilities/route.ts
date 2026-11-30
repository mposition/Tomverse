export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { voiceConversationConfig } from "@tomverse/chat-core";
import { randomUUID } from "node:crypto";
import { desktopAmuxDelegationEnabled, desktopBillingEnabled, desktopCodeSessionEnabled, desktopCodeTaskShareEnabled, desktopCodeTaskTitleEnabled, desktopDeepResearchEnabled, desktopReviewDeepResearchEnabled, desktopDriveEnabled, desktopPluginSourcesEnabled, desktopPluginsEnabled, desktopReviewPluginEnabled, desktopPromptRefinerEnabled, desktopProviderCliExecEnabled, desktopRemotePreviewEnabled, desktopVoiceEnabled } from "@/lib/nativeBearerGate";
import { reasoningEffortStepsEnabled } from "@/lib/reasoningEffort";
import { desktopManagedCodeEnabled } from "@/lib/desktopManagedCodeSwitch";
import { codeWebSearchOffered } from "@/lib/codeWebSearch";
import { externalApiEnabled, externalApiUserAllowed } from "@/lib/externalApiCatalogCore";
import { routeOnlySwitchOn } from "@/lib/externalApiRouteOnlyCore";
import { desktopCloudExecutionEnabled } from "@/lib/desktopCloudExecutionSwitch";
import { mcpPreviewEnabled } from "@/lib/mcpConnectorPolicy";
import { readGooglePickerConfig } from "@/lib/googleDrivePickerConfig";
import { resolveProviderApiKey } from "@/lib/modelRegistryShared";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { isAdminOwnerAccount } from "@/lib/adminAuth";
import { DESKTOP_APP_ORIGIN, desktopAttachmentEnabled, desktopChatWriteEnabled, desktopReviewWriteEnabled, desktopReviewAnalysisEnabled, desktopComposerToolsEnabled } from "@/lib/desktopReadApiContract";
import {
  getOperationalFeatureFlags, isChatStarterEnabled, isExternalContinuationEnabledCached, isExternalImportEnabled, isImageGenerationEnabledCached, isVoiceInputEnabled,
} from "@/lib/appSettings";
import { CHAT_STARTER_MAX_VISIBLE, parseStarterOrderSeed, selectVisibleStarterCards } from "@/lib/chatStarterAvailability";
import { chatStarterCatalogFor } from "@/lib/chatStarterCatalog";
import { resolveChatStarterCapabilities } from "@/lib/chatStarterCapabilityResolution";
import { resolveWebSearchBackendReadiness } from "@/lib/webSearchBackendRuntime";
import { workspaceWelcomeCopy } from "@/locales/workspaceWelcome";
import { effectivePlanModelLimit, getUserBillingPlan, planAllowsFeature } from "@/lib/billingEntitlements";
import { reviewEasyEnabled } from "@/lib/reviewRouting";
import { refreshImageModelCatalog } from "@/lib/modelCatalog";
import { imageModelOwner } from "@/lib/imageModelRegistry";
import { imageGroupMaxModels } from "@/lib/imageGroupLimits";
import { chatImageTriageModelId } from "@/lib/chatImageIntent";
import { desktopImageAutoSelectionEnabled } from "@/lib/nativeBearerGate";

import { autoAvailabilityFor } from "@/lib/autoAvailability";
import { autoSelectionCapability } from "@/lib/autoRoutingUi";
import { desktopLinkProviders } from "@/lib/desktopSocialLoginCore";
import { identifyChatCaller } from "@/lib/chatSecurity";
import {
  mintGuestChatAutoCapability,
} from "@/lib/guestChatAutoAuthority";
import {
  GUEST_CHAT_SMART_ADAPTIVE_AUTHORITY_SECRET_ENV,
  guestChatSmartAdaptiveAuthorityTtlSeconds,
} from "@/lib/guestChatSmartAdaptiveRelease";
import { readGuestChatSmartAdaptiveRelease } from
  "@/lib/guestChatSmartAdaptiveReleaseStore";
import { promptRefinerChatExecutionRelease } from
  "@/lib/promptRefinerChatExecutionRelease";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

async function desktopChatCapabilities(userId: string, orderSeed: number | null, email: string | null) {
  const desktopWrite = desktopChatWriteEnabled();
  const desktopReview = desktopReviewWriteEnabled();
  const attachmentAccess = desktopAttachmentEnabled();
  const [startersEnabled, importEnabled, continuationEnabled, plan, attachments] = await Promise.all([
    isChatStarterEnabled().catch(() => false),
    isExternalImportEnabled().catch(() => false),
    isExternalContinuationEnabledCached().catch(() => false),
    desktopWrite || desktopReview || attachmentAccess ? getUserBillingPlan(userId).catch(() => null) : null,
    attachmentAccess ? getOperationalFeatureFlags().then((flags) => flags.attachmentsEnabled).catch(() => false) : false,
  ]);
  const reviewPlan = desktopReview ? plan : null;
  const desktopAttachments = attachments && plan?.allowAttachments === true;
  const imageEnabled = reviewPlan && planAllowsFeature(reviewPlan, "imageGeneration") &&
    await isImageGenerationEnabledCached().catch(() => false);
  const [catalog, imageRouter] = await Promise.all([
    imageEnabled ? refreshImageModelCatalog().catch(() => []) : [],
    imageEnabled && desktopImageAutoSelectionEnabled() ? chatImageTriageModelId() : null,
  ]);
  const images = catalog.filter((model) => !model.disabledReason).map((model) => ({
    id: model.id, name: model.name, provider: imageModelOwner(model), pricingVersion: model.pricingVersion,
    prices: model.prices.map(({ quality, size, credits }) => ({ quality, size, credits })),
  }));
  const modelCapabilities = new Set(resolveChatStarterCapabilities({
    webSearchBackendReadiness: resolveWebSearchBackendReadiness(),
  }).filter((capability) => (desktopWrite && capability === "generated-artifact") ||
    (desktopAttachments && (capability === "document-attachment" || capability === "image-input"))));
  const starters = startersEnabled && (desktopWrite || orderSeed !== null) ? selectVisibleStarterCards({
    signedIn: true, plan: plan?.tier ?? null, enabledFlags: new Set(),
    knownFlags: new Set(), modelCapabilities,
  }, chatStarterCatalogFor("chat"), CHAT_STARTER_MAX_VISIBLE, orderSeed).flatMap(({ entry, availability }) => {
    const cards = workspaceWelcomeCopy.en.starter.cards;
    const copy = cards[entry.labelKey.split(".")[2] as keyof typeof cards];
    return copy && availability.state === "available" ? [{ id: entry.id, ...copy }] : [];
  }) : [];
  return { desktopWrite, desktopImport: importEnabled && continuationEnabled, desktopStarters: starters,
    desktopReviewAnalysis: desktopReviewAnalysisEnabled(), desktopComposerTools: desktopComposerToolsEnabled(),
    desktopSearchReadiness: resolveWebSearchBackendReadiness(),
    desktopAttachments,
    desktopGoogleDrive: desktopAttachments && desktopDriveEnabled() && Boolean(readGooglePickerConfig()),
    desktopDeepResearch: desktopDeepResearchEnabled() && Boolean(resolveProviderApiKey("perplexity")),
    // A Deep Research column in a Review needs its own switch and the same provider key; a Desktop build offers it only on this signal.
    desktopReviewDeepResearch: desktopReviewDeepResearchEnabled() && Boolean(resolveProviderApiKey("perplexity")),
    desktopBilling: desktopBillingEnabled(),
    desktopManagedCode: desktopManagedCodeEnabled(),
    // The Code agent's web_search tool (POST /api/code/v1/web-search, the coding API's key and ledger). A Desktop build gives
    // its runs the tool only where the server it reached says so; the route checks the key, plan and credits again.
    desktopCodeWebSearch: codeWebSearchOffered(userId),
    // Desktop Code on the signed-in Desktop session, no API key (lib/externalApiCaller.ts). An older server names none of
    // it and Desktop then keeps asking for a Code key. The plan is checked on every request, as for a key.
    desktopCodeSession: desktopCodeSessionEnabled() && externalApiEnabled(process.env) && externalApiUserAllowed(process.env, userId),
    // Cloud execution of a Code task on a runner (docs/ops/desktop-cloud-execution.md). Desktop offers the cloud location only on this.
    desktopCloudExecution: desktopCloudExecutionEnabled(),
    desktopPlugins: desktopPluginsEnabled() && mcpPreviewEnabled(),
    // The Plugins screen's platform list: Desktop reads the web's catalogue from GET /api/mcp/providers instead of carrying one, only where this says so.
    desktopPluginCatalog: desktopPluginsEnabled() && mcpPreviewEnabled(),
    // Plugins from a zip file, an npm package or a private repository, and the marketplace Desktop carries (a switch of its own).
    desktopPluginSources: desktopPluginSourcesEnabled(),
    // What this server accepts in a Desktop turn. A Desktop build offers the device position, a chosen plugin in Chat
    // and the "+" menu's choices for a Review only where the server it reached says so, whatever its own version.
    desktopTurnLocation: desktopWrite || desktopReview,
    desktopChatPlugin: desktopWrite && desktopPluginsEnabled() && mcpPreviewEnabled(),
    desktopReviewPlugin: desktopReview && desktopReviewPluginEnabled() && mcpPreviewEnabled(),
    desktopReviewContext: desktopReview,
    desktopReviewTools: desktopReview && desktopComposerToolsEnabled(),
    // The reasoning steps a Desktop turn may ask for (the catalogue lists them per model), and the Prompt Refiner
    // decision a Chat turn may carry, which exists only while the server's own release lets Auto prepare one.
    desktopReasoningSteps: (desktopWrite || desktopReview) && reasoningEffortStepsEnabled(),
    desktopPromptRefiner: desktopWrite && desktopPromptRefinerEnabled() && (await promptRefinerChatExecutionRelease()).autoEnabled,
    // Dictation and the Chat voice conversation, each only where its own switch is on as well as Desktop's.
    desktopVoiceInput: desktopVoiceEnabled() && await isVoiceInputEnabled().catch(() => false),
    desktopVoiceConversation: desktopVoiceEnabled() && voiceConversationConfig(process.env) !== null,
    // The providers Desktop may add as a login method from its settings (empty while the switch is off).
    desktopSocialLink: desktopLinkProviders(),
    // Remote control's file-change counts and previews: a Desktop reports them only where this server says it takes them.
    desktopRemotePreview: desktopRemotePreviewEnabled(),
    // Code with the person's own Codex or Claude Code: a Desktop build offers the route only where this says so. The run itself calls no server route.
    desktopProviderCliExec: desktopProviderCliExecEnabled(),
    desktopCodeTaskTitle: desktopCodeTaskTitleEnabled(),
    desktopCodeTaskShare: desktopCodeTaskShareEnabled(),
    desktopCodeTaskShareManagement: true,
    desktopAmuxDelegation: desktopAmuxDelegationEnabled() && isAdminOwnerAccount({ id: userId, email }),
    desktopCodeRouteOnly: desktopProviderCliExecEnabled() && routeOnlySwitchOn(process.env) &&
      externalApiEnabled(process.env) && externalApiUserAllowed(process.env, userId),
    ...(reviewPlan ? { desktopReview: { easy: reviewEasyEnabled(), modelLimit: effectivePlanModelLimit(reviewPlan), plan: reviewPlan.tier } } : {}),
    ...(images.length ? { desktopImages: { maxModels: imageGroupMaxModels(), models: images, ...(imageRouter ? { autoSelection: true } : {}) } } : {}),
  };
}

/**
 * Read the server-owned Auto capability for a not-yet-created Tomverse Chat.
 *
 * This is deliberately read-only. Merely opening the workspace must not
 * consume conversation capacity or leave an empty row behind. The product is
 * this route's constant and the response exposes only the same boolean that a
 * confirmed Chat conversation detail exposes; rollout reasons stay server
 * side.
 */
export async function GET(request: Request) {
  const routeAuth = await resolveChatRouteSession(request);
  if (routeAuth.response) return routeAuth.response;
  const session = routeAuth.session;
  if (!session?.user?.id) {
    const access = identifyChatCaller(request, null);
    try {
      const [guestRelease, refinerRelease] = await Promise.all([
        readGuestChatSmartAdaptiveRelease(),
        promptRefinerChatExecutionRelease(),
      ]);
      if (!guestRelease || !refinerRelease.autoEnabled ||
          refinerRelease.runtimeCommitSha !==
            guestRelease.binding.runtimeCommitSha ||
          refinerRelease.runtimeDeploymentId !==
            guestRelease.binding.runtimeDeploymentId) {
        const response = NextResponse.json(
          {
            autoSelection: { offered: false },
            guestAuto: { attachmentSupport: "manual_only" },
          },
          { headers: NO_STORE_HEADERS });
        if (access.setCookie) response.headers.append("Set-Cookie", access.setCookie);
        return response;
      }
      const capability = mintGuestChatAutoCapability({
        secret: process.env[GUEST_CHAT_SMART_ADAPTIVE_AUTHORITY_SECRET_ENV] ?? "",
        binding: {
          subjectKey: access.subjectKey as `guest:${string}`,
          sourceCommitSha: guestRelease.binding.runtimeCommitSha,
          runtimeDeploymentId: guestRelease.binding.runtimeDeploymentId,
          activationPairDigest: guestRelease.activationPairDigest,
          configDigest: guestRelease.binding.configDigest,
        },
        authorityId: randomUUID(),
        nonce: randomUUID(),
        nowMs: Date.now(),
        ttlSeconds: guestChatSmartAdaptiveAuthorityTtlSeconds(),
      });
      const response = NextResponse.json({
        autoSelection: { offered: true },
        guestAutoCapability: capability,
        guestAuto: { attachmentSupport: "manual_only" },
      }, { headers: NO_STORE_HEADERS });
      if (access.setCookie) response.headers.append("Set-Cookie", access.setCookie);
      return response;
    } catch (error) {
      console.error(JSON.stringify({
        event: "guest_chat_auto_capability_unavailable",
        errorName: error instanceof Error ? error.name : "UnknownError",
        timestamp: new Date().toISOString(),
      }));
      const response = NextResponse.json(
        {
          autoSelection: { offered: false },
          guestAuto: { attachmentSupport: "manual_only" },
        },
        { headers: NO_STORE_HEADERS });
      if (access.setCookie) response.headers.append("Set-Cookie", access.setCookie);
      return response;
    }
  }

  try {
    const [availability, desktop] = await Promise.all([
      autoAvailabilityFor(session.user.id),
      request.headers.get("origin") === DESKTOP_APP_ORIGIN
        ? desktopChatCapabilities(session.user.id, parseStarterOrderSeed(new URL(request.url).searchParams.get("starterOrder")), session.user.email ?? null)
        : null,
    ]);
    const voice = voiceConversationConfig(process.env);
    return NextResponse.json(
      // Older APKs use this field for their 300-second client timer and reserve
      // estimate. Updated clients opt into continuous funding explicitly.
      { autoSelection: autoSelectionCapability(availability), voiceConversation: { enabled: Boolean(voice), maxSeconds: 300, continuous: Boolean(voice), reservationSeconds: voice?.reservationSeconds ?? 60 },
        ...desktop },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error(JSON.stringify({
      event: "chat_draft_auto_capability_unavailable",
      errorName: error instanceof Error ? error.name : "UnknownError",
      timestamp: new Date().toISOString(),
    }));
    return NextResponse.json(
      { autoSelection: { offered: false } },
      { headers: NO_STORE_HEADERS }
    );
  }
}
