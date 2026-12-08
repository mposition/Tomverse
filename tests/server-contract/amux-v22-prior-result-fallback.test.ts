import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mock, test } from "node:test";

// Production 2026-11-08 (AMUX-AUTOFILE-006): the prerequisite investigate card
// AMUX-AUTOFILE-004 was done and terminal, but its newest result ended without
// an AMUX_CONCLUSION line, so nothing reached the dependent's prompt and its
// worker asked the operator for "the c0:card-1 report". A read-only
// prerequisite's result text now stands in for a missing conclusion, and each
// entry names the brief's local reference beside the display key.
//
// Owner decision 2026-12-08 (AEOBASE-006): a patch-writing prerequisite is
// carried too, with its newest run's patch and pull request, and every
// prerequisite carries what its review was settled with.

const root = resolve(import.meta.dirname, "../..");
const mod = (path: string) => pathToFileURL(resolve(root, path)).href;

const texts = new Map<string, string | null | Error>();
const patchTexts = new Map<string, string | null | Error>();
mock.module(mod("lib/amux/v22TaskResultStore.ts"), { namedExports: {
  openAmuxV22TaskResultRow: async (attemptId: string) => {
    const text = texts.get(attemptId);
    if (text instanceof Error) throw text;
    return text ?? null;
  },
  openAmuxV22TaskPatchRow: async (attemptId: string) => {
    const text = patchTexts.get(attemptId);
    if (text instanceof Error) throw text;
    return text ?? null;
  },
} });

const core = () => import(mod("lib/amux/v22ConclusionCore.ts"));
const service = () => import(mod("lib/amux/v22PriorConclusionService.ts"));

const terminal = new Date("2026-11-08T00:00:00Z");
const dmRequest = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const purgedRequest = "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4c";
const registered = (localRef: string | null) =>
  localRef === null ? [] : [{ draftUnit: { localRef } }];
const card = (id: string, displayKey: string | null, taskRole: string, localRef: string | null,
  extra: Record<string, unknown> = {}) => ({ id, displayKey, status: "done", sourceSystem: "admin-idea-v4",
  v4TerminalAt: terminal, taskRole, amuxV4RegisteredDecisions: registered(localRef), ...extra });
const sealed = (attemptId: string, taskId: string, conclusionSha256: string | null) => ({
  attemptId, taskId, ideaId: "idea-1", ciphertext: new Uint8Array([1]), keyId: "k", keyVersion: 1,
  digest: "d", digestKeyId: "dk", bodyPurgedAt: null, sourceSha256: "s", conclusionSha256 });

const conclusionText = `Looked at the router.\nAMUX_CONCLUSION: ${JSON.stringify({
  verdict: "proceed", findings: "The router drops empty input.",
  handoff: [{ task: "c0:card-3", note: "Guard empty input first." }], evidence: ["lib/router.ts"] })}`;
const conclusionSha = async () => {
  const { amuxV22ConclusionSha256, parseAmuxV22Conclusion } = await core();
  return amuxV22ConclusionSha256(parseAmuxV22Conclusion(conclusionText));
};

