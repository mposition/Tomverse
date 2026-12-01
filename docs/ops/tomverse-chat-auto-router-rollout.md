# Tomverse Chat Auto Router rollout

- Status: **measurement attestations pending; exceptions remain separately bound.**
  All three readiness gates retain their actual status. A separately verified
  exact-deployment owner activation under
  [the initial Auto release policy](../policy/chat-refiner-initial-auto-release-v1.md)
  or an admitted artifact-bound
  [limited-release exception](../policy/tomverse-chat-auto-router-limited-release-exception-v1.md)
  may admit the configured cohort. Configuration alone grants no exception.
- Owner: Backend/AI, with Product as rollout owner
- Companion to `docs/ops/tomverse-chat-router-evaluation-set.md` (which
  produces one of the three gates) and
  `docs/policy/tomverse-chat-routing.md` §5

This document is the operational half of the limited Auto cohort. The rules
live in code — `lib/autoRolloutReadiness.ts` and `lib/autoCohort.ts` — because
a rollout boundary written only in a document is a boundary that holds until
somebody is in a hurry.

## 1. The three gates, and why they are three

The ordinary release requires all three attestations. The initial release
exception defers these measurements while retaining actual enforced,
immutable finalized manifests. It binds the owner audit pair, policy,
candidate/configuration and exact serving deployment. The separate limited
release accepts only its disclosed pending-gate set and binds exact reviewed
runtime source bytes. Both are distinct from the staging-only drill and close
on missing enforcement or manifest keys. The three attestations are not
interchangeable, and each produces reassuring numbers that look like the
others':

| Gate | Establishes | Is silent about |
| --- | --- | --- |
| `shadow_report` | blast radius: how much would change if Auto were on | whether the change would be an improvement |
| `offline_quality_evaluation` | answer quality vs. the pre-registered baseline, with a 95% interval | whether the dispatch path can record what it sent |
| `attempt_manifest_boundary` | every dispatch carries a finalized, immutable manifest | the quality of the routing choice |

Shadow cannot stand in for the evaluation. It records the model the Router
*would* have chosen and never generated that model's answer, so there is no
pair and no win rate. A Router that echoed the user's own choice would agree
with every shadow row and be worth nothing.

`npm run check:auto-rollout-readiness` prints the current state and fails the
build on an attestation that does not carry a person, a date, an artefact, an
evaluated commit, a written summary, a re-attestation deadline and its known
limitations.

## 2. Attesting a gate

Moving an entry from `pending` to `passed` in `lib/autoRolloutReadiness.ts` is
a human act. An agent may add entries, compute figures and keep the notes
current; `attestedBy` is a person's name, and the commit history is the audit
record.

An attestation expires. Readiness measures a system that keeps changing, and
an attestation with no deadline would outlive what it described — so
`expiresAt` is required, and the check fails once it passes.

### Reading the running deployment

The authenticated, read-only `GET /api/admin/routing-shadow` includes a
`runtime` snapshot: observation time, public build/deployment identity, current
readiness, effective shadow flag and dispatch instrumentation mode, and whether
the manifest keyring resolves. It reads the serving process's environment and
returns no keys, cohort salt or parser error prose. Responses use `no-store`.
The Routing workspace displays this snapshot, including when there are no shadow
rows. An older response without it is labelled unknown, never ready or off.

The top-level `measurementScope` is
`historical_window_without_deployment_binding`. The build identifies the
process answering the readback; it does **not** bind historical shadow rows to
that deployment. Those rows still need separately verified traffic approval,
version/window provenance and a human attestation. A green runtime readback
does not approve any of the three gates or replace enforce-mode measurements.

### Binding new measurements to an application deployment

New shadow and dispatch rows snapshot `applicationCommitSha`,
`applicationDeploymentId` and `applicationEnvironment` from the writer's
Railway runtime. All three remain null if that identity is incomplete. The
database refuses changes to this tuple, including backfilling a historical
null tuple. These fields identify the application, not a model-provider
deployment, and contain no request text or credentials.

`npm run report:routing-shadow -- --json --commit=<full SHA>
--deployment=<Railway deployment UUID> --environment=<environment>
--since=<UTC instant> --until=<UTC instant>` reads only matching rows in a
closed observation window. Supply the complete identity together. The report
marks its scope `recorded_application_identity` and discloses truncation;
without a filter it remains an unbound historical report. A zero-row or
truncated report cannot establish a complete deployment measurement.

The recorded tuple is the writer's report, not independent authentication.
Corroborate it against the serving readback and Railway's exact deployment
record, retain the approved traffic scope and report digest, and obtain the
human attestation. Historical rows are never assigned the current identity.

## 3. Configuration

Every default is off, so a deployment that sets nothing routes nobody. A
missing variable is never mistaken for a deliberate rollout.

