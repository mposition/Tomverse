import type { StoredImageEditSource } from "@/lib/imageEditSource";
import { imageFailurePhase, imageFailureRecovery } from "@/lib/imageGenerationStateCore";
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  assertImageGenerationEnabled,
  ImageGenerationDisabledError,
} from "@/lib/appSettings";
import {
  getUserBillingPlan,
  planAllowsFeature,
} from "@/lib/billingEntitlements";
import { getChatCreditAllocation } from "@/lib/chatCreditAllocation";
import {
  leaseHeartbeatIntervalMs,
  resolveLeaseTtlSeconds,
  type ChatConcurrencyScope,
} from "@/lib/chatConcurrencyCore";
import {
  countActiveLeases,
  insertLeases,
  releaseChatRequestLease,
  sweepExpiredLeasesForScopes,
  touchChatRequestLease,
} from "@/lib/chatRequestLease";
import {
  assertUserOperationalAccess,
  ChatAccessError,
  dailyPlanCreditBucketLimit,
  getUserChatUsageKey,
  incrementUsageBucket,
  readUsageBucketCount,
  usageMonthlyResetAt,
  usagePeriodStart,
} from "@/lib/chatSecurity";
import { estimatePromptTokens } from "@/lib/chatTokenEstimate";
import { hasConversationUnlockGrant } from "@/lib/conversationLock";
import {
  CONVERSATION_KIND_NOT_SUPPORTED,
  isChatConversationKind,
  isImageConversationKind,
} from "@/lib/conversationKindGuard";
import { lockCreditAccount } from "@/lib/creditDebt";
import {
  reserveAddOnCredits,
  settleAddOnCredits,
  AddOnCreditError,
  type AddOnCreditReservationEntry,
} from "@/lib/creditLedger";
import {
  DEFAULT_IMAGE_MODEL_ID,
  getImageModel,
  getImageModelPrice,
  imageMeasuredOutputLimitBound,
  imageEditCredits,
  imagePhotoToolAdmitted,
  imageThinkingBilling,
  isImagePhotoTool,
  maxImageEditRequestCostMicroUsd,
  maxImageRequestCostMicroUsd,
  type ImageModelProvider,
} from "@/lib/imageModelRegistry";
import { optionForLegacyImageSize } from "@/lib/imageResolution";
import { directRasterPromptByteLimit, promptOverByteLimit } from "@/lib/directRasterModels";
import { refreshImageModelCatalog } from "@/lib/modelCatalog";
import { imageExecutionDrift, imageExecutionProfile, stalePricingVersions } from "@/lib/modelCatalogCore";
import {
  generateImageWithProvider,
  ImageProviderError,
  type ImageEditInput,
} from "@/lib/imageProviderAdapter";
import { ImageEditSourceError, imageEditEnabled, loadImageEditInput } from "@/lib/imageEditSource";
import {
  IMAGE_EDIT_INPUT_MAX_EDGE_PX,
  imageEditPricing,
  IMAGE_GENERATION_MODEL_ID,
  IMAGE_PROMPT_BUDGET_MICRO_USD,
  IMAGE_PROMPT_INPUT_USD_PER_MILLION_TOKENS,
  IMAGE_PROMPT_MAX_TOKENS,
  imageModelSupportsEdit,
  type ImageQuality,
  type ImageSize,
} from "@/lib/imageGenerationPricing";
import {
  imageAssetR2Key,
  imagePendingRedriveEnabled,
  IMAGE_PENDING_REDRIVE_AFTER_MS,
  IMAGE_PENDING_REDRIVE_MAX_AGE_MS,
  IMAGE_PENDING_REDRIVE_MAX_PER_SWEEP,
  STALE_IMAGE_GENERATION_AFTER_MS,
  STALE_IMAGE_SETTLING_AFTER_MS,
  type ImageGenerationFailurePhase,
} from "@/lib/imageGenerationStateCore";
import { safeDailyResetAt } from "@/lib/chatLimitDecisionCore";
import { imageGroupMaxModels } from "@/lib/imageGroupLimits";
import {
  imageProviderBudgetBucketKey as imageProviderBudgetKey,
  resolveImageProviderBudget,
} from "@/lib/imageProviderBudget";
import { reportOperationalIncident } from "@/lib/operationalMonitoring";
import { prisma } from "@/lib/prisma";
import { writeR2Object } from "@/lib/r2";
import { getUserDayWindow } from "@/lib/userDailyUsage";
import { assertConversationCapacity } from "@/lib/apiSecurity";
import { createConversation } from "@/lib/conversationCreation";
import { isTemporaryConversationExpired, TEMPORARY_CHAT_EXPIRED } from "@/lib/temporaryChatAccess";
import { STUDIO_PRODUCT_KEY } from "@/lib/conversationProduct";

// The image generation billing path. Same wallet, same bucket table, same
// ledger as chat -- what differs is the shape of the price (fixed success
// price, full refund on failure, no partial refunds) and the execution model
// (claim-based async processing instead of a stream).
// Policy: docs/policy/image-generation.md sections 3, 5-7.

const IMAGE_LEASE_MODEL_ID = IMAGE_GENERATION_MODEL_ID;

// Distinct from the chat subject key on purpose: countActiveLeases counts by
// subjectKey, so image leases sharing chat's key would consume chat's
// concurrency slots and vice versa. Deriving from the chat key keeps the
// value opaque without a second hashing scheme.
const imageLeaseSubjectKey = (userId: string) =>
  `image:${getUserChatUsageKey(userId)}`;

const boundedEnvInt = (raw: string | undefined, fallback: number, max: number) => {
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= max
    ? parsed
    : fallback;
};

// Workflow concurrency (policy v2 §7): how many comparison GROUPS one user
// may have active. IMAGE_USER_CONCURRENT keeps its meaning as the group
// limit -- the old name predates groups and a 1-model request is a 1-target
// group, so the number a deployment already sets still means the same thing
// to a user.
const imageConcurrencyLimit = () =>
  boundedEnvInt(
    process.env.IMAGE_USER_CONCURRENT_GROUPS ?? process.env.IMAGE_USER_CONCURRENT,
    1,
    10
  );

// The second layer: how many models one group may fan out to. Without it a
// single workflow slot would authorize unbounded provider work.
//
// Lives in lib/imageGroupLimits.ts so the Server Component that seeds the
// composer can read the same number without importing this module's Prisma,
// R2 and provider-adapter dependencies. Re-exported because this module is
// where callers already look for it, and because admission below is still the
// only place the value is enforced.
export { imageGroupMaxModels };

// Execution concurrency (policy v2 §7): provider-side job cap, counted per
// provider so one slow provider cannot starve another.
export const imageProviderJobLimit = (provider: string) =>
  boundedEnvInt(
    process.env[`IMAGE_PROVIDER_${provider.toUpperCase()}_CONCURRENT_JOBS`],
    2,
    16
  );

const imageConcurrencyScope = (userId: string): ChatConcurrencyScope => ({
  scope: "subject",
  key: imageLeaseSubjectKey(userId),
  limit: imageConcurrencyLimit(),
  errorCode: "IMAGE_CONCURRENCY_EXCEEDED",
  limitLayer: "concurrency",
  limitScope: "image_user",
});

const PRESET_BY_QUALITY: Record<ImageQuality, string> = {
  low: "draft",
  medium: "standard",
  high: "final",
};

const promptCostMicroUsd = (inputTokens: number) =>
  Math.ceil(
    (Math.max(0, inputTokens) * IMAGE_PROMPT_INPUT_USD_PER_MILLION_TOKENS * 1_000_000) /
      1_000_000
  );

/**
 * What a provider-reported request cost adds past what an edit was priced at
 * (output plus photo). 0 when nothing is reported, the report is within the
 * price, or the job is not an edit. The provider budget is charged this, so a
 * provider price that moved under a fixed option still drains the budget the
 * money leaves from.
 */
export const reportedEditOverageMicroUsd = (
  snapshotOutputCost: number | null,
  editBudget: unknown,
  reportedCostMicroUsd: number | null | undefined
): number =>
  snapshotOutputCost !== null && typeof editBudget === "number" &&
  typeof reportedCostMicroUsd === "number" && Number.isFinite(reportedCostMicroUsd)
    ? Math.max(0, reportedCostMicroUsd - (snapshotOutputCost + editBudget))
    : 0;

/**
 * What a provider-reported generation cost adds past what settlement already
 * counted (output, prompt, thinking). 0 when nothing is reported or the report
 * is within it.
 */
export const reportedGenerationOverageMicroUsd = (
  countedMicroUsd: number,
  reportedCostMicroUsd: number | null | undefined
): number =>
  typeof reportedCostMicroUsd === "number" && Number.isFinite(reportedCostMicroUsd)
    ? Math.max(0, Math.ceil(reportedCostMicroUsd) - countedMicroUsd)
    : 0;

/**
 * What an edit's photo settles at, from the rate and budget its reservation
 * recorded -- never the live constants, which a deploy may have moved since.
 * 0 for a generation; the budget for a photo billed per edit (no rate); the
 * whole reserved photo budget when a per-token provider reported no usage;
 * null (settle the whole reservation) when the snapshot's edit pricing is
 * unreadable.
 */
export const settledEditInputCostMicroUsd = (
  snapshot: unknown,
  imageInputTokens: number | null | undefined
): number | null => {
  const edit = (snapshot as { edit?: unknown } | null)?.edit;
  if (edit === undefined || edit === null) return 0;
  const { inputUsdPerMillionTokens: rate, inputBudgetMicroUsd: budget } = edit as {
    inputUsdPerMillionTokens?: unknown;
    inputBudgetMicroUsd?: unknown;
  };
  if (typeof budget !== "number" || !Number.isFinite(budget) || budget < 0) return null;
  if (rate === null) return budget;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0 || budget <= 0) return null;
  if (typeof imageInputTokens !== "number" || !Number.isFinite(imageInputTokens)) return budget;
  return Math.ceil(Math.max(0, imageInputTokens) * rate);
};

/**
 * The attachment an edit reservation was priced for, or null for a plain
 * generation. The reservation is the record of what was sold, so the executor
 * and a retry read the edit from it rather than from anything else.
 */
export const storedImageEditSource = (snapshot: unknown): StoredImageEditSource | null => {
  if (!snapshot || typeof snapshot !== "object") return null;
  const edit = (snapshot as { edit?: { attachmentId?: unknown; sourceGenerationId?: unknown } }).edit;
  if (typeof edit?.sourceGenerationId === "string" && edit.sourceGenerationId) return { sourceGenerationId: edit.sourceGenerationId };
  if (typeof edit?.attachmentId === "string" && edit.attachmentId) return { attachmentId: edit.attachmentId };
  return null;
};

export const reservationEditSource = (snapshot: unknown): string | null => {
  const source = storedImageEditSource(snapshot);
  return source && "attachmentId" in source ? source.attachmentId : null;
};

const reservationIdFor = (generationId: string) =>
  `image-credit-reservation:${generationId}:v1`;

const futureIso = (date: Date, now: Date) =>
  (date.getTime() > now.getTime()
    ? date
    : new Date(now.getTime() + 5_000)
  ).toISOString();

export type ImageGenerationRequestInput = {
  userId: string;
  prompt: string;
  size: ImageSize;
  quality: ImageQuality;
  conversationId?: string | null;
  idempotencyKey: string;
  /**
   * The models to fan out to. Omitted means the default single model, so a
   * v1-shaped caller keeps working: a single-model request is a 1-target
   * group, not a separate path (policy v2 §11).
   */
  modelIds?: string[];
  /**
   * The pricingVersion the composer showed for each model. When the server
   * now charges a different version the request is refused before anything
   * is reserved, so a price never changes between the quote and the charge.
   * Omitted (older clients) skips the check.
   */
  expectedPricingVersions?: Record<string, string>;
  expectedCredits?: number;
  /**
   * Server-only: the image answers a turn inside this chat conversation
   * (Tomverse Chat, lib/chatImageTurn.ts), so `conversationId` may name a
   * chat conversation as well as an image one. Never read from a request
   * body -- POST /api/images/generations does not pass it, and keeps
   * refusing a chat conversation.
   */
  chatTurnHost?: boolean;
  /**
   * Server-only, like `chatTurnHost`: edit this attachment instead of drawing
   * from the prompt alone. The caller resolves an owned attachment or binds a
   * finalized upload inside the reservation transaction. A request body cannot
   * supply a trusted attachment ID or binding function.
   * Every model must support editing, and each target's price adds its
   * model's edit surcharge (lib/imageGenerationPricing.ts).
   */
  editSource?: StoredImageEditSource | { bindAttachment: (tx: Prisma.TransactionClient, conversationId: string) => Promise<string> };
  /**
   * Server-only: runs once inside the reservation transaction of a new request, with the conversation
   * it belongs to, and rolls back with it. Studio records a photo-less request here; a Review image
   * turn writes every panel's answer here, so a group never commits without them (lib/chatImageTurn.ts).
   * Runs after the account and scope locks; a lock it takes must come after those, as the message
   * quota lock (assertMessageCapacity) does on every path.
   */
  onReserved?: (tx: Prisma.TransactionClient, conversationId: string) => Promise<unknown>;
  /**
   * The photo tools this request is for, set only by the server feature that
   * owns them (Studio's transparent PNG). A photo tool's id that is not
   * listed here is refused like an unknown model, whatever the caller attached.
   */
  photoTools?: readonly string[];
};

