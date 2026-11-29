import { adminSessionMaxAgeMs, isAdminOwnerAccount } from "@/lib/adminAuth";
import { readAmuxCardBySourceKey } from "@/lib/amux/cardRead";
import { apiSecurityResponse, consumeApiRateLimit, readLimitedJson } from "@/lib/apiSecurity";
import { requireDesktopBearer } from "@/lib/desktopAuthServer";
import { readLiveDesktopFamilyCreatedAt } from "@/lib/desktopSettingsSessionCore";
import { amuxCardKey, desktopAmuxCard } from "@/lib/desktopAmuxDelegation";
import { DESKTOP_APP_ORIGIN, desktopAmuxDelegationEnabled } from "@/lib/nativeBearerGate";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const notFound = () => Response.json({ error: "Card is unavailable." }, { status: 404, headers });

export async function POST(request: Request) {
  if (!desktopAmuxDelegationEnabled() || request.headers.get("origin") !== DESKTOP_APP_ORIGIN ||
      request.headers.has("cookie")) return notFound();
  const auth = await requireDesktopBearer(request);
  if (!auth.ok) return auth.response;
  try {
    const now = new Date();
    const user = await prisma.user.findUnique({ where: { id: auth.identity.userId }, select: { id: true, email: true, accountStatus: true } });
    if (!user || user.accountStatus !== "active" || !isAdminOwnerAccount(user)) return notFound();
    // Check the real Desktop sign-in on this device. This does not issue an admin console session.
    const signedInAt = await readLiveDesktopFamilyCreatedAt(prisma, auth.identity, now);
    if (!signedInAt || signedInAt > now || now.getTime() - signedInAt.getTime() > adminSessionMaxAgeMs()) return notFound();
    await consumeApiRateLimit(request, user.id, "desktop-amux-card-read", { minute: 10, day: 100 });
    const { card } = await readLimitedJson(request, 1024, z.object({ card: amuxCardKey }).strict());
    const result = await readAmuxCardBySourceKey(card);
    if (result.kind !== "found" || result.card.sourceKey !== card) return notFound();
    const { sourceKey, status, priority, archived, importSource, dependencies } = result.card;
    const readback = desktopAmuxCard.safeParse({ sourceKey, status, priority, archived, sourceVersion: importSource.sourceVersion,
      dependencies: dependencies.flatMap(({ sourceKey }) => amuxCardKey.safeParse(sourceKey).success ? [sourceKey] : []) });
    return readback.success ? Response.json(readback.data, { headers }) : notFound();
  } catch (error) {
    return apiSecurityResponse(error) ?? Response.json({ error: "Card read could not be confirmed." }, { status: 503, headers });
  }
}
