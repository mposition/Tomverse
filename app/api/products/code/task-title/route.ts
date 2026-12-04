import { apiSecurityResponse, consumeApiRateLimit, readLimitedJson } from "@/lib/apiSecurity";
import { resolveChatRouteSession } from "@/lib/chatRouteSession";
import { codeTaskTitleInput } from "@/lib/codeTaskTitleContract";
import { desktopCodeTaskTitleEnabled } from "@/lib/nativeBearerGate";
import { generateConversationTitle, recordTitleGenerationUsage } from "@/lib/conversationTitle";
import { DESKTOP_APP_ORIGIN } from "@/lib/desktopReadApiContract";
import { safeErrorMetadata } from "@/lib/providerErrorClassification";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!desktopCodeTaskTitleEnabled() || request.headers.get("origin") !== DESKTOP_APP_ORIGIN) {
    return Response.json({ error: "Not found." }, { status: 404, headers });
  }
  const authentication = await resolveChatRouteSession(request);
  if (authentication.response) return authentication.response;
  const userId = authentication.session?.user?.id;
  if (!userId) return Response.json({ error: "Authentication required." }, { status: 401, headers });

  try {
    await consumeApiRateLimit(request, userId, "conversation-title-generate", { minute: 10, day: 50 });
    const { message } = await readLimitedJson(request, 8 * 1024, codeTaskTitleInput);
    const result = await generateConversationTitle(message);
    if (!result.ok) return Response.json({ title: null }, { headers });
    await recordTitleGenerationUsage(result).catch((error: unknown) => {
      console.error("Code task title usage could not be recorded.", safeErrorMetadata(error));
    });
    return Response.json({ title: result.title }, { headers });
  } catch (error) {
    const security = apiSecurityResponse(error);
    if (security) return security;
    console.error("Code task title generation failed.", safeErrorMetadata(error));
    return Response.json({ title: null }, { headers });
  }
}