export type ImageGenerationTargetResult = {
  targetId: string;
  modelId: string;
  provider: string;
  generationId: string;
  status: string;
  reservedCredits: number;
};

export type ImageGenerationRequestResult = {
  /** The first target's generation; kept so v1 callers still read one id. */
  generationId: string;
  groupId: string;
  conversationId: string;
  status: string;
  /** Total across every target -- what the user is actually charged. */
  reservedCredits: number;
  targets: ImageGenerationTargetResult[];
  reused: boolean;
};

/**
 * Idempotent replay: a repeat of the same request key answers with the group
 * the winner created, never a second charge. Reads the whole group so a
 * multi-model replay returns every target, not just the first.
 */
const readGroupByIdempotencyKey = async (
  userId: string,
  idempotencyKey: string
): Promise<ImageGenerationRequestResult | null> => {
  const group = await prisma.imageGenerationGroup.findUnique({
    where: {
      userId_groupIdempotencyKey: { userId, groupIdempotencyKey: idempotencyKey },
    },
    select: {
      id: true,
      conversationId: true,
      targets: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          provider: true,
          modelId: true,
          currentGeneration: { select: { id: true, status: true } },
        },
      },
    },
  });
  if (!group || group.targets.length === 0) return null;

  const generationIds = group.targets
    .map((target) => target.currentGeneration?.id)
    .filter((id): id is string => Boolean(id));
  const reservations = await prisma.imageCreditReservation.findMany({
    where: { generationId: { in: generationIds } },
    select: { generationId: true, reservedCredits: true },
  });
  const creditsByGeneration = new Map(
    reservations.map((row) => [row.generationId, row.reservedCredits])
  );

  const targets: ImageGenerationTargetResult[] = group.targets
    .filter((target) => target.currentGeneration)
    .map((target) => ({
      targetId: target.id,
      modelId: target.modelId,
      provider: target.provider,
      generationId: target.currentGeneration!.id,
      status: target.currentGeneration!.status,
      reservedCredits: creditsByGeneration.get(target.currentGeneration!.id) ?? 0,
    }));
  if (targets.length === 0) return null;

  return {
    generationId: targets[0].generationId,
    groupId: group.id,
    conversationId: group.conversationId,
    status: targets[0].status,
    reservedCredits: targets.reduce(
      (sum, target) => sum + target.reservedCredits,
      0
    ),
    targets,
    reused: true,
  };
};

/**
 * The reservation step: every gate, then one atomic transaction that lazily
 * creates the image conversation (when no conversationId is given), the
 * pending ImageGeneration, the financial ImageCreditReservation, the plan
 * bucket increments, the add-on ledger reservation, the provider budget
 * charge and the concurrency lease. A rejection at any point rolls the
 * whole transaction back, so a rejected request leaves no rows -- the
 * empty-work invariant (policy section 6).
 */