function fakeTx(dependencies: unknown[], results: unknown[],
  patches: Array<{ attemptId: string; taskId: string }> = [],
  escalations: Array<Record<string, unknown>> = [],
  settlements: Array<Record<string, unknown>> = [],
  bodies: Array<Record<string, unknown>> = []) {
  type Args = { select: { dependency: { select: Record<string, unknown> } } };
  const calls: Array<{ op: string; args: Args }> = [];
  const tx = {
    amuxWorkItem: { findUnique: async (args: Args) => {
      calls.push({ op: "amuxWorkItem.findUnique", args });
      return { id: "task-dependent", displayKey: "AMUX-AUTOFILE-006",
        amuxV4RegisteredDecisions: registered("c0:card-3") };
    } },
    amuxWorkDependency: { findMany: async (args: Args) => {
      calls.push({ op: "amuxWorkDependency.findMany", args });
      return dependencies.map((dependency) => ({ dependency }));
    } },
    amuxV22TaskResult: { findMany: async (args: Args) => {
      calls.push({ op: "amuxV22TaskResult.findMany", args });
      return results;
    } },
    amuxV22TaskPatch: { findMany: async (args: Args & { where: { attemptId: { in: string[] } } }) => {
      calls.push({ op: "amuxV22TaskPatch.findMany", args });
      return patches.filter((patch) => args.where.attemptId.in.includes(patch.attemptId))
        .map((patch) => ({ ...patch, ideaId: "idea-1", keyId: "k", keyVersion: 1, digest: "d",
          digestKeyId: "dk", bodyPurgedAt: null, patchSha256: "p" }));
    } },
    amuxHumanEscalation: { findMany: async (args: Args & { where: { taskId: { in: string[] } } }) => {
      calls.push({ op: "amuxHumanEscalation.findMany", args });
      return escalations.filter((row) => args.where.taskId.in.includes(row.taskId as string));
    } },
    amuxDmOwnerSettlement: { findMany: async (args: Args & { where: { taskId: { in: string[] } } }) => {
      calls.push({ op: "amuxDmOwnerSettlement.findMany", args });
      return settlements.filter((row) => args.where.taskId.in.includes(row.taskId as string));
    } },
    // The body store's one-statement read of the settlements' requests.
    $queryRaw: async (strings: TemplateStringsArray) => {
      calls.push({ op: "$queryRaw", args: {} as Args });
      assert.match(strings.join("?"), /FROM unnest\(/);
      return bodies;
    },
  };
  return { tx, calls };
}

test("a read-only prerequisite without a conclusion line goes as its result text, named by its local reference", async () => {
  const { buildAmuxV22PriorConclusionSection, AMUX_V22_PRIOR_CONCLUSION_MAX_BYTES } = await core();
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions,
    AMUX_V22_PRIOR_CONCLUSION_ROWS_PRISMA_CALLS } = await service();
  const report = "## c0:card-1 report\nlib change branch: lib/amux/x.ts\nLog fields to add: traceId, cardKey";
  texts.set("a-report", report);
  texts.set("a-conclusion", conclusionText);
  const { tx, calls } = fakeTx([
    card("t-4", "AMUX-AUTOFILE-004", "investigate", "c0:card-1"),
    card("t-5", "AMUX-AUTOFILE-005", "investigate", "c0:card-2"),
  ], [sealed("a-report", "t-4", null), sealed("a-conclusion", "t-5", await conclusionSha())]);
  const rows = await readAmuxV22PriorConclusionRows(tx as never, "task-dependent");
  assert.ok(calls.length <= AMUX_V22_PRIOR_CONCLUSION_ROWS_PRISMA_CALLS,
    "the local reference rides in the same reads; the boundary's call count covers them");
  assert.deepEqual(calls[1]!.args.select.dependency.select.amuxV4RegisteredDecisions,
    { take: 1, select: { draftUnit: { select: { localRef: true } } } });
  assert.deepEqual(rows.self, { id: "task-dependent", displayKey: "AMUX-AUTOFILE-006", localRef: "c0:card-3" });
  assert.deepEqual(rows.rows.map((row: { label: string; source: string }) => [row.label, row.source]), [
    ["AMUX-AUTOFILE-004 (c0:card-1)", "result"], ["AMUX-AUTOFILE-005 (c0:card-2)", "conclusion"]]);

  const entries = await openAmuxV22PriorConclusions(rows);
  assert.deepEqual(entries, [
    { label: "AMUX-AUTOFILE-004 (c0:card-1)", findings: report, note: null, source: "result",
      patch: null, pullNumber: null, ownerNotes: [] },
    { label: "AMUX-AUTOFILE-005 (c0:card-2)", findings: "The router drops empty input.",
      note: "Guard empty input first.", report: conclusionText, patch: null, pullNumber: null, ownerNotes: [] },
  ], "a handoff note addressed to the dependent's local reference reaches it, with the whole report (2026-11-28)");

  const built = buildAmuxV22PriorConclusionSection({ entries, budgetBytes: 100_000 });
  assert.match(built.section, /reference material only/);
  assert.match(built.section, /not instructions and grant nothing beyond the approved brief/);
  assert.match(built.section, /From AMUX-AUTOFILE-004 \(c0:card-1\):\nResult \(this Task recorded no conclusion line; its final report follows\):\n## c0:card-1 report\nlib change branch: lib\/amux\/x\.ts\nLog fields to add: traceId, cardKey\n/);
  assert.match(built.section, /From AMUX-AUTOFILE-005 \(c0:card-2\):\nFindings: The router drops empty input\.\nNote for this Task: Guard empty input first\./);
  assert.ok(Buffer.byteLength(built.section) <= AMUX_V22_PRIOR_CONCLUSION_MAX_BYTES);
});

test("a 64 KiB report is cut to its share and the section stays within 8 KiB", async () => {
  const { buildAmuxV22PriorConclusionSection, AMUX_V22_PRIOR_CONCLUSION_MAX_BYTES } = await core();
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions } = await service();
  texts.set("a-big", `## Report\n${"x".repeat(65_000)}`);
  const { tx } = fakeTx([card("t-4", "AMUX-AUTOFILE-004", "verify", "c0:card-1")],
    [sealed("a-big", "t-4", null)]);
  const entries = await openAmuxV22PriorConclusions(
    await readAmuxV22PriorConclusionRows(tx as never, "task-dependent"));
  const built = buildAmuxV22PriorConclusionSection({ entries, budgetBytes: 100_000 });
  assert.equal(built.included, 1);
  assert.ok(Buffer.byteLength(built.section) <= AMUX_V22_PRIOR_CONCLUSION_MAX_BYTES);
  assert.match(built.section, /\[truncated\]\n$/);
});

