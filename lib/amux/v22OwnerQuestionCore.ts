import { createHash } from "node:crypto";

import { DM_CARD_TEXT_MAX_BYTES, DM_OUTPUT_TEXT_MAX_BYTES, repositoryPathRefusal } from "./decisionMakerCore.ts";
import { dmWorkspaceCardPointer } from "./decisionMakerWorkspaceCore.ts";

/**
 * A v22 worker's question to the owner (operator decision 2026-10-30).
 *
 * A v22 run is one CLI invocation with a ten-minute deadline, so it cannot
 * wait for an answer. A run that needs an owner decision ends with one
 * question line instead of guessing. The Task does not go to review: it
 * waits, blocked, until the question is answered (through the Decision Maker
 * and the operator's confirmation, or by the operator directly), and is then
 * assigned again to the same worker with the question and the answer.
 *
 * Pure: the line's grammar, the per-Task limit, the prompt text the worker
 * reads, and the resume section of the next delivery. No I/O.
 */

export const AMUX_V22_OWNER_QUESTION_MARKER = "AMUX_OWNER_QUESTION:";

/**
 * The question line's text fields (question, unblocks, option labels,
 * context) have no length cap of their own (owner decision 2026-11-15: "4000자
 * 제한도 없애주세요", "제한을 줄 이유가 없습니다"); each is held only to the card's
 * one cap, the Decision Maker's prompt (DM_CARD_TEXT_MAX_BYTES), since the
 * question becomes that card. A Task may ask as many questions as it needs:
 * its runs are bounded by its attempt budget, not by a question count.
 */
export const AMUX_V22_OWNER_TEXT_MAX_CHARS = DM_CARD_TEXT_MAX_BYTES;

/** The earlier flow's sidecar refuses a prompt over 32 KiB; the resume
 * section keeps the whole prompt under this so a long previous patch is left
 * out instead. The local CLI flow has no prompt bound: the resume goes whole
 * into a context file (buildAmuxV22ResumeContextFile) and the previous patch
 * is applied to the checkout. */
export const AMUX_V22_RESUME_PROMPT_MAX_BYTES = 30 * 1_024;
/**
 * An answer always goes whole to the resumed run, never cut. In the local CLI
 * flow it is a context file (owner-answer.md) with no prompt bound, so its one
 * cap is a memory backstop that holds the longest answer the Decision Maker or
 * an operator can give (DM_OUTPUT_TEXT_MAX_BYTES, 256 KiB) with the line that
 * names who gave it; the database holds the same bound (answerText). The
 * earlier flow still refuses, when it is given, an answer its 30 KiB prompt
 * cannot hold beside the brief (v22OwnerQuestionService.ts). In UTF-8 bytes
 * and so also in characters. It was 8,000 characters and 12 KiB, then 30 KiB.
 */
export const AMUX_V22_OWNER_ANSWER_MAX_BYTES = 2 * DM_OUTPUT_TEXT_MAX_BYTES;
export const AMUX_V22_OWNER_ANSWER_MAX_CHARS = AMUX_V22_OWNER_ANSWER_MAX_BYTES;

export const AMUX_V22_OWNER_QUESTION_STATES =
  ["open", "answered", "resumed", "cancelled"] as const;
export type AmuxV22OwnerQuestionState =
  (typeof AMUX_V22_OWNER_QUESTION_STATES)[number];

/** dm: a Decision Maker answer the app applied without the operator's
 * confirmation (owner decision 2026-11-07, behind TOMVERSE_AMUX_DM_APPROVER). */
export const AMUX_V22_OWNER_ANSWER_SOURCES = ["operator", "dm_confirmed", "dm"] as const;
export type AmuxV22OwnerAnswerSource =
  (typeof AMUX_V22_OWNER_ANSWER_SOURCES)[number];

export type AmuxV22OwnerQuestion = {
  question: string;
  unblocks: string;
  options: Array<{ id: string; label: string }>;
  /** Optional (2026-11-08): what the worker found and why it is a decision. */
  context?: string;
  /** Optional (2026-11-08): repository-relative files the decider should read. */
  paths?: string[];
};

const OPTION_ID = /^[a-z][a-z0-9_-]{0,31}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const boundedText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 &&
  value.length <= max && !CONTROL.test(value) ? value.trim() : null;

