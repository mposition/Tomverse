import "server-only";

import { hasConversationUnlockGrant } from "@/lib/conversationLock";
import { imageFailurePhase } from "@/lib/imageGenerationStateCore";
import { prisma } from "@/lib/prisma";

export async function readImageActionSource(request: Request, userId: string, generationId: string) {
  const image = await prisma.imageGeneration.findFirst({
    where: { id: generationId, userId, conversation: { userId } },
    select: {
      id: true, conversationId: true, groupId: true, targetId: true,
      status: true, modelId: true, provider: true, prompt: true, quality: true, size: true,
      createdAt: true, failedAt: true, failurePhase: true, publicErrorCode: true,
      attemptNumber: true, internalErrorDetail: true,
      conversation: { select: {
        kind: true, productKey: true, password: true, passwordVersion: true, archivedAt: true,
        continuationBridge: { select: { id: true } },
      } },
      assets: {
        where: { role: "original", status: "ready", deletedAt: null },
        select: { mimeType: true, width: true, height: true },
        take: 1,
      },
      target: { select: {
        currentGenerationId: true,
        group: { select: { groupIdempotencyKey: true, targets: { select: { modelId: true } } } },
      } },
    },
  });
  if (!image || !hasConversationUnlockGrant(
    request, userId, image.conversationId,
    image.conversation.password === null ? null : image.conversation.passwordVersion,
  )) return null;
  return { ...image, failurePhase: imageFailurePhase(image.failurePhase, image.internalErrorDetail) };
}
