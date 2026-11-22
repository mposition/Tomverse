export const DESKTOP_APP_ORIGIN = "tomverse://desktop";
export const DESKTOP_CHAT_CAPABILITIES = "/api/products/chat/capabilities";

const ownResourceRead = /^\/api\/(?:conversations|artifacts)\/[A-Za-z0-9_-]{1,128}$/;

export function desktopReadApiRoute(path: string, method: string): boolean {
  return method === "GET" && (path === DESKTOP_CHAT_CAPABILITIES || ownResourceRead.test(path));
}