| Variable | Meaning |
| --- | --- |
| `AUTO_ROUTER_KILL_SWITCH` | `on` disables Auto for everybody, unconditionally |
| `AUTO_ROUTER_ROLLOUT_PERCENT` | 0–100, the share of eligible subjects Auto routes |
| `AUTO_ROUTER_ELIGIBLE_PLANS` | comma-separated plans, e.g. `Pro,Max`. Empty means none |
| `AUTO_ROUTER_COHORT_SALT` | names this cohort partition. Unset routes nobody |
| `MANIFEST_HASH_KEYS` | `keyId:secret` pairs. Required before any dispatch may be recorded |
| `MANIFEST_HASH_ACTIVE_KEY_ID` | which of them new manifests are digested with |
| `AUTO_ROUTER_FALLBACK_ENABLED` | `on` allows a second provider attempt after a pre-token failure. Anything else, including unset, allows none |
| `AUTO_ROUTER_DRILL_SUBJECTS` | staging only. Subject ids that may route while a readiness gate is outstanding, for the fallback drill. Empty means nobody, and production refuses regardless |

**The manifest keyring is not optional and not the session secret.** Recording
a dispatch refuses outright without it, because a manifest whose key nobody
can name is worse than one that was never written — the first looks like
evidence. It is separate from `NEXTAUTH_SECRET` because that key rotates on
authentication's schedule, and every rotation would leave the manifests
written before it holding a commitment nothing could check. Old keys stay in
the ring so a rotation does not strand what came before it; removing one is
the deliberate decision that those records no longer need to be verifiable.

**A variable change reaches the server on its next deploy, not on save.** A
running process holds the environment it started with, so correcting a value
leaves the instances already serving traffic on the old one until they are
replaced. This matters most for the keyring: with recording on and the old
broken value still in the process, every turn files an incident and strands an
attempt while the configuration reads as correct everywhere an operator would
look. `npm run report:routing-dispatch-readiness` reads the environment *it*
runs in, so under `railway run` its preflight describes the configuration, not
the server -- it says so in its own output. Redeploy, then re-read it.

**The kill switch is checked before everything else**, including readiness and
the percentage. An operator reaching for it during an incident must not have
to reason about anything else, and a kill switch another setting can outrank
is not a kill switch.

**Changing the salt reshuffles the cohort.** It travels on every decision for
that reason: a silent reshuffle mid-measurement replaces the population under
the metrics without replacing the metrics. Change it deliberately, and treat
the figures either side as separate runs.

### Reading the router deadline

Admin › Routing › Optimizer shows the effective base deadline, including when
there is no stored override. Use `timeoutMs` in `chat_auto_llm_router` for
the deadline used by an individual call. Rewrite and combined image intent
can use a longer deadline than the base.

Admin › Routing › Stats shows recorded Chat LLM Router timeouts, other errors,
and call p50/p90 from the same sample. Use the 7-day or 30-day window and
Refresh for continued observation. At the row limit, the view labels the
sample as partial. The call records have a different denominator from the
executed Auto turns elsewhere on the page.

Join `auto_llm_router_call_failed` by `traceId` before interpreting timeout
counts. `abortSource: router_deadline` means the app timer fired first.
`abortSource: caller` identifies a caller cancellation. Provider HTTP
failures retain their own status codes. Match the observed deadline and
request shape when comparing p90 or considering a setting proposal.

For that comparison, export the structured `chat_auto_llm_router` and
`auto_llm_router_call_failed` events from one deployment and window as JSON or
JSON Lines. Run the report from local PowerShell at the repository root with
Node and the project dependencies installed. It reads the local export.

```powershell
node --import tsx scripts/report-auto-router-deadlines.mjs --logs router-events.jsonl
```

The report groups observations by applied deadline, router model and version,
surface, and recorded request shape. Read the picked-call p90 margin alongside
the full latency distribution, timeout count, and observed failure causes.
Deadlines absent from both matching events stay unknown. A legacy timeout
without an abort source or a provider HTTP status has an unknown cause, even
if its elapsed time is close to the deadline. The log population also includes
external API calls and older records with an unknown surface. Compare the
same group and use its own denominator.

## 4. Who is excluded, and why

- **Guests.** Structural rather than commercial: Auto's stickiness and
  hysteresis live on the conversation, and a guest's conversation state does
  not survive. A guest would get a Router that re-decides from scratch every
  turn, which is a different feature from the one being evaluated.
- **Accounts on a plan outside the allowlist.**
- **Conversations left on `manual`.** The mode is per conversation, so an
  account inside the cohort can have manual and Auto conversations at once.
  A manual conversation is not recorded as a cohort refusal — counting it as
  one would make the cohort look smaller than it is.

## 5. Falling back is normal

There are five ways Auto declines a turn — the conversation is manual, the
account is outside the cohort, a gate is outstanding, the kill switch is on,
or the Router found no candidate — and all five behave identically: the user
gets the model they would have had anyway, and is told nothing, because from
their side nothing went wrong.

What must never happen is the reverse. A turn that reported itself as routed
when it fell back would put turns the Router never decided into the metrics
that grade routing, and would advance the sticky streak on a turn nobody
judged. `lib/autoModelSelection.ts` makes that unrepresentable rather than
merely discouraged: `routed` is a tag, and the fallback model id lives on the
refusal branch where nothing can read it as a routing result.

