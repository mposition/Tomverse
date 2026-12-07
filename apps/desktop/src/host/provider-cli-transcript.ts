import { reportedTaskList, taskListBlock, type ReportedStep } from "../reported-task-list";
import { detectSecrets, ENGINEERING_AGENT_SECRET_RULES } from "../../../../lib/engineeringAgentSecretPatterns";
import { splitTaskProposals } from "./provider-cli-task";
import { keptCliSummary } from "./provider-cli-summary";
import { CODE_GITHUB_PROMPT_CONTEXT } from "../../../../lib/codeTaskTitleContract";
import { AMUX_DELEGATION_CONTEXT } from "../../../../lib/desktopAmuxDelegation";
import { createHash, randomUUID } from "node:crypto";
import { commandNamesSecretPath, isSecretPath } from "../../../tomverse-cli/src/workspace.js";
import type { ApprovalRequest, Change, Entry, Task } from "../contract";
import { LIVE_CLI_LIMITS } from "../provider-cli-exec-contract";
import type { CliApproval, ExecEvent } from "./provider-cli-exec";

/**
 * Text with a provider key taken out: every whole copy, and a piece of it (four characters or more) at either end, which is
 * where a key cut by the stream's window or still being written sits.
 */
export function withoutKey(text: string, key: string | undefined) {
  if (!key) return text;
  let result = text.replaceAll(key, "[removed]");
  for (let size = Math.min(key.length - 1, result.length); size >= 4; size -= 1) {
    if (result.endsWith(key.slice(0, size))) { result = result.slice(0, -size) + "[removed]"; break; }
  }
  for (let size = Math.min(key.length - 1, result.length); size >= 4; size -= 1) {
    if (result.startsWith(key.slice(-size))) { result = "[removed]" + result.slice(size); break; }
  }
  return result;
}

/** Whether any string in a value (a field name too), at any depth, contains the text: read as it is, never as escaped JSON. */
export function holdsText(value: unknown, text: string): boolean {
  if (typeof value === "string") return value.includes(text);
  if (Array.isArray(value)) return value.some((item) => holdsText(item, text));
  if (value && typeof value === "object") return Object.entries(value).some(([name, item]) => name.includes(text) || holdsText(item, text));
  return false;
}

const mark = { running: "…", done: "✓", failed: "✗", declined: "⊘" } as const;

function portableSteps(plan: Task["plan"]) {
  return plan?.items.filter(row => !row.cancelled).map((row): ReportedStep => ({
    title: row.title, status: row.complete ? "completed" : row.id === plan.activeId ? "in_progress" : "pending",
  }));
}

export function liveCliConversation(previous: Pick<Task, "title" | "entries" | "changes" | "references" | "plan"> | undefined,
    text: string, references: Task["references"]): Pick<Task, "title" | "entries" | "changes" | "references"> {
  const rows = portableSteps(previous?.plan);
  const prior = previous?.entries ?? [];
  const entries: Entry[] = prior.filter(entry => entry.role !== "plan");
  if (rows?.length) {
    // Native plans are task-wide. Preserve the last snapshot at the handoff, including histories without a marker.
    entries.push({ role: "assistant", text: taskListBlock(rows) });
  }
  const recent = entries.length > LIVE_CLI_LIMITS.entries
    ? [entries[0]!, ...entries.slice(1 - LIVE_CLI_LIMITS.entries)] : entries;
  return {
    title: previous?.title ?? text.slice(0, 80),
    entries: [...recent, { role: "user", text, ...(previous && references?.length ? { references } : {}) }],
    changes: previous?.changes ?? [],
    references: previous ? previous.references : references,
  };
}

/** What the next message is given of earlier dialogue, in characters; a kept summary takes its own length out of it. */
const CONTEXT_BUDGET = 12_000;
/** The share of the room for recent dialogue that the earlier dialogue reaches before the CLI is asked to rewrite the summary. */
const SUMMARY_TRIGGER = 0.7;

