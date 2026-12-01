import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { chromium } from "@playwright/test";

/** A loopback HTTP bridge from Chromium to the existing mocked Chat route. */
export async function openMatchedPresearchBrowser() {
  let dispatch: ((body: string) => Promise<Response>) | undefined;
  const server = createServer(async (req, res) => {
    if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><output></output>");
      return;
    }
    if (req.url !== "/api/chat" || req.method !== "POST" || !dispatch) {
      res.writeHead(404).end();
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const result = await dispatch(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(result.status, Object.fromEntries(result.headers));
      if (!result.body) res.end();
      else await pipeline(Readable.fromWeb(result.body as Parameters<typeof Readable.fromWeb>[0]), res);
    } catch (error) {
      res.destroy(error instanceof Error ? error : undefined);
    }
  });
  const browser = await chromium.launch();
  const close = async () => {
    await browser.close();
    server.closeAllConnections();
    server.close();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const page = await browser.newPage();
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await page.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
    await page.goto(origin);

    return {
      close,
      async run(post: (request: Request) => Promise<Response>, request: Request, firstSentence: string) {
        dispatch = body => post(new Request(request.url, { method: request.method, headers: request.headers, body }));
        try {
          const result = await page.evaluate(async ({ body, firstSentence }) => {
            const output = document.querySelector("output")!;
            output.textContent = "";
            const started = performance.now();
            const response = await fetch("/api/chat", {
              method: "POST", headers: { "Content-Type": "application/json" }, body,
              signal: AbortSignal.timeout(30_000),
            });
            const reader = response.body!.getReader();
            const decoder = new TextDecoder();
            let firstContentMs: number | undefined;
            let text = "";
            while (true) {
              const { done, value } = await reader.read();
              text += decoder.decode(value, { stream: !done });
              if (firstContentMs === undefined && text.includes(firstSentence)) {
                output.textContent = firstSentence;
                firstContentMs = Math.round(performance.now() - started);
              }
              if (done) break;
            }
            return { status: response.status, headers: Array.from(response.headers), text, firstContentMs,
              completionMs: Math.round(performance.now() - started) };
          }, { body: await request.text(), firstSentence });
          return {
            response: new Response(result.text, { status: result.status, headers: result.headers }),
            timings: { firstContentMs: result.firstContentMs, completionMs: result.completionMs },
          };
        } finally {
          dispatch = undefined;
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