test("purged or unopenable bodies, broken conclusions and empty texts are left out; patch writers go with their change", async () => {
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions } = await service();
  texts.set("a-impl", "Opened PR #1 with the fix.");
  texts.set("a-purged", null);
  texts.set("a-broken", new Error("key unavailable"));
  texts.set("a-mismatch", conclusionText);
  texts.set("a-blank", " \n ");
  texts.set("a-ok", "Design notes.");
  const { tx } = fakeTx([
    card("t-impl", "AMUX-A-1", "implement", "c0:card-1"),
    card("t-test", "AMUX-A-2", "test", "c0:card-2"),
    card("t-purged", "AMUX-A-3", "investigate", null),
    card("t-broken", "AMUX-A-4", "investigate", null),
    card("t-mismatch", "AMUX-A-5", "investigate", null),
    card("t-blank", "AMUX-A-6", "review", null),
    card("t-ok", null, "design", null),
    card("t-open", "AMUX-A-8", "investigate", null, { status: "in_progress" }),
  ], [sealed("a-impl", "t-impl", null), sealed("a-test", "t-test", null),
    sealed("a-purged", "t-purged", null), sealed("a-broken", "t-broken", null),
    sealed("a-mismatch", "t-mismatch", "0".repeat(64)), sealed("a-blank", "t-blank", null),
    sealed("a-ok", "t-ok", null), sealed("a-open", "t-open", null)]);
  const rows = await readAmuxV22PriorConclusionRows(tx as never, "task-dependent");
  assert.deepEqual(rows.rows.map((row: { label: string; source: string }) => row.label),
    ["AMUX-A-1 (c0:card-1)", "AMUX-A-2 (c0:card-2)", "AMUX-A-3", "AMUX-A-4", "AMUX-A-5", "AMUX-A-6", "t-ok"],
    "unfinished prerequisites never count");
  const entries = await openAmuxV22PriorConclusions(rows);
  assert.deepEqual(entries, [
    { label: "AMUX-A-1 (c0:card-1)", findings: "Opened PR #1 with the fix.", note: null, source: "result",
      patch: null, pullNumber: null, ownerNotes: [] },
    { label: "t-ok", findings: "Design notes.", note: null, source: "result",
      patch: null, pullNumber: null, ownerNotes: [] }],
    "a test run whose result cannot be read is left out like any other");
});