## 6. Rolling back

1. Set `AUTO_ROUTER_KILL_SWITCH=on`. It takes effect on the next request; no
   deploy, no migration, no conversation edit.
2. Conversations stay on `selectionMode: auto` and keep answering with the
   user's own model. Nothing needs to be rewritten, and turning the switch off
   again resumes routing without a backfill.
3. Sticky state left behind is Auto's own and is only read on a routed turn,
   so it cannot affect a conversation while Auto is off.

Returning a conversation to `manual` clears its sticky state, and the database
enforces that — a manual row holding a router model or a challenger streak is
refused by `Conversation_manual_has_no_sticky_state_check`.

## 7. Where the decision is made

The Router runs in `app/api/chat/route.ts` immediately after the retirement
check on the model the user asked for, and before anything binds to a model.
Everything downstream — the Gemini prefill rule, admin availability, the web
search capability, the provider-context restore, the attachment shaping, the
credit budget, the context-window fit and the manifest — then runs against the
model that actually answers. There is no second pass, and nothing is checked
against a model that was never dispatched.

Three consequences worth knowing:

- **The requested model still owns its own errors.** A user whose chosen model
  was retired is told so, rather than having Auto quietly paper over it. That
  branch runs first and unchanged.
- **Provider reasoning context is model-specific.** The restore is keyed on the
  routed model, so a turn Auto moved elsewhere restores nothing — which is
  correct: another model's reasoning is not this model's context.
- **`MODEL_NOT_SELECTED` is skipped on a routed turn, and only there.** In Auto
  the user selected no model for the turn; the server did, and `selectedModels`
  is the manual list it is not choosing from.

A routed turn is recorded as `mode: "auto"` with the Router's own versions and
the model the user did *not* get, so disagreement stays measurable. The shadow
recorder is skipped on those turns — it records what Auto *would* have chosen,
and there is nothing hypothetical left once Auto has chosen for real.

## 8. Attachment turns

Attachment turns are routed, and the size that decides the routing is
**measured, never declared**.

The client knows how big its files are — it uploaded them — and
`app/api/chat/preflight` accepts a declared size for its own estimate. Routing
must not. A declared size is a claim, and an understated one would steer the
Router to a model whose window the real content does not fit; the user would
then get a context-window error for a model they never chose. So the chat route
reads each object's size from storage with a HEAD before deciding.

Two rules make that safe and cheap:

- **Only the caller's own objects.** The probe refuses any key outside the
  prefix derived from the caller's signed identity. Without that rule it is an
  object-size oracle over the whole bucket, answerable by anyone who can guess a
  key. Guests never reach it — the cohort excludes them — so one prefix is
  enough.
- **Only when it could matter.** The probe runs only when the cohort would
  admit the account, which today is nobody, so a turn that will not be routed
  pays for no HEAD requests.

An attachment that cannot be measured — no object key, a key outside the
caller's prefix, or a store that will not answer — falls back to the user's own
model, recorded as `attachments_unmeasurable`. Measurement is all-or-nothing per
turn: a partial one would let the Router choose on the strength of the files it
could see, and the one it could not is exactly the one likely to be a scanned
PDF that does not fit.

### What an attachment costs is per model

A PDF a model reads natively is a flat per-file allowance; the same PDF on a
model that cannot is its extracted text, bounded by a cap. One figure for every
candidate would be wrong in one direction or the other — generous enough for
the native readers admits a model the extracted text will not fit, and
conservative enough for the extractors rules out the native readers for nothing.

So `filterRouterCandidates` takes a per-model callback and fits each candidate's
window against what *that* model would actually receive. It is a callback rather
than a map so a model the filter considers and the caller did not answer for
cannot read as free.

The media types also reach the task profiler, which is what stops an image turn
being routed to a model that cannot see one.

## 9. What is not built yet

- **The Auto UI is behind a flag that is off**, and stays off until a cohort is
  actually running: a toggle that saves and changes nothing is the failure
  `docs/ui-contracts/auto-model-selection.md` §1 exists to prevent.
- **Automatic fallback is built and switched off.** `AUTO_ROUTER_FALLBACK_ENABLED`
  defaults to off and stays off until the staging drill has been run:
  `docs/ops/tomverse-chat-fallback-drill.md`. §9.1 to §9.4 are the record of
  how it was built and what is still owed.
- **The Planner is `"none"`,** so §6's pass-through downgrade is held. The
  policy function can return one and the route refuses it by name rather than
  silently doing nothing.

### 9.1 The fallback swap: how it was built

*This section is a record of work now complete. It is kept because the
corrections in it are the reasoning behind the shape of the code, and a
reviewer who only sees the result cannot tell which parts were argued for.*

Built and covered before this work: the decision
(`lib/routingFallbackPolicy.ts`), the records and budgets (`RoutingAttempt`,
`passThroughUsed`, `rerouteCount`), §8's recovery state, and §7's in-stream
`retrying_with_another_model` signal on both sides of the wire.

