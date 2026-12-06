import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { z } from "zod";
import { planCommand, runCommand, type CommandPlan } from "../../../tomverse-cli/src/commands.js";
import { commandEnv } from "../../../tomverse-cli/src/env.js";
import { Workspace } from "../../../tomverse-cli/src/workspace.js";
import { codeProcessLaunch } from "./code-process-launch";
import { inProjectFolder } from "./project-root";
import { resolveProgram } from "./tool-process";

const folderName = /^[\w@.-]+(?:\/[\w@.-]+)*$/;
// Same names as `(?:[:_-][a-z0-9_-]+)*` without its ambiguity: `_` and `-` already
// belong to a segment body, so only `:` starts a new segment (CodeQL js/redos).
const checkName = /^(?:test|build|lint|typecheck|check|format)(?:[:_-][a-z0-9_-]+(?::[a-z0-9_-]+)*)?$/i;
const eligible = (name: string) => checkName.test(name) && !/(?:^|[:_-])(?:publish|push|release|deploy|upload|install|migrate|reset)(?:$|[:_-])/i.test(name);
const manifest = z.object({ name: z.string().optional(), scripts: z.record(z.string(), z.string()).optional(),
  workspaces: z.union([z.array(z.string()), z.object({ packages: z.array(z.string()) })]).optional() });
