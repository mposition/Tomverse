import { z } from "zod";
import { isProtectedEnvName } from "../../../tomverse-cli/src/env.js";

/**
 * Environment variables a Code task asks the person for, when a command needs one that the command environment withholds
 * (a TOMVERSE_ name, a secret, token or key): every provider asks the same way, the card shows the names and the reason, and
 * only an approval at this computer gives the values, from Desktop's own environment, to the commands of the rest of that turn.
 * The values never appear on the card, in the task, its history or a log; the model is told only which names are now set.
 */
const envName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
export const ENV_GRANT_LIMIT = 8;
export const envGrantRequest = z.object({
  names: z.array(envName).min(1).max(ENV_GRANT_LIMIT),
  reason: z.string().trim().min(1).max(300),
}).strict();
export type EnvGrantRequest = z.infer<typeof envGrantRequest>;
/** The block a provider CLI ends a pass with to ask. */
export const envGrantAction = envGrantRequest.extend({ kind: z.literal("env") }).strict();
export type EnvGrantAction = z.infer<typeof envGrantAction>;

/**
 * Names that change how a program starts, where it finds programs, or which account, endpoint or settings a provider CLI, Git or
 * gh uses (a granted ANTHROPIC_AUTH_TOKEN would move a subscription run onto a paid key): never handed over, whatever the card said.
 */
const NEVER_GRANTED = /^(?:ELECTRON_.*|NODE_.*|NPM_CONFIG_.*|LD_.*|DYLD_.*|PATH|PATHEXT|COMSPEC|SYSTEMROOT|WINDIR|PSMODULEPATH|BASH_ENV|ENV|PYTHON.*|PERL.*|RUBY.*|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS|DOTNET_.*|CORECLR_.*|COR_.*|GIT_.*|GH_.*|GITHUB_.*|SSH_.*|ANTHROPIC_.*|CLAUDE_.*|OPENAI_.*|CODEX_.*|AZURE_OPENAI_.*|GEMINI_.*|GOOGLE_.*|ZAI_.*|ZHIPU.*|MOONSHOT_.*|KIMI_.*|DEEPSEEK_.*|XAI_.*|MISTRAL_.*|OPENROUTER_.*|GROQ_.*|CURSOR_.*|COPILOT_.*|AMP_.*|TOMVERSE_DESKTOP_.*|TOMVERSE_HOME|TOMVERSE_API_.*)$/i;

/** Granted values are this long at least (shorter ones could not be kept out of what the task shows) and at most. */
const VALUE_MIN = 6;
const VALUE_MAX = 4_096;

/**
 * The requested names that can be granted, once each (case-insensitively on Windows), in the order asked: only names the command
 * environment withholds as a secret or a Tomverse setting (`isProtectedEnvName`), and none of NEVER_GRANTED.
 */