Not built at that point: the swap itself, in `app/api/chat/route.ts`'s stream.
An earlier note here said the `pull()` catch was the seam and that no
extraction was required. The seam was right; the second half was wrong, and
correcting it mattered because it understated the work by a lot. Four things
were open, and all four are now closed — each below says which step closed it.

**~~The catch does not classify the failure.~~ Done — step 1.**
`generatedText === ""` says the server has not read a text chunk yet. That is a
safe *necessary* condition and nothing more: `pull()`'s catch also receives
cancellation, client disconnect and failures from the completion handling below
it. §7 excludes cancellation, client disconnect, policy rejection and
insufficient credits from automatic fallback by name, so the error has to be
classified before `decideFallback` is consulted at all.

`lib/routingStreamFailure.ts` does that classification, and
`lib/routingAttemptSequence.ts` is the loop that runs an attempt, hands its
failure to the classifier and then to `decideFallback`, and runs the next one.
Both are pure over injected effects, so the whole thing is driven by a scripted
reader in `tests/routingAttemptSequence.test.mjs` — the first reader raises a
pre-token error and the second succeeds, fails, is cancelled, is refused before
dispatch, or is never reached. Two additions to `decideFallback` came out of
it: §7 names policy rejection and insufficient credits as non-candidates and
the function had no way to say so, so `FailedAttempt` now carries a
`providerRefusal` and there are two more named refusals for it.

Both are wired into the chat route in step 3. The scan that used to prove the
*absence* of any substitution is now
`tests/automaticFallbackBoundary.test.mjs`, and proves the narrower thing that
is actually true — see §9.3.

**~~Swapping `sourceReader` and `result` is not enough.~~ Done — step 2.** The
closure also holds `modelConfig`, `generationSettings`, `webSearchToolConfig`,
`requestMaxOutputTokens`, `dispatchRecord`, the Perplexity usage capture, and
the model id used by settlement, the logs and the stored message — all bound
to the primary. Leaving any of them would record or bill the fallback as the
primary.

`lib/chatAttemptExecution.ts` is that per-attempt state: one model in, one
complete dispatch out, pure, so two models' plans can be compared in a test
rather than in production. `ATTEMPT_BOUND_FIELDS` names what must come from a
plan, and the test fails on a field nothing produces per attempt — the failure
mode here is *forgetting* one, not writing the wrong one. Building it turned up
one hazard nothing had noticed: `perplexityUsageHeaders` keys the response
capture on the trace id alone, and consuming a capture releases it, so two
Perplexity attempts under one trace would hand the second reader the first's
body. Attempts after the primary now capture under their own key; the primary
keeps the bare trace id so nothing existing moves.

**~~Settlement cannot express two attempts.~~ Done — step 2.**
`ChatUsageReservation` carries a single `modelId`, `provider` and price
snapshot, and `settleChatUsage` prices actual usage from that snapshot. A
fallback model's tokens would be priced at the primary's rates, the second
provider's spend charged to the first provider's budget, and the fallback's
request id dropped entirely — `linkChatReservationProviderRequest` writes only
into a row whose identifier columns are still null, so the primary wins.

The contract is `lib/chatMultiAttemptSettlement.ts`, and its shape comes from
§7's own sentence: "Settlement uses actual accepted provider usage… but the
rule must be idempotent and must not rewrite provider cost accounting." That
separates two ledgers a single-attempt turn never had to distinguish.

| Ledger | Covers | Where it lands |
| --- | --- | --- |
| Provider cost | every attempt, at its own provider's rates | that provider's `provider:` spend buckets, and `ProviderDailyUsage` per attempt |
| The user's charge | one accepted attempt, never more | the reservation, settled once |

`settleChatUsage` takes an optional `attempts`; absent is the whole of today's
traffic and settles byte-for-byte as it always has, which a DB test asserts
directly. Present, it prices each attempt at its own snapshot, settles the
primary's provider bucket down to what the primary actually cost, increments
the fallback provider's buckets — which the reservation never held anything
against — and writes one `ChatAttemptUsage` row per attempt. That table takes
no updates at all and holds a partial unique index on the billed row, so
"exactly one end-user settlement" is a constraint rather than a promise, and a
goodwill refund cannot reach back and rewrite what an attempt cost.

`transferProviderBudgetForFallback` is the pre-dispatch half: §10 checks every
dispatch including the fallback, and money held at one provider does not make a
call to another affordable. One transaction, reserve before release — a
refusal leaves the primary's hold exactly as it was rather than opening a
window where the turn holds nothing anywhere.

**~~"Text-only turns" is still too wide~~ Done — step 3.** The safe initial
scope is Auto mode, plain text, no tools, no web search, no deep research, and
a candidate that passes its own filters, token check and a new manifest — §5
requires an independent attempt and manifest per fallback, so reusing the
primary's is not an option.

`lib/autoFallbackGate.ts` is that scope, with every refusal named: `flag_off`,
`not_routed`, `guest`, `deep_research`, `web_search`, `tools_offered`,
`attachments`, `no_candidate`. The flag is checked first so a deployment with
it off reports one reason for every turn rather than a distribution describing
a feature nobody enabled. `AUTO_ROUTER_FALLBACK_ENABLED` defaults to off and
only the exact string `on` turns it on.

