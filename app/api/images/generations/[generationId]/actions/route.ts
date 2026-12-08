import { createHash } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { apiSecurityResponse, assertMessageCapacity, consumeApiRateLimit, readLimitedJson } from "@/lib/apiSecurity";
import { isImageGenerationEnabledCached } from "@/lib/appSettings";
import { chatImageTriageModelId } from "@/lib/chatImageIntent";
import { chatImageTurnContent } from "@/lib/chatImageTurn";
import { CHAT_IMAGE_TURN_CONTENT_PREFIX } from "@/lib/chatImageTurnCore";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { ChatAccessError, chatErrorResponse } from "@/lib/chatSecurity";
import { readImageActionSource } from "@/lib/imageActionSource";
import { imageEditEnabled } from "@/lib/imageEditSource";
import { IMAGE_EDIT_SOURCE_MEDIA_TYPES, imageEditOutputSize, type ImageQuality, type ImageSize } from "@/lib/imageGenerationPricing";
import { processImageGenerationGroup, requestImageGeneration, storedImageEditSource } from "@/lib/imageGenerationService";
import { imageFailureRecovery } from "@/lib/imageGenerationStateCore";
import { chooseDefaultImageQuote } from "@/lib/imageModelRegistry";
import { refreshImageModelCatalog } from "@/lib/modelCatalog";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 968;

type Params = { params: Promise<{ generationId: string }> };
const submitSchema = z.object({
  requestId: z.string().uuid(),
  modelId: z.string().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000).optional(),
  pricingVersion: z.string().min(1).max(120),
  size: z.string().min(1).max(20),
  quality: z.enum(["low", "medium", "high"]),
  credits: z.number().int().positive(),
}).strict();

const imageRequestConflict = () => Response.json({ code: "IMAGE_REQUEST_CONFLICT" }, { status: 409 });

async function readReplay(userId: string, conversationId: string, answerId: string) {
  return prisma.imageGenerationGroup.findFirst({
    where: { userId, conversationId, groupIdempotencyKey: answerId },
    select: {
      id: true,
      targets: { take: 2, select: {
        modelId: true,
        generations: { where: { attemptNumber: 1 }, take: 1, select: {
          id: true, prompt: true, size: true, quality: true,
        } },
      } },
    },
  });
}

async function answerReplay(
  prior: NonNullable<Awaited<ReturnType<typeof readReplay>>>,
  body: z.infer<typeof submitSchema>,
  prompt: string | undefined,
) {
  const [target] = prior.targets;
  const attempt = target?.generations[0];
  if (prior.targets.length !== 1 || target.modelId !== body.modelId || !attempt ||
      attempt.prompt !== prompt || attempt.size !== body.size || attempt.quality !== body.quality) {
    return imageRequestConflict();
  }
  const reservation = await prisma.imageCreditReservation.findUnique({
    where: { generationId: attempt.id }, select: { reservedCredits: true, pricingVersion: true },
  });
  return reservation?.reservedCredits === body.credits && reservation.pricingVersion === body.pricingVersion
    ? Response.json({ groupId: prior.id })
    : imageRequestConflict();
}

async function prepare(req: Request, { params }: Params, submit: boolean) {
  const auth = await resolveChatRouteSession(req);
  if (auth.response) return auth.response;
  const userId = auth.session?.user?.id;
  if (!userId) return Response.json({ code: "AUTH_REQUIRED" }, { status: 401 });
  await consumeApiRateLimit(req, userId, submit ? "image-generation" : "image-action-quote",
    submit ? { minute: 6, day: 500 } : { minute: 60, day: 1_000 });

  const { generationId } = await params;
  const source = await readImageActionSource(req, userId, generationId);
  if (!source) return Response.json({ code: "IMAGE_GENERATION_NOT_FOUND" }, { status: 404 });

  const { conversation } = source;
  const body = submit ? await readLimitedJson(req, 16 * 1024, submitSchema) : null;
  const key = body ? createHash("sha256").update(JSON.stringify([userId, source.id, body.requestId])).digest("hex").slice(0, 48) : null;
  const answerId = key ? `image-${key}` : null;
  const prompt = source.status === "succeeded" ? body?.prompt : source.prompt;
  if (body && answerId) {
    // A previously paid result stays readable after price changes or a hold.
    // The exact original request must match before returning its group.
    const prior = await readReplay(userId, source.conversationId, answerId);
    if (prior) return answerReplay(prior, body, prompt);
  }
  const chat = conversation.kind === "chat" && conversation.productKey === "chat";
  const review = conversation.kind === "chat" && conversation.productKey === "review";
  const editResult = source.status === "succeeded";
  const available = (!conversation.archivedAt && !conversation.continuationBridge &&
    (conversation.kind === "image" || chat || review) &&
    (!chat || Boolean(await chatImageTriageModelId())) && await isImageGenerationEnabledCached());
  if (!available) return Response.json({ code: "IMAGE_GENERATION_DISABLED" }, { status: 403 });
  if (editResult && (review || !source.assets[0] ||
      !IMAGE_EDIT_SOURCE_MEDIA_TYPES.includes(source.assets[0].mimeType))) {
    return Response.json({ code: "IMAGE_EDIT_SOURCE_UNAVAILABLE" }, { status: 409 });
  }
  if (!editResult && (source.status !== "failed" || source.target.currentGenerationId !== source.id ||
      !imageFailureRecovery(source.failurePhase, source.attemptNumber).alternative)) {
    return Response.json({ code: "IMAGE_ALTERNATIVE_NOT_AVAILABLE" }, { status: 409 });
  }
  const prior = editResult ? null : await prisma.imageCreditReservation.findUnique({
    where: { generationId: source.id }, select: { pricingSnapshot: true },
  });
  // Failed edits keep the original attachment or generation. A failed legacy
  // row without its ledger cannot safely be turned into a fresh generation.
  if (!editResult && !prior) return Response.json({ code: "IMAGE_ALTERNATIVE_NOT_AVAILABLE" }, { status: 409 });
  const editSource = editResult ? { sourceGenerationId: source.id } : storedImageEditSource(prior?.pricingSnapshot);
  if (editSource && !imageEditEnabled()) return Response.json({ code: "IMAGE_EDIT_DISABLED" }, { status: 403 });

  const preferred = editResult
    ? imageEditOutputSize(source.assets[0].width, source.assets[0].height)
    : source.size as ImageSize;
  const models = await refreshImageModelCatalog();
  const existing = editResult ? [] : await prisma.imageGenerationTarget.findMany({
    where: { groupId: source.groupId }, select: { modelId: true },
  });
  const quality: ImageQuality = editResult ? "medium" : source.quality as ImageQuality;
  const quotes = models.flatMap(model => {
    if (existing.some(target => target.modelId === model.id)) return [];
    const option = chooseDefaultImageQuote(model, Boolean(editSource), preferred, quality);
    return option ? [{
      modelId: model.id, name: model.name, size: option.size, quality: option.quality,
      credits: option.credits, pricingVersion: model.pricingVersion,
    }] : [];
  });
  return { source, userId, chat, review, editResult, editSource, preferred, quotes, body, answerId, prompt };
}

