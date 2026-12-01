import { discardResponseBody } from "./discardResponseBody";
import type { ClientLatencyFailure, ClientLatencyStages } from "./responseLatencyCore";
import { boundedLatencyMs, createLatencyStages } from "./responseLatencyStages";

const localTurnMeasure = "tomverse.chat.turn";

async function sendTimingReport(body: string) {
  for (const keepalive of [true, false]) {
    try {
      const response = await fetch("/api/chat/timing", {
        method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive,
      });
      await discardResponseBody(response);
      if (response.status < 500 || response.status > 599) return;
    } catch { /* A transport or keepalive budget failure can use a normal request. */ }
    if (keepalive) await new Promise<void>(resolve => setTimeout(resolve, 250));
  }
}

/** No content, identity, model strings or wall-clock timestamps leave the browser. */
export function createClientLatency(startedAt?: number, initialStages: ClientLatencyStages = {}, now = () => performance.now()) {
  const started = startedAt ?? now();
  let prepareMs = 0;
  let firstContentMs: number | null = null;
  let token: string | null = null;
  // Older/restored payloads may lack the submit clock. Their carried stages
  // cannot be compared to this new run's clock; retain only new observations.
  const stages = createLatencyStages(startedAt === undefined ? {} : initialStages, now);
  let dispatchedAt: number | null = null;
  let streamEndedAt: number | null = null;
  const elapsed = () => boundedLatencyMs(now() - started);
  return {
    stage: stages.stage,
    freshLocation(durationMs: number, overlapMs?: number) {
      if (startedAt === undefined) return;
      stages.timings.locationIntentMs = boundedLatencyMs(durationMs);
      if (overlapMs !== undefined) stages.timings.freshLocationOverlapMs = boundedLatencyMs(Math.min(durationMs, overlapMs));
    },
    dispatched() { prepareMs = elapsed(); dispatchedAt = now(); },
    headers(response: Response) {
      token = response.headers.get("X-Response-Latency-Token");
      if (dispatchedAt !== null) stages.timings.responseHeadersMs = boundedLatencyMs(now() - dispatchedAt);
    },
    content(text: string) {
      if (firstContentMs !== null || !text.trim()) return;
      firstContentMs = elapsed();
      if (dispatchedAt !== null) stages.timings.dispatchToContentMs = boundedLatencyMs(now() - dispatchedAt);
    },
    streamEnded() {
      streamEndedAt = now();
      if (firstContentMs !== null) stages.timings.contentToEndMs = boundedLatencyMs(elapsed() - firstContentMs);
    },
    finish(outcome: "completed" | "cancelled" | "failed", observedFailure?: ClientLatencyFailure) {
      if (!token) return;
      if (streamEndedAt !== null) stages.timings.clientFinalizeMs = boundedLatencyMs(now() - streamEndedAt);
      const completionMs = elapsed();
      // Prefer an observed failure. Otherwise report how far the stream got.
      const failure = outcome !== "failed" ? undefined : observedFailure ?? (streamEndedAt === null
        ? firstContentMs === null ? "stream_broken_before_content" : "stream_broken_after_content"
        : firstContentMs === null ? "ended_without_content" : "ended_after_content");
      const body = JSON.stringify({ token, outcome, ...(failure ? { failure } : {}), prepareMs, firstContentMs, completionMs, stages: stages.timings });
      token = null;
      // Keep only the last signed turn in this document, even when the report is rate-limited.
      try {
        performance.clearMeasures(localTurnMeasure);
        performance.measure(localTurnMeasure, { start: started, duration: completionMs,
          detail: { clock: startedAt === undefined ? "panel" : "submit", outcome, firstContentMs } });
      } catch { /* User Timing support is optional. */ }
      void sendTimingReport(body);
    },
  };
}
