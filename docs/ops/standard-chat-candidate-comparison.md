# Matched standard Chat candidate comparison

Use this diagnostic before the next Auto Router optimizer cycle. The starter
set covers a short fact question, a technical explanation, and Korean
translation. The question, ordered official excerpts and citation links are
committed in [the case set](../../scripts/standard-chat-candidate-cases.json).
An additional topic needs its own cases and rubric.

## Collect matching pairs

From a local PowerShell at the repository root with Node and project
dependencies installed, print the exact prompts and their UTF-8 SHA-256
digests. This command reads local files and needs no credentials.

```powershell
node --import tsx scripts/compare-standard-chat-candidates.mjs --plan
```

Register two enabled standard candidates before sending questions. Keep model
IDs in fixed A/B roles for the report. Use manual Chat on the same build with
web search off and new conversations so the two candidates receive the same
public evidence without varying search results. Keep language, memory, tools
and any generation overrides fixed. Record a SHA-256 of the same JSON settings
object in each capture. Run the pair sequentially and alternate which model
goes first by case and repetition. Keep all attempts, including failures and
missing browser reports.

An independent reviewer sees the exact two answers with neutral side labels,
the question, official excerpts and required checks. Record each check for each
answer and choose A, B or equal in both presentation orders. Here A always
means the first displayed answer. Use the SHA-256 of the exact answer reviewed
to join its review to the capture. A consistent winner must pass that case's
checks. A tie requires an explicit equal vote in both orders and both answers
passing. Protect this comparison from timing bias by withholding the latency
report until adjudication finishes.

## Produce the evidence report

Use a local JSON manifest with these fields. Record actual inputs from the
capture, including the SHA-256 of the complete prompt as submitted.

| Level | Fields |
| --- | --- |
| Manifest | `version` from the plan, `origin` (`recorded` or `fixture`), `cycleStartsAt` (UTC cutoff), deployed Git `build` (full SHA), `settingsSha256`, `models` (`a` and `b`), `pairs` |
| Pair | `caseId`, zero-based `repeat`, captures `a` and `b`, optional `review` |
| Capture | `traceId` (Chat response `X-Request-ID`), `promptSha256`, `settingsSha256`, `webSearchMode`, `answerSha256` (null when unavailable) |
| Review | `reviewedAt` (UTC), `a` and `b` with `answerSha256` and a `checks` object keyed by the plan's check IDs, plus votes `ab` and `ba` (`A`, `B`, or `equal`) |

Supply a read-only JSON array export of the existing `ResponseLatencySample`
rows for those IDs with `:server` and `:client` suffixes. Include `id`,
`createdAt` as an ISO UTC string, `source`, `product`, `mode`, `modelId`,
`outcome`, and `timings`. The server row confirms the dispatched model and
build using `timings._context`; the client row supplies first content and
completion. The report reads these two local files without database or
provider access.

```powershell
node --import tsx scripts/compare-standard-chat-candidates.mjs --manifest captured-pairs.json --timings timing-export.json
```

Read per-case quality verdicts alongside separate paired first-content and
completion distributions. A negative B-minus-A duration means B took less
time. Missing browser timings remain unknown and failed or cancelled outcomes
stay visible in the case rows.

`preCycleComparisons` contains one reviewable row per case with matching
controls, timing for both arms before the cutoff and an admitted quality
verdict. Conflicting repetitions withhold that case. Fixture runs keep this
array empty. Review the artifact and confirm both IDs are eligible in the
next cycle's live candidate menu before using it as evidence. The current
optimizer has no import path for this artifact. This small diagnostic set
produces case-level evidence.
