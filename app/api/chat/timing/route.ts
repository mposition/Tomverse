import { apiSecurityResponse, consumeApiRateLimit, readLimitedJson } from "@/lib/apiSecurity";
import { hasValidMutationOrigin } from "@/lib/requestOrigin";
import { clientLatencyBodySchema } from "@/lib/responseLatencyCore";
import { verifyResponseLatencyToken } from "@/lib/responseLatencyToken";
import { recordResponseLatency } from "@/lib/responseLatencyStore";

export async function POST(request: Request) {
  // Browser-only diagnostics. No extension of native bearer permissions.
  if (!request.headers.get("origin") || !hasValidMutationOrigin(request)) return new Response(null, { status: 403 });
  let sampleId: string | undefined;
  try {
    const body = await readLimitedJson(request, 4_096, clientLatencyBodySchema);
    const proof = verifyResponseLatencyToken(body.token);
    if (!proof) return new Response(null, { status: 403 });
    sampleId = `${proof.id}:client`;
    // Keyed on the signed sample, not the caller: a shared per-IP leg dropped
    // every client sample after a few dozen turns from one address/NAT, so
    // server presearch attempts lost their browser pair. Replays are no-ops.
    await consumeApiRateLimit(request, proof.id, "response-latency", { minute: 6, day: 12 }, { skipIpBucket: true });
    // The stored sample keeps the outcome; the log line keeps why it failed.
    if (body.failure) console.info(JSON.stringify({ event: "chat_client_turn_failed", sampleId: proof.id,
      product: proof.product, mode: proof.mode, failure: body.failure, firstContentSeen: body.firstContentMs !== null }));
    const stored = await recordResponseLatency(sampleId, {
      product: proof.product, mode: proof.mode, modelId: null, provider: null,
      source: "client", outcome: body.outcome,
      timings: { ...body.stages, prepareMs: body.prepareMs, completionMs: body.completionMs,
        ...(body.firstContentMs === null ? {} : { firstContentMs: body.firstContentMs }) },
    });
    return new Response(null, { status: stored ? 204 : 503, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = apiSecurityResponse(error) ?? new Response(null, { status: 400 });
    if (sampleId) console.warn(JSON.stringify({ event: "response_latency_report_refused", sampleId, status: response.status }));
    return response;
  }
}