export async function GET(req: Request, params: Params) {
  try {
    const result = await prepare(req, params, false);
    if (result instanceof Response) return result;
    return Response.json({ preferredSize: result.preferred, quotes: result.quotes },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiSecurityResponse(error) ?? Response.json({ code: "IMAGE_QUOTE_UNAVAILABLE" }, { status: 503 });
  }
}

export async function POST(req: Request, params: Params) {
  try {
    const prepared = await prepare(req, params, true);
    if (prepared instanceof Response) return prepared;
    const { source, userId, chat, review, editResult, editSource, quotes, body, answerId, prompt } = prepared;
    if (!body || !answerId || !prompt) return Response.json({ code: "INVALID_REQUEST" }, { status: 400 });
    const quote = quotes.find(candidate => candidate.modelId === body.modelId);
    if (!quote || quote.pricingVersion !== body.pricingVersion || quote.size !== body.size ||
        quote.quality !== body.quality || quote.credits !== body.credits) {
      return Response.json({ code: "IMAGE_PRICE_CHANGED" }, { status: 409 });
    }
    const answer = chatImageTurnContent(prompt);
    const { groupIdempotencyKey, targets } = source.target.group;
    const panelIndex = targets.map(target => target.modelId).sort().indexOf(source.modelId);
    const answerIdCandidates = review && panelIndex >= 0
      ? [`${groupIdempotencyKey}_${panelIndex}`, groupIdempotencyKey]
      : [groupIdempotencyKey];
    const sourceAnswer = chat || review ? await prisma.message.findFirst({
      where: {
        conversationId: source.conversationId, role: "assistant",
        id: { in: answerIdCandidates }, content: { startsWith: CHAT_IMAGE_TURN_CONTENT_PREFIX },
      },
      select: { modelId: true },
    }) : null;
    // Review restores a transcript by the chat model hosting each panel.
    // The new image model is read from the group and shown on the result card.
    if (review && !sourceAnswer?.modelId) {
      return Response.json({ code: "IMAGE_ALTERNATIVE_NOT_AVAILABLE" }, { status: 409 });
    }
    const result = await requestImageGeneration({
      userId, prompt, size: quote.size, quality: quote.quality,
      modelIds: [quote.modelId], expectedPricingVersions: { [quote.modelId]: quote.pricingVersion },
      expectedCredits: quote.credits, conversationId: source.conversationId,
      idempotencyKey: answerId, chatTurnHost: chat || review,
      ...(editSource ? { editSource } : {}),
      ...(chat || review ? { onReserved: async (tx) => {
        await assertMessageCapacity(tx, userId, source.conversationId, editResult ? 2 : 1,
          Buffer.byteLength(answer, "utf8") + (editResult ? Buffer.byteLength(prompt, "utf8") : 0));
        if (editResult) await tx.message.create({ data: {
          conversationId: source.conversationId, role: "user", content: prompt,
        } });
        await tx.message.create({ data: {
          id: answerId, conversationId: source.conversationId, role: "assistant",
          content: answer, modelId: sourceAnswer?.modelId ?? null,
        } });
      } } : {}),
    });
    if (result.conversationId !== source.conversationId ||
        result.targets.length !== 1 || result.targets[0].modelId !== quote.modelId) {
      throw new ChatAccessError(409, "IMAGE_REQUEST_CONFLICT", "This request belongs to another image.");
    }
    if (result.reused) {
      const prior = await readReplay(userId, source.conversationId, answerId);
      return prior ? answerReplay(prior, body, prompt) : imageRequestConflict();
    }
    const pending = result.targets.filter(target => target.status === "pending").map(target => target.generationId);
    if (pending.length) after(() => processImageGenerationGroup(pending).catch(() => {
      console.error("Image follow-up execution failed", { generationIds: pending });
    }));
    return Response.json({ groupId: result.groupId }, { status: 202 });
  } catch (error) {
    return apiSecurityResponse(error) ?? chatErrorResponse(error) ??
      Response.json({ code: "IMAGE_GENERATION_FAILED" }, { status: 500 });
  }
}
