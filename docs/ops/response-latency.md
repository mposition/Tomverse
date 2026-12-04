# Chat and Review latency

For submit-to-stream stage definitions and the controlled preparation comparison,
see [Smart Adaptive send pipeline](smart-adaptive-send-pipeline-validation.md).

The existing Auto Router Optimizer now receives content-free timing evidence in
its existing generator call. It stores that evidence with its cycle report and
shows it in Admin's optimizer panel. There is no extra model call on a user turn,
new optimizer schedule, budget increase or automatic setting change introduced
by this feature. Existing optimizer enablement and promotion controls still apply.

The **Current response latency** section in Admin > Routing > Auto Router
Optimizer reads the latest seven-day evidence on page load and on **Refresh
measurements**, even when there are no cycles or automation is off. It uses the
existing admin read permission and rate limit, makes no model call, and does not
start an optimizer cycle. Per-cycle evidence remains a historical snapshot.

The daily Maintenance Cron records `chatPresearchLatency` in the existing
`retention_cleanup` job result and emits the `chat_presearch_latency_daily`
log event. Each snapshot covers the last 24 hours and seven days of auto Chat
server attempts with a recorded `presearchMs` stage, including searches that
returned no evidence. The counts can include QA traffic. Other search paths
and failures before server timing was recorded are outside this cohort.

Browser first-content and completion p50/p95 use nearest rank on paired
successful attempts with each timing present. The 10-second rate divides
successful completions with recorded first content and completion at or below
10,000 ms by all observed server attempts. Missing browser reports, failures
and cancellations stay visible. A failed server or client outcome takes
precedence over cancellation. A server failure can also lack a browser report.
`missingClientNoToken` counts unpaired attempts that failed before a stream:
they never receive a browser latency token, so no report can exist.
`missingClientServerCompleted` counts unpaired attempts the server completed;
those lack a usable browser report. `missingClientOther` accounts for other
unpaired server outcomes.

Read `withinTenSecondsRate` as the confirmed share. The upper bound
(`withinTenSecondsRateUpperBound`) assumes every server completion without a
browser duration met the target. Browser completion p95 is calculated from
the `completed` sample count. `completionTimingCoverage` compares that count
with the same count plus `completedWithoutBrowserTiming`. A known browser
failure or cancellation stays outside the completion timing population.

Timing report refusals after verification log
`response_latency_report_refused` with the opaque client sample ID and
HTTP status. A failed storage write logs `response_latency_record_failed`
with the sample ID and source. Use the ID with the `:client` suffix to
correlate either event with the corresponding server attempt. A browser
report that never arrives has no ingestion event.

The timing endpoint acknowledges stored samples and duplicates with 204. A
storage failure returns 503. The browser first sends the finished sample as a
keepalive request and retries the identical payload once on a transport error
or a 5xx response using a normal request. The report remains in memory only.
A second delivery is keyed to the same signed sample ID, so a lost
acknowledgement cannot create a second sample. A missing report remains an
unknown browser measurement, including when the page closed before it had a
finished sample. Correlate repeated ingestion log lines by sample ID.

Empty windows have null percentiles and rate. `status: unavailable` indicates
the measurement could not be read.

For completions over ten seconds with all three timings in order,
`timedSlowCompleted` gives the shared sample count for three stage medians.
The first approximates submit to provider start (browser first content minus
server provider-to-content, including client/server boundary time). The second
measures provider start to first content, including tool round trips. The third
is browser first content to completion. Each duration is calculated per attempt
before taking its median. Do not add the stage medians to infer a total.

When an enabled routing optimizer cycle runs, its existing generator reads
the same aggregate for its report. The cycle summary retains the snapshot
used for that report. This uses the cycle's existing approval and model call.

## Smart Adaptive first response

