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

// What a provider CLI does with the screen tools of its run in the "[computer-panel]" scenario: it looks at the screen, clicks the
// app on the left of the fixture's screen (a card), then clicks the browser on the right (refused by the host at the point).
export async function computerPanel(server, clientName) {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const client = new Client({ name: clientName, version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } }));
  const tools = (await client.listTools()).tools.map((tool) => tool.name).filter((name) => name.startsWith("computer_")).sort();
  // A tool the run was not given (read only) answers as an error, as a CLI would report it.
  const call = async (name, args) => { try { return await client.callTool({ name, arguments: args }); } catch (error) { return { isError: true, content: [{ type: "text", text: String(error) }] }; } };
  const looked = await call("computer_screenshot", {});
  const clicked = await call("computer_click", { x: 100, y: 60 });
  const refused = await call("computer_click", { x: 600, y: 100 });
  await client.close();
  const said = (result) => result.content.map((part) => part.text ?? "").join(" ");
  const text = `Screen: ${looked.isError ? "none" : "seen"}; app click: ${clicked.isError ? "refused" : "done"}; browser click: ${refused.isError ? "refused" : "done"}`;
  return { text, tools, looked: { isError: looked.isError, types: looked.content.map((part) => part.type) }, clicked: { isError: clicked.isError, text: said(clicked) }, refused: { isError: refused.isError, text: said(refused) } };
}