function portableClip(clean: (text: string) => string) {
  return (value: string, max: number) => {
    const visible = value.split("\n\n" + CODE_GITHUB_PROMPT_CONTEXT, 1)[0]!.split("\n\n" + AMUX_DELEGATION_CONTEXT, 1)[0]!;
    const safe = clean(visible).replace(/data:[^\s,]+;base64,[A-Za-z0-9+/=]+/gi, "[attachment]");
    return detectSecrets(safe).length ? "[redacted]" : safe.slice(0, max);
  };
}

function portableDialogue(entries: Entry[], clip: (value: string, max: number) => string, routing: boolean) {
  let reported: ReportedStep[] | undefined;
  const dialogue = entries.flatMap(entry => {
    if (entry.role !== "assistant" && entry.role !== "user") return [];
    const answer = entry.role === "assistant" ? reportedTaskList(entry.text) : { body: entry.text };
    if (answer.steps) reported = answer.steps;
    return answer.body ? [{ role: entry.role, text: clip(answer.body, routing ? 480 : 3_000) }] : [];
  });
  return { dialogue, reported };
}

/** The room left for recent dialogue once the kept summary is in, so the whole context stays the size it was without one. */
const recentBudget = (summary: string | null) => CONTEXT_BUDGET - (summary ? JSON.stringify(summary).length : 0);

/**
 * Whether this turn asks the CLI to rewrite the rolling summary: the earlier dialogue after the first message is past the trigger
 * share of the room it has, so the next turns are about to leave messages out.
 */
export function cliSummaryDue(task: Pick<Task, "entries" | "cliSummary">, clean: (text: string) => string) {
  const { dialogue } = portableDialogue(task.entries, portableClip(clean), false);
  const used = dialogue.slice(1).reduce((sum, row) => sum + JSON.stringify(row).length, 0);
  return used > SUMMARY_TRIGGER * recentBudget(keptCliSummary(task.cliSummary, clean));
}

/**
 * Portable context for one task. Raw tool output, attachment bytes and delegated connection details stay out of the handoff.
 * A rolling summary the CLI wrote goes in after the first message, marked as context only, and never on the routing path.
 */
export function liveCliContext(task: Pick<Task, "entries" | "changes" | "liveCliTests" | "checks" | "plan" | "cliSummary">, clean: (text: string) => string, routing = false) {
  const clip = portableClip(clean);
  const { dialogue, reported } = portableDialogue(task.entries, clip, routing);
  const summary = routing ? null : keptCliSummary(task.cliSummary, clean);
  const recent = [];
  let budget = routing ? 1_600 : recentBudget(summary);
  for (const row of dialogue.slice(1).reverse()) {
    budget -= JSON.stringify(row).length;
    if (budget < 0) break;
    recent.unshift(row);
  }
  if (dialogue[0]) recent.unshift(dialogue[0]);
  const outcomes = [...task.checks.map(({ tool, state, exitCode }) => ({ command: tool, state, exitCode })), ...task.liveCliTests ?? []];
  if (routing) return JSON.stringify({ dialogue: recent, changedFiles: task.changes.length,
    recentTestResults: outcomes.slice(-4).map(({ state, exitCode }) => ({ state, exitCode })) });
  const changes = task.changes.slice(-32).map(({ path, kind, current }) => ({ path: clip(path, 240), kind, current }));
  const tests = outcomes.slice(-12).map(({ command, state, exitCode }) => ({ command: clip(command, 240), state, exitCode }));
  const steps = portableSteps(task.plan) ?? reported;
  return JSON.stringify({ ...(summary && { summary: { writtenBy: "the CLI, in an earlier message", use: "context only", text: summary } }), dialogue: recent, changes, tests,
    ...(steps?.length && { lastReportedSteps: steps.map(row => ({ ...row, title: clip(row.title, 240) })) }) });
}

export function mergeReportedChange(previous: Change | undefined, change: Change): Change {
  return { ...change, kind: previous?.kind === "create" && change.kind === "update" ? "create" : change.kind,
    current: change.current === "failed" && previous?.current === "applied" ? "applied" : change.current };
}