/**
 * The question a result ends with, or null. Only the last non-empty line
 * counts, so a question quoted earlier in the text (a brief, a log) never
 * parks a finished Task. A malformed line is no question: the result is
 * reviewed as it is.
 */
export function parseAmuxV22OwnerQuestion(resultText: string):
  AmuxV22OwnerQuestion | null {
  const lines = resultText.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line.length > 0);
  const last = lines.at(-1);
  if (!last?.startsWith(AMUX_V22_OWNER_QUESTION_MARKER)) return null;
  let raw: unknown;
  try { raw = JSON.parse(last.slice(AMUX_V22_OWNER_QUESTION_MARKER.length)); }
  catch { return null; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const question = boundedText(record.question, AMUX_V22_OWNER_TEXT_MAX_CHARS);
  const unblocks = boundedText(record.unblocks, AMUX_V22_OWNER_TEXT_MAX_CHARS);
  if (!question || !unblocks) return null;
  const rawOptions = record.options ?? [];
  if (!Array.isArray(rawOptions)) return null;
  const options: AmuxV22OwnerQuestion["options"] = [];
  for (const item of rawOptions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const option = item as Record<string, unknown>;
    const label = boundedText(option.label, AMUX_V22_OWNER_TEXT_MAX_CHARS);
    if (typeof option.id !== "string" || !OPTION_ID.test(option.id) ||
        !label || options.some((seen) => seen.id === option.id)) return null;
    options.push({ id: option.id, label });
  }
  // The context and the paths only help the decider, so a malformed one is
  // left out, never a reason to lose the question. Its length is no reason
  // (owner decision 2026-11-15): a context of any size is kept whole and goes
  // to the Decision Maker as its workspace's evidence/CONTEXT.md.
  const context = boundedText(record.context, Number.POSITIVE_INFINITY);
  const paths = Array.isArray(record.paths) ? [...new Set(record.paths.filter(
    (path): path is string => typeof path === "string" && repositoryPathRefusal(path) === null))] : [];
  return { question, unblocks, options, ...(context ? { context } : {}),
    ...(paths.length > 0 ? { paths } : {}) };
}

/**
 * The typed-ask card the relay files for a v22 question, so the Decision
 * Maker reads which card asks, what the worker found, and which files to look
 * at (owner, 2026-11-08: the DM escalated AMUX-AUTOFILE-003 because its card
 * held a question alone, titled by a Task id, with no context or paths). The
 * title names the card; the context starts with the card line; the paths are
 * the worker's, hints into the Decision Maker's workspace (a checkout of the
 * repository). Nothing is cut or dropped to fit a card (owner decision
 * 2026-11-15): what the worker found goes whole as evidence/CONTEXT.md
 * (lib/amux/decisionMakerWorkspaceService.ts re-reads it) and the card points
 * at it; the workspace is always on (2026-11-16).
 */
export function amuxV22QuestionDmCard(input: { questionId: string; worker: string;
  providerClass: string; taskId: string; sequence: number; displayKey: string | null;
  cardTitle: string | null; question: AmuxV22OwnerQuestion }) {
  const name = input.displayKey ?? `v22 Task ${input.taskId}`;
  const title = input.cardTitle?.trim() ? `${name} ${input.cardTitle.trim()}` :
    `${name} question ${input.sequence}`;
  const cardLine = `Card: ${name}${input.cardTitle?.trim() ? ` "${input.cardTitle.trim()}"` : ""}` +
    `, question ${input.sequence} from worker ${input.worker}.`;
  const found = input.question.context ?? null;
  const context = found !== null ?
    `${cardLine}\n\n${dmWorkspaceCardPointer(["CONTEXT.md"])}` :
    [cardLine, found].filter(Boolean).join("\n\n");
  return { question_id: input.questionId, worker: input.worker, provider: input.providerClass,
    title: title.replace(/\s+/g, " "), question: input.question.question, unblocks: input.question.unblocks,
    options: input.question.options, context,
    context_paths: [...(input.question.paths ?? [])] };
}

/** The digest the question row keeps instead of the text (the text stays in
 * the encrypted result body). */