export function grantableNames(names: readonly string[], platform: NodeJS.Platform = process.platform): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = platform === "win32" ? name.toLowerCase() : name;
    if (!isProtectedEnvName(name) || NEVER_GRANTED.test(name) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * What a card asks for: the grantable names not already granted in this run (case-insensitively on Windows), and the requested
 * names Desktop never passes, which the model is told about so it does not assume they are set.
 */
export function planEnvGrant(requested: readonly string[], granted: Record<string, string>, platform: NodeJS.Platform = process.platform) {
  const key = (name: string) => platform === "win32" ? name.toLowerCase() : name;
  const allowed = grantableNames(requested, platform);
  const allowedKeys = new Set(allowed.map(key));
  const grantedKeys = new Set(Object.keys(granted).map(key));
  const blocked = [...new Set(requested.filter((name) => !allowedKeys.has(key(name))))];
  return { names: allowed.filter((name) => !grantedKeys.has(key(name))), already: allowed.filter((name) => grantedKeys.has(key(name))), blocked };
}

/** The values of approved names in Desktop's own environment (main process), and the names that are not set there. */
export function readGrantedValues(names: readonly string[], env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  const lower = new Map(Object.keys(env).map((key) => [key.toLowerCase(), key]));
  const values: Record<string, string> = {};
  const missing: string[] = [];
  for (const name of grantableNames(names, platform)) {
    const key = platform === "win32" ? lower.get(name.toLowerCase()) : Object.hasOwn(env, name) ? name : undefined;
    const value = key === undefined ? undefined : env[key];
    if (typeof value === "string" && value.length >= VALUE_MIN && value.length <= VALUE_MAX) values[name] = value;
    else missing.push(name);
  }
  return { values, missing };
}

/** Every granted value (each one is at least VALUE_MIN long), to remove from what a task shows and saves. */
export const redactableValues = (values: Record<string, string>) => Object.values(values).filter((value) => value.length >= VALUE_MIN);

/** Removes every granted value from text the task shows or keeps. */
export function withoutGrantedValues(text: string, values: readonly string[]) {
  let out = text;
  for (const value of values) if (out.includes(value)) out = out.split(value).join("[granted value withheld]");
  return out;
}

/**
 * For a window cut out of longer text (an output preview): removes the start when it is the end of a granted value and the
 * end when it is the start of one, so a value split across two windows shows in neither. Run withoutGrantedValues first.
 */
export function withoutGrantedEdges(text: string, values: readonly string[], edges: { start?: boolean; end?: boolean } = { start: true, end: true }) {
  let start = 0;
  let end = text.length;
  for (const value of values) {
    for (let length = Math.min(value.length - 1, end - start); edges.start && length > 0; length--) {
      if (text.startsWith(value.slice(-length), start)) { start += length; break; }
    }
    for (let length = Math.min(value.length - 1, end - start); edges.end && length > 0; length--) {
      if (text.slice(0, end).endsWith(value.slice(0, length))) { end -= length; break; }
    }
  }
  return text.slice(start, end);
}

/** The line a bounded command capture puts where it left output out (BoundedCapture.text in tomverse-cli). */
const OMITTED = /\n\[\.\.\. \d+ bytes omitted \.\.\.\]\n/;

/**
 * Removes granted values from command output kept as its first and last part: whole values everywhere, and a value cut by the
 * omission between the parts from both sides of it, so the two halves cannot be put together.
 */
export function withoutGrantedCuts(text: string, values: readonly string[]) {
  const clean = withoutGrantedValues(text, values);
  const mark = OMITTED.exec(clean);
  if (!mark || !values.length) return clean;
  const head = clean.slice(0, mark.index);
  const tail = clean.slice(mark.index + mark[0].length);
  return withoutGrantedEdges(head, values, { end: true }) + mark[0] + withoutGrantedEdges(tail, values, { start: true });
}

/** What the model is told: names only. */
/** `hostOnly`: a provider CLI run, where only the commands Desktop runs for the CLI get the variables, never the CLI's own shell. */
export function envGrantResult(request: EnvGrantRequest, outcome: { approved: boolean; values?: Record<string, string>; refused?: string; blocked?: string[]; already?: string[]; hostOnly?: boolean }) {
  const extra = {
    ...(outcome.already?.length ? { alreadySet: outcome.already } : {}),
    ...(outcome.blocked?.length ? { neverPassed: outcome.blocked, neverPassedReason: "Desktop never passes these names: they are not withheld secrets or Tomverse settings, or they change how a program, a provider CLI, Git or gh runs. Do not ask for them again." } : {}),
  };
  if (outcome.refused) return JSON.stringify({ kind: "env", status: "refused", names: request.names, reason: outcome.refused, ...extra });
  if (!outcome.approved) {
    return JSON.stringify({ kind: "env", status: "declined", names: request.names, ...extra,
      note: "The person declined. Do not ask again for these names in this turn, and do not ask the person to run the command themselves unless they ask how." });
  }
  const granted = Object.keys(outcome.values ?? {});
  const missing = request.names.filter((name) => !granted.includes(name));
  return JSON.stringify({ kind: "env", status: "granted", granted,
    ...(missing.length ? { notSet: missing, notSetReason: "Not set in the environment Desktop was started with, or shorter than 6 or longer than 4096 characters." } : {}), ...extra,
    note: outcome.hostOnly
      ? "Desktop sets these variables only for the commands it runs for you in the rest of this turn, not in your own shell. Run the command with a tomverse-project command block ({\"kind\":\"command\",...}); Desktop runs it, asking the person first unless Allow all is on. Never print, echo or write their values."
      : "These variables are set for the foreground commands you run in the rest of this turn (never a background command). Run the command again. Never print, echo or write their values." });
}

/** Prompt guidance: ask instead of failing, for this boundary and any other one Desktop can show a card for. */
export const envGrantGuidance = (blockForm: boolean) => [
  "Permission boundaries: when a step will fail, or has failed, only because of a permission boundary (a variable withheld from the command environment such as a TOMVERSE_ name or a secret, token or key; a file outside the project; network access; another CLI's sign-in), do not tell the person to run it themselves. Ask through Desktop, which shows the person an approval card.",
  blockForm
    ? 'For withheld environment variables, end the pass with just a fenced tomverse-project JSON block: {"kind":"env","names":["VARIABLE_NAME"],"reason":"why the command needs it"} (at most 8 names). If the person approves, Desktop sets them only for commands it runs for you, never in your own shell: then run the command with a {"kind":"command"} block.'
    : "For withheld environment variables, call request_environment with the names and the reason; if the person approves, run the command again.",
  "For a file outside the project or another boundary, make the request with your normal tool: Desktop shows the card. Never print a granted value.",
].join(" ");