### 9.2 What the swap still needs, and one thing it does not

Wiring the swap turned up a defect that had to be fixed before it, and a
prerequisite §9.1 did not anticipate.

**The stream named the wrong model, and Auto made it wrong.** Every log,
health record, stored assistant message and `MessageProviderContext` row
inside the stream read `requestedModelId` — the model the *user asked for*.
On a manual turn that is the same id as the one that ran. On a routed turn
they are different models: `recordModelSuccess`/`recordModelFailure` would
credit or blame a model that was never dispatched, and §8's recovery decides
whether to restore a displaced model from exactly those counters. Auto routes
nobody yet, so it never happened; a fallback would have made it two models
wrong within one turn instead of one. The stream now reads a `dispatched`
holder — the per-attempt state of step 2, in place — and
`tests/chatDispatchedModelAttribution.test.mjs` scans for a relapse.

**~~The Router does not surface a fallback candidate.~~ Done.**
`decideFallback` takes `nextCandidateModelIds`, and §6 requires that candidate
to have passed the same filters as the primary — so the list has to come from
the Router rather than be recomputed in the stream, where it would be a second
and divergent filter. `RouterSelectionResult` now carries `rankedModelIds`,
`RouterDecision` turns it into `fallbackCandidateModelIds` with the chosen
model removed, and `AutoSelection` passes it through. The removal is by
identity rather than by position: stickiness can select a model the ranking did
not put first, and a list that still held the primary would offer it as its own
alternative. `challengerModelId` was not usable despite the name — it is the
natural winner, equal to the selected model whenever stickiness is not
overriding.

### 9.3 The swap, as built

Behind `AUTO_ROUTER_FALLBACK_ENABLED`, which defaults off.

The seam is the stream's `pull()` catch, after the provider- and model-health
records and before the turn ends. A provider that failed is counted as having
failed whether or not another model rescues the answer: the fallback is a
recovery for the user, not an amnesty for the provider.

In order: classify the failure (`lib/routingStreamFailure.ts`), check the
scope, ask `decideFallback`, plan the candidate (`planAttemptExecution` — its
own budget, window fit and capability checks), move the provider budget if the
provider differs, close the failed attempt as `failed_pre_token`, open the next
one, emit the retry signal, and replace the per-attempt state wholesale.

Four things it does that are easy to get wrong:

- **One run, not two.** `beginRetryAttempt` opens a second attempt on the same
  `RoutingRun` and spends §6's build budget itself. Two runs would read as two
  responses and the reroute rate would be zero forever. It also builds the
  candidate's own manifest — §5 requires one per attempt, and it digests the
  messages inside the instrumentation module so the route never holds the
  manifest hash key.
- **The budget is held before the call, and the hold is durable.** §10
  authorizes every dispatch including this one, and money held at one provider
  does not make a call to another affordable. `reserveAttemptProviderBudget`
  takes the fallback provider's own hold and writes it into the reservation's
  payload in the same transaction — because `settleChatUsage` re-reads that
  payload, and an earlier version handed the entries back to a caller who
  never kept them. The primary's hold is *not* released early: keeping both
  until settlement counts the turn against two providers briefly, which is the
  safe direction for a guard against overspend, and it removes both the
  no-hold window and the deadlock two opposite-direction fallbacks would have
  had. A fallback that is authorized and then fails to dispatch gives its hold
  back through `releaseAttemptProviderBudget`.
- **The primary joins `endedAttempts` only once the swap commits.** It used to
  be added before the dispatch, so a dispatch that then failed left the turn
  settling attempt 0 twice — which `attemptSetProblems` refuses, so the whole
  settlement failed and the money stayed where it was. A fallback that never
  dispatched settles as the single attempt it was.
- **§8 is written on success only.** `recordFallbackRecovery` runs when the
  answer exists. A recovery candidate stored for a retry that also failed would
  send the next turn back to a model that never worked. The conversation's
  sticky model becomes the one that answered, not the one the Router chose, and
  the hysteresis streak restarts — a fallback is not evidence about a
  challenger.
- **The user is billed once.** Settlement passes both attempts to
  `settleChatUsage`, which charges the accepted one and puts each attempt's
  real cost on its own provider's budget. The failed primary is recorded with
  the reserved input estimate and zero output, flagged as an estimate: no usage
  metadata exists for a stream that failed before its first chunk, and
  over-recording provider spend is the safe direction for a ledger whose job is
  to stop a budget being exceeded.
- **The primary's cost is recorded when the primary ends, not when the turn
  does.** `closeAttemptWithCost` writes the attempt's terminal outcome and its
  `ChatAttemptUsage` row in one transaction. The reason is §9.5: from the
  moment the primary is closed it is terminal, so the stale-attempt sweep will
  never look at it again, and a process that died during the fallback used to
  lose that attempt's provider spend outright.