export function amuxV22OwnerQuestionSha256(question: AmuxV22OwnerQuestion) {
  return createHash("sha256").update(JSON.stringify([question.question,
    question.unblocks, question.options.map((option) =>
      [option.id, option.label])]), "utf8").digest("hex");
}

/** An operator's or a confirmed Decision Maker answer, trimmed, or null. */
export function normalizeAmuxV22OwnerAnswer(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").trim();
  return text.length > 0 && text.length <= AMUX_V22_OWNER_ANSWER_MAX_CHARS &&
    Buffer.byteLength(text, "utf8") <= AMUX_V22_OWNER_ANSWER_MAX_BYTES &&
    !CONTROL.test(text.replace(/[\n\t]/g, " ")) ? text : null;
}

/**
 * Where a v22 settlement sends a Task whose run ended with a question: the
 * question opens, whichever it is (owner decision 2026-11-15 removed the
 * three-question limit).
 */
export function amuxV22OwnerQuestionSettlement() {
  return { questionState: "open" as const, reason: "owner_question" as const };
}

/** Read by every v22 worker, after the authority notice. */
export const AMUX_V22_OWNER_QUESTION_RULES = [
  "Owner questions:",
  "- If you cannot finish without a decision only the owner can make (product behaviour, scope, a choice between real alternatives), do not guess and do not stop with a partial result.",
  "- The same holds when a completion criterion cannot be met as written (for example, it names something the code does not have): do not meet it on a different target. Ask which way to go, with what you found.",
  "- Instead, finish the run with your work so far and make the very last line of your final message exactly:",
  `  ${AMUX_V22_OWNER_QUESTION_MARKER} {"question":"<one concrete question ending with ?>","unblocks":"<what the answer lets you finish>","options":[{"id":"a","label":"<option>"}],"context":"<what you found: the code involved, how it behaves now, why this is a decision>","paths":["<repository-relative file the decider should read>"]}`,
  "- options may be empty; option ids are lowercase letters, digits, - or _. Ask one question at a time.",
  "- Give real alternatives as options whenever you can, and fill context and paths: the Decision Maker answers from this line and those files alone, and escalates a question it has no grounds for.",
  "- The Task then waits for the answer and comes back to you with the question, the answer and your previous change. It is not finished until its goal is met.",
].join("\n");

/**
 * Read by every v22 worker, after the owner-question rules (owner decision
 * 2026-12-05). AMUX-PUBLIC-006's worker ran its new test with plain
 * `node --test`, failed at module loading on the repository's TypeScript
 * imports, reported the work as unverified, and the Task went round again.
 */
export const AMUX_V22_VERIFICATION_RULES = [
  "Verification:",
  "- Run every test you add or change before you finish, and report the exact command and its pass and fail counts.",
  "- This repository's tests import TypeScript. Run one file with `node --import tsx --test <file>`; a file under tests/server-contract/ needs `node --conditions=react-server --experimental-test-module-mocks --import tsx --test <file>`. Plain `node --test` fails at module loading (ERR_UNKNOWN_FILE_EXTENSION): that is the command, not the code. A Rust crate: `cargo test` in its directory.",
  "- If a test cannot run, fix how you run it. Do not report the work as done but unverified.",
  "- A test meant to catch a regression: break once, on purpose, the code or copy it guards, confirm the test fails, restore it, and report both results.",
].join("\n");

const answerLines = (answer: string, source: AmuxV22OwnerAnswerSource) => [
  `The owner answered (${source === "operator" ? "operator" :
    source === "dm" ? "Decision Maker, acting for the owner" :
      "Decision Maker proposal confirmed by the operator"}):`,
  answer,
].join("\n");

const RESUME_HEAD = "Resuming this Task after an owner question.";
const NO_QUESTION_TEXT = "Your previous run asked the owner a question; its " +
  "text is not repeated here.";

/** The fewest bytes a resume section can take: the answer whole and the
 * line that says what it answers. An answer whose section cannot fit beside
 * the brief is refused when it is given, never cut later. */
export function amuxV22ResumeMinimumBytes(answer: string,
  source: AmuxV22OwnerAnswerSource) {
  return Buffer.byteLength([RESUME_HEAD, NO_QUESTION_TEXT,
    answerLines(answer, source), ""].join("\n"), "utf8");
}

