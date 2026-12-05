// What a provider CLI does with the Desktop's browser server of its run in the "[browser-panel] <url>" scenario: it connects over
// MCP with the headers it was given, opens the page, reads it, clicks #more and reads again. Shared by the fake CLIs (Claude Code,
// Codex and the ACP agent), which differ only in how they are handed the server.
export async function browserPanel(server, pageUrl, clientName) {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const client = new Client({ name: clientName, version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } }));
  const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
  const opened = await client.callTool({ name: "browser_navigate", arguments: { url: pageUrl } });
  const read = await client.callTool({ name: "browser_read", arguments: {} });
  const clicked = await client.callTool({ name: "browser_click", arguments: { selector: "#more" } });
  const after = await client.callTool({ name: "browser_read", arguments: {} });
  await client.close();
  const said = (result) => result.content.map((part) => part.text ?? "").join(" ");
  const text = "Browser page says: " + (/Fixture page marker \d+/.exec(said(read))?.[0] ?? "nothing") + "; after the click: " + (/Second page/.exec(said(after))?.[0] ?? "nothing");
  return { text, tools, opened, clicked };
}