The scan that used to prove there was no substitution at all is now
`tests/automaticFallbackBoundary.test.mjs`, renamed and rewritten. It used to prove
there was no substitution mechanism at all, which is no longer true; it now
pins that the second model comes from the Router's ranked candidates and never
from the provider-suggestion table, that `decideFallback` refuses on a visible
token, that the route hands it what it actually enqueued, and that a deployment
setting nothing substitutes nothing.

### 9.4 The drill

Step 4 is prepared and not run: `docs/ops/tomverse-chat-fallback-drill.md` is
the runbook, `lib/routingFaultInjection.ts` the injector, and
`npm run drill:fallback-verify` the judgement.

The injector has three locks and needs all of them: not production (resolved by
`lib/deploymentEnvironment.ts`, which fails closed, so an unlabelled deployment
injects nothing), a configured `ROUTING_FAULT_INJECTION_SECRET`, and the
request's own header carrying that secret. Per request, never a percentage of
traffic — a QA session that had nothing to do with the drill must not start
failing. Every armed request logs `chat_fault_injection_armed` first, so a
drill is never read as an outage in the record it is about to produce.

The verifier's judgement is separated from its query and unit-tested, because a
verifier exercised only by real drills has its bugs found during one — and a
false pass is the worst outcome available here.

Step 5 is prepared too. Three of its four cases are faults —
`attempt_1_pre_token` for a fallback that also fails, `attempt_0_post_token`
for the control that must not substitute at all — and the fourth is
`npm run drill:fallback-disconnect`, a client that hangs up mid-retry, because
no provider-side fault reproduces the client going away. Its abort point is
exact rather than a race: §7 puts the retry signal on the wire before the next
model's first token and providers cannot emit a NUL, so "abort on the marker"
lands between the fallback being dispatched and its first token every time.

Writing that case is what found a real defect in the swap.
`cancelSourceSafely` latches `sourceCancelled`, and the latch means "the
current source is cancelled" — which stops being true the moment a different
source is installed. Cancelling the replaced reader through it would have left
a later disconnect with nothing to cancel, and the *fallback's* provider stream
open and billing after the user had gone. The swap now cancels the replaced
reader directly and clears the latch when it installs the new one.

§7 of the drill runbook is the enable checklist, which is deliberately a
decision and not the last line of a script.

One thing the drill needed that this document originally got wrong: the
runbook said to attest the three readiness gates "in staging only", which is
not a thing that can be done. `lib/autoRolloutReadiness.ts` is static code with
no environment dimension, so a gate moved to `passed` for staging is `passed`
in production. A fallback only happens on a routed turn and a turn is only
routed when readiness says ready, so the drill needed either a false entry in
the readiness register or a narrow request-scoped hole. It is the hole:
`lib/autoDrillOverride.ts`, four locks, production fails closed, readiness and
nothing else bypassed, every use logged and marked on the decision. A false
entry in the register would have outlived the drill and been indistinguishable
from a real judgement forever after.

| Variable | Meaning |
| --- | --- |
| `ROUTING_FAULT_INJECTION_SECRET` | ≥16 chars. Unset means the injector does not exist. Remove it when the drill is over |

Order that keeps each step checkable:

### 9.5 What a crashed attempt cost

A dispatch is recorded before the provider's stream is read and the outcome
after it. Between those two the process can die — a deploy, an OOM, a host
going away — and until this section existed the money simply vanished: the
provider had been called and paid, the attempt stayed `pending` for ever, and
no ledger anywhere carried the spend. Not a wrong number; no number.

Four pieces, and each answers a different question.

**What was it allowed to spend?** The hold alone does not say — it is a number
in a bucket shared with every other attempt on that provider. So the
reservation payload now carries an *attempt cost intent* per attempt, written
at the moment the hold is taken: model, provider, the estimate and reservation
it was sized from, the price snapshot with its version, and the reserved
provider cost. `lib/chatProviderHolds.ts` validates it against the holds on
every read and write, so a payload whose intents and holds disagree is refused
rather than settled.

**Who writes the cost, and when?** Whoever closes the attempt, in the same
transaction. `closeAttemptWithCost` compare-and-sets `RoutingAttempt` from
`pending` to its terminal outcome and writes `ChatAttemptUsage` together; the
writer that loses the CAS writes nothing at all, so a cost row can never be
recorded against an outcome its writer did not set. The attempt that ends the
turn is the exception, and only because its usage is not known any earlier —
settlement writes that one.

**What may the sweep conclude?** `lib/routingAttemptSweep.ts` closes attempts
that are dispatched, old, unleased and whose reservation is finished or
expired. It records `outcome: unknown_after_dispatch` — not `failed_pre_token`,
because nobody observed the provider call — and `failureLayer: process`,
because filing a host restart under `provider` would move conversations off a
model that did nothing wrong. Its cost row is the attempt's own reserved upper
bound, marked `costSource: reserved_upper_bound` and `usageSource:
crash_reconciliation`, with the token columns NULL. Zero would be a claim that
a call which demonstrably happened used nothing; invented token counts would be
numbers nobody measured. A database CHECK restricts NULL tokens to exactly that
provenance.