export const scriptGrant = z.array(z.object({ folder: z.string().max(512), digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).max(128);
export type ScriptGrant = z.infer<typeof scriptGrant>;

function packageAt(workspace: Workspace, folder: string) {
  const file = workspace.resolve(join(folder, "package.json"), "write");
  const stat = lstatSync(file.absolute);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error("Package manifest unavailable.");
  const data = manifest.parse(JSON.parse(readFileSync(file.absolute, "utf8")));
  const digest = createHash("sha256").update(JSON.stringify(data.scripts ?? {})).digest("hex");
  return { folder: relative(workspace.root, dirname(file.absolute)).split(sep).join("/") || ".", digest, data };
}

/** Snapshot only at the person's click. A new package or changed script table needs a new grant. */
export function captureProjectScripts(root: string): ScriptGrant {
  const workspace = new Workspace(root);
  const main = packageAt(workspace, ".");
  const patterns = Array.isArray(main.data.workspaces) ? main.data.workspaces : main.data.workspaces?.packages ?? [];
  const folders = new Set(["."]);
  for (const value of patterns) {
    const pattern = value.replace(/^\.\//, "").replace(/\/$/, "");
    const star = pattern.endsWith("/*");
    const base = star ? pattern.slice(0, -2) : pattern;
    if (!folderName.test(base) || base.split("/").some(part => part.startsWith("."))) continue;
    if (!star) folders.add(base);
    else {
      const dir = workspace.resolve(base, "write");
      if (dir.exists) for (const entry of readdirSync(dir.absolute, { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules") folders.add(base + "/" + entry.name);
      }
    }
    if (folders.size > 128) throw new Error("Select a smaller package folder.");
  }
  const grants: ScriptGrant = [];
  for (const folder of folders) {
    try {
      const item = folder === "." ? main : packageAt(workspace, folder);
      if (Object.keys(item.data.scripts ?? {}).some(eligible)) grants.push({ folder: item.folder, digest: item.digest });
    } catch { /* A workspace without a readable regular manifest grants nothing. */ }
  }
  if (!grants.length) throw new Error("No verification scripts found.");
  return grants;
}

export const projectScript = z.object({ kind: z.literal("script"), name: z.string().max(100).refine(eligible),
  timeoutMs: z.number().int().positive().max(300_000).optional(),
  folder: z.string().min(1).max(512).refine(value => value === "." || (folderName.test(value) && value.split("/").every(part => !part.startsWith(".")))).optional() }).strict();
export type ProjectScript = z.infer<typeof projectScript>;

// npm's installed lifecycle runner accepts a parsed package. Read the manifest once in the child so the checked
// scripts (including pre/post hooks) are exactly the ones it executes, even if an editor saves the manifest again.
const runVerifiedPackage = String.raw`
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const [runner, npm, shell, digest, name] = process.argv.slice(1);
async function run() {
  const cwd = process.cwd();
  const file = path.join(cwd, 'package.json');
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('Invalid manifest');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const scripts = pkg.scripts || {};
  if (crypto.createHash('sha256').update(JSON.stringify(scripts)).digest('hex') !== digest ||
      !Object.hasOwn(scripts, name)) throw new Error('Script definition changed');
  const lifecycle = require(runner);
  const env = { INIT_CWD: cwd, npm_execpath: npm, npm_node_execpath: process.execPath, npm_config_offline: 'true' };
  for (const event of ['pre' + name, name, 'post' + name]) {
    if (Object.hasOwn(scripts, event)) await lifecycle({ event, path: cwd, pkg, env, scriptShell: shell, stdio: 'inherit' });
  }
}
run().catch(error => { process.exitCode = Number.isInteger(error.code) && error.code > 0 ? error.code : 1; });
`.trim();

/** Only the declared script name and package directory cross this boundary. No provider shell, command line or environment is run. */
export function trustedScriptPlan(root: string, input: ProjectScript, grant: ScriptGrant) {
  if (!projectScript.safeParse(input).success) return null;
  const workspace = new Workspace(root);
  const item = packageAt(workspace, input.folder ?? ".");
  if (!grant.some(entry => entry.folder === item.folder && entry.digest === item.digest) || !Object.hasOwn(item.data.scripts ?? {}, input.name) || !checkName.test(input.name)) return null;
  const env = commandEnv();
  const node = resolveProgram("node", env, root);
  if (!node) return null;
  const candidates = process.platform === "win32" ? [join(dirname(node), "node_modules", "npm", "bin", "npm-cli.js")]
    : [resolveProgram("npm", env, root), join(dirname(node), "../lib/node_modules/npm/bin/npm-cli.js")];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const npm = realpathSync.native(candidate);
      if (inProjectFolder(root, npm) || !npm.endsWith("npm-cli.js") || !lstatSync(npm).isFile()) continue;
      const cwd = workspace.resolve(item.folder, "write").absolute;
      const shell = process.platform === "win32" ? join(env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe") : "/bin/sh";
      const runner = realpathSync.native(createRequire(npm).resolve("@npmcli/run-script"));
      if (inProjectFolder(root, runner) || !lstatSync(runner).isFile()) continue;
      const verified = planCommand({ argv: [node, "-e", runVerifiedPackage, "--", runner, npm, shell, item.digest, input.name], timeoutSeconds: 300 }, cwd, 300_000);
      verified.timeoutMs = Math.min(verified.timeoutMs, input.timeoutMs ?? verified.timeoutMs);
      return verified;
    } catch { /* Try the other installed location. */ }
  }
  return null;
}

export function scriptForCommand(command: string) {
  const match = /^npm(?:\.cmd)? (?:run(?:-script)? ([a-zA-Z0-9:_-]+)|(test))$/.exec(command.trim());
  return match ? projectScript.safeParse({ kind: "script", name: match[1] ?? match[2] }).data ?? null : null;
}

export function managedScriptPlan(root: string, command: CommandPlan, grant: ScriptGrant) {
  if (command.mode !== "shell" || command.background || !inProjectFolder(root, command.cwd)) return null;
  const input = scriptForCommand(command.display);
  if (!input) return null;
  const plan = trustedScriptPlan(root, { ...input, folder: relative(root, command.cwd).split(sep).join("/") || "." }, grant);
  return plan ? { ...plan, timeoutMs: Math.min(command.timeoutMs, plan.timeoutMs) } : null;
}

/** `granted`: variables the person granted on an env card in this run. */
export async function runProjectScript(plan: NonNullable<ReturnType<typeof trustedScriptPlan>>, signal: AbortSignal, granted: Record<string, string> = {}) {
  signal.throwIfAborted();
  const result = await runCommand(plan, signal, undefined, [], codeProcessLaunch, granted);
  // A trusted script runs with the person's OS access. Its terminal output may contain private account data.
  return { ...result, stdout: "", stderr: "", spawnError: result.spawnError ? "The project script could not start." : undefined };
}
