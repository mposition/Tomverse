// What the Decision Maker and a v22 worker are given to judge with (owner
// decision 2026-12-05, the AMUX-PUBLIC-006 retrospective): the worker's
// verification rules, one question per patch, the Decision Maker's earlier
// answers and what a person did with them, running the patch, and a
// dependency's own change.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DM_APPLIED_FOR_OWNER_TEXT,
  DM_RUN_THE_PATCH_WORDS,
  dmDependencyResultsText,
  dmEarlierJudgmentsText,
  dmEarlierQuestionSummary,
  dmWorkspaceCardPointer,
} from "../lib/amux/decisionMakerWorkspaceCore.ts";
import {
  AMUX_V22_OWNER_QUESTION_RULES,
  AMUX_V22_VERIFICATION_RULES,
} from "../lib/amux/v22OwnerQuestionCore.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("a worker is told to run its tests with tsx, report the counts, and break a regression test once", () => {
  assert.match(AMUX_V22_VERIFICATION_RULES, /^Verification:/);
  assert.match(AMUX_V22_VERIFICATION_RULES, /node --import tsx --test <file>/);
  assert.match(AMUX_V22_VERIFICATION_RULES, /--conditions=react-server --experimental-test-module-mocks/);
  assert.match(AMUX_V22_VERIFICATION_RULES, /ERR_UNKNOWN_FILE_EXTENSION/);
  assert.match(AMUX_V22_VERIFICATION_RULES, /Do not report the work as done but unverified/);
  assert.match(AMUX_V22_VERIFICATION_RULES, /break once, on purpose/);
  // A criterion it cannot meet as written is asked about, not met on another target.
  assert.match(AMUX_V22_OWNER_QUESTION_RULES, /cannot be met as written[^]*do not meet it on a different target/);
});

test("the verification rules go to a run with a checkout, not to the inline read-only prompt", () => {
  const delivery = read("lib/amux/delivery.ts");
  const uses = delivery.split("${AMUX_V22_VERIFICATION_RULES}").length - 1;
  assert.equal(uses, 1, "the workspace prompt only");
  assert.match(delivery, /\$\{AMUX_V22_OWNER_QUESTION_RULES\}\\n\\n` \+\n\s*\/\/[^\n]*\n\s*`\$\{AMUX_V22_VERIFICATION_RULES\}/);
});

test("a v22 Task's T2 draft is not asked about again: its settlement or result review is the one question", () => {
  const notV22 = /NOT EXISTS \(SELECT 1 FROM "AmuxV22WorkerAssignment" a WHERE a\."workItemId" = r\."cardId"\)/;
  const sync = read("lib/engineeringAgentT2DmReviewService.ts");
  const pending = sync.slice(sync.indexOf("const pending"), sync.indexOf("const closing"));
  assert.match(pending, notV22, "the relay files no card for it");
  // Cards already filed still close: the closing read is untouched.
  assert.doesNotMatch(sync.slice(sync.indexOf("const closing"), sync.indexOf("return { pending, closing }")), notV22);
  const queue = read("lib/amux/ownerQueueDmStatusRead.ts");
  assert.match(queue.slice(queue.indexOf("T2Row[]>`"), queue.indexOf("SettlementRow[]>`")), notV22,
    "nor does the owner queue show it as a path");
});