Application-managed search accepts a single query or an array of up to five
independent queries in one `web_search` call. Array entries execute concurrently
and return ordered, per-query results (including failures and source notices).
Country, language and freshness apply to the whole batch; use separate calls
when those hints differ. The answer model is asked to batch independent queries
and stop once it has sufficient evidence. Dependent follow-up
searches, source citations and the five-request ceiling remain available. Exact
duplicates within an attempt share an in-flight request or reuse its successful
result; locale and freshness hints are part of the key. Failed requests remain
retryable within the existing attempt ceiling. Counters and settlement count
actual backend requests, not duplicate tool calls. Nothing is shared across turns.

`CHAT_AUTO_COMBINED_INTENT_ENABLED=true` opts eligible Auto Chat turns into one
structured router call for model choice, file intent, optional rewrite and image
intent. **It defaults off.** The same image plan, account, Admin, edit and locked
conversation checks prepare the context. Existing image model/preset, follow-up
and edit validators apply. A file request still takes precedence over image
intent. A skipped, refused or failed combined call retains the standalone image
classifier; manual Chat keeps its existing path. The actual combined prompt and
output ceiling are reserved under the existing provider budgets, with unknown
usage retaining the hold. No budget or user credit price changes.
The standalone fallback can add latency after a failed combined call; include
these failures in p95 comparisons before enabling the switch.

Combined decisions now carry `+image-intent-v3` in their version. Ordinary chat
returns `imageIntent: null` instead of generating unused image fields. An exact
shared message is sent once; distinct bounded image text is retained. Follow-up
and photo-edit instructions are included when their prepared context is present;
otherwise the prompt explicitly prohibits a rewrite/edit. Models, reasoning
effort, output limits, validators and fallback remain the same.
Their image context is not stored in router decisions, so both routing and
rewrite optimizers exclude all `+image-intent-` versions from text-only
replay; normal session memory and aggregate routing diagnostics remain available.

### Router latency (2026-11-13)

Live router calls took 2.9-5.5 s against a 7 s deadline (8 s with combined image
intent), up from 1.9-2.3 s when there were 17 candidates; one combined call
timed out at 8 s and its standalone image fallback added 4.7 s more. What
changed, and what stays a switch:

- A router that was asked and failed now hands the turn to the requested model
  (docs/ui-contracts/auto-model-selection.md), so a timeout no longer drops a
  file request onto a model without file tools.
- `chat_auto_llm_router` logs `requestChars`, `reasoningEffort` and
  `reasoningTokens` (sizes only, never text), so a slow call can be told apart
  from a slow provider.
- `AUTO_LLM_ROUTER_REASONING_EFFORT` (`none` | `minimal` | `low`, default
  `low`) sets the OpenAI router's effort. It is never raised and an unknown value
  is ignored. Lowering it is the operator's trial: a model that does not
  implement an effort rejects every router call (each then falls back to the
  requested model), so watch `auto_llm_router_call_failed` after setting it.
- `CHAT_ROUTER_IMAGE_HEDGE_MS` (1,000-20,000; unset = off) starts the standalone
  image classification beside a combined router call that is still running at
  that point, so a router failure costs one wait rather than two. It is a second
  paid classification on every slow combined turn, used only when the router
  then fails, so it is off until the owner turns it on.
Before enabling this switch, compare routing/image accuracy and latency against
the legacy path using approved evaluation traffic, including text, files, image
generation, photo analysis/editing and image follow-ups. Local mocked tests check
admission and orchestration, not model answer quality or production p50/p95 gains.

Search logs now include content-free `toolCallIndex`, `batchSize` and `reused`
fields. Use these with the request's trace and model to distinguish tool round
trips from actual backend requests. A batch is not guaranteed: the model still
decides which queries are independent and may request dependent follow-ups.

### Reproducible local comparison

On the local PC, PowerShell, in this repository, after `npm ci`, run:

```powershell
node --conditions=react-server --experimental-test-module-mocks --import tsx scripts/smart-adaptive-latency-benchmark.mjs 02f3f0c195cbbee4396a8307cd7d913bce74ec85
```