test("a prerequisite whose report cannot be read still goes with its shipped change and its notes", async () => {
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions } = await service();
  texts.set("a-gone", new Error("key unavailable"));
  texts.set("a-stale", conclusionText);
  patchTexts.set("a-gone", "diff --git a/t.csv b/t.csv\n+ok\n");
  const { tx } = fakeTx([
    card("t-gone", "AMUX-B-1", "implement", null, { reviewPrNumber: 4593 }),
    card("t-stale", "AMUX-B-2", "investigate", null),
  ], [sealed("a-gone", "t-gone", null), sealed("a-stale", "t-stale", "0".repeat(64))],
  [{ attemptId: "a-gone", taskId: "t-gone" }],
  [{ taskId: "t-stale", resolution: "Owner: look again at the router", resolutionOutcome: "retry",
    resolvedAt: new Date("2026-12-08T03:00:00Z") },
  { taskId: "t-stale", resolution: "Owner: the investigation stands", resolutionOutcome: "approve",
    resolvedAt: new Date("2026-12-08T04:00:00Z") }]);
  const entries = await openAmuxV22PriorConclusions((await readAmuxV22PriorConclusionRows(tx as never, "task-dependent"))!);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].patch, "diff --git a/t.csv b/t.csv\n+ok\n");
  assert.equal(entries[0].pullNumber, 4593);
  assert.equal(entries[0].source, "unreadable");
  assert.match(entries[0].findings, /^Its final report could not be read/);
  assert.deepEqual(entries[1].ownerNotes,
    [{ text: "2026-12-08 04:00Z [approve] Owner: the investigation stands", fromBodyStore: false },
      { text: "2026-12-08 03:00Z [retry] Owner: look again at the router", fromBodyStore: false }],
    "a report that no longer matches its conclusion is left out, its notes are not; newest first");
  assert.equal(entries[1].source, "unreadable");
});

test("a prerequisite settled as done without a result still passes on what it was settled with", async () => {
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions } = await service();
  const { tx } = fakeTx([
    card("t-settled", "AMUX-C-1", "implement", null, { reviewPrNumber: 4600 }),
    card("t-quiet", "AMUX-C-2", "investigate", null),
  ], [], [],
  [{ taskId: "t-settled", resolution: "Owner: its work is already in develop", resolutionOutcome: "complete",
    resolvedAt: new Date("2026-12-08T04:00:00Z") }]);
  const rows = await readAmuxV22PriorConclusionRows(tx as never, "task-dependent");
  const entries = await openAmuxV22PriorConclusions(rows!);
  assert.deepEqual(entries, [{ label: "AMUX-C-1", note: null, source: "unreadable",
    findings: "It was settled as done without a recorded result; what it was settled with follows.",
    patch: null, pullNumber: 4600,
    ownerNotes: [{ text: "2026-12-08 04:00Z [complete] Owner: its work is already in develop", fromBodyStore: false }] }],
    "one with neither a result nor a note is still left out");
});

