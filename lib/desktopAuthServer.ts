import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { DESKTOP_AUTH_CLIENT, DESKTOP_AUTH_VALUE, isDesktopRedirect } from "@/lib/desktopAuthContract";
import { mobileAuthReady } from "@/lib/mobileAccessToken";
import { requireMobileBearer } from "@/lib/mobileAuthRoute";

export const desktopAuthEnabled = () => process.env.TOMVERSE_DESKTOP_AUTH_ENABLED === "true" && mobileAuthReady();

export const desktopLoginContext = {
  clientId: z.literal(DESKTOP_AUTH_CLIENT),
  redirectUri: z.string().max(64).refine(isDesktopRedirect),
  state: z.string().regex(DESKTOP_AUTH_VALUE),
};

export const desktopAuthResponse = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const desktopAuthUnavailable = () => desktopAuthResponse({ ok: false, code: "NOT_AVAILABLE" }, 503);

export async function requireDesktopBearer(request: Request) {
  if (!desktopAuthEnabled()) return { ok: false as const, response: desktopAuthUnavailable() };
  return requireMobileBearer(request, "desktop");
}