No production credentials, database access or paid calls are used. The script
reads the baseline from Git, briefly writes a temporary baseline module locally,
and removes it on completion. It compares the real tool executor under controlled
search/model transport delays, verifies identical source coverage and settled
request counts, and measures actual before/after router prompt tokens. It does
not measure model reasoning, answer quality, batch adoption or production speed.
The run and limits are recorded in [the comparison report](smart-adaptive-search-batching-validation.md).

## Immediate changes

- Chat loads the billing plan and model catalogue concurrently, before using
  either result. Authorization and reservation order after those reads is intact.
- AI Review clients opt into NDJSON. A validated primary result is sent after
  its existing settlement path, before the secondary finishes. The final event
  follows the route's original persistence and quota handling. JSON callers,
  preflight errors and cache hits keep their existing responses.
- Partial results are explicitly pending. Agreement, item feedback and web
  verification do not become available from a partial account result. An EOF or
  final save failure keeps the first result visible without claiming success or
  a refund. There is no automatic paid retry after an unknown outcome.
- When the final result contains one reviewer, Classic and Studio show that
  the review finished with one result.
- Disconnecting the reader does not cancel server-side review finalization.
  Whitespace heartbeats keep the remaining streaming connection active.

## Optional parallel review

`COMPARISON_REVIEW_PARALLEL_ENABLED=true` prefetches the first two independent
reviewer candidates. It is **off by default**. Both calls still use the existing
reservation, concurrency limits, retry policy, grounding and settlement paths.
Candidate order and final primary/secondary attribution are preserved. A locally
refused prefetched attempt is retried sequentially after both prefetched attempts
finish; provider failures do not get an extra retry from prefetching. Remaining
candidates follow the existing fallback order. All prefetched work is drained
before the service returns, including on failure.

Earlier primary display is available without this switch. It improves time to
usable review, not the duration of the remaining model call. Parallel execution
can reduce total review processing time when two reservations are admitted;
actual production savings must be measured after an authorized rollout.

Compare matching inputs and reviewer pairs on the same build. Use the server
Review groups in response latency evidence to compare `firstReviewMs` and
`reviewMs` separately by execution mode, with the deadline mode held fixed.
These are server timestamps through result preparation and review processing.
Use the `comparison_review_run` event for the reviewer pair and dual completion
counts. The parallel arm includes local refusals that retry sequentially.

## Optional shared reviewer deadline

`COMPARISON_REVIEW_SHARED_DEADLINE_ENABLED=true` gives each reviewer 45 seconds
for generation, including SDK backoff and the existing outer retry. The default
gives the outer retry a fresh 45-second window. Both reviewers run under their
existing admission and settlement rules. The validated primary still streams
as soon as it is ready. A retry that could previously finish after 45 seconds
can reach the deadline in the treatment arm.

Join `comparison_review_primary_only` and `comparison_review_attempt_failed` on
`traceId`. A `failureKind` of `deadline` means the app's deadline fired.
`reviewer_generation` reports provider or SDK generation failure, with the HTTP
status when available. `local_refusal` and `review_processing` identify failures
at other stages. Error logs contain no provider messages or response bodies.
When the outer retry ends in a different failure, `retryTrigger` preserves the
initial error category and any provider HTTP status alongside the terminal cause.

Use `deadlineMode` on `comparison_review_run` to compare `per_request` and
`per_reviewer` on the same build, reviewer pair, language, and input set. Keep
the parallel-review setting fixed. Record time to primary display, final
completion, the dual completion rate, and the reason for each primary-only
outcome.

## Evidence definitions

For a manual Chat turn with an empty answer, use `chat_manual_empty_response`
to distinguish missing output, a captured HTTP status, an attachment rejection,
or a stream/completion error. The event carries a normalized finish reason.
Join its `traceId` to the `sampleId` on the signed `chat_client_turn_failed`
report. The browser reports what it observed, including its own deadline, a
server stall notice, an error trailer, or a persistence notice. It cannot report
without a response timing token. Compare failures by sample ID if a report is
replayed.