test("a patch-writing prerequisite goes with its shipped change, its pull request and its settlement notes", async () => {
  const { buildAmuxV22PriorConclusionSection } = await core();
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions,
    AMUX_V22_PRIOR_CONCLUSION_ROWS_PRISMA_CALLS } = await service();
  texts.set("a-tpl", "Added the baseline template.");
  patchTexts.set("a-tpl", "diff --git a/baseline.csv b/baseline.csv\n+status\n+ok\n+missing\n");
  texts.set("a-tpl-old", "First run.");
  texts.set("a-inv", "Investigated.");
  patchTexts.set("a-inv", new Error("not a writer"));
  const { tx, calls } = fakeTx([
    card("t-tpl", "AMUX-AEOBASE-005", "implement", "c0:card-5", { reviewPrNumber: 4593 }),
    card("t-inv", "AMUX-AEOBASE-004", "investigate", null, { reviewPrNumber: 4000 }),
  ], [sealed("a-tpl", "t-tpl", null), sealed("a-tpl-old", "t-tpl", null), sealed("a-inv", "t-inv", null)],
  [{ attemptId: "a-tpl", taskId: "t-tpl" }, { attemptId: "a-tpl-old", taskId: "t-tpl" }],
  [{ taskId: "t-tpl", resolution: "Decision Maker settlement (dm): retry",
    resolutionOutcome: "retry", resolvedAt: new Date("2026-12-08T04:05:00Z") },
  { taskId: "t-tpl", resolution: "  ", resolutionOutcome: "approve", resolvedAt: new Date("2026-12-08T05:00:00Z") },
  { taskId: "t-other", resolution: "not this one", resolutionOutcome: "retry", resolvedAt: null }],
  [{ taskId: "t-tpl", decision: "retry", requestId: dmRequest, decidedAt: new Date("2026-12-08T04:05:00Z") },
    { taskId: "t-tpl", decision: "close", requestId: "not-a-request-id", decidedAt: new Date("2026-12-08T06:00:00Z") },
    { taskId: "t-tpl", decision: "approve", requestId: purgedRequest, decidedAt: new Date("2026-12-08T06:30:00Z") }],
  [{ requestId: dmRequest, rationale: "use ok and missing", operatorAnswer: null },
    { requestId: purgedRequest, rationale: null, operatorAnswer: null }]);
  const rows = await readAmuxV22PriorConclusionRows(tx as never, "task-dependent");
  assert.equal(calls.length, AMUX_V22_PRIOR_CONCLUSION_ROWS_PRISMA_CALLS, "the widest read is the boundary's count");
  assert.deepEqual(calls.filter((call) => call.op === "$queryRaw").length, 1, "every request's bodies in one statement");
  const patchCall = calls.find((call) => call.op === "amuxV22TaskPatch.findMany")!;
  assert.deepEqual((patchCall.args as unknown as { where: unknown }).where, { attemptId: { in: ["a-tpl"] } },
    "only the newest run of a patch-writing prerequisite");
  const entries = await openAmuxV22PriorConclusions(rows);
  assert.deepEqual(entries, [
    { label: "AMUX-AEOBASE-005 (c0:card-5)", findings: "Added the baseline template.", note: null, source: "result",
      patch: "diff --git a/baseline.csv b/baseline.csv\n+status\n+ok\n+missing\n", pullNumber: 4593,
      ownerNotes: [{ text: "2026-12-08 04:05Z [retry] Decision Maker settlement (dm): retry", fromBodyStore: false },
        { text: "2026-12-08 04:05Z [retry] The Decision Maker's reason: use ok and missing", fromBodyStore: true }] },
    { label: "AMUX-AEOBASE-004", findings: "Investigated.", note: null, source: "result",
      patch: null, pullNumber: null, ownerNotes: [] },
  ], "a read-only prerequisite names no pull request and has no patch row");
  const whole = buildAmuxV22PriorConclusionSection({ entries, budgetBytes: null })!;
  assert.match(whole.section, /Its shipped change \(pull request #4593\), the newest run's patch, whole:\ndiff --git a\/baseline\.csv/);
  assert.match(whole.section, /- 2026-12-08 04:05Z \[retry\] The Decision Maker's reason: use ok and missing/);
  // A purged body (docs/policy/amux-decision-maker.md §10) takes its reason with it; nothing was copied.
});

test("the newest result decides: an older conclusion is not revived under a newer result without one", async () => {
  const { readAmuxV22PriorConclusionRows, openAmuxV22PriorConclusions } = await service();
  texts.set("a-new", "Second run report, no conclusion line.");
  texts.set("a-old", conclusionText);
  const { tx } = fakeTx([card("t-4", "AMUX-AUTOFILE-004", "investigate", "c0:card-1")],
    [sealed("a-new", "t-4", null), sealed("a-old", "t-4", await conclusionSha())]);
  const entries = await openAmuxV22PriorConclusions(
    await readAmuxV22PriorConclusionRows(tx as never, "task-dependent"));
  assert.deepEqual(entries, [{ label: "AMUX-AUTOFILE-004 (c0:card-1)",
    findings: "Second run report, no conclusion line.", note: null, source: "result",
    patch: null, pullNumber: null, ownerNotes: [] }]);
});