test("a card with a patch or a report tells the Decision Maker to run it; a question's card does not", () => {
  assert.match(DM_RUN_THE_PATCH_WORDS, /run the tests it touches in repo-patched\//);
  assert.match(DM_RUN_THE_PATCH_WORDS, /node --import tsx --test <file>/);
  assert.match(DM_RUN_THE_PATCH_WORDS, /break once what it guards, confirm the test fails, then restore it/);
  assert.match(DM_RUN_THE_PATCH_WORDS, /could not run a test is not a\nfinding about the code: run it yourself/);
  assert.match(DM_RUN_THE_PATCH_WORDS, /different target than the one it names, say so rather than asking for another run/);
  for (const files of [["PATCH.diff"], ["CRITERIA.md", "FINDINGS.md"], ["CRITERIA.md", "FINDINGS.md", "PATCH.diff", "CONTEXT.md"]]) {
    assert.ok(dmWorkspaceCardPointer(files).endsWith(`\n${DM_RUN_THE_PATCH_WORDS}`), files.join());
  }
  assert.ok(!dmWorkspaceCardPointer(["CONTEXT.md"]).includes("repo-patched/"));
  assert.ok(!dmWorkspaceCardPointer([]).includes("repo-patched/"));
});

test("a dependency's change follows its result, whole; one that left none says so; one not read adds nothing", () => {
  const change = `diff --git a/locales/en.ts b/locales/en.ts\n${"+  key: 'x',\n".repeat(3_000)}`;
  const text = dmDependencyResultsText([
    { label: "AMUX-PUBLIC-004", status: "done", title: "Fix copy", result: "Corrected 3 keys.", change },
    { label: "AMUX-PUBLIC-005", status: "done", title: null, result: "Nothing to change.", change: null },
    { label: "AMUX-PUBLIC-009", status: "backlog", title: null, result: null },
  ]);
  assert.match(text, /then that run's change to the repository, whole, when it made one\./);
  assert.ok(text.includes(`## AMUX-PUBLIC-004 (done): Fix copy\n\nCorrected 3 keys.\n\n### AMUX-PUBLIC-004's change\n\n${change}`));
  assert.ok(text.includes("### AMUX-PUBLIC-005's change\n\n(This card's run left no change that could be read.)"));
  assert.ok(!text.includes("AMUX-PUBLIC-009's change"));
  assert.ok(text.endsWith("## AMUX-PUBLIC-009 (backlog)\n\n(This card has no run result that could be read.)"));
});

test("a question's summary is its first line and the lines that name what it is about", () => {
  const question = [
    "Should this run's change be applied?",
    "",
    "Task AMUX-PUBLIC-006 (impl, grade B), status review.",
    "Why it waits: the run finished with a change.",
    "A long paragraph of the run's findings that is not repeated.",
    "Files (2):",
    "- tests/publicCopy.test.mjs (+19 -0)",
    "  indented detail",
    "Pull request #4512, files (1):",
  ].join("\n");
  assert.equal(dmEarlierQuestionSummary(question), [
    "Should this run's change be applied?",
    "Task AMUX-PUBLIC-006 (impl, grade B), status review.",
    "Why it waits: the run finished with a change.",
    "Files (2):",
    "- tests/publicCopy.test.mjs (+19 -0)",
    "Pull request #4512, files (1):",
  ].join("\n"));
  assert.equal(dmEarlierQuestionSummary("Only a line."), "Only a line.");
});

test("earlier questions show, oldest first, what was proposed, why, and what a person did with it", () => {
  assert.equal(dmEarlierJudgmentsText([]), null);
  const at = (day) => new Date(`2026-12-0${day}T03:00:00Z`);
  const base = { question: "Apply the patch?", resultKind: "proposal", optionId: null, answer: null,
    rationale: null, escalationReason: null, judgment: null, operatorAnswer: null };
  const text = dmEarlierJudgmentsText([
    { ...base, cardId: "AOS-42", askedAt: at(3), optionId: "retry",
      rationale: "The test checks points.note, which AMUX-PUBLIC-004 never changed.", judgment: "reject" },
    { ...base, cardId: "ETR-36", askedAt: at(4), answer: "Apply it.", judgment: "edit_confirm",
      operatorAnswer: "Do not apply; fix the test first." },
    { ...base, cardId: "ETR-37", askedAt: at(4), optionId: "apply", judgment: "confirm" },
    { ...base, cardId: "AOS-43", askedAt: at(5), resultKind: "escalate", escalationReason: "The criterion cannot be met." },
    { ...base, cardId: "AOS-44", askedAt: at(5), question: null, resultKind: "timeout" },
    { ...base, cardId: "CC3-2", askedAt: at(6), answer: "Skip the removal criterion for keys with no placeholder.",
      appliedForOwner: true },
  ]);
  assert.ok(text.startsWith("# Earlier Decision Maker questions about this Task\n"));
  assert.match(text, /Stay consistent with a finding made here unless the evidence now shows otherwise/);
  const order = ["AOS-42", "ETR-36", "ETR-37", "AOS-43", "AOS-44"].map((id) => text.indexOf(`## ${id} (`));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in the order given: the read sorts oldest first");
  assert.ok(text.includes("## AOS-42 (2026-12-03)\n\nApply the patch?\n\nProposed option: retry\n" +
    "Why: The test checks points.note, which AMUX-PUBLIC-004 never changed.\n" +
    "The operator rejected this proposal; it was not followed."));
  assert.ok(text.includes("Proposed answer: Apply it.\nThe operator replaced this proposal with their own answer:\n" +
    "Do not apply; fix the test first."));
  assert.ok(text.includes("Proposed option: apply\nThe operator confirmed this proposal."));
  assert.ok(text.includes("Escalated to a person: The criterion cannot be met.\nNo person has judged it."));
  assert.ok(text.includes("## AOS-44 (2026-12-05)\n\n(The question could not be read.)\n\nResult: timeout\nNo person has judged it."));
  // AMUX-PUBLIC-006 (2026-12-06): an answer the DM gave for the owner was followed; "No person has judged it"
  // read as "not accepted", and the next DM handed the settlement (AOS-44) to a person.
  assert.ok(text.includes("Proposed answer: Skip the removal criterion for keys with no placeholder.\n" +
    DM_APPLIED_FOR_OWNER_TEXT));
  assert.match(DM_APPLIED_FOR_OWNER_TEXT, /owner's answer and followed it/);
  assert.ok(!text.slice(text.indexOf("## CC3-2")).includes("No person has judged it."));
  assert.match(text, /one applied for the owner was followed as the owner's answer\./);
});