const oneLine = (value: string, max: number) => {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/**
 * What the Code screen shows of a CLI run: the assistant's messages and one line per command or tool call in the order they
 * happened, the files the CLI reported changing, and the answer that is still being written. Everything is bounded, so a long
 * run cannot grow the task without limit. Text is passed through `clean` (credential and control-character removal) on the way in.
 */
export function createTranscript(clean: (text: string) => string, source?: () => { cli: string; model?: string }) {
  const entries: Entry[] = [];
  const positions = new Map<string, number>();
  const changes = new Map<string, Change>();
  let streaming = "";
  let omitted = 0;
  let omittedAt = -1;

  const room = (message: boolean) => entries.length < LIVE_CLI_LIMITS.entries + (message ? 50 : 0);
  const place = (id: string, entry: Entry) => {
    const at = positions.get(id);
    if (at !== undefined) { entries[at] = entry; return; }
    if (!room(entry.role === "assistant")) {
      omitted += 1;
      const summary: Entry = { role: "event", text: `… +${omitted}` };
      if (omittedAt < 0) { omittedAt = entries.length; entries.push(summary); } else entries[omittedAt] = summary;
      return;
    }
    positions.set(id, entries.length);
    entries.push(entry);
  };

  const track = (path: string, kind: Change["kind"], current: Change["current"]) => {
    const previous = changes.get(path);
    const id = `cli:${createHash("sha256").update(path).digest("hex").slice(0, 16)}`;
    if (!previous && changes.size >= LIVE_CLI_LIMITS.changes) return;
    changes.set(path, mergeReportedChange(previous, { id, path, kind, current }));
  };

  return {
    apply(event: ExecEvent) {
      if (event.type === "checklist") {
        place("checklist", { role: "assistant", text: taskListBlock(event.steps.map(row => ({ ...row, title: oneLine(clean(row.title), 240) }))),
          ...(source && { source: source() }) });
      } else if (event.type === "delta") {
        streaming = (streaming + event.text).slice(-LIVE_CLI_LIMITS.message);
      } else if (event.type === "message") {
        streaming = "";
        const { text, newTasks } = splitTaskProposals(event.text);
        const tasks = newTasks.map(({ title, prompt }) => ({ title: clean(title), prompt: clean(prompt) }));
        place(`message:${event.id}`, { role: "assistant", text: clean(text), ...(source && { source: source() }), ...(tasks.length ? { newTasks: tasks } : {}) });
      } else if (event.type === "command") {
        const key = `tool:${event.id}`;
        const at = positions.get(key);
        const before = at === undefined ? undefined : entries[at];
        // The start names the command; the end (Claude Code) may not, so the start's text is kept.
        const command = event.command || (before?.role === "event" ? before.text.split("\n")[0]!.replace(/^\$ /, "").replace(/\s[…✓✗⊘]$/, "") : "");
        // Cleaned before it is cut, so a key at the cut is removed whole rather than left as a piece inside the line.
        const head = `$ ${oneLine(clean(command), 200)} ${mark[event.state]}${event.exitCode ? ` ${event.exitCode}` : ""}`;
        const body = event.output ? `\n${clean(event.output.slice(-LIVE_CLI_LIMITS.commandOutput))}` : "";
        place(key, { role: "event", text: head + body, toolActivity: event.state === "failed" || event.state === "declined" ? "failed" : "normal" });
      } else if (event.type === "tool") {
        place(`tool:${event.id}`, { role: "event", toolActivity: event.state === "failed" ? "failed" : "normal", text: `⚙ ${oneLine(clean(`${event.name}${event.detail ? ` ${event.detail}` : ""}`), 200)} ${mark[event.state]}` });
      } else if (event.type === "files") {
        for (const file of event.files) {
          if (event.state === "running") continue;
          // A path is text the CLI reports, cleaned like every other line before it is shown or saved.
          track(clean(file.path), file.kind, event.state === "done" ? "applied" : "failed");
        }
      } else if (event.type === "notice" && event.text.trim()) {
        place(`notice:${entries.length}`, { role: "event", text: clean(event.text) });
      }
    },
    /** The transcript after the user's prompt. */
    get entries() { return entries; },
    get changes() { return [...changes.values()]; },
    get streaming() { return streaming; },
    clearStreaming() { streaming = ""; },
  };
}

const SHOWN_LIMITS = { command: 8_000, content: 20_000, path: 2_048, other: 4_000 } as const;
const JSON_LIMIT = SHOWN_LIMITS.other;

/**
 * The approval card for something a CLI asks to do, or null when it must not be asked: a request the card cannot show in full (a
 * longer command or file text would be approved unseen). The answer is the person's alone. The runtime binds eligible in-project
 * reads before offering approval for the rest of the run. Every field of the request is on the card: the ones that have no place
 * of their own go into the explanation.
 *
 * A request naming a file that can hold credentials, or a command whose words read as one (the ACP classifier's `credentialNamed`,
 * or the same name checks here for Claude Code), is shown with that reason (`credentialNamed`), at this PC only, never remembered,
 * and with any value on it that looks like a credential hidden (owner decision 2026-12-07). It used to be refused unseen, which
 * also refused plain searches whose pattern held such a word.
 */
export function approvalRequestFor(approval: CliApproval, root: string, clean: (text: string) => string): ApprovalRequest | null {
  const { input } = approval;
  const shell = approval.tool === "Bash" || approval.tool === "PowerShell";
  const pathText = [input.file_path, input.notebook_path, input.path].find((value): value is string => typeof value === "string");
  const credential = approval.credentialNamed === true ||
    (shell && typeof input.command === "string" && commandNamesSecretPath(input.command, { everyWord: true })) ||
    (pathText !== undefined && isSecretPath(pathText));
  // On a card that names a credential, every shown field is judged and hidden on its own. A private key is hidden whole only in
  // file text (a written or replaced text), and only when it is a well-formed block; anywhere else (a command, an argument, the
  // tool's name) or malformed, hiding it could hide text that runs, so the request is refused instead (null). The text is judged
  // as the card shows it, after `clean` (which writes a carriage return as a visible marker), so what is judged is what is hidden.
  // Outside file text a value is hidden only when what is hidden is a value alone: a match that runs into a path is refused too.
  const show = (value: string, content = false): string | null => {
    const shown = clean(value);
    if (!credential) return shown;
    if (content ? !privateKeysWellFormed(shown) : holdsPrivateKey(shown) || !hidesValuesOnly(shown)) return null;
    return withoutSecretValues(shown);
  };
  // A value is shown whole or not at all.
  const whole = (value: unknown, max: number, content = false): string | null | undefined =>
    value === undefined ? undefined : typeof value === "string" && value.length <= max ? show(value, content) : null;
  const tool = show(approval.tool.slice(0, 160));
  if (tool === null) return null;
  const base = { id: randomUUID(), root: clean(root), tool, canRemember: false,
    ...(credential ? { credentialNamed: true as const, atPcOnly: true as const } : {}) } as const;
  const rest = (shown: readonly string[]) => {
    const extras = Object.fromEntries(Object.entries(input).filter(([key]) => !shown.includes(key)));
    if (!Object.keys(extras).length) return {};
    const json = JSON.stringify(extras, null, 2);
    const explanation = json.length <= JSON_LIMIT ? show(json) : null;
    return explanation === null ? null : { explanation };
  };
  if (shell) {
    const command = whole(input.command, SHOWN_LIMITS.command);
    const extras = rest(["command", "timeout", "run_in_background"]);
    if (typeof command !== "string" || !extras ||
        (input.timeout !== undefined && typeof input.timeout !== "number") ||
        (input.run_in_background !== undefined && typeof input.run_in_background !== "boolean")) return null;
    return { ...base, ...extras, inlineCodeApproval: true, atPcOnly: true, command: { mode: "shell", file: base.tool, args: [], cwd: clean(root), display: command, env: [],
      timeoutMs: typeof input.timeout === "number" && input.timeout > 0 ? Math.min(input.timeout, 3_600_000) : 120_000,
      ...(input.run_in_background === true ? { background: true } : {}) } };
  }
  const named = whole(input.file_path ?? input.notebook_path, SHOWN_LIMITS.path);
  if (approval.tool === "Write" || approval.tool === "Edit" || approval.tool === "MultiEdit" || approval.tool === "NotebookEdit") {
    if (typeof named !== "string") return null;
    const file = { path: named, action: approval.tool === "Write" ? "create" : "update", eol: "lf", bom: false, preimage: null, postimage: null } as const;
    if (approval.tool === "Write") {
      const content = whole(input.content, SHOWN_LIMITS.content, true);
      const extras = rest(["file_path", "content"]);
      return typeof content === "string" && extras ? { ...base, ...extras, files: [{ ...file, before: null, after: content }] } : null;
    }
    if (approval.tool === "Edit") {
      const old = whole(input.old_string, SHOWN_LIMITS.content, true);
      const replacement = whole(input.new_string, SHOWN_LIMITS.content, true);
      const extras = rest(["file_path", "old_string", "new_string"]);
      return typeof old === "string" && typeof replacement === "string" && extras
        ? { ...base, ...extras, files: [{ ...file, before: old, after: replacement }] } : null;
    }
    const serialized = JSON.stringify(input, null, 2);
    const after = serialized.length <= SHOWN_LIMITS.content ? show(serialized) : null;
    return after === null ? null : { ...base, files: [{ ...file, before: null, after }] };
  }
  // Any other tool: its whole input is the card.
  const json = JSON.stringify(input, null, 2);
  const explanation = json.length <= JSON_LIMIT ? show(json) : null;
  return explanation === null ? null : { ...base, explanation };
}

const privateKeyHeader = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g;
/**
 * A well-formed private key block: its header, the encryption header lines of a legacy PEM key (`Proc-Type: 4,ENCRYPTED`,
 * `DEK-Info: AES-128-CBC,<hex>`, in their fixed shapes) and a blank line, then base64 lines only, and the end line of the same
 * kind. Nothing but key text fits between the two, so hiding the block hides nothing else. A line ends with a newline after an
 * optional carriage return, raw or as the `\u{d}` marker `clean` writes for it.
 */
const privateKeyBlock = /-----BEGIN ((?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?)PRIVATE KEY-----(?:\r|\\u\{d\})?\n(?:Proc-Type: \d+,[A-Z-]+(?:\r|\\u\{d\})?\nDEK-Info: [A-Z0-9-]+,[0-9A-Fa-f]+(?:\r|\\u\{d\})?\n(?:\r|\\u\{d\})?\n)?(?:[A-Za-z0-9+/=]+(?:\r|\\u\{d\})?\n)+-----END \1PRIVATE KEY-----/g;
/** Whether the text holds anything that starts a private key. */
export function holdsPrivateKey(text: string): boolean {
  return (text.match(privateKeyHeader)?.length ?? 0) > 0;
}
/** Whether every private key the text holds is a well-formed block, so each can be hidden whole and nothing else with it. */
export function privateKeysWellFormed(text: string): boolean {
  return (text.match(privateKeyHeader)?.length ?? 0) === (text.match(privateKeyBlock)?.length ?? 0);
}
/** Every span of the text the app's secret rules would hide. */
function secretSpans(text: string): string[] {
  return ENGINEERING_AGENT_SECRET_RULES.flatMap((rule) =>
    [...text.matchAll(new RegExp(rule.pattern.source, rule.pattern.flags.includes("g") ? rule.pattern.flags : rule.pattern.flags + "g"))].map((match) => match[0]));
}
/**
 * Whether hiding the text's credential values would hide nothing but values. The assignment rules take `/` as a value character
 * (base64 has it) and stop at no word boundary, so in `cp token=<value>/.ssh/id_rsa out` they would hide the path that
 * is copied. A span holding a path separator is therefore not a value alone; a connection string's own `scheme://` is allowed.
 */
export function hidesValuesOnly(text: string): boolean {
  return secretSpans(text).every((span) => !/[\\/]/.test(span.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//, "")));
}
/**
 * The text with every value that looks like a credential (the app's own secret rules) replaced, for a card that names one. A
 * well-formed private key block is hidden whole: its rule matches the header only, and the body is the key.
 */
export function withoutSecretValues(text: string): string {
  return ENGINEERING_AGENT_SECRET_RULES.reduce((shown, rule) =>
    shown.replace(new RegExp(rule.pattern.source, rule.pattern.flags.includes("g") ? rule.pattern.flags : rule.pattern.flags + "g"), "[credential hidden]"),
  text.replace(privateKeyBlock, "[credential hidden]"));
}
