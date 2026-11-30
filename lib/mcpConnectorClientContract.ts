import { discardResponseBody } from "@/lib/discardResponseBody";
import { MCP_PROVIDERS, mcpProvider } from "@/lib/mcpProviderCatalog";
import type { AtlassianMcpVersion } from "@/lib/mcpAtlassianProfile";

export type PluginTool = { name: string; mode: "read" | "confirm"; inputSchema?: Record<string, unknown> };
export type PluginConnection = { id: string; serverId: string; name: string; status: string; catalog: PluginTool[]; grants: PluginTool[]; version: number; scopes?: string[] };
export { PLUGIN_SCOPE_LIMITS } from "@/lib/pluginScopeLimits";
export type PluginServer = { id: string; name: string; auth: "none" | "bearer" | "oauth"; origin: string; custom?: boolean; scopes?: string[]; defaultScopes?: string[]; atlassianVersion?: AtlassianMcpVersion };
export type PluginAction = { id: string; connectionId: string; toolName: string; state: string; arguments: unknown; expiresAt: string };
export type PluginInventory = { enabled: boolean; customEnabled?: boolean; servers: PluginServer[]; connections: PluginConnection[]; invocations: PluginAction[] };
export const EMPTY_PLUGIN_INVENTORY: PluginInventory = { enabled: false, servers: [], connections: [], invocations: [] };
export async function readPluginInventory(signal?: AbortSignal): Promise<PluginInventory | null> {
  const response = await fetch("/api/mcp/connections", { cache: "no-store", signal });
  if (!response.ok) {
    await discardResponseBody(response);
    if (response.status === 401) return null;
    throw new Error("inventory_failed");
  }
  return response.json();
}
export const PLUGIN_PROVIDERS = MCP_PROVIDERS;
export function pluginLogo(name: string): string | undefined {
  return mcpProvider(name)?.logo || undefined;
}