export const requestImageGeneration = async (
  input: ImageGenerationRequestInput,
  now = new Date()
): Promise<ImageGenerationRequestResult> => {
  try {
    await assertImageGenerationEnabled();
  } catch (error) {
    if (error instanceof ImageGenerationDisabledError) {
      throw new ChatAccessError(
        403,
        "IMAGE_GENERATION_DISABLED",
        "Image generation is not enabled."
      );
    }
    throw error;
  }

  // An account an administrator has suspended, restricted from AI usage, or
  // scheduled for deletion is refused here for the same reason chat refuses it:
  // "cannot use AI services" has to mean every AI service, and this one both
  // calls a provider and charges credits.
  await assertUserOperationalAccess(input.userId);

  const plan = await getUserBillingPlan(input.userId);
  if (!planAllowsFeature(plan, "imageGeneration")) {
    throw new ChatAccessError(
      403,
      "PLAN_FEATURE_NOT_INCLUDED",
      "Your plan does not include imageGeneration.",
      undefined,
      { feature: "imageGeneration" }
    );
  }

  // The catalogue an operator may have changed at runtime (lib/modelCatalog.ts).
  await refreshImageModelCatalog();

  // Resolve the fan-out before anything is charged. Duplicates collapse: a
  // group holds one target per model by construction, and silently billing
  // the same model twice would be the worst possible reading of a duplicate.
  const requestedModelIds = [
    ...new Set(
      input.modelIds && input.modelIds.length > 0
        ? input.modelIds
        : [DEFAULT_IMAGE_MODEL_ID]
    ),
  ];
  const groupLimit = imageGroupMaxModels();
  if (requestedModelIds.length > groupLimit) {
    throw new ChatAccessError(
      400,
      "IMAGE_MODEL_SELECTION_INVALID",
      `Select at most ${groupLimit} models to compare.`,
      undefined,
      { maxModels: groupLimit, requestedModels: requestedModelIds.length }
    );
  }

  // Every model priced up front, all-or-nothing (policy §11): a group whose
  // second model is unavailable must not half-run, so the whole request is
  // refused before any row exists.
  const targetPlans = requestedModelIds.map((modelId) => {
    const model = getImageModel(modelId);
    const price = getImageModelPrice(modelId, input.quality, input.size);
    return { modelId, model, price };
  });
  // A photo tool has a price row but is no model a caller may pick.
  const unavailable = targetPlans.filter(
    (plan) => !plan.model || plan.model.disabledReason !== null || !plan.price ||
      !imagePhotoToolAdmitted(plan.modelId, { photoTools: input.photoTools, hasPhoto: Boolean(input.editSource) })
  );
  if (unavailable.length > 0) {
    throw new ChatAccessError(
      400,
      "IMAGE_OPTION_NOT_SUPPORTED",
      "The requested image model, quality or size is not supported.",
      undefined,
      { unsupportedModels: unavailable.map((plan) => plan.modelId) }
    );
  }
  const edit = input.editSource ?? null;
  if (edit) {
    if (!imageEditEnabled()) {
      throw new ChatAccessError(403, "IMAGE_EDIT_DISABLED", "Image editing is not enabled.");
    }
    const cannotEdit = targetPlans.filter((plan) => !imageModelSupportsEdit(plan.modelId));
    if (cannotEdit.length > 0) {
      throw new ChatAccessError(
        400,
        "IMAGE_OPTION_NOT_SUPPORTED",
        "The requested image model cannot edit an image.",
        undefined,
        { unsupportedModels: cannotEdit.map((plan) => plan.modelId) }
      );
    }
  }
  const resolvedTargets = targetPlans.map((plan) => ({
    modelId: plan.modelId,
    model: plan.model!,
    price: plan.price!,
    // What this target charges: the option's fixed price, plus the edit
    // surcharge that carries the photo's input budget (0 marks an edit that
    // would break the per-credit ceiling, refused below).
    credits: edit ? (imageEditCredits(plan.model!, plan.price!) ?? 0) : plan.price!.credits,
    editPricing: edit ? imageEditPricing(plan.modelId) : null,
  }));
  const overCeiling = resolvedTargets.filter((target) => target.credits <= 0);
  if (overCeiling.length > 0) {
    throw new ChatAccessError(
      400,
      "IMAGE_OPTION_NOT_SUPPORTED",
      "The requested image model cannot edit at this price.",
      undefined,
      { unsupportedModels: overCeiling.map((target) => target.modelId) }
    );
  }
  if (input.expectedCredits !== undefined &&
      resolvedTargets.reduce((total, target) => total + target.credits, 0) !== input.expectedCredits) {
    throw new ChatAccessError(409, "IMAGE_PRICE_CHANGED", "The image price has changed. Get a new quote.");
  }
  const stale = stalePricingVersions(
    input.expectedPricingVersions,
    (modelId) => getImageModel(modelId)?.pricingVersion ?? null
  );
  if (stale.length > 0) {
    throw new ChatAccessError(
      409,
      "IMAGE_PRICE_CHANGED",
      "The price of a selected image model changed. Reload to see the current price.",
      undefined,
      { changedModels: stale }
    );
  }
  const totalCredits = resolvedTargets.reduce(
    (sum, target) => sum + target.credits,
    0
  );

  const promptTokens = estimatePromptTokens(input.prompt);
  if (promptTokens > IMAGE_PROMPT_MAX_TOKENS) {
    throw new ChatAccessError(
      400,
      "IMAGE_PROMPT_TOO_LONG",
      `The prompt exceeds the ${IMAGE_PROMPT_MAX_TOKENS}-token limit.`,
      undefined,
      { maxTokens: IMAGE_PROMPT_MAX_TOKENS, estimatedTokens: promptTokens }
    );
  }
  // A model billed by its provider's own prompt tokens has a hard byte cap the
  // estimate cannot give (lib/directRasterModels.ts). `maxTokens` restates the
  // cap as the estimate the message shows for this prompt.
  const overBytes = promptOverByteLimit(input.prompt, resolvedTargets.map((target) => target.model.provider));
  if (overBytes) {
    throw new ChatAccessError(
      400,
      "IMAGE_PROMPT_TOO_LONG",
      `The prompt exceeds the ${overBytes.maxBytes}-byte limit of a selected model.`,
      undefined,
      {
        maxTokens: Math.max(1, Math.floor((promptTokens * overBytes.maxBytes) / overBytes.promptBytes)),
        estimatedTokens: promptTokens,
        ...overBytes,
        limitedModels: resolvedTargets
          .filter((target) => directRasterPromptByteLimit(target.model.provider) !== null)
          .map((target) => target.modelId),
      }
    );
  }

  const replay = await readGroupByIdempotencyKey(
    input.userId,
    input.idempotencyKey
  );
  if (replay) return replay;

  // Worst-case cost per target, then summed per provider: budgets are
  // per-provider pools (policy §8), so two OpenAI targets draw from one.
  const targetCosts = new Map<string, number>();
  for (const target of resolvedTargets) {
    const cost = edit
      ? maxImageEditRequestCostMicroUsd(target.model, target.price)
      : maxImageRequestCostMicroUsd(target.model, target.price);
    if (cost === null) {
      // Unreachable while the registry keeps unbounded models disabled; the
      // check stays because a fixed price without a finite worst case is the
      // one thing that must never reach a provider.
      throw new ChatAccessError(
        400,
        "IMAGE_OPTION_NOT_SUPPORTED",
        "The requested image model is not available for requests.",
        undefined,
        { unsupportedModels: [target.modelId] }
      );
    }
    targetCosts.set(target.modelId, cost);
  }
  const costByProvider = new Map<string, number>();
  for (const target of resolvedTargets) {
    costByProvider.set(
      target.model.provider,
      (costByProvider.get(target.model.provider) ?? 0) +
        targetCosts.get(target.modelId)!
    );
  }

  // Floor-clamped effective limits per provider; a null means that
  // provider's configuration is unusable and the whole request fails closed.
  const budgetByProvider = new Map<string, { day: number; month: number }>();
  for (const provider of costByProvider.keys()) {
    const limits = resolveImageProviderBudget(process.env, {
      provider: provider as ImageModelProvider,
    }).limits;
    if (!limits) {
      throw new ChatAccessError(
        503,
        "PROVIDER_BUDGET_EXHAUSTED",
        "Image generation is temporarily unavailable.",
        300,
        {
          provider,
          limitLayer: "operational_guardrail",
          internalReason: "image_provider_budget_env_missing",
        }
      );
    }
    budgetByProvider.set(provider, limits);
  }

  const scope = imageConcurrencyScope(input.userId);
  const leaseId = randomUUID();
  const ttlSeconds = resolveLeaseTtlSeconds();

  try {
    const created = await prisma.$transaction(async (tx) => {
      await lockCreditAccount(tx, input.userId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope.key}))`;
      // A peer panel may have committed this same group while we waited for
      // the account lock. Reuse it before checking leases or charging budgets.
      const committed = await tx.imageGenerationGroup.findUnique({
        where: { userId_groupIdempotencyKey: { userId: input.userId, groupIdempotencyKey: input.idempotencyKey } },
        select: { id: true },
      });
      if (committed) return null;
      await sweepExpiredLeasesForScopes(tx, { subjectKey: scope.key });

      const activeLeases = await countActiveLeases(tx, scope);
      if (activeLeases + 1 > scope.limit) {
        throw new ChatAccessError(
          429,
          scope.errorCode,
          "An image is already being generated. Wait for it to finish.",
          5,
          {
            limitLayer: scope.limitLayer,
            limitScope: scope.limitScope,
            activeRequests: activeLeases,
            resetAt: futureIso(new Date(now.getTime() + 5_000), now),
          }
        );
      }

      for (const [provider, providerCost] of costByProvider) {
        const providerBudget = budgetByProvider.get(provider)!;
        for (const window of [
        {
          period: "provider-cost-day",
          start: usagePeriodStart("day", now),
          limit: providerBudget.day,
        },
        {
          period: "provider-cost-month",
          start: usagePeriodStart("month", now),
          limit: providerBudget.month,
        },
      ]) {
        const charged = await incrementUsageBucket(
          tx,
          imageProviderBudgetKey(provider),
          window.period,
          window.start,
          window.limit,
          providerCost
        );
        if (!charged) {
          throw new ChatAccessError(
            503,
            "PROVIDER_BUDGET_EXHAUSTED",
            "Image generation is temporarily unavailable.",
            300,
            {
              provider,
              limitLayer: "operational_guardrail",
              resetAt: futureIso(
                window.period === "provider-cost-day"
                  ? new Date(window.start.getTime() + 86_400_000)
                  : usageMonthlyResetAt(now),
                now
              ),
              internalRequiredCostMicroUsd: providerCost,
              internalLimitCostMicroUsd: window.limit,
            }
          );
        }
        }
      }

      let conversationId = input.conversationId ?? null;
      if (conversationId) {
        const conversation = await tx.conversation.findUnique({
          where: { id: conversationId },
          select: { userId: true, kind: true, temporaryExpiresAt: true },
        });
        if (!conversation || conversation.userId !== input.userId) {
          throw new ChatAccessError(
            404,
            "CONVERSATION_NOT_FOUND",
            "Conversation not found."
          );
        }
        // An expired temporary Chat is deleted by the sweep, generations and
        // images with it: a new paid generation would be started only to be lost.
        if (isTemporaryConversationExpired(conversation.temporaryExpiresAt, now)) {
          throw new ChatAccessError(410, TEMPORARY_CHAT_EXPIRED, "This temporary chat has ended.");
        }
        if (
          !isImageConversationKind(conversation.kind) &&
          !(input.chatTurnHost === true && isChatConversationKind(conversation.kind))
        ) {
          throw new ChatAccessError(
            409,
            CONVERSATION_KIND_NOT_SUPPORTED,
            "This conversation does not support image generation."
          );
        }
      } else {
        // An image-workspace conversation is listed, so it counts against the conversation quota like any
        // other the person makes. A Studio run is not: it writes its request message in this same transaction
        // (onReserved, or the photo binder), which hides the row from the list
        // (STUDIO_RUN_CONVERSATION, lib/conversationProduct.ts). Studio always passes one of the two.
        const hiddenStudioRun =
          input.onReserved !== undefined ||
          (input.editSource !== undefined && "bindAttachment" in input.editSource);
        if (!hiddenStudioRun) await assertConversationCapacity(tx, input.userId);
        const conversation = await createConversation(
          tx,
          {
            userId: input.userId,
            title: input.prompt.trim().slice(0, 30) || "New image",
            // Image conversations are Studio, decided here rather than
            // derived from `kind` later: the product exists in the data
            // before it has a surface, which is what spares a backfill when
            // /studio opens (decision record v1.2, decision 2).
            productKey: STUDIO_PRODUCT_KEY,
            selectedModels: "[]",
            disabledPanels: "[]",
          },
          { id: true }
        );
        conversationId = conversation.id;
      }

      const dayWindow = await getUserDayWindow(tx, input.userId, now);
      const subjectKey = getUserChatUsageKey(input.userId);
      const monthStart = usagePeriodStart("month", now);
      const monthLimit = Math.max(0, Math.trunc(plan.monthlyMessageLimit));
      const dayLimit = Math.max(0, Math.trunc(plan.dailyMessageLimit));

      const monthlyUsed = await readUsageBucketCount(
        tx,
        subjectKey,
        "month",
        monthStart
      );
      const dailyRemaining =
        dayLimit > 0
          ? dayLimit -
            (await readUsageBucketCount(tx, subjectKey, "day", dayWindow.start))
          : null;

      const purchased = await tx.creditLot.aggregate({
        where: {
          userId: input.userId,
          status: "active",
          remainingCredits: { gt: 0 },
          OR: [{ nonExpiring: true }, { expiresAt: { gt: now } }],
        },
        _sum: { remainingCredits: true },
      });

      const allocation = getChatCreditAllocation({
        requiredCredits: totalCredits,
        monthlyPlanCreditsRemaining: Math.max(0, monthLimit - monthlyUsed),
        dailyPlanCreditsRemaining: dailyRemaining,
        purchasedCreditsRemaining: purchased._sum.remainingCredits ?? 0,
      });

      if (allocation.balanceInsufficient) {
        throw new ChatAccessError(
          402,
          "CREDIT_BALANCE_INSUFFICIENT",
          "Not enough credits for this image.",
          undefined,
          {
            requiredCredits: totalCredits,
            availableCredits: allocation.totalCreditsAvailableNow,
            resetAt: futureIso(usageMonthlyResetAt(now), now),
          }
        );
      }
      if (allocation.dailyPlanGuardrailBlocked) {
        throw new ChatAccessError(
          429,
          "PLAN_DAILY_CREDIT_LIMIT_REACHED",
          "Daily plan credits are exhausted.",
          Math.max(
            1,
            Math.ceil((dayWindow.end.getTime() - now.getTime()) / 1000)
          ),
          // Rolled forward whole days rather than clamped to a few seconds:
          // this is a daily boundary, and a stale one (a stored time zone
          // moved, a DST shift) resets a day later, not in a moment.
          { resetAt: safeDailyResetAt(dayWindow.end, now).toISOString() }
        );
      }

      if (allocation.planReservedCredits > 0) {
        // Recorded even without a daily limit: the bucket is also the
        // "used today" counter, and refundPlanCredits returns it either way.
        const dayCharged = await incrementUsageBucket(
          tx,
          subjectKey,
          "day",
          dayWindow.start,
          dailyPlanCreditBucketLimit(dayLimit),
          allocation.planReservedCredits
        );
        if (!dayCharged) {
          throw new ChatAccessError(
            409,
            "CONCURRENT_RESERVATION_CONFLICT",
            "Another request is reserving credits. Try again.",
            2,
            { conflictScope: "daily_plan_credits" }
          );
        }
        const monthCharged = await incrementUsageBucket(
          tx,
          subjectKey,
          "month",
          monthStart,
          monthLimit,
          allocation.planReservedCredits
        );
        if (!monthCharged) {
          throw new ChatAccessError(
            409,
            "CONCURRENT_RESERVATION_CONFLICT",
            "Another request is reserving credits. Try again.",
            2,
            { conflictScope: "monthly_plan_credits" }
          );
        }
      }

      // Plan and add-on credits were allocated for the group as a whole;
      // each target takes its own slice so settlement and refunds stay per
      // attempt (policy §11).
      let planCreditsLeft = allocation.planReservedCredits;
      let addOnCreditsLeft = allocation.addOnCreditsRequired;
      let addOnCreditsHeld = 0;
      let fundedCostHeld = 0;
      const slices: Array<{
        generationId: string;
        planShare: number;
        addOnShare: number;
        maxCost: number;
        fundedCost: number;
        entries: AddOnCreditReservationEntry[];
      }> = [];
      for (const [index, target] of resolvedTargets.entries()) {
        const isLast = index === resolvedTargets.length - 1;
        // The last target absorbs the rounding remainder so the per-target
        // slices always sum back to exactly what was allocated.
        const planShare = isLast
          ? planCreditsLeft
          : Math.min(
              planCreditsLeft,
              Math.round(
                (allocation.planReservedCredits * target.credits) /
                  totalCredits
              )
            );
        planCreditsLeft -= planShare;
        const addOnShare = isLast
          ? addOnCreditsLeft
          : Math.min(addOnCreditsLeft, target.credits - planShare);
        addOnCreditsLeft -= addOnShare;

        const maxCost = targetCosts.get(target.modelId)!;
        const fundedCost =
          addOnShare > 0
            ? Math.ceil((maxCost * addOnShare) / target.credits)
            : 0;
        const targetGenerationId = randomUUID();
        // Each target reserves its add-on credits under its own reservation
        // id. The lot payload stored on its row is then exactly what it took,
        // so its settlement or refund never reaches a sibling's share, and
        // the ledger's reserve rows carry the id its settle rows will.
        let entries: AddOnCreditReservationEntry[] = [];
        if (addOnShare > 0) {
          try {
            entries = await reserveAddOnCredits(tx, {
              userId: input.userId,
              reservationId: reservationIdFor(targetGenerationId),
              credits: addOnShare,
              fundedCostMicroUsd: fundedCost,
              now,
            });
          } catch (error) {
            // Earlier targets already hold part of the balance in this
            // transaction; the refusal reports what the user actually has.
            if (error instanceof AddOnCreditError) {
              throw new AddOnCreditError(
                error.code,
                error.availableCredits + addOnCreditsHeld,
                error.availableFundedCostMicroUsd + fundedCostHeld
              );
            }
            throw error;
          }
          addOnCreditsHeld += addOnShare;
          fundedCostHeld += fundedCost;
        }
        slices.push({
          generationId: targetGenerationId,
          planShare,
          addOnShare,
          maxCost,
          fundedCost,
          entries,
        });
      }

      const editReference = edit && ("bindAttachment" in edit
        ? { attachmentId: await edit.bindAttachment(tx, conversationId) }
        : edit);
      await input.onReserved?.(tx, conversationId);
      const group = await tx.imageGenerationGroup.create({
        data: {
          userId: input.userId,
          conversationId,
          groupIdempotencyKey: input.idempotencyKey,
        },
        select: { id: true },
      });

      const createdTargets: ImageGenerationTargetResult[] = [];

      for (const [index, target] of resolvedTargets.entries()) {
        const {
          generationId: targetGenerationId,
          planShare,
          addOnShare,
          maxCost: targetMaxCost,
          fundedCost: targetFundedCost,
          entries,
        } = slices[index];

        const targetRow = await tx.imageGenerationTarget.create({
          data: {
            groupId: group.id,
            provider: target.model.provider,
            modelId: target.modelId,
          },
          select: { id: true },
        });

        const generation = await tx.imageGeneration.create({
          data: {
            id: targetGenerationId,
            userId: input.userId,
            conversationId,
            // Only the first attempt carries the request key: the unique is
            // (userId, idempotencyKey) and a group has one request identity.
            idempotencyKey:
              index === 0 ? input.idempotencyKey : `${input.idempotencyKey}:${index}`,
            prompt: input.prompt,
            preset: PRESET_BY_QUALITY[input.quality],
            size: input.size,
            quality: input.quality,
            provider: target.model.provider,
            modelId: target.modelId,
            leaseId,
            groupId: group.id,
            targetId: targetRow.id,
          },
          select: { id: true, conversationId: true, status: true },
        });
        await tx.imageGenerationTarget.update({
          where: { id: targetRow.id },
          data: { currentGenerationId: generation.id },
        });

        await tx.imageCreditReservation.create({
          data: {
            id: reservationIdFor(targetGenerationId),
            userId: input.userId,
            generationId: targetGenerationId,
            conversationId,
            preset: PRESET_BY_QUALITY[input.quality],
            quality: input.quality,
            size: input.size,
            provider: target.model.provider,
            modelId: target.modelId,
            groupId: group.id,
            targetId: targetRow.id,
            identitySource: "recorded",
            reservedCredits: target.credits,
            planReservedCredits: planShare,
            addOnReservedCredits: addOnShare,
            reservedCostMicroUsd: BigInt(targetMaxCost),
            reservedFundedCostMicroUsd: BigInt(targetFundedCost),
            // The version of the model this target was priced by, not one
            // global string: a price change to any model would otherwise
            // start a new version for every model's reservations.
            pricingVersion: target.model.pricingVersion,
            costSource: "fixed_estimate",
            pricingSnapshot: {
              credits: target.credits,
              outputCostMicroUsd: target.price.outputCostMicroUsd,
              maxRequestCostMicroUsd: targetMaxCost,
              promptTokenLimit: IMAGE_PROMPT_MAX_TOKENS,
              provider: target.model.provider,
              modelId: target.modelId,
              // What the provider call may send; checked again before the call.
              executionProfile: imageExecutionProfile(target.model),
              resolutionOption: optionForLegacyImageSize(input.size),
              thinkingCapMicroUsd: target.model.priceVerification.thinkingCapMicroUsd,
              // The measured token bound this price rests on, frozen like the
              // price: settlement reads it here, never the live table a deploy
              // may have changed since.
              // From the code table or the operator's confirmed terms
              // (ImageModelBillingTerms), whichever priced this model.
              measuredNonImageBound: imageMeasuredOutputLimitBound(target.model),
              // An edit: which photo, and the image-input budget its
              // surcharge bought. Read by the executor and by a retry.
              ...(editReference && target.editPricing
                ? {
                    edit: {
                      ...editReference,
                      surchargeCredits: target.editPricing.surchargeCredits,
                      inputBudgetMicroUsd: target.editPricing.inputBudgetMicroUsd,
                      // Null for a photo billed per edit rather than per token.
                      inputMaxTokens: target.editPricing.inputTokens?.maxTokens ?? null,
                      inputUsdPerMillionTokens:
                        target.editPricing.inputTokens?.usdPerMillionTokens ?? null,
                      inputMaxEdgePx: IMAGE_EDIT_INPUT_MAX_EDGE_PX,
                    },
                  }
                : {}),
            },
            // The lots this target's own add-on reservation took, so crash
            // recovery settles or refunds exactly this target's share.
            reservationPayload: entries as unknown as Prisma.InputJsonValue,
          },
        });

        createdTargets.push({
          targetId: targetRow.id,
          modelId: target.modelId,
          provider: target.model.provider,
          generationId: generation.id,
          status: generation.status,
          reservedCredits: target.credits,
        });
      }

      const generation = {
        id: createdTargets[0].generationId,
        conversationId: conversationId!,
        status: createdTargets[0].status,
        groupId: group.id,
        targets: createdTargets,
      };

      await insertLeases(tx, [
        {
          id: leaseId,
          subjectKey: scope.key,
          ipKey: null,
          modelId: IMAGE_LEASE_MODEL_ID,
          admissionId: null,
          claimedAt: now,
          expiresAt: new Date(now.getTime() + ttlSeconds * 1_000),
        },
      ]);

      return generation;
    });

    if (!created) {
      const winner = await readGroupByIdempotencyKey(input.userId, input.idempotencyKey);
      if (winner) return winner;
      throw new ChatAccessError(409, "IMAGE_REQUEST_CONFLICT", "The image request changed. Try again.");
    }
    return {
      generationId: created.id,
      groupId: created.groupId,
      conversationId: created.conversationId,
      status: created.status,
      reservedCredits: totalCredits,
      targets: created.targets,
      reused: false,
    };
  } catch (error) {
    if (error instanceof AddOnCreditError) {
      throw new ChatAccessError(
        402,
        error.code === "ADDON_COST_ALLOWANCE_INSUFFICIENT"
          ? "CREDIT_COST_ALLOWANCE_INSUFFICIENT"
          : "CREDIT_BALANCE_INSUFFICIENT",
        "Not enough purchased credits for this image.",
        undefined,
        {
          availableCredits: error.availableCredits,
          resetAt: futureIso(usageMonthlyResetAt(now), now),
        }
      );
    }
    // Idempotency race: the transaction that lost the (userId,
    // idempotencyKey) unique race rolled back completely (lease, buckets and
    // ledger included). The loser answers with the winner's state instead of
    // an error -- policy section 5.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      // The loser of the race reads the winner's whole group -- either
      // unique (group key or first generation key) can be the one that
      // tripped, and both identify the same request.
      const winner = await readGroupByIdempotencyKey(
        input.userId,
        input.idempotencyKey
      );
      if (winner) return winner;
    }
    throw error;
  }
};

const refundPlanCredits = async (
  tx: Prisma.TransactionClient,
  userId: string,
  planReservedCredits: number,
  reservedAt: Date
) => {
  if (planReservedCredits <= 0) return;
  const subjectKey = getUserChatUsageKey(userId);
  const dayWindow = await getUserDayWindow(tx, userId, reservedAt);
  for (const window of [
    { period: "day", start: dayWindow.start },
    { period: "month", start: usagePeriodStart("month", reservedAt) },
  ]) {
    await tx.$executeRaw`
      UPDATE "ChatUsageBucket"
      SET "count" = GREATEST(0, "count" - ${planReservedCredits}), "updatedAt" = NOW()
      WHERE "key" = ${subjectKey} AND "period" = ${window.period} AND "periodStart" = ${window.start}
    `;
  }
};

/**
 * Return a reservation's unspent provider cost to the bucket it was taken
 * from.
 *
 * `provider` is not optional and has no default on purpose. This refund used
 * to be hard-wired to the OpenAI key, from when OpenAI was the only image
 * provider; once v2 made the reservation side per-provider
 * (`imageProviderBudgetKey(provider)` at admission) the two halves stopped
 * agreeing. Every xAI and fal settlement credited OpenAI's bucket, so OpenAI
 * under-counted its own spend -- reaching its ceiling later than it should --
 * while xAI and fal kept their worst-case reservation forever and reached
 * theirs earlier. `GREATEST(0, ...)` kept the numbers legal the whole time.
 * Found on 2026-08-16 from a 12,000 microUSD gap between OpenAI's month bucket
 * and its settled total, four generations after the flag was turned on.
 *
 * A caller that cannot name the provider must not fall back to a constant: an
 * unmatched key updates no row, leaving the reservation's worst case standing,
 * which over-counts that provider and is the safe direction for a guardrail.
 * Crediting the wrong provider is not.
 */
export const refundProviderBudget = async (
  tx: Prisma.TransactionClient,
  provider: string,
  amountMicroUsd: number,
  reservedAt: Date
) => {
  if (amountMicroUsd <= 0) return;
  const budgetKey = imageProviderBudgetKey(provider);
  for (const window of [
    { period: "provider-cost-day", start: usagePeriodStart("day", reservedAt) },
    {
      period: "provider-cost-month",
      start: usagePeriodStart("month", reservedAt),
    },
  ]) {
    await tx.$executeRaw`
      UPDATE "ChatUsageBucket"
      SET "count" = GREATEST(0, "count" - ${amountMicroUsd}), "updatedAt" = NOW()
      WHERE "key" = ${budgetKey} AND "period" = ${window.period} AND "periodStart" = ${window.start}
    `;
  }
};

/**
 * What a failed request that reached a measured-bound model cost: its
 * non-image tokens, the prompt (as reported, or its whole budget when not),
 * and every image it billed -- by its image tokens where reported, otherwise
 * by the images it carried. Null for any other model, and when the response's
 * count is unknown -- the reservation is then kept as it stands.
 */
export const failureIncurredCostMicroUsd = (
  snapshot: unknown,
  billed: {
    nonImageBillableTokens: number | null | undefined;
    /** Image tokens the response billed; null or absent when not reported. */
    imageTokens?: number | null;
    /** Images the response carried: 1 delivered, 0 or several on a refusal. */
    imageCount: number;
    inputTokens?: number;
  } | undefined
): number | null => {
  if (!billed) return null;
  const nonImage = measuredNonImageCostMicroUsd(snapshot, billed.nonImageBillableTokens);
  if (nonImage === null) return null;
  const image = billedImageCostMicroUsd(snapshot, billed.imageTokens, billed.imageCount);
  if (image === null) return null;
  const prompt =
    typeof billed.inputTokens === "number" && billed.inputTokens > 0
      ? promptCostMicroUsd(billed.inputTokens)
      : IMAGE_PROMPT_BUDGET_MICRO_USD;
  return nonImage + prompt + image;
};

/**
 * What a failed request cost past its whole reservation, by the provider's own
 * report: a refused or unstored answer is still billed, and a failure keeps
 * the reservation charged, so only the part above it is missing. 0 when
 * nothing was reported.
 */
export const failureReportedOverageMicroUsd = (
  reservedCostMicroUsd: number,
  reportedCostMicroUsd: number | null | undefined
): number =>
  typeof reportedCostMicroUsd === "number" && Number.isFinite(reportedCostMicroUsd)
    ? Math.max(0, reportedCostMicroUsd - reservedCostMicroUsd)
    : 0;

/** Adds spend the reservation did not hold to the windows it was reserved in. */
export const chargeProviderBudgetOverage = async (
  tx: Prisma.TransactionClient,
  provider: string,
  amountMicroUsd: number,
  reservedAt: Date
) => {
  if (amountMicroUsd <= 0) return;
  const budgetKey = imageProviderBudgetKey(provider);
  for (const window of [
    { period: "provider-cost-day", start: usagePeriodStart("day", reservedAt) },
    { period: "provider-cost-month", start: usagePeriodStart("month", reservedAt) },
  ]) {
    // An upsert with no limit: spend already happened, so it is recorded even
    // where it passes the budget, and a missing row is created rather than
    // the overage being dropped.
    await tx.$executeRaw`
      INSERT INTO "ChatUsageBucket" ("key", "period", "periodStart", "count", "updatedAt")
      VALUES (${budgetKey}, ${window.period}, ${window.start}, ${amountMicroUsd}, NOW())
      ON CONFLICT ("key", "period", "periodStart")
      DO UPDATE SET "count" = "ChatUsageBucket"."count" + ${amountMicroUsd}, "updatedAt" = NOW()
    `;
  }
};

const parseReservationPayload = (
  payload: Prisma.JsonValue
): AddOnCreditReservationEntry[] =>
  Array.isArray(payload)
    ? payload.filter(
        (entry): entry is AddOnCreditReservationEntry =>
          !!entry &&
          typeof entry === "object" &&
          typeof (entry as { lotId?: unknown }).lotId === "string" &&
          Number.isSafeInteger((entry as { credits?: unknown }).credits)
      )
    : [];

/**
 * Gives a reservation's user credits back: the plan buckets it incremented and
 * the purchased-credit lots it reserved. Never the provider budget -- whether
 * that is released depends on whether the provider may have been called, which
 * only the caller knows. Call it only after winning the reservation's
 * `reserved -> settling` claim, inside the same transaction.
 */
const refundReservedUserCredits = async (
  tx: Prisma.TransactionClient,
  userId: string,
  reservation: {
    id: string;
    planReservedCredits: number;
    reservationPayload: Prisma.JsonValue;
    createdAt: Date;
  }
) => {
  await refundPlanCredits(
    tx,
    userId,
    reservation.planReservedCredits,
    reservation.createdAt
  );
  const entries = parseReservationPayload(reservation.reservationPayload);
  if (entries.length > 0) {
    await settleAddOnCredits(tx, {
      userId,
      reservationId: reservation.id,
      entries,
      settledCredits: 0,
      settledFundedCostMicroUsd: 0,
      outcome: "failed",
    });
  }
};

const finalizeFailure = async (input: {
  generationId: string;
  failurePhase: ImageGenerationFailurePhase;
  publicErrorCode: string;
  internalErrorDetail?: string;
  providerRequestId?: string | null;
  /**
   * What the failed attempt sent, prompt excluded. A failure is exactly when
   * someone needs to know what was asked for, so it is snapshotted on the
   * losing path too, not only the winning one.
   */
  providerRequestParams?: Record<string, unknown> | null;
  /**
   * Whether the reserved provider budget should be released. False on every
   * path where the provider was actually called (moderation blocks and
   * provider errors still cost money Tomverse absorbs -- policy section 5);
   * true when the provider was never reached or the cost is provably gone.
   */
  releaseProviderBudget: boolean;
  /**
   * What a reached provider billed, for a model priced on a measured token
   * bound (Google direct): its non-image tokens, and whether an image came
   * back -- a response refused without one, or a delivered image whose
   * storage or settlement then failed. Where that cost passes the whole
   * reservation, the provider budget is charged the difference.
   */
  billed?: {
    nonImageBillableTokens: number | null | undefined;
    /** Image tokens the response billed; null or absent when not reported. */
    imageTokens?: number | null;
    /** Images the response carried: 1 delivered, 0 or several on a refusal. */
    imageCount: number;
    inputTokens?: number;
  };
  /** The request's cost as the provider reported it, where a reached provider reports one. */
  reportedCostMicroUsd?: number | null;
  /**
   * Whether this caller may also claim a row already in `settling`, and on
   * what grounds. Omitted means no -- the ordinary failure paths must never
   * take a row another settler is holding.
   *
   * - `"owned"`: this process made the settling claim and its settlement
   *   transaction then rolled back. It still owns the row, so there is
   *   nothing to wait for.
   * - a `Date`: reclaim only a row untouched since then. The sweep's grounds:
   *   it cannot know who holds the row, so it waits out any transaction that
   *   could still be open (STALE_IMAGE_SETTLING_AFTER_MS).
   *
   * Either way the reservation's own `reserved -> settling` claim below is
   * what keeps the money exactly-once: a settlement that already committed
   * moved the reservation out of `reserved` in the same transaction that
   * moved the generation out of `settling`, so it cannot be settled twice.
   */
  reclaimSettling?: "owned" | Date;
}) => {
  const claimed = await prisma.imageGeneration.updateMany({
    where: {
      id: input.generationId,
      ...(input.reclaimSettling
        ? {
            OR: [
              { status: { in: ["pending", "processing"] } },
              {
                status: "settling",
                ...(input.reclaimSettling === "owned"
                  ? {}
                  : { updatedAt: { lt: input.reclaimSettling } }),
              },
            ],
          }
        : { status: { in: ["pending", "processing"] } }),
    },
    data: { status: "settling" },
  });
  if (claimed.count === 0) return false;

  const generation = await prisma.imageGeneration.findUnique({
    where: { id: input.generationId },
    select: { userId: true, leaseId: true, createdAt: true },
  });
  if (!generation?.userId) return false;

  await prisma.$transaction(async (tx) => {
    await lockCreditAccount(tx, generation.userId);
    const reservationClaim = await tx.imageCreditReservation.updateMany({
      where: { generationId: input.generationId, status: "reserved" },
      data: { status: "settling" },
    });
    if (reservationClaim.count > 0) {
      const reservation = await tx.imageCreditReservation.findUnique({
        where: { generationId: input.generationId },
      });
      if (reservation) {
        await refundReservedUserCredits(tx, generation.userId, reservation);
        const incurredCostMicroUsd = input.releaseProviderBudget
          ? null
          : failureIncurredCostMicroUsd(reservation.pricingSnapshot, input.billed);
        const failureOverageMicroUsd = input.releaseProviderBudget ? 0 : Math.max(
          incurredCostMicroUsd === null
            ? 0
            : Math.max(0, incurredCostMicroUsd - Number(reservation.reservedCostMicroUsd)),
          failureReportedOverageMicroUsd(Number(reservation.reservedCostMicroUsd), input.reportedCostMicroUsd)
        );
        if (input.releaseProviderBudget) {
          await refundProviderBudget(
            tx,
            reservation.provider,
            Number(reservation.reservedCostMicroUsd),
            reservation.createdAt
          );
        } else if (failureOverageMicroUsd > 0) {
          await chargeProviderBudgetOverage(tx, reservation.provider, failureOverageMicroUsd, reservation.createdAt);
        }
        await tx.imageCreditReservation.update({
          where: { id: reservation.id },
          data: {
            status: "settled",
            outcome: "failed",
            settledCredits: 0,
            settledCostMicroUsd: input.releaseProviderBudget
              ? BigInt(0)
              : reservation.reservedCostMicroUsd + BigInt(failureOverageMicroUsd),
            settledFundedCostMicroUsd: BigInt(0),
            refundedAt: new Date(),
            settledAt: new Date(),
            providerRequestId: input.providerRequestId ?? undefined,
          },
        });
      }
    }
    await tx.imageGeneration.update({
      where: { id: input.generationId },
      data: {
        status: "failed",
        failurePhase: input.failurePhase,
        publicErrorCode: input.publicErrorCode,
        internalErrorDetail: input.internalErrorDetail?.slice(0, 1_000),
        providerRequestId: input.providerRequestId ?? undefined,
        providerRequestParams: toJsonSnapshot(input.providerRequestParams),
        failedAt: new Date(),
      },
    });
  });

  if (generation.leaseId) {
    await releaseChatRequestLease(generation.leaseId, {
      reason: `image_${input.failurePhase}`,
      subjectScope: "image_user",
    });
  }
  return true;
};

const sha256Hex = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

/**
 * Narrows an audit snapshot to Prisma's JSON input type without widening it to
 * `any`. Round-tripping through JSON is also what guarantees the stored value
 * is serialisable at all -- a body that cannot be represented is dropped here
 * rather than throwing inside the settlement transaction.
 */
const toJsonSnapshot = (
  params: Record<string, unknown> | null | undefined
): Prisma.InputJsonValue | undefined => {
  if (!params) return undefined;
  try {
    return JSON.parse(JSON.stringify(params)) as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
};

/**
 * The per-image output cost this reservation was actually priced at.
 *
 * Returns null rather than a default when the snapshot cannot supply it. The
 * caller must then use the reserved worst case and report the gap: a zero here
 * would understate the cost ledger and over-release the provider budget, and
 * both failures are invisible in the numbers they corrupt.
 */
export const reservationOutputCostMicroUsd = (
  snapshot: unknown
): number | null => {
  if (!snapshot || typeof snapshot !== "object") return null;
  const value = (snapshot as { outputCostMicroUsd?: unknown }).outputCostMicroUsd;
  // Zero is rejected on purpose rather than accepted as a number. No image
  // costs nothing, so a zero here is the same corrupt value the `?? 0` this
  // replaces used to invent -- taking it would reproduce the bug through a
  // different door.
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
};

/**
 * What the images a response billed cost, at the reservation's per-image
 * price: in units of the frozen tokens-per-image where the response reported
 * image tokens, otherwise per image it carried. Null when an image was billed
 * and the reservation has no per-image price to put on it.
 */
export const billedImageCostMicroUsd = (
  snapshot: unknown,
  imageTokens: number | null | undefined,
  imageCount: number
): number | null => {
  const perImageTokens = (snapshot as { measuredNonImageBound?: { imageTokensPerImage?: unknown } | null } | null)
    ?.measuredNonImageBound?.imageTokensPerImage;
  const byTokens =
    typeof imageTokens === "number" &&
    imageTokens >= 0 &&
    typeof perImageTokens === "number" &&
    Number.isFinite(perImageTokens) &&
    perImageTokens > 0;
  if (byTokens ? imageTokens === 0 : !(imageCount > 0)) return 0;
  const perImage = reservationOutputCostMicroUsd(snapshot);
  if (perImage === null) return null;
  return byTokens ? Math.ceil((perImage * (imageTokens as number)) / (perImageTokens as number)) : perImage * imageCount;
};

/** The measured bound the reservation was priced on, or null (none, or an older snapshot). */
const frozenMeasuredBound = (snapshot: unknown): { textOutputUsdPerMTok: number } | null => {
  const bound = (snapshot as { measuredNonImageBound?: unknown } | null)?.measuredNonImageBound;
  const rate = (bound as { textOutputUsdPerMTok?: unknown } | null)?.textOutputUsdPerMTok;
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? { textOutputUsdPerMTok: rate } : null;
};

/**
 * What the non-image billable tokens of a response cost, for a reservation of
 * a model priced on a measured token bound (Google direct, at its text output
 * rate). Null for any other model, and when no count was reported.
 */
export const measuredNonImageCostMicroUsd = (snapshot: unknown, nonImageBillableTokens: unknown): number | null => {
  const bound = frozenMeasuredBound(snapshot);
  if (!bound || typeof nonImageBillableTokens !== "number" || !(nonImageBillableTokens >= 0)) return null;
  // Tokens times USD per million tokens is micro-USD.
  return Math.ceil(nonImageBillableTokens * bound.textOutputUsdPerMTok);
};

/**
 * The thinking cost to settle, and null (settle the whole reservation) when
 * the snapshot predates the cap being recorded.
 *
 * A flat per-request surcharge (fal's high thinking) is owed by the request
 * itself, so it settles at the reserved cap -- which the judge admits only at
 * or above that surcharge -- whether or not the response reports a thinking
 * count. fal reports none, and reading that as zero
 * settles 80,000 for an image fal bills at 82,000 (policy section 16.8),
 * releasing the difference back to the provider budget. fal answers per
 * endpoint, read from the endpoint the reservation froze: one that bills no
 * thinking (Qwen Image 3) settles zero, and every other fal case -- including
 * an older snapshot that names no endpoint, which was Nano Banana 2's --
 * settles the cap, because fal's zero count proves nothing. A Google model
 * priced on the measured output-limit bound settles the cap too: with the
 * thinking level omitted it reports zero thinking and bills its reasoning
 * text inside the output count (measured 2026-11-12), so a zero proves nothing
 * there either. Any other provider settles zero when it reported no thinking
 * and the reserved cap when it did: no image provider here has a verified
 * per-token thinking price to settle less.
 */
export const settledThinkingCostMicroUsd = (
  snapshot: unknown,
  thinkingTokens: number,
  nonImageBillableTokens?: number | null
): number | null => {
  const record = snapshot as {
    thinkingCapMicroUsd?: unknown;
    provider?: unknown;
    executionProfile?: { apiModelId?: unknown } | null;
  } | null;
  const cap = record?.thinkingCapMicroUsd;
  const reservedCap = typeof cap === "number" && Number.isFinite(cap) && cap >= 0 ? cap : null;
  // A reservation priced on a measured bound says so itself; the live table
  // is not consulted, so a deploy between the two cannot settle it at zero.
  const billing = frozenMeasuredBound(snapshot)
    ? "per_token_within_output_limit"
    : imageThinkingBilling(record?.provider, record?.executionProfile?.apiModelId);
  if (billing === "flat_per_request") return reservedCap;
  if (billing === "per_token_within_output_limit") {
    // The cap, or what the response actually billed when that is more: the
    // bound is measured, not documented, so a response past it settles its
    // real cost and the provider budget sees it.
    const incurred = measuredNonImageCostMicroUsd(snapshot, nonImageBillableTokens);
    return reservedCap === null ? null : Math.max(reservedCap, incurred ?? 0);
  }
  if (record?.provider === "fal") return billing === "not_billed" ? 0 : reservedCap;
  if (!(thinkingTokens > 0)) return 0;
  return reservedCap;
};

const parseSize = (size: string): { width: number; height: number } => {
  const [width, height] = size.split("x").map((value) => Number(value));
  return { width: width || 0, height: height || 0 };
};

/**
 * The processing step, claim-based so any executor (the post-response kick,
 * a future dedicated worker, or the reconciliation sweep) can run it and
 * exactly one wins each transition. Never throws: every failure path ends
 * in finalizeFailure, which refunds and releases deterministically.
 */
export const processImageGeneration = async (
  generationId: string
): Promise<void> => {
  // A model added at runtime exists only in the resolved catalogue.
  await refreshImageModelCatalog();
  const claimed = await prisma.imageGeneration.updateMany({
    where: { id: generationId, status: "pending" },
    data: { status: "processing", startedAt: new Date() },
  });
  if (claimed.count === 0) return;

  const generation = await prisma.imageGeneration.findUnique({
    where: { id: generationId },
  });
  if (!generation) return;

  // A runtime model edited after this reservation would be called with a
  // request the reservation did not price: refund instead of calling it.
  const reservation = await prisma.imageCreditReservation.findUnique({
    where: { generationId },
    select: { pricingSnapshot: true },
  });
  const drift = imageExecutionDrift(reservation?.pricingSnapshot, getImageModel(generation.modelId));
  if (drift) {
    await finalizeFailure({
      generationId,
      failurePhase: "model_profile_changed",
      publicErrorCode: "IMAGE_GENERATION_FAILED",
      internalErrorDetail: drift,
      releaseProviderBudget: true,
    });
    return;
  }

  // An edit sends the photo its reservation names. A photo that is gone or
  // unreadable fails before the provider is reached, so everything is returned.
  const editReference = storedImageEditSource(reservation?.pricingSnapshot);
  let editImage: ImageEditInput | undefined;
  if (editReference) {
    try {
      editImage = await loadImageEditInput({
        userId: generation.userId,
        conversationId: generation.conversationId,
        ...editReference,
      });
    } catch (error) {
      await finalizeFailure({
        generationId,
        failurePhase: "edit_source_unavailable",
        publicErrorCode: "IMAGE_GENERATION_FAILED",
        internalErrorDetail:
          error instanceof ImageEditSourceError ? error.message : String(error).slice(0, 500),
        releaseProviderBudget: true,
      });
      return;
    }
  }

  const ttlSeconds = resolveLeaseTtlSeconds();
  const heartbeat = generation.leaseId
    ? setInterval(() => {
        void touchChatRequestLease(generation.leaseId as string, ttlSeconds);
      }, leaseHeartbeatIntervalMs(ttlSeconds))
    : null;
  heartbeat?.unref?.();

  // Kept outside the try: a failure after the provider answered still reports
  // what it billed.
  let answered: Awaited<ReturnType<typeof generateImageWithProvider>> | undefined;
  try {
    let result;
    try {
      result = await generateImageWithProvider({
        prompt: generation.prompt,
        size: generation.size as ImageSize,
        quality: generation.quality as ImageQuality,
        modelId: generation.modelId,
        ...(editImage ? { editImage } : {}),
      });
    } catch (error) {
      const providerError =
        error instanceof ImageProviderError
          ? error
          : new ImageProviderError("provider_failed", String(error));
      await finalizeFailure({
        generationId,
        failurePhase: providerError.failurePhase,
        publicErrorCode:
          providerError.failurePhase === "provider_moderation_rejected"
            ? "IMAGE_MODERATION_BLOCKED"
            : "IMAGE_GENERATION_FAILED",
        internalErrorDetail: providerError.message,
        providerRequestId: providerError.providerRequestId,
        providerRequestParams: providerError.requestParams,
        // The provider was reached (or unreachable in a way that may still
        // have billed); keep the budget charge -- conservative direction.
        releaseProviderBudget: false,
        reportedCostMicroUsd: providerError.reportedCostMicroUsd,
        billed: {
          nonImageBillableTokens: providerError.nonImageBillableTokens,
          imageTokens: providerError.billedImageTokens,
          imageCount: providerError.billedImageCount,
        },
      });
      return;
    }
    answered = result;

    const originalKey = imageAssetR2Key({
      userId: generation.userId,
      conversationId: generation.conversationId,
      generationId,
      role: "original",
    });
    try {
      // The provider's bytes go to R2 untouched: no normalization, no
      // re-encode -- C2PA/SynthID provenance survives (policy section 9).
      // Store what the provider actually returned, unmodified (policy §9/§12).
      await writeR2Object(originalKey, result.imageBytes, result.mimeType);
    } catch (error) {
      await prisma.imageAssetCleanup
        .createMany({
          data: [{ r2Key: originalKey, reason: "storage_rollback" }],
          skipDuplicates: true,
        })
        .catch(() => undefined);
      await finalizeFailure({
        generationId,
        failurePhase: "original_storage_failed",
        publicErrorCode: "IMAGE_GENERATION_FAILED",
        internalErrorDetail: String(error).slice(0, 500),
        providerRequestId: result.providerRequestId,
        providerRequestParams: result.requestParams,
        releaseProviderBudget: false,
        // This path settles its own failure and returns, so the outer catch never sees the answer.
        reportedCostMicroUsd: result.reportedCostMicroUsd,
        billed: {
          nonImageBillableTokens: result.nonImageBillableTokens,
          imageTokens: result.billedImageTokens,
          imageCount: 1,
          inputTokens: result.inputTokens,
        },
      });
      return;
    }

    // The bytes' own header wins over the requested size. `parseSize` only
    // reads the legacy `WxH` string, which describes what OpenAI was asked
    // for -- it is not what another provider returns for the same resolution
    // tier (policy section 12.1), and it is the fallback only so a header
    // this parser could not read still leaves the asset row complete.
    const requestedSize = parseSize(generation.size);
    const width = result.outputWidth ?? requestedSize.width;
    const height = result.outputHeight ?? requestedSize.height;
    try {
      await prisma.imageAsset.create({
        data: {
          generationId,
          role: "original",
          status: "ready",
          r2Key: originalKey,
          mimeType: result.mimeType,
          width,
          height,
          byteSize: result.imageBytes.byteLength,
          sha256: sha256Hex(result.imageBytes),
        },
      });
    } catch (error) {
      // The bytes are in R2 and no row names them: the conversation was deleted
      // under this run, cascading the generation away, or the write failed.
      // The deletion's own tombstones came from the rows it saw, so nothing
      // else would ever remove the object. Checked first, because a create
      // that reported failure may still have committed, and a tombstone on a
      // key a row names deletes a live original.
      const recorded = await prisma.imageAsset
        .findUnique({ where: { r2Key: originalKey }, select: { id: true } })
        .catch(() => undefined);
      if (recorded === null) {
        await prisma.imageAssetCleanup
          .createMany({
            data: [{ r2Key: originalKey, reason: "storage_rollback" }],
            skipDuplicates: true,
          })
          .catch(() => undefined);
      }
      throw error;
    }

    // Thumbnail is a derived asset: its failure never demotes the original
    // (policy section 9). Derivation re-encodes on purpose -- only the
    // original carries provenance.
    const thumbKey = imageAssetR2Key({
      userId: generation.userId,
      conversationId: generation.conversationId,
      generationId,
      role: "thumbnail",
    });
    try {
      const sharp = (await import("sharp")).default;
      const thumbBytes = await sharp(result.imageBytes)
        .resize(512, 512, { fit: "inside" })
        .webp({ quality: 80 })
        .toBuffer();
      await writeR2Object(thumbKey, thumbBytes, "image/webp");
      const thumbMeta = await sharp(thumbBytes).metadata();
      await prisma.imageAsset.create({
        data: {
          generationId,
          role: "thumbnail",
          status: "ready",
          r2Key: thumbKey,
          mimeType: "image/webp",
          width: thumbMeta.width ?? 0,
          height: thumbMeta.height ?? 0,
          byteSize: thumbBytes.byteLength,
          sha256: sha256Hex(thumbBytes),
          provenancePreserved: false,
        },
      });
    } catch (error) {
      // The row records the key the thumbnail *will* occupy, not a
      // `.thumb-failed` sentinel for an object nobody wrote. `status` already
      // says it is not there; inventing a second key made the deletion sweep
      // tombstone an object that never existed, and left the repair with no
      // row to fill in -- it would have had to create a second thumbnail row
      // for the same generation.
      await prisma.imageAsset
        .create({
          data: {
            generationId,
            role: "thumbnail",
            status: "failed",
            r2Key: thumbKey,
            mimeType: "image/webp",
            width: 0,
            height: 0,
            byteSize: 0,
            sha256: "",
            provenancePreserved: false,
            thumbnailRetryCount: 1,
          },
        })
        .catch(() => undefined);
      console.error("Image thumbnail derivation failed:", error);
    }

    const settleClaim = await prisma.imageGeneration.updateMany({
      where: { id: generationId, status: "processing" },
      data: { status: "settling" },
    });
    if (settleClaim.count === 0) return;

    await prisma.$transaction(async (tx) => {
      await lockCreditAccount(tx, generation.userId);
      const reservationClaim = await tx.imageCreditReservation.updateMany({
        where: { generationId, status: "reserved" },
        data: { status: "settling" },
      });
      if (reservationClaim.count === 0) return;
      const reservation = await tx.imageCreditReservation.findUnique({
        where: { generationId },
      });
      if (!reservation) return;

      // The settled cost comes from the price this reservation was made at,
      // not from whatever the table says now. Re-reading the live table meant
      // a deploy landing between reservation and settlement rewrote the
      // recorded cost of a request that had already been priced -- and, once
      // a second model exists, it meant reading gpt-image-2's flat table for
      // an image another provider produced.
      const snapshotOutputCost = reservationOutputCostMicroUsd(
        reservation.pricingSnapshot
      );
      if (snapshotOutputCost === null) {
        // Never zero. A missing snapshot cost would under-report the ledger
        // and over-release the provider budget, silently. The reserved
        // worst-case is used instead -- wrong in the conservative direction --
        // and the gap is reported rather than absorbed.
        console.error(
          JSON.stringify({
            event: "image_settlement_snapshot_cost_missing",
            generationId,
            reservationId: reservation.id,
            provider: generation.provider,
            modelId: generation.modelId,
            pricingVersion: reservation.pricingVersion,
            timestamp: new Date().toISOString(),
          })
        );
      }
      // Thinking has no per-token price here, so a request that thought -- or
      // one whose pinned thinking level carries a flat surcharge -- is settled
      // at the thinking cap the reservation held, never at zero.
      const thinkingCost = settledThinkingCostMicroUsd(
        reservation.pricingSnapshot,
        result.thinkingTokens,
        result.nonImageBillableTokens
      );
      // An edit's photo is billed as image input at the rate it was sold at.
      const imageInputTokens = result.imageInputTokens;
      const editInputCost = settledEditInputCostMicroUsd(
        reservation.pricingSnapshot,
        imageInputTokens
      );
      // Against the budget this job was sold with, not the live constant.
      const soldBudgetTokens =
        (reservation.pricingSnapshot as { edit?: { inputMaxTokens?: unknown } } | null)?.edit
          ?.inputMaxTokens;
      if (
        typeof soldBudgetTokens === "number" &&
        typeof imageInputTokens === "number" &&
        imageInputTokens > soldBudgetTokens
      ) {
        console.error(
          JSON.stringify({
            event: "image_edit_input_over_budget",
            generationId,
            modelId: generation.modelId,
            imageInputTokens,
            budgetTokens: soldBudgetTokens,
            timestamp: new Date().toISOString(),
          })
        );
      }
      // A photo billed per edit has no token count to check; where the
      // provider reports the request's cost, it is checked against what the
      // edit reserved for output and photo together.
      const editBudget = (reservation.pricingSnapshot as { edit?: { inputBudgetMicroUsd?: unknown } } | null)
        ?.edit?.inputBudgetMicroUsd;
      const reportedOverage = reportedEditOverageMicroUsd(snapshotOutputCost, editBudget, result.reportedCostMicroUsd);
      if (reportedOverage > 0) {
        console.error(
          JSON.stringify({
            event: "image_edit_input_over_budget",
            generationId,
            modelId: generation.modelId,
            reportedCostMicroUsd: result.reportedCostMicroUsd,
            reservedMicroUsd: (result.reportedCostMicroUsd as number) - reportedOverage,
            timestamp: new Date().toISOString(),
          })
        );
      }
      // A measured-bound model billed by image tokens: more than one image's
      // worth (a working sketch, a second image) is spend past the price, and
      // the provider budget has to see it. Zero for every other model.
      const extraImageCost =
        snapshotOutputCost === null || !frozenMeasuredBound(reservation.pricingSnapshot)
          ? 0
          : Math.max(
              0,
              (billedImageCostMicroUsd(reservation.pricingSnapshot, result.billedImageTokens, 1) ?? snapshotOutputCost) -
                snapshotOutputCost
            );
      const countedCostMicroUsd =
        snapshotOutputCost === null || thinkingCost === null || editInputCost === null
          ? null
          : snapshotOutputCost +
            extraImageCost +
            // Reported past the price: the provider budget sees what was actually billed.
            reportedOverage +
            promptCostMicroUsd(result.inputTokens) +
            editInputCost +
            thinkingCost;
      // A generation whose provider reports the request's cost (MiniMax, from its
      // token usage) settles at no less than that report.
      const reportedGenerationOverage =
        countedCostMicroUsd === null || typeof editBudget === "number"
          ? 0
          : reportedGenerationOverageMicroUsd(countedCostMicroUsd, result.reportedCostMicroUsd);
      if (reportedGenerationOverage > 0) {
        console.error(
          JSON.stringify({
            event: "image_reported_cost_over_price",
            generationId,
            modelId: generation.modelId,
            reportedCostMicroUsd: result.reportedCostMicroUsd,
            countedCostMicroUsd,
            timestamp: new Date().toISOString(),
          })
        );
      }
      const actualCostMicroUsd =
        countedCostMicroUsd === null
          ? Number(reservation.reservedCostMicroUsd)
          : countedCostMicroUsd + reportedGenerationOverage;

      const entries = parseReservationPayload(reservation.reservationPayload);
      if (entries.length > 0) {
        await settleAddOnCredits(tx, {
          userId: generation.userId,
          reservationId: reservation.id,
          entries,
          settledCredits: reservation.addOnReservedCredits,
          settledFundedCostMicroUsd: Number(
            reservation.reservedFundedCostMicroUsd
          ),
          outcome: "completed",
        });
      }
      // Fixed success price: plan buckets keep their full increment. The
      // provider budget trues up to actual incurred cost like chat does.
      const budgetDifference =
        Number(reservation.reservedCostMicroUsd) - actualCostMicroUsd;
      if (budgetDifference > 0) {
        await refundProviderBudget(
          tx,
          reservation.provider,
          budgetDifference,
          reservation.createdAt
        );
      } else if (budgetDifference < 0) {
        // Spent past the reservation (a measured bound that did not hold):
        // the provider budget is charged the difference, so it still stops
        // the provider once the day's or month's money is gone.
        await chargeProviderBudgetOverage(
          tx,
          reservation.provider,
          -budgetDifference,
          reservation.createdAt
        );
      }
      await tx.imageCreditReservation.update({
        where: { id: reservation.id },
        data: {
          status: "settled",
          outcome: "completed",
          settledCredits: reservation.reservedCredits,
          settledCostMicroUsd: BigInt(Math.max(0, actualCostMicroUsd)),
          settledFundedCostMicroUsd: reservation.reservedFundedCostMicroUsd,
          settledAt: new Date(),
          providerRequestId: result.providerRequestId ?? undefined,
        },
      });
      await tx.imageGeneration.update({
        where: { id: generationId },
        data: {
          status: "succeeded",
          completedAt: new Date(),
          providerRequestId: result.providerRequestId ?? undefined,
          // Null when the header could not be read: absent is a fact, an
          // inferred number would contradict the file it describes.
          outputWidth: result.outputWidth,
          outputHeight: result.outputHeight,
          providerRequestParams: toJsonSnapshot(result.requestParams),
        },
      });
      await tx.conversation.update({
        where: { id: generation.conversationId },
        data: { updatedAt: new Date() },
      });
    });
  } catch (error) {
    // `reclaimSettling: "owned"` because this catch also covers the settlement
    // transaction rolling back, and that claim was made outside it: without
    // this the row stays in `settling` with its credits reserved, refused by
    // the very failure path meant to refund them and skipped by the sweep.
    await finalizeFailure({
      generationId,
      failurePhase: "provider_failed",
      publicErrorCode: "IMAGE_GENERATION_FAILED",
      internalErrorDetail: String(error).slice(0, 500),
      releaseProviderBudget: false,
      reclaimSettling: "owned",
      // Set only once the provider answered with an image; the settlement that
      // would have charged its overage rolled back with this failure.
      ...(answered
        ? {
            reportedCostMicroUsd: answered.reportedCostMicroUsd,
            billed: {
              nonImageBillableTokens: answered.nonImageBillableTokens,
              imageTokens: answered.billedImageTokens,
              imageCount: 1,
              inputTokens: answered.inputTokens,
            },
          }
        : {}),
    }).catch(() => undefined);
    reportOperationalIncident({
      code: "IMAGE_GENERATION_PROCESSING_FAILED",
      title: "Image generation processing failed unexpectedly",
      error,
      severity: "error",
      cooldownMs: 15 * 60 * 1_000,
      context: { component: "image-generation-service", generationId },
    });
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (generation.leaseId) {
      await releaseChatRequestLease(generation.leaseId, {
        reason: "image_generation_finished",
        subjectScope: "image_user",
      }).catch(() => undefined);
    }
  }
};

export type ImageStaleRecoveryOptions = {
  /**
   * Runs the re-driven attempts once the sweep has answered, inside the
   * caller's own budget -- the maintenance route passes `after`. Used only
   * while IMAGE_PENDING_REDRIVE_ENABLED is `on`. Absent or switched off,
   * nothing is re-driven or marked and a pending row is refunded on the stale
   * window as before: a sweep that will not run the work must not leave it
   * waiting.
   */
  scheduleRedrive?: (run: () => Promise<void>) => void;
};

/**
 * The re-drive arm: run a `pending` generation whose executor died before
 * claiming it, instead of refunding it.
 *
 * Safe because a pending row's provider was never called -- the claim into
 * `processing` precedes the call -- and because the re-drive goes through the
 * same conditional claim as every executor, so a merely slow one and the
 * sweep cannot both call the provider or both settle.
 *
 * At most once per row. The mark is the reservation's `reconciledAt`, which
 * nothing else writes for an image reservation; the conditional update that
 * sets it is what a second sweep loses. A marked row the re-drive never
 * claimed is refunded a stale window later by the refund arm.
 */
const redrivePendingImageGenerations = async (
  now: Date,
  limit: number,
  staleBefore: Date,
  redriveOldest: Date,
  schedule: (run: () => Promise<void>) => void
): Promise<number> => {
  const candidates = await prisma.imageGeneration.findMany({
    where: {
      status: "pending",
      updatedAt: {
        lt: new Date(now.getTime() - IMAGE_PENDING_REDRIVE_AFTER_MS),
        gte: redriveOldest,
      },
      // A target queued behind a live sibling is waiting for its own executor,
      // which has the budget for it; the maintenance route's does not.
      target: {
        group: {
          targets: {
            none: {
              generations: {
                some: {
                  status: { in: ["processing", "settling"] },
                  updatedAt: { gte: staleBefore },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { updatedAt: "asc" },
    take: limit,
    select: { id: true, groupId: true },
  });

  const groups = new Map<string, string[]>();
  let marked = 0;
  for (const candidate of candidates) {
    if (marked >= IMAGE_PENDING_REDRIVE_MAX_PER_SWEEP) break;
    // Only a reservation still holding the credits is run: a row without one
    // would be an image nobody pays for, and the refund arm closes it instead.
    // A mark that fails leaves its row unmarked for the next sweep, and does
    // not cost the rows already marked their run.
    const mark = await prisma.imageCreditReservation
      .updateMany({
        where: { generationId: candidate.id, status: "reserved", reconciledAt: null },
        data: { reconciledAt: now },
      })
      .catch(() => ({ count: 0 }));
    if (mark.count === 0) continue;
    marked += 1;
    groups.set(candidate.groupId, [...(groups.get(candidate.groupId) ?? []), candidate.id]);
  }
  if (marked === 0) return 0;

  try {
    schedule(async () => {
      // Each group at its own per-provider job cap, all at once, so a small
      // batch starts immediately rather than queueing behind itself.
      await Promise.all(
        [...groups.values()].map((ids) =>
          processImageGenerationGroup(ids).catch((error) =>
            console.error("Image generation re-drive failed:", {
              errorName: error instanceof Error ? error.name : "UnknownError",
            })
          )
        )
      );
    });
  } catch (error) {
    // The rows stay marked and pending, so the refund arm returns their
    // credits a stale window from now rather than anything running twice.
    console.error("Image generation re-drive could not be scheduled:", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
  return marked;
};

/**
 * Which stale pending rows the refund arm may take while a re-drive is
 * possible: only those no re-drive will run. Its one re-drive was scheduled a
 * whole stale window ago and never claimed it, it is too old to run, or its
 * reservation no longer holds credits to run it with. Anything else is left to
 * the re-drive arm.
 */
const pendingRowsNoRedriveWillTake = async (
  rows: readonly { id: string; updatedAt: Date }[],
  staleBefore: Date,
  redriveOldest: Date
): Promise<Set<string>> => {
  if (rows.length === 0) return new Set();
  const reservations = new Map(
    (
      await prisma.imageCreditReservation.findMany({
        where: { generationId: { in: rows.map((row) => row.id) } },
        select: { generationId: true, status: true, reconciledAt: true },
      })
    ).map((reservation) => [reservation.generationId, reservation])
  );
  return new Set(
    rows
      .filter((row) => {
        const reservation = reservations.get(row.id);
        return (
          !reservation ||
          reservation.status !== "reserved" ||
          row.updatedAt < redriveOldest ||
          (reservation.reconciledAt !== null && reservation.reconciledAt < staleBefore)
        );
      })
      .map((row) => row.id)
  );
};

/**
 * The stale recovery promised in PR 2, in two arms.
 *
 * Re-drive (redrivePendingImageGenerations above): a `pending` row is run
 * once instead of refunded, when IMAGE_PENDING_REDRIVE_ENABLED is `on` (off by
 * default) and the caller can schedule it. Otherwise this is the sweep from
 * before the re-drive: nothing is marked and every stale pending row is
 * refunded.
 *
 * Refund: a generation still in a live status past its window has lost its
 * executor. A `processing` or `settling` one may already have reached the
 * provider, so it is failed and refunded and never run again -- an unknown
 * outcome is not retried blindly. A `pending` one is refunded only when no
 * re-drive will take it. The settling claim inside finalizeFailure makes this
 * race-safe against a worker that is merely slow.
 */
export const reconcileStaleImageGenerations = async (
  now = new Date(),
  limit = 25,
  options: ImageStaleRecoveryOptions = {}
): Promise<{
  examined: number;
  refunded: number;
  settlementStranded: number;
  /** Pending generations handed to a re-drive by this sweep. */
  redriven: number;
}> => {
  const staleBefore = new Date(now.getTime() - STALE_IMAGE_GENERATION_AFTER_MS);
  const settlingStaleBefore = new Date(
    now.getTime() - STALE_IMAGE_SETTLING_AFTER_MS
  );
  const redriveOldest = new Date(now.getTime() - IMAGE_PENDING_REDRIVE_MAX_AGE_MS);
  // Read once per sweep, so both arms below see the same answer: switched off,
  // neither the re-drive nor the refund arm's pending filter runs.
  const scheduleRedrive = imagePendingRedriveEnabled()
    ? options.scheduleRedrive
    : undefined;
  // First, so a row it marks now is one the refund arm below leaves alone.
  const redriven = scheduleRedrive
    ? await redrivePendingImageGenerations(
        now,
        limit,
        staleBefore,
        redriveOldest,
        scheduleRedrive
      ).catch((error) => {
        console.error("Image generation re-drive sweep failed:", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
        return 0;
      })
    : 0;
  const stale = await prisma.imageGeneration.findMany({
    where: {
      OR: [
        {
          status: { in: ["pending", "processing"] },
          updatedAt: { lt: staleBefore },
        },
        // `settling` is included on its own longer window. Leaving it out is
        // what made the state a trap: the claim into `settling` is made
        // outside the settlement transaction, so any rollback stranded the row
        // there with its credits reserved -- and this sweep, the only thing
        // that refunds an abandoned generation, could not see it.
        { status: "settling", updatedAt: { lt: settlingStaleBefore } },
      ],
    },
    orderBy: { updatedAt: "asc" },
    take: limit,
    select: { id: true, status: true, updatedAt: true },
  });
  // Unreadable means no pending row is refunded this sweep: waiting one more
  // sweep costs minutes, while refunding a row a re-drive is about to run
  // loses the request it was meant to save.
  const refundablePending = scheduleRedrive
    ? await pendingRowsNoRedriveWillTake(
        stale.filter((generation) => generation.status === "pending"),
        staleBefore,
        redriveOldest
      ).catch(() => new Set<string>())
    : null;
  let refunded = 0;
  let settlementStranded = 0;
  for (const generation of stale) {
    if (
      generation.status === "pending" &&
      refundablePending &&
      !refundablePending.has(generation.id)
    ) {
      continue;
    }
    const stranded = generation.status === "settling";
    const finalized = await finalizeFailure({
      generationId: generation.id,
      // A stranded settlement is not a lost executor: the provider answered
      // and the ledger write for its answer was lost. Saying so is what sends
      // an operator to the database rather than to the provider's status page.
      failurePhase: stranded ? "settlement_failed" : "stale_job_reconciled",
      publicErrorCode: "IMAGE_GENERATION_FAILED",
      // The executor died at an unknown point; the provider may have been
      // called, so the budget charge stays (conservative).
      releaseProviderBudget: false,
      reclaimSettling: settlingStaleBefore,
    }).catch(() => false);
    if (finalized) {
      refunded += 1;
      if (stranded) settlementStranded += 1;
    }
  }
  if (settlementStranded > 0) {
    // Distinct from a dead worker, and worth waking someone for: every one of
    // these is a settlement transaction that failed after the provider was
    // paid, so the cost is real and the credits had to be given back.
    reportOperationalIncident({
      code: "IMAGE_SETTLEMENT_STRANDED",
      title: "Image generations were stranded mid-settlement and refunded",
      severity: "error",
      cooldownMs: 15 * 60 * 1_000,
      context: {
        component: "image-generation-service",
        settlementStranded,
      },
    });
  }
  return { examined: stale.length, refunded, settlementStranded, redriven };
};

/**
 * Refunds the user credits of reservations whose generation is gone.
 *
 * Deleting a conversation cascades its generations away and leaves their
 * reservations -- which deliberately have no foreign key, so the financial
 * record survives -- in `reserved`. Every other path that closes one
 * (finalizeFailure, the stale sweep, the success settlement) starts from the
 * generation row, so nothing else could reach it, and the person's plan
 * credits and purchased lots stayed held for good.
 *
 * Exactly once by the claim every settler uses: `reserved -> settling` inside
 * the transaction that closes the row. A settlement that committed first left
 * it `settled`, and one still open holds the row until it does, so this then
 * sees nothing to claim.
 *
 * The provider budget keeps its hold: the generation may have reached the
 * provider before it was deleted -- a live executor keeps running -- so the
 * reservation is recorded as spent, finalizeFailure's rule for an unknown
 * outcome. A reservation with no user left (the account was deleted) has no
 * credits to return and is not touched.
 */
export const refundOrphanedImageCreditReservations = async (
  now = new Date(),
  limit = 25
): Promise<{ examined: number; refunded: number }> => {
  const orphans = await prisma.$queryRaw<
    { id: string; userId: string; generationId: string }[]
  >`
    SELECT r."id", r."userId", r."generationId"
    FROM "ImageCreditReservation" r
    WHERE r."status" = 'reserved'
      AND r."userId" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "ImageGeneration" g WHERE g."id" = r."generationId"
      )
    ORDER BY r."createdAt" ASC
    LIMIT ${limit}
  `;
  let refunded = 0;
  for (const orphan of orphans) {
    const closed = await prisma
      .$transaction(async (tx) => {
        await lockCreditAccount(tx, orphan.userId);
        // A generation id is never reused, so a missing row stays missing;
        // checked again under the lock all the same, before anything moves.
        const generation = await tx.imageGeneration.findUnique({
          where: { id: orphan.generationId },
          select: { id: true },
        });
        if (generation) return false;
        const claim = await tx.imageCreditReservation.updateMany({
          where: { id: orphan.id, status: "reserved" },
          data: { status: "settling" },
        });
        if (claim.count === 0) return false;
        const reservation = await tx.imageCreditReservation.findUniqueOrThrow({
          where: { id: orphan.id },
        });
        await refundReservedUserCredits(tx, orphan.userId, reservation);
        await tx.imageCreditReservation.update({
          where: { id: reservation.id },
          data: {
            status: "settled",
            outcome: "failed",
            settledCredits: 0,
            settledCostMicroUsd: reservation.reservedCostMicroUsd,
            settledFundedCostMicroUsd: BigInt(0),
            refundedAt: now,
            settledAt: now,
            // The generation that would have said why is gone; the record says it.
            lastError: "generation_missing",
          },
        });
        return true;
      })
      .catch((error) => {
        console.error("Orphaned image reservation refund failed:", {
          reservationId: orphan.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
        return false;
      });
    if (closed) refunded += 1;
  }
  return { examined: orphans.length, refunded };
};

/**
 * Run every pending attempt of a group, bounded by each provider's execution
 * concurrency (policy v2 section 7). The two layers are distinct: one
 * workflow slot authorized this group, and this cap is what stops that slot
 * from turning into unbounded provider work. Each attempt still claims
 * itself, so this is safe to run alongside the reconciliation sweep.
 */
export const processImageGenerationGroup = async (
  generationIds: readonly string[]
): Promise<void> => {
  if (generationIds.length === 0) return;
  const rows = await prisma.imageGeneration.findMany({
    where: { id: { in: [...generationIds] } },
    select: { id: true, provider: true },
  });

  const byProvider = new Map<string, string[]>();
  for (const row of rows) {
    const list = byProvider.get(row.provider) ?? [];
    list.push(row.id);
    byProvider.set(row.provider, list);
  }

  await Promise.all(
    [...byProvider.entries()].map(async ([provider, ids]) => {
      const limit = imageProviderJobLimit(provider);
      const queue = [...ids];
      const workers = Array.from(
        { length: Math.min(limit, queue.length) },
        async () => {
          for (let next = queue.shift(); next; next = queue.shift()) {
            // processImageGeneration never throws; a rejection here would
            // mean a bug in the claim itself, and it must not abandon the
            // other attempts of the same group.
            await processImageGeneration(next).catch((error) =>
              console.error("Image generation attempt failed:", {
                errorName: error instanceof Error ? error.name : "UnknownError",
              })
            );
          }
        }
      );
      await Promise.all(workers);
    })
  );
};

export type ImageRetryInput = {
  userId: string;
  targetId: string;
  retryIdempotencyKey: string;
  request?: Request;
  /**
   * Whether a group living in a Tomverse Chat conversation may be retried:
   * the caller's answer to the Chat image switch (Admin › Routing), which a
   * Chat image's paid retry needs as much as its first attempt did. Omitted
   * is no, and such a retry is refused like any chat conversation.
   */
  chatTurnHostAllowed?: boolean;
};

/**
 * Retry one failed target: a NEW attempt under the SAME target, never a new
 * group (policy section 11). A succeeded target is refused -- re-running it
 * would charge twice for a result the user already has. The new reservation
 * and the target's current-attempt pointer move in one transaction.
 */
export const retryImageGenerationTarget = async (
  input: ImageRetryInput,
  now = new Date()
): Promise<ImageGenerationRequestResult> => {
  try {
    await assertImageGenerationEnabled();
  } catch (error) {
    if (error instanceof ImageGenerationDisabledError) {
      throw new ChatAccessError(
        403,
        "IMAGE_GENERATION_DISABLED",
        "Image generation is not enabled."
      );
    }
    throw error;
  }

  await refreshImageModelCatalog();

  // A retry is a fresh attempt against the provider on a fresh reservation, so
  // it is gated exactly like a first request rather than inheriting the
  // permission the original request had.
  await assertUserOperationalAccess(input.userId);

  const target = await prisma.imageGenerationTarget.findUnique({
    where: { id: input.targetId },
    select: {
      id: true,
      groupId: true,
      provider: true,
      modelId: true,
      group: { select: { userId: true, conversationId: true, conversation: { select: { productKey: true, password: true, passwordVersion: true, continuationBridge: { select: { id: true } } } } } },
      currentGeneration: {
        select: {
          id: true,
          status: true,
          prompt: true,
          quality: true,
          size: true,
          attemptNumber: true,
          failurePhase: true,
          internalErrorDetail: true,
          leaseId: true,
        },
      },
    },
  });
  if (!target || target.group.userId !== input.userId) {
    throw new ChatAccessError(
      404,
      "IMAGE_GENERATION_NOT_FOUND",
      "Image generation not found."
    );
  }
  const current = target.currentGeneration;
  const host = target.group.conversation;
  if (host?.password &&
      (!input.request || !hasConversationUnlockGrant(input.request, input.userId, target.group.conversationId!, host.password == null ? null : host.passwordVersion))) {
    throw new ChatAccessError(403, "CONVERSATION_LOCKED", "Unlock this conversation before retrying images.");
  }
  if (!current) {
    throw new ChatAccessError(
      404,
      "IMAGE_GENERATION_NOT_FOUND",
      "Image generation not found."
    );
  }
  if (current.status !== "failed") {
    throw new ChatAccessError(
      409,
      "IMAGE_RETRY_NOT_ALLOWED",
      current.status === "succeeded"
        ? "This model already produced an image."
        : "This model is still generating."
    );
  }

  // Retrying is a fresh request for one model: it goes through the same
  // gates and the same charge as any other, expressed as a 1-model fan-out
  // that lands in the existing group instead of a new one.
  const replay = await prisma.imageGeneration.findFirst({
    where: {
      targetId: target.id,
      retryIdempotencyKey: input.retryIdempotencyKey,
    },
    select: { id: true, status: true, conversationId: true },
  });
  if (replay) {
    const reservation = await prisma.imageCreditReservation.findUnique({
      where: { generationId: replay.id },
      select: { reservedCredits: true },
    });
    return {
      generationId: replay.id,
      groupId: target.groupId,
      conversationId: replay.conversationId,
      status: replay.status,
      reservedCredits: reservation?.reservedCredits ?? 0,
      targets: [
        {
          targetId: target.id,
          modelId: target.modelId,
          provider: target.provider,
          generationId: replay.id,
          status: replay.status,
          reservedCredits: reservation?.reservedCredits ?? 0,
        },
      ],
      reused: true,
    };
  }

  if (!imageFailureRecovery(imageFailurePhase(current.failurePhase, current.internalErrorDetail), current.attemptNumber).retry) {
    throw new ChatAccessError(409, "IMAGE_RETRY_NOT_ALLOWED", "This attempt cannot be retried with the same model.");
  }

  // The retry button shows what the failed attempt reserved, so the retry is
  // bound to that attempt's price version: a price changed in between answers
  // IMAGE_PRICE_CHANGED instead of charging an amount the user was not shown.
  const failedReservation = await prisma.imageCreditReservation.findUnique({
    where: { generationId: current.id },
    select: { pricingVersion: true, pricingSnapshot: true },
  });
  // A failed edit is retried as the same edit, never as a fresh drawing.
  const retryEditSource = storedImageEditSource(failedReservation?.pricingSnapshot);
  const result = await requestImageGeneration(
    {
      userId: input.userId,
      prompt: current.prompt,
      size: current.size as ImageSize,
      quality: current.quality as ImageQuality,
      conversationId: target.group.conversationId,
      idempotencyKey: `retry-${input.retryIdempotencyKey}`.slice(0, 64),
      modelIds: [target.modelId],
      ...(failedReservation
        ? { expectedPricingVersions: { [target.modelId]: failedReservation.pricingVersion } }
        : {}),
      ...(retryEditSource ? { editSource: retryEditSource } : {}),
      // A photo tool's target exists only because its feature admitted it; the
      // id retried is that stored target's, never one the caller sent.
      ...(isImagePhotoTool(target.modelId) ? { photoTools: [target.modelId] } : {}),
      // The retry stays in the conversation its group already lives in. A
      // chat conversation holds a group only through a Chat image turn
      // (lib/chatImageTurn.ts), so its retry keeps that host -- while the
      // Chat image switch is on. For an image conversation this changes
      // nothing.
      chatTurnHost: input.chatTurnHostAllowed === true ||
        (target.group.conversation != null &&
          target.group.conversation.productKey === "review" &&
          target.group.conversation.continuationBridge === null),
    },
    now
  );

  // Re-home the fresh attempt onto the existing target so the group keeps
  // one slot per model and the UI shows the latest attempt in place.
  const freshGenerationId = result.targets[0].generationId;
  const freshTargetId = result.targets[0].targetId;
  await prisma.$transaction(async (tx) => {
    await tx.imageGeneration.update({
      where: { id: freshGenerationId },
      data: {
        groupId: target.groupId,
        targetId: target.id,
        attemptNumber: current.attemptNumber + 1,
        retryOfGenerationId: current.id,
        retryIdempotencyKey: input.retryIdempotencyKey,
      },
    });
    await tx.imageCreditReservation.updateMany({
      where: { generationId: freshGenerationId },
      data: { groupId: target.groupId, targetId: target.id },
    });
    // currentGenerationId is unique: the throwaway target still points at the
    // fresh attempt, so it has to let go before the real target can claim it.
    await tx.imageGenerationTarget.update({
      where: { id: freshTargetId },
      data: { currentGenerationId: null },
    });
    await tx.imageGenerationTarget.update({
      where: { id: target.id },
      data: { currentGenerationId: freshGenerationId },
    });
    // The throwaway target and group the fan-out created for this one model
    // have no attempts left; removing them keeps the group count honest.
    await tx.imageGenerationTarget.delete({ where: { id: freshTargetId } });
    await tx.imageGenerationGroup.delete({ where: { id: result.groupId } });
  });

  return {
    ...result,
    groupId: target.groupId,
    targets: [
      { ...result.targets[0], targetId: target.id },
    ],
  };
};