**What happens when the truth arrives late?** It is appended, never applied.
`ChatAttemptUsage` is immutable and unique per `(reservationId, attemptIndex)`,
so a later insert is skipped — and skipping is right for a replay and wrong for
a real observation, which would leave the estimate standing for ever while the
truth was known and discarded. `ChatAttemptUsageAdjustment` takes the
observation with the signed difference it makes, unique on its `observationId`
so a reconciliation file replayed twice moves the ledger once, and the delta
reaches `ProviderDailyUsage` in the same transaction that appends it. Resolved
cost is base plus adjustments — `resolvedAttemptCosts` — and it reports whether
a figure is still an unmeasured upper bound, because an estimate that reads
like measured spend is one somebody will plan against.

An adjustment is created with `appliedAt` NULL and marked only once the rollup
has actually taken the delta. If the rollup row is missing the adjustment stays
unmarked and the writer returns `adjustment_pending` rather than `corrected`;
`applyPendingAttemptCostAdjustments` is the consumer that finds those through
the partial index and applies them, recreating a missing rollup row rather than
leaving the delta stranded. Marking first and applying second is what makes two
replays apply one delta once.

**Something has to run all of this.** The fifteen-minute maintenance job now
drives the three recovery passes in the only order that works: reconcile
expired reservations, then sweep stale attempts — the sweep only considers an
attempt whose reservation is terminal or expired, so running it first would
defer a run's worth every time — then replay pending adjustments, which the
step before it can create. Until that wiring existed the last two had no
production caller at all: a sweep nobody ran, and a partial index nobody
consumed, which from the data is indistinguishable from having nothing to
recover.

There is deliberately no retry ceiling and no dead-letter queue. A provider
cost delta is not data that may be abandoned after N attempts; what it needs is
to stop being invisible. The step reports the pending count and the age of the
oldest unapplied correction, and an age past two maintenance runs raises
`CHAT_COST_ADJUSTMENT_BACKLOG`. One run failing to apply a delta is a blip; two
is a pattern nobody would otherwise see.

The steps are idempotent and do not depend on one another for correctness — the
sweep already accepts a reservation that is merely expired, and nothing in a
maintenance run creates the adjustments the replay applies. They run after the
primary reconciliation to keep reporting and operational ownership predictable,
not because either needs the other.

**Each sweep signal gets the threshold its meaning earns.** Alerting on "closed
without a cost row" as one number would either shout about instrumentation-only
runs or stay silent about a writer that stopped recording intents, so the total
is split by reason:

| Reason | Meaning | Threshold |
| --- | --- | --- |
| `no_reservation` | An instrumentation-only run | Counted; never alerts |
| `legacy_missing_cost_intent` | Written before intents existed | Counted; ages out |
| `missing_cost_intent` | Written after the cutover, carrying none | One is an incident |
| `dangling_reservation` | The run points at a row that is gone | One is an incident |
| `invalid_cost_intent_payload` | The payload will not validate | One is an incident |
| `cost_intent_identity_mismatch` | The intent names a model the attempt did not run | One is an incident |
| `unclassified_missing_cost_intent` | No cutover configured | Warning naming the variable |

History and defect are told apart by `AUTO_ROUTER_COST_INTENT_CUTOVER_AT`, the
moment intents began being written, compared against the reservation's own
creation time. Unset, the two cannot be distinguished at all — so the unset
configuration is what gets reported, rather than the alarm quietly answering
"legacy" to everything.

**An intent and a hold answer different questions.** The intent is the
authorization — which model, at which rates, up to what — and *every*
dispatched attempt has one, including a turn whose rates are all zero. A hold
is money actually put in a budget bucket, which only a positive authorization
does. So:

| Intent | Hold | Meaning |
| --- | --- | --- |
| zero | absent | A free turn. Normal, and it still gets a cost row |
| positive | both periods | The ordinary case |
| positive | one or none | A hold was lost — refused on read |
| zero | present | Money nothing authorized — refused on read |
| absent | present | The bucket moved and nothing says why — refused on read |

That separation is what made the zero case legible. It used to have neither
half, so a sweep could only say "nothing to price" and had no way to tell a
free model from an authorization that went missing — and the fallback path
wrote a zero hold where acquisition wrote nothing, so the same free model left
two different shapes. Now a zero authorization is an explicit record and the
sweep writes a cost row for it: `costSource: reserved_upper_bound` with a cost
of zero says *the ceiling this call was allowed was nothing*, which is not a
claim that the provider charged nothing — a native web search's own per-call
charge sits outside the reservation entirely — and a late actual corrects it
through the ordinary adjustment path.

The models that authorize nothing are still reported by name, as
`provider/modelId` counts taken from the **attempt row** rather than the
payload: a fallback's payload `modelId` is the primary's and always will be.
`npm run check:model-pricing-db` reads the catalogue from the other side and
reports any enabled model pricing every token at zero. One name in either list
nobody meant to be free is the signal; a per-occurrence page would only ever be
about a turn behaving correctly.