/**
 * The section a resumed delivery starts with: what was asked, what the owner
 * answered, and the previous change. The answer always goes whole. To stay
 * under the prompt bound the section leaves out, in this order, the previous
 * change, the options, what the answer unblocks, and the question text; if
 * even the answer alone does not fit, it is null and the delivery is refused
 * rather than resumed without the decision.
 */
export function buildAmuxV22ResumeSection(input: {
  question: AmuxV22OwnerQuestion | null;
  answer: string;
  answerSource: AmuxV22OwnerAnswerSource;
  previousPatch: string | null;
  promptBytesWithoutSection: number;
}): string | null {
  const budget = AMUX_V22_RESUME_PROMPT_MAX_BYTES - input.promptBytesWithoutSection - 2;
  const answer = answerLines(input.answer, input.answerSource);
  const question = input.question;
  const options = question?.options.length ?
    "Options you gave:\n" + question.options.map((option) =>
      `- ${option.id}: ${option.label}`).join("\n") : null;
  const patch = input.previousPatch ? "Your previous run's change, made on " +
    "that run's base commit. Apply it with `git apply --3way` before you " +
    "continue and resolve whatever does not apply:\n" + input.previousPatch : null;
  const dropped = input.previousPatch ? "Your previous run's change is too " +
    "long to include. Make it again, following the answer." : null;
  const compose = (parts: Array<string | null>) =>
    [...parts.filter((part): part is string => part !== null), ""].join("\n");
  const asked = question ? `Your previous run asked: ${question.question}` :
    NO_QUESTION_TEXT;
  const unblocks = question ? `It said the answer unblocks: ${question.unblocks}` : null;
  for (const parts of [
    [RESUME_HEAD, asked, unblocks, options, answer, patch],
    [RESUME_HEAD, asked, unblocks, options, answer, dropped],
    [RESUME_HEAD, asked, unblocks, answer, dropped],
    [RESUME_HEAD, asked, answer, dropped],
    [RESUME_HEAD, NO_QUESTION_TEXT, answer, dropped],
    [RESUME_HEAD, NO_QUESTION_TEXT, answer],
  ]) {
    const section = compose(parts);
    if (Buffer.byteLength(section, "utf8") <= budget) return section;
  }
  return null;
}

/**
 * The local CLI flow's resume: the whole question, every option, what it
 * unblocks and the answer, as the text of the delivery's owner-answer context
 * file. Nothing is left out for size. The previous change travels beside it
 * as its own file, which the runner applies to the checkout.
 */
export function buildAmuxV22ResumeContextFile(input: {
  question: AmuxV22OwnerQuestion | null;
  answer: string;
  answerSource: AmuxV22OwnerAnswerSource;
  previousPatchFile: string | null;
}): string {
  const question = input.question;
  return [
    RESUME_HEAD,
    question ? `Your previous run asked: ${question.question}` : NO_QUESTION_TEXT,
    ...(question ? [`It said the answer unblocks: ${question.unblocks}`] : []),
    ...(question?.options.length ? ["Options you gave:",
      ...question.options.map((option) => `- ${option.id}: ${option.label}`)] : []),
    ...(question?.context ? ["What you found then:", question.context] : []),
    answerLines(input.answer, input.answerSource),
    input.previousPatchFile ? `Your previous run's change is in ${input.previousPatchFile}; ` +
      "the runner applies it to your checkout before you start when it applies cleanly. " +
      "Continue from it, following the answer." :
      "Your previous run left no change to continue from.",
    "",
  ].join("\n");
}

/**
 * What a v22 settlement does with a run that ended with an owner question
 * (the question row recorded with its result), or null for any other run.
 * Such a run is not finished: it is never reviewed, published or graded on
 * its partial change. The Task waits blocked; only a question over the limit
 * opens a human escalation, because an open one waits for its answer.
 */
export function amuxV22OwnerQuestionSettlementPlan(
  question: { state: string } | null) {
  if (!question) return null;
  const open = question.state === "open";
  return { toStatus: "blocked" as const,
    reason: open ? "owner_question" as const : "owner_question_limit" as const,
    openEscalation: !open };
}