The outcome totals include all measurements loaded for the report, even when
that outcome falls outside the largest 24 detailed timing groups. Historical
optimizer snapshots may lack these totals.

| Measurement | Start and end |
| --- | --- |
| Browser preparation | Submit handler entry to panel API dispatch, including asynchronous preparation |
| Browser first content | Same start to nonempty response text delivered to UI state; **not paint** |
| Browser completion | Same start to handler finalization; outcome separates success, timeout/failure and user stop |
| Server first content | API handler entry to its first visible output |
| Server settlement | API handler entry to settlement start; **not final completion** |
| Routing / context | Measured duration of the corresponding preparation stage |
| Before provider | API handler entry to provider dispatch preparation |
| Review first result | Service entry through the primary attempt and its settlement/release path |
| Review processing | Service entry through attempts and operational recording; excludes route persistence |
| Existing review run duration | Existing `ComparisonReviewRun` operational measurement, a separate source |

### Manual Apex first response

`CHAT_MANUAL_APEX_DELAY_NOTICE_MS` is an opt-in threshold for manual Apex Chat
streams. For a staging trial, set it to `120000` for a two-minute notice.
The threshold must be a positive whole number below the active first-token
deadline. The browser shows the notice on the next keepalive while it is still
waiting for an answer. Text, artifact progress or a terminal event clears the
notice. The original timeout still determines when to stop and report a failure.

Join `chat_manual_apex_first_response_delayed` to `chat_turn_timing` by
`traceId` to compare delayed turns that completed, failed or were cancelled.
Use `chat_stream_first_token_timeout` for confirmed first-token timeouts and
`chat_durable_attempt_terminal_failed` for terminal storage conflicts. Report
completed late answers alongside failed turns before considering a shorter
deadline.

The summary separates product, mode, source, model and outcome. Each metric has
its own sample count and nearest-rank p50/p95. Missing measurements are unknown,
not zero. Groups below 30 samples are marked inconclusive; all evidence remains
observational. Samples are not unique user submissions: parallel answer panels
and server/client reports are separate measurements. Model attribution stays
absent on browser reports; unsupported product attribution remains `unknown`.
Guest manual turns without a durable product identity therefore remain unknown.
Requests that fail before a signed response header have no browser report.

The read is bounded to the latest 1,500 timing rows and 500 existing review runs
within seven days; the report marks truncation and omitted smaller groups.
An unavailable read is shown as unavailable. Never add overlapping stages or
subtract unrelated percentiles to claim a saving. The generator is instructed to
preserve models, dual reviews, grounding, tools, memory, authorization and credits.

## Storage and rollout

Apply the additive `20261109120000_response_latency_samples` migration through
the normal authorized deployment process before collecting evidence. No existing
table or credit ledger is modified. `ResponseLatencySample` stores opaque request
IDs, product/mode/model/provider identifiers, outcome and bounded numeric timings;
it contains no prompt, answer, attachment, user or conversation field. Maintenance
deletes samples older than seven days.

Browser reports require a same-origin request and a purpose-bound HMAC proof
issued in the Chat response using the existing server secret. Proofs expire in
one hour, do not authorize AI or access user data, and select one immutable sample
ID. Input schema, body size and rate limits are enforced. Replays cannot overwrite
the first sample. Browser measurements remain untrusted observations. Native
bearer permissions are not widened. Diagnostic writes are best effort; failures
cannot reject or delay a model response.

For rollout, compare equal product/mode/model/outcome cohorts for first content,
total processing, failure/primary-only rates, grounding and credit reconciliation.
Keep parallel review off until its rollout is authorized. This PR does not apply
the migration to production, run paid evaluations, enable automation or deploy.