The intent's model and provider are checked against the attempt row on every
sweep, because nothing else compares them and pricing one model's call at
another's rates is what that would cause.

**The provider budget period is anchored once, when the turn is authorized.**
`providerBudgetPeriodStarts` is written into the reservation whether or not a
hold is taken, and every later write reads it: a fallback's hold, and the
settlement of a provider the reservation never held anything against. One
logical response is charged to one period even when it crosses UTC midnight.

It was previously borrowed from whichever held entry happened to share the
period, which worked only while something was held — so a turn whose primary
reserved nothing had no entry to borrow from and a fallback's real spend was
dropped on the floor. A free model running a paid native web search is exactly
that shape.

None of the alternatives to storing it are sound. A user's `day` bucket is
anchored to their account's own reckoning and can name a different day than
the provider's UTC one. `createdAt` is the database's clock rather than the one
the reservation was computed against, and the two can fall either side of
midnight. The period is part of the authorization, not something to reconstruct
afterwards. A payload written before the anchor existed recovers it from the
provider holds it already carries — those were taken at the same moment, so
their `periodStart` *is* the anchor — and one carrying neither is refused with
`no_provider_budget_period` rather than guessed at.

`unexpectedCostOutcome` is an incident on the first occurrence: the sweep
cannot produce those outcomes by construction, so one means a contract broke.
`failed` is not, on its own — a database that was briefly unavailable costs a
delay, and the attempt is still `pending` for the next run. What is worth a
call is the sweep falling behind: more eligible attempts than one batch can
take, or one eligible for longer than thirty minutes to become stale plus two
fifteen-minute runs.

The backlog counts what the sweep would actually act on, sharing its exact
predicate. Counting by age alone included turns that are legitimately still
streaming — deep research runs past thirty minutes — so an alarm on that number
would have fired on healthy traffic. `agedPending` is still reported beside it
as a health figure.

**Every writer is atomic, including the sweep.** The sweep reads and validates
the cost intent first, then closes and records in one transaction through
`closeAttemptWithCost`; a failure takes the close with it, so the attempt stays
`pending` and the next sweep retries. An attempt whose payload carries no
intent is closed without a cost row and counted as `closedWithoutCostIntent`,
never folded into the success count — nobody can now state what that attempt
cost, and that is a hole in the ledger rather than an ordinary sweep. A payload
that fails to read is reported separately again, as
`invalid_cost_intent_payload`: the first is a closed set that ages out, the
second is a defect happening now.

**Single-attempt turns settle through the same writer.** They are most of the
traffic, and their accrual used to happen after the settlement transaction
committed — so a crash in that window lost the rollup with no way to rebuild
it, the reservation already being terminal. The cost row, the rollup, the
terminal status and the settlement pointer now commit together. Shadow telemetry and the
provider balance alert stay outside, and the first of those is not about speed:
`recordShadowSettlement` swallows its own errors because the contract is that
shadow telemetry never fails a paid request, and a statement that fails on a
transaction's own connection aborts that transaction whatever the caller does
with the exception. Running it inside would have made the contract untrue in
exactly the case it exists for — and it ran on the global client while the
transaction held one, a second connection per settlement and a pool that can
deadlock against itself. Outside the commit it also cannot record a settlement
that never happened.

The accrual is the transaction's *last* statement. `ProviderDailyUsage` is
keyed on (provider, model, day), so it is one row shared by every turn on that
model — the hottest row here — and whoever touches it holds it until COMMIT.
Touching it early would serialise every concurrent turn on that model across
the whole tail of the settlement; touching it last narrows that to the commit
itself. When a fallback has two of them they are taken in sorted order, so two
settlements holding two rollup rows cannot deadlock on each other.

The two ledgers stay separated at their furthest apart here: a crash refunds
the user in full, keeps the provider's cost, and names no billed attempt.
`ChatCreditReservation.settlementAttemptIndex` is therefore allowed to be NULL
on a refund, and the deferred trigger demands a pointer only from a settlement
that actually charged credits.

1. ~~a deterministic test double where the first reader raises a pre-token
   error and the second succeeds, fails, or is cancelled — before any real
   provider~~ — done, above;
2. ~~the per-attempt execution state and the multi-attempt settlement
   contract~~ — done, above;
3. ~~the swap, behind a flag that is off~~ — done, §9.3;
4. staging fault injection on the first provider, confirming in the database
   and the logs: one run, one reservation, two attempts, one settlement, one
   lease release;
5. fallback failure and disconnect-during-fallback, then enable.

Prerequisite to all of them, and now done: crash provider cost accrual, §9.5.
The branch was held merge-blocked until it landed, because a fallback doubles
the window in which a process can die between a dispatch and its outcome, and
enabling one without the accrual would have made provider spend quietly
unaccountable at exactly the rate the feature succeeds.

This is its own change and should not ride along with the pieces above.

## 10. Record

| Record | Entered by | Date |
| --- | --- | --- |
| Shadow report attested | | |
| Offline quality evaluation attested | | |
| Attempt/manifest boundary attested | | |
| Cohort salt chosen | | |
| First cohort percentage set | | |
