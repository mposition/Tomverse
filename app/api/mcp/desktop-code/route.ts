import { readLimitedJson } from "@/lib/apiSecurity";
import { desktopMcpRequest } from "@/lib/desktopCodeMcpContract";
import { DESKTOP_APP_ORIGIN, desktopCodeMcpEnabled } from "@/lib/desktopReadApiContract";
import { mcpApi } from "@/lib/mcpConnectorApi";
import { invokeMcpTool } from "@/lib/mcpConnectorExecution";
import { githubScopedModelSchema } from "@/lib/mcpConnectorGitHub";
import { McpConnectorError } from "@/lib/mcpConnectorPolicy";
import { mcpModelSchema } from "@/lib/mcpConnectorSchema";
import { ownMcpConnection, parseMcpGrants } from "@/lib/mcpConnectorStore";
import { mcpServerFor } from "@/lib/mcpCustomServers";

export function POST(request: Request) {
  if (request.headers.get("origin") !== DESKTOP_APP_ORIGIN || !desktopCodeMcpEnabled()) {
    return Response.json({ code: "not_available" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return mcpApi(request, async userId => {
    const { connectionId, action } = await readLimitedJson(request, 9_000, desktopMcpRequest);
    if (action.type === "call") {
      const { status, content, sources } = await invokeMcpTool({
        userId, connectionId, version: action.version, name: action.name, args: action.args,
        signal: request.signal, readOnly: true,
      });
      return { type: "result", status, content, sources: sources.slice(0, 32).flatMap(source =>
        source.url.length <= 2_048 ? [{ ...source, title: source.title?.slice(0, 1_024) }] : []) };
    }
    const row = await ownMcpConnection(userId, connectionId);
    const server = await mcpServerFor(userId, row.serverId);
    const tools = parseMcpGrants(row.grants)
      .filter(grant => grant.mode === "read" && server.readTools.includes(grant.name))
      .map(grant => ({ name: grant.name, inputSchema: githubScopedModelSchema(server, grant.name, mcpModelSchema(grant.inputSchema)) }));
    if (Buffer.byteLength(JSON.stringify(tools)) > 24_000) throw new McpConnectorError("schema_limit");
    return { type: "list", version: row.version, tools };
  });
}
