import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { canonicalDigest } from "../../../tomverse-cli/src/session.js";
import { patchSchema } from "../../../tomverse-cli/src/tools.js";
import { nativePatchName, type NativePatchTool } from "./native-patches";

const serverName = "desktop";
export const vibePatchFunction = "mcp_" + serverName + "." + nativePatchName;

type VibePatchProposal = { id: string; input: unknown; canApply: () => boolean };

const rejected = { content: [{ type: "text" as const, text: "No approved Desktop file edit was applied." }], isError: true };

export async function startVibePatchServer(
  tool: NativePatchTool,
  signal: AbortSignal,
  proposalFor: (args: unknown, signal: AbortSignal) => Promise<VibePatchProposal | undefined>,
) {
  signal.throwIfAborted();
  const credential = "Bearer " + randomBytes(32).toString("hex");
  const expectedToken = Buffer.from(credential);
  const lifetime = new AbortController();
  const lifetimeSignal = AbortSignal.any([signal, lifetime.signal]);
  const claimed = new Set<string>();
  const path = "/mcp";
  let busy = false;
  const requests = new Set<Promise<void>>();

  async function serve(request: IncomingMessage, response: ServerResponse) {
    const token = Buffer.from(request.headers.authorization ?? "");
    if (lifetimeSignal.aborted || request.url !== path || request.headers.host !== host ||
        (request.headers.origin !== undefined && request.headers.origin !== "http://" + host) ||
        token.length !== expectedToken.length || !timingSafeEqual(token, expectedToken)) {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405, { Allow: "POST" }).end();
      return;
    }

    const disconnect = new AbortController();
    response.once("close", () => { if (!response.writableEnded) disconnect.abort(); });
    const server = new McpServer({ name: serverName, version: "1.0.0" });
    const channel = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    server.registerTool(nativePatchName, { description: tool.spec.description, inputSchema: patchSchema },
      async (args, extra) => {
        const requestSignal = AbortSignal.any([lifetimeSignal, disconnect.signal, extra.signal]);
        if (busy || requestSignal.aborted) return rejected;
        busy = true;
        try {
          const proposal = await proposalFor(args, requestSignal);
          if (!proposal || requestSignal.aborted || claimed.has(proposal.id) || !proposal.canApply() ||
              canonicalDigest(proposal.input) !== canonicalDigest(args)) return rejected;
          claimed.add(proposal.id);
          const result = await tool.invoke(proposal.id, args, requestSignal, async () => proposal.canApply());
          return { content: [{ type: "text", text: result.text }], isError: !result.success };
        } catch {
          return { content: [{ type: "text", text: "The Desktop patch result could not be confirmed." }], isError: true };
        } finally {
          busy = false;
        }
      });
    try {
      await server.connect(channel);
      await channel.handleRequest(request, response);
    } finally {
      await server.close();
    }
  }

  const listener = createServer((request, response) => {
    const work = serve(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500).end();
      else response.destroy();
    }).finally(() => { requests.delete(work); });
    requests.add(work);
  });
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  if (!address || typeof address === "string") {
    listener.close();
    throw new Error("The Desktop patch server did not acquire a loopback address.");
  }
  const host = "127.0.0.1:" + address.port;
  let closed: Promise<void> | undefined;
  const close = () => {
    if (closed) return closed;
    signal.removeEventListener("abort", stop);
    lifetime.abort();
    closed = new Promise<void>((resolve, reject) => {
      listener.close((error) => { if (error) reject(error); else resolve(); });
      listener.closeAllConnections();
    }).then(async () => { await Promise.allSettled(requests); });
    return closed;
  };
  const stop = () => { void close().catch(() => undefined); };
  // Dispose the server immediately if the run stopped while it was binding the port.
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  return { descriptor: { type: "http" as const, name: serverName, url: "http://" + host + path,
    headers: [{ name: "Authorization", value: credential }] }, close };
}
