import { z } from "zod";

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

/** Names that change how a program starts or where it finds programs: never handed over, whatever the card said. */
const NEVER_GRANTED = /^(?:ELECTRON_.*|NODE_OPTIONS|NODE_PATH|NODE_REPL_EXTERNAL_MODULE|NODE_EXTRA_CA_CERTS|LD_.*|DYLD_.*|PATH|PATHEXT|COMSPEC|SYSTEMROOT|WINDIR|PSMODULEPATH|BASH_ENV|ENV|PYTHONSTARTUP|PYTHONPATH|PERL5OPT|RUBYOPT|GIT_.*|SSH_ASKPASS)$/i;

/** The requested names that can be granted, once each (case-insensitively on Windows), in the order asked. */
export function grantableNames(names: readonly string[], platform: NodeJS.Platform = process.platform): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = platform === "win32" ? name.toLowerCase() : name;
    if (NEVER_GRANTED.test(name) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The values of approved names in Desktop's own environment (main process), and the names that are not set there. */
export function readGrantedValues(names: readonly string[], env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  const lower = new Map(Object.keys(env).map((key) => [key.toLowerCase(), key]));
  const values: Record<string, string> = {};
  const missing: string[] = [];
  for (const name of grantableNames(names, platform)) {
    const key = platform === "win32" ? lower.get(name.toLowerCase()) : Object.hasOwn(env, name) ? name : undefined;
    const value = key === undefined ? undefined : env[key];
    if (typeof value === "string" && value.length > 0 && value.length <= 32_768) values[name] = value;
    else missing.push(name);
  }
  return { values, missing };
}

/** Values long enough to remove from what a task shows and saves without wiping ordinary words. */
export const redactableValues = (values: Record<string, string>) => Object.values(values).filter((value) => value.length >= 6);

/** Removes every granted value from text the task shows or keeps. */
export function withoutGrantedValues(text: string, values: readonly string[]) {
  let out = text;
  for (const value of values) if (out.includes(value)) out = out.split(value).join("[granted value withheld]");
  return out;
}

/** What the model is told: names only. */
export function envGrantResult(request: EnvGrantRequest, outcome: { approved: boolean; values?: Record<string, string>; refused?: string }) {
  if (outcome.refused) return JSON.stringify({ kind: "env", status: "refused", names: request.names, reason: outcome.refused });
  if (!outcome.approved) {
    return JSON.stringify({ kind: "env", status: "declined", names: request.names,
      note: "The person declined. Do not ask again for these names in this turn, and do not ask the person to run the command themselves unless they ask how." });
  }
  const granted = Object.keys(outcome.values ?? {});
  const missing = request.names.filter((name) => !granted.includes(name));
  return JSON.stringify({ kind: "env", status: "granted", granted, ...(missing.length ? { notSet: missing } : {}),
    note: "These variables are set for the commands you run in the rest of this turn. Run the command again. Never print, echo or write their values." });
}

/** Prompt guidance: ask instead of failing, for this boundary and any other one Desktop can show a card for. */
export const envGrantGuidance = (blockForm: boolean) => [
  "Permission boundaries: when a step will fail, or has failed, only because of a permission boundary (a variable withheld from the command environment such as a TOMVERSE_ name or a secret, token or key; a file outside the project; network access; another CLI's sign-in), do not tell the person to run it themselves. Ask through Desktop, which shows the person an approval card.",
  blockForm
    ? 'For withheld environment variables, end the pass with just a fenced tomverse-project JSON block: {"kind":"env","names":["VARIABLE_NAME"],"reason":"why the command needs it"} (at most 8 names). If the person approves, the commands of the next pass have those variables; run the command again then.'
    : "For withheld environment variables, call request_environment with the names and the reason; if the person approves, run the command again.",
  "For a file outside the project or another boundary, make the request with your normal tool: Desktop shows the card. Never print a granted value.",
].join(" ");
