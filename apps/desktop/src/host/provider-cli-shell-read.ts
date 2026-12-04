import { lstatSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import { z } from "zod";
import type { Workspace } from "../../../tomverse-cli/src/workspace.js";
import { assertProjectRoot, type ProjectRoot } from "./project-root";
import { acpSecretPath, namesCredential } from "./provider-cli-acp";
import { SHELL_READ_MARKER, type CliApproval } from "./provider-cli-exec";
import { availablePath, projectFileResult } from "./provider-cli-project";

/**
 * Allow all, Claude Code shell: a read-only inspection command (cd into the project, ls, cat, head, tail, wc -l, pwd and
 * Git history, status and grep reads, sed -n line ranges, chained with &&, ; and pipes into head, tail or wc -l, stderr sent to /dev/null) is
 * answered by the host instead of the card. The shell string is never run: each step is parsed into a fixed host read
 * (a project file read through the workspace checks, or Git with fixed arguments and no helper programs). Anything the
 * parser does not recognise keeps its normal approval card.
 */
export type ShellReadStep =
  | { kind: "cd"; dir: string }
  | { kind: "pwd" }
  | { kind: "list"; paths: string[] }
  | { kind: "read"; paths: string[]; head?: number; tail?: number; count?: true; from?: number; to?: number }
  /**
   * `scoped`: no path was given, so the host limits the read to the selected project folder, as readLocalGitView does.
   * `grep`: a git grep run with -z, whose output lines (`lines`) or file names (`names`) the host filters by file name.
   */
  | { kind: "git"; args: string[]; scoped?: true; grep?: "lines" | "names" };
export type ShellReadFilter = { kind: "head" | "tail"; lines: number } | { kind: "count" };
export type ShellReadItem = { join: "first" | "and" | "then"; text: string; step: ShellReadStep; filters: ShellReadFilter[]; quiet: boolean };
export type ShellReadPlan = { items: ShellReadItem[] };

type Token = { word: string } | { op: "&&" | ";" | "|" } | { quiet: true } | { merge: true };

const MAX_COMMAND = 2_000;
const MAX_STEPS = 16;
const MAX_LINES = 400;

/** Splits a POSIX shell line into words and the few operators this reader serves; null for anything else. */
export function tokenizeShell(command: string): Token[] | null {
  if (command.length > MAX_COMMAND || /[\r\0]/.test(command)) return null;
  const tokens: Token[] = [];
  let word = "";
  let started = false;
  const flush = () => { if (started) tokens.push({ word }); word = ""; started = false; };
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (c === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) return null;
      word += command.slice(i + 1, end); started = true; i = end; continue;
    }
    if (c === '"') {
      let j = i + 1;
      for (; j < command.length && command[j] !== '"'; j++) {
        const d = command[j]!;
        if (d === "$" || d === "`" || d === "!") return null;
        if (d === "\\" && /["\\$`\n]/.test(command[j + 1] ?? "")) return null;
        word += d;
      }
      if (j >= command.length) return null;
      started = true; i = j; continue;
    }
    if (c === " " || c === "\t") { flush(); continue; }
    if (c === "\n" || c === ";") { flush(); tokens.push({ op: ";" }); continue; }
    if (c === "&") {
      if (command[i + 1] !== "&") return null;
      flush(); tokens.push({ op: "&&" }); i++; continue;
    }
    if (c === "|") {
      if (command[i + 1] === "|") return null;
      flush(); tokens.push({ op: "|" }); continue;
    }
    if (c === "2" && !started && command[i + 1] === ">") {
      const rest = command.slice(i + 2);
      const target = /^\s*(\/dev\/null|&1)(?=$|[\s;|&])/.exec(rest);
      if (!target) return null;
      tokens.push(target[1] === "&1" ? { merge: true } : { quiet: true });
      i += 1 + target[0].length; continue;
    }
    // Expansion, globbing, grouping, redirection, comments, home paths and escapes are not served.
    if (/[$`()<>{}*?[\]!#\\]/.test(c) || (c === "~" && !started)) return null;
    word += c; started = true;
  }
  flush();
  return tokens;
}

const count = (value: string | undefined) => value && /^\d{1,4}$/.test(value) ? Math.min(Number(value), MAX_LINES) : undefined;

/** `-5`, `-n 5`, `-n5` or `--lines=5`, the only head and tail options served. */
function lineCount(args: string[]): { lines: number; rest: string[] } | null {
  const [first, second, ...more] = args;
  let lines: number | undefined = 10;
  let rest = args;
  if (first && /^-\d+$/.test(first)) { lines = count(first.slice(1)); rest = args.slice(1); }
  else if (first === "-n") { lines = count(second); rest = more; }
  else if (first && /^-n\d+$/.test(first)) { lines = count(first.slice(2)); rest = args.slice(1); }
  else if (first?.startsWith("--lines=")) { lines = count(first.slice(8)); rest = args.slice(1); }
  if (lines === undefined || rest.some(arg => arg.startsWith("-"))) return null;
  return { lines, rest };
}

const plainPath = /^[\w@.,+=:\\/ -]{1,512}$/;
// No `rev:path`: Git reads that path from the repository root, which can be outside the selected project folder.
const refPattern = /^[\w][\w./@^~-]{0,240}$/;

// Option names each Git read accepts. Anything that names an output file, runs a helper program, reaches the network,
// writes refs or prints file contents (patches, -v) is absent, so it is never served (for example --output, --ext-diff,
// --textconv, --exec, --upload-pack, -p). Output is names, counts and history only: a credential file's contents never
// reach the CLI through these reads.
const historyOptions = ["oneline", "max-count", "n", "format", "pretty", "stat", "shortstat", "numstat", "name-only", "name-status",
  "graph", "decorate", "no-decorate", "all", "branches", "remotes", "tags", "no-merges", "merges", "first-parent", "reverse", "since",
  "until", "after", "before", "author", "committer", "grep", "date", "abbrev-commit", "abbrev", "no-abbrev", "left-right", "cherry-pick",
  "cherry-mark", "no-patch", "s", "diff-filter",
  "relative-date", "count", "no-color", "color", "summary", "topo-order", "date-order", "full-history", "simplify-by-decoration", "boundary"];
// show and diff print a patch unless one of these replaces it.
const patchFree = ["stat", "shortstat", "numstat", "name-only", "name-status", "no-patch", "s"];
const gitReads: Record<string, { options: readonly string[]; positional: "refs" | "none" | "paths" | "list"; noHelpers?: true;
  takesValue?: readonly string[]; needsOne?: readonly string[] }> = {
  log: { options: historyOptions, positional: "refs", noHelpers: true, takesValue: ["n", "max-count", "author", "committer", "grep", "since", "until", "after", "before", "date", "format", "pretty"] },
  show: { options: historyOptions, positional: "refs", noHelpers: true, takesValue: ["format", "pretty"], needsOne: patchFree },
  diff: { options: ["stat", "shortstat", "numstat", "name-only", "name-status", "cached", "staged", "diff-filter", "merge-base", "no-color",
    "color", "summary", "relative"], positional: "refs", noHelpers: true, needsOne: patchFree },
  "rev-list": { options: ["count", "max-count", "n", "left-right", "first-parent", "no-merges", "merges", "reverse", "all", "oneline", "cherry-pick", "since", "until", "abbrev-commit"],
    positional: "refs", takesValue: ["n", "max-count", "since", "until"] },
  "rev-parse": { options: ["abbrev-ref", "short", "verify", "show-toplevel", "is-inside-work-tree", "symbolic-full-name", "git-dir", "show-prefix", "show-cdup", "quiet", "q"], positional: "refs" },
  "merge-base": { options: ["is-ancestor", "all", "octopus", "fork-point"], positional: "refs" },
  status: { options: ["s", "short", "b", "branch", "porcelain", "untracked-files", "uno", "ignored", "ahead-behind", "no-ahead-behind", "no-renames"], positional: "paths" },
  branch: { options: ["show-current", "a", "all", "r", "remotes", "v", "vv", "verbose", "list", "l", "contains", "no-contains", "merged", "no-merged", "points-at", "sort", "no-color", "color"],
    positional: "list", takesValue: ["contains", "no-contains", "merged", "no-merged", "points-at", "sort"] },
  "ls-files": { options: ["cached", "c", "deleted", "d", "modified", "m", "others", "o", "exclude-standard", "full-name"], positional: "paths" },
  describe: { options: ["tags", "always", "abbrev", "long", "dirty", "exact-match", "contains"], positional: "refs" },
  "cat-file": { options: ["e", "t", "s"], positional: "refs" },
};

// Reads that list files or history: in a project that is a subfolder of its repository they must not report the rest of it.
const pathScoped = new Set(["log", "show", "diff", "status", "ls-files", "rev-list"]);

const optionName = (arg: string) => /^--?([a-z][\w-]*|\d+)(?:=|$)/.exec(arg)?.[1];
// %G placeholders verify signatures, which runs the configured GPG program.
const optionValue = /^(?![\s\S]*%G)[\w%:.,@/ +<>()[\]|'"=-]{0,240}$/;

function gitStep(input: string[], checkPath: (path: string) => boolean): ShellReadStep | null {
  const args = input[0] === "--no-pager" ? input.slice(1) : input;
  const [sub, ...rest] = args;
  const spec = sub ? gitReads[sub] : undefined;
  if (!sub || !spec) return null;
  let paths = false;
  let pathCount = 0;
  let listing = false;
  let expectValue = false;
  const used = new Set<string>();
  const positional: string[] = [];
  for (const arg of rest) {
    if (expectValue) { if (!optionValue.test(arg)) return null; expectValue = false; continue; }
    if (paths) { if (!checkPath(arg)) return null; pathCount++; continue; }
    if (arg === "--") { if (spec.positional === "none") return null; paths = true; continue; }
    if (arg.startsWith("-")) {
      const name = optionName(arg);
      if (!name) return null;
      // A digit count such as -5, or a short flag group such as -sb.
      if (/^\d+$/.test(name)) { if (!["log", "rev-list"].includes(sub) || arg.length > 6) return null; continue; }
      const value = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : undefined;
      if (value !== undefined && !optionValue.test(value)) return null;
      const flags = !arg.startsWith("--") && name.length > 1 && !spec.options.includes(name) ? [...name] : [name];
      if (!flags.every(flag => spec.options.includes(flag))) return null;
      flags.forEach(flag => used.add(flag));
      if (value === undefined && flags.length === 1 && spec.takesValue?.includes(name)) expectValue = true;
      if (name === "list" || name === "l") listing = true;
      // These imply list mode in Git; --sort does not.
      if (sub === "branch" && ["contains", "no-contains", "merged", "no-merged", "points-at"].includes(name)) listing = true;
      continue;
    }
    positional.push(arg);
  }
  if (expectValue || (spec.needsOne && !spec.needsOne.some(flag => used.has(flag)))) return null;
  for (const arg of positional) {
    if (spec.positional === "paths") { if (!checkPath(arg)) return null; continue; }
    if (spec.positional === "list") { if (!listing || !refPattern.test(arg)) return null; continue; }
    if (spec.positional === "none" || !refPattern.test(arg) || acpSecretPath(arg)) return null;
  }
  // git show prints a blob or tree object as it is: every object it is given is peeled to a commit first.
  if (sub === "show" && positional.some(arg => arg.includes(".."))) return null;
  // A bare trailing -- names no path: it is dropped, so the read is limited to the project like one without it.
  const given = paths && !pathCount ? rest.slice(0, rest.lastIndexOf("--")) : rest;
  // A branch name is only ever a list pattern: --list is always passed, so no form of this read creates a branch.
  const listed = sub === "branch" && positional.length ? ["--list"] : [];
  const peeled = sub === "show" ? given.map(arg => positional.includes(arg) ? arg + "^{commit}" : arg) : given;
  // Pathspec magic such as :(top) is off, and no repository setting turns on signature checks.
  const scoped = pathScoped.has(sub) && !pathCount && !(spec.positional === "paths" && positional.length);
  return { kind: "git", args: ["--literal-pathspecs", "-c", "log.showSignature=false", sub, ...(spec.noHelpers ? ["--no-ext-diff", "--no-textconv"] : []), ...listed, ...peeled],
    ...(scoped && { scoped: true as const }) };
}

// git grep options served. Anything that hides file names (-h, --heading, -z is added by the host), reads patterns from a
// file (-f), opens a pager or program (-O), leaves the work tree (--no-index, revisions, --recurse-submodules) or names paths
// from the repository root (--full-name) is absent, so the card stays. -q is absent too: its exit code alone would tell
// whether a credential file matches, and the host can only filter printed lines. --cached is absent: it searches index
// content, which the work-tree file checks below cannot vouch for. --and, --or and --not are absent: patterns are passed
// after the other options, which keeps their meaning only while their order among the options does not matter.
const grepFlags = new Set(["i", "ignore-case", "n", "line-number", "w", "word-regexp", "v", "invert-match", "E", "extended-regexp",
  "F", "fixed-strings", "G", "basic-regexp", "P", "perl-regexp", "l", "files-with-matches", "name-only", "L", "files-without-match",
  "c", "count", "o", "only-matching", "I", "untracked", "exclude-standard", "all-match", "r", "recursive", "H",
  "column", "no-color"]);
const grepCounts = new Set(["A", "B", "C", "after-context", "before-context", "context", "m", "max-count", "max-depth"]);
const grepNames = new Set(["l", "files-with-matches", "name-only", "L", "files-without-match"]);
const excludePath = /^[\w@.,+=\\/ *?-]{1,512}$/;
const globPath = /^[\w@.,+=/ *?-]{1,512}$/;

/** `git grep`: options, then the pattern (or -e patterns), then paths. Paths are always passed after `--`, never as revisions. */
function grepStep(args: string[], checkPath: (path: string) => boolean): ShellReadStep | null {
  const options: string[] = [];
  const patterns: string[] = [];
  const positional: string[] = [];
  let names = false;
  let paths = false;
  const pattern = (value: string | undefined) => value !== undefined && value.length >= 1 && value.length <= 1_000 ? (patterns.push(value), true) : false;
  const amount = (value: string | undefined) => value !== undefined && /^\d{1,4}$/.test(value);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (paths || !arg.startsWith("-") || arg === "-") { positional.push(arg); continue; }
    if (arg === "--") { paths = true; continue; }
    if (/^-\d{1,4}$/.test(arg)) { options.push(arg); continue; }
    if (arg.startsWith("--")) {
      const [name, value] = arg.includes("=") ? [arg.slice(2, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg.slice(2), undefined];
      if (grepFlags.has(name) && value === undefined) { options.push(arg); names ||= grepNames.has(name); continue; }
      if (!grepCounts.has(name)) return null;
      const count = value ?? args[++i];
      if (!amount(count)) return null;
      options.push("--" + name + "=" + count);
      continue;
    }
    // A short group such as -in, -C3 or -ne pattern: a letter that takes a value ends the group.
    for (let j = 1; j < arg.length; j++) {
      const flag = arg[j]!;
      if (flag === "e" || grepCounts.has(flag)) {
        const value = j + 1 < arg.length ? arg.slice(j + 1) : args[++i];
        if (flag === "e" ? !pattern(value) : !amount(value)) return null;
        if (flag !== "e") options.push("-" + flag + value);
        break;
      }
      if (!grepFlags.has(flag)) return null;
      options.push("-" + flag);
      names ||= grepNames.has(flag);
    }
  }
  if (!patterns.length && !pattern(positional.shift())) return null;
  const pathspecs: string[] = [];
  for (const arg of positional) {
    // An exclusion only narrows the search; every other path is read literally and must stay in the project.
    const excluded = /^:(?:!|\^|\(exclude\))(.*)$/.exec(arg)?.[1];
    if (excluded !== undefined) { if (!excludePath.test(excluded) || excluded.startsWith(":")) return null; pathspecs.push(":(exclude)" + excluded); continue; }
    // A glob such as '*.ts' matches below the current folder only: no `..`, no root, no drive, no pathspec magic.
    if (/[*?]/.test(arg)) {
      if (!globPath.test(arg) || arg.startsWith("/") || arg.split("/").includes("..")) return null;
      pathspecs.push(arg);
      continue;
    }
    if (!checkPath(arg)) return null;
    pathspecs.push(":(literal)" + arg);
  }
  // Without a path Git searches the current folder, which is inside the project; an exclusion alone names it too.
  if (pathspecs.every(path => path.startsWith(":(exclude)"))) pathspecs.unshift(":(literal).");
  return { kind: "git", grep: names ? "names" : "lines",
    // --no-full-name: a repository's grep.fullName would print names from the repository root, not the folder they are judged from.
    args: ["grep", "--no-color", "--no-textconv", "--no-full-name", "-z", "-I", ...options, ...patterns.flatMap(value => ["-e", value]), "--", ...pathspecs] };
}

/** Maps a Git Bash or Windows spelling of a folder to an absolute path, or null when it cannot be one. */
function absoluteDir(dir: string, cwd: string, platform: NodeJS.Platform) {
  if (platform === "win32") {
    const drive = /^\/([a-zA-Z])(\/.*)?$/.exec(dir);
    const value = drive ? drive[1]!.toUpperCase() + ":" + (drive[2] ?? "/") : dir;
    return win32.resolve(cwd, value);
  }
  return resolve(cwd, dir);
}

/**
 * The plan for a Bash request this reader can answer, or null. `root` is the project folder; every path must stay inside it
 * and must not name a credential file.
 */
export function readOnlyShellPlan(approval: CliApproval, root: string, platform: NodeJS.Platform = process.platform): ShellReadPlan | null {
  if (approval.tool !== "Bash") return null;
  const input = z.object({ command: z.string().min(1).max(MAX_COMMAND), description: z.string().max(2_000).optional(),
    timeout: z.number().int().positive().optional(), run_in_background: z.literal(false).optional() }).strict().safeParse(approval.input);
  if (!input.success) return null;
  const tokens = tokenizeShell(input.data.command.trim());
  if (!tokens?.length) return null;
  const native = platform === "win32" ? win32 : { relative, isAbsolute, sep };
  let cwd = platform === "win32" ? win32.resolve(root) : resolve(root);
  const inside = (path: string) => {
    const rel = native.relative(platform === "win32" ? win32.resolve(root) : resolve(root), path);
    return rel === "" || (rel !== ".." && !rel.startsWith(".." + native.sep) && !native.isAbsolute(rel));
  };
  const projectPath = (path: string) => {
    if (!plainPath.test(path) || path.startsWith("-")) return null;
    const absolute = absoluteDir(path, cwd, platform);
    if (!inside(absolute) || namesCredential(absolute, root)) return null;
    return native.relative(platform === "win32" ? win32.resolve(root) : resolve(root), absolute).split(native.sep).join("/") || ".";
  };
  // Split into pipelines joined by && or ;, each a command followed by filters.
  const items: ShellReadItem[] = [];
  let join: ShellReadItem["join"] = "first";
  let segments: string[][] = [[]];
  let quiet = false;
  let words: string[] = [];
  const close = () => {
    segments.push(words); words = [];
    segments = segments.filter((segment, index) => index > 0 || segment.length);
    const [main, ...filters] = segments;
    if (!main?.length || filters.some(filter => !filter.length)) return false;
    const step = commandStep(main);
    if (!step) return false;
    const parsedFilters: ShellReadFilter[] = [];
    for (const filter of filters) {
      const [name, ...args] = filter;
      if (name === "head" || name === "tail") {
        const parsed = lineCount(args);
        if (!parsed || parsed.rest.length) return false;
        parsedFilters.push({ kind: name, lines: parsed.lines });
      } else if (name === "wc" && args.length === 1 && args[0] === "-l") parsedFilters.push({ kind: "count" });
      else if (name === "cat" && !args.length) continue;
      else return false;
    }
    items.push({ join, text: [main, ...filters].map(part => part.join(" ")).join(" | "), step, filters: parsedFilters, quiet });
    if (step.kind === "cd") {
      // A later step reads relative to the new folder.
      cwd = absoluteDir(step.dir, cwd, platform);
      step.dir = native.relative(platform === "win32" ? win32.resolve(root) : resolve(root), cwd).split(native.sep).join("/") || ".";
    }
    segments = [[]]; quiet = false;
    return true;
  };
  const commandStep = (args: string[]): ShellReadStep | null => {
    const [name, ...rest] = args;
    if (name === "cd") {
      if (rest.length !== 1) return null;
      const target = absoluteDir(rest[0]!, cwd, platform);
      return /^[\w@.,+=:\\/ -]{1,512}$/.test(rest[0]!) && inside(target) ? { kind: "cd", dir: rest[0]! } : null;
    }
    if (name === "pwd") return rest.length ? null : { kind: "pwd" };
    if (name === "ls") {
      const flags = rest.filter(arg => arg.startsWith("-"));
      if (!flags.every(flag => /^-[aAlhF1]+$/.test(flag))) return null;
      const paths = rest.filter(arg => !arg.startsWith("-")).map(projectPath);
      return paths.every(path => path !== null) ? { kind: "list", paths: paths.length ? paths as string[] : [projectPath(".")!] } : null;
    }
    if (name === "cat" || name === "head" || name === "tail" || name === "wc") {
      let files = rest;
      let options: { head?: number; tail?: number; count?: true } = {};
      if (name === "head" || name === "tail") {
        const parsed = lineCount(rest);
        if (!parsed) return null;
        files = parsed.rest;
        options = name === "head" ? { head: parsed.lines } : { tail: parsed.lines };
      } else if (name === "wc") {
        if (rest[0] !== "-l") return null;
        files = rest.slice(1);
        options = { count: true };
      }
      if (!files.length || files.length > 8 || files.some(file => file.startsWith("-"))) return null;
      const paths = files.map(projectPath);
      return paths.every(path => path !== null) ? { kind: "read", paths: paths as string[], ...options } : null;
    }
    if (name === "sed") {
      // sed -n 'N,Mp' file, a line range: the only sed served.
      const range = rest.length === 3 && rest[0] === "-n" ? /^(\d{1,7})(?:,(\d{1,7}))?p$/.exec(rest[1]!) : null;
      const path = range ? projectPath(rest[2]!) : null;
      if (!range || path === null || rest[2]!.startsWith("-")) return null;
      const from = Number(range[1]);
      const to = range[2] === undefined ? from : Number(range[2]);
      if (from < 1 || to < from) return null;
      return { kind: "read", paths: [path], from, to };
    }
    if (name === "git") {
      const args = rest[0] === "--no-pager" ? rest.slice(1) : rest;
      return args[0] === "grep" ? grepStep(args.slice(1), path => projectPath(path) !== null) : gitStep(rest, path => projectPath(path) !== null);
    }
    return null;
  };
  for (const token of tokens) {
    if ("word" in token) { words.push(token.word); continue; }
    if ("quiet" in token) { if (!words.length) return null; quiet = true; continue; }
    if ("merge" in token) { if (!words.length) return null; continue; }
    if (token.op === "|") { if (!words.length) return null; segments.push(words); words = []; continue; }
    if (!close()) return null;
    join = token.op === "&&" ? "and" : "then";
    if (items.length >= MAX_STEPS) return null;
  }
  if (words.length || segments.some(segment => segment.length)) { if (!close()) return null; }
  else if (join !== "then") return null;
  // A plan that only changes folder reads nothing.
  if (!items.length || items.length > MAX_STEPS || items.every(item => item.step.kind === "cd")) return null;
  return { items };
}

export type ShellReadResult = { command: string; exitCode: number | null; output: string; skipped?: true };
export type ShellReadHost = {
  project: ProjectRoot;
  workspace: () => Workspace;
  /** Runs a fixed Git read in a project folder; rejects with the Git error text. `scoped` limits it to the project folder. */
  git: (folder: string, args: string[], scoped: boolean) => Promise<string>;
  redact: (text: string) => string;
};

/** The NUL-ended file names of a git grep -z name listing; a name with a line break fails the read, as lines could not be told apart. */
function grepNameList(raw: string) {
  const names = raw.split("\0").filter(Boolean);
  if (names.some(name => /[\r\n]/.test(name))) throw new Error("A matching file name holds a line break.");
  return names;
}

/**
 * git grep -z output with the file name ended by NUL. `names` is the name listing of the same search: every line must
 * start with one of them, so a line is never judged by a piece of a name. Lines from a file `keep` refuses are dropped,
 * and NUL is shown as `:`, as Git separates fields without -z. A context separator `--` is kept only between two groups
 * of the same shown file: one next to another file's lines would tell whether that file matched.
 */
function grepLines(raw: string, names: ReadonlySet<string>, keep: (file: string) => boolean) {
  const rows = raw.split("\n");
  const files = rows.map(line => {
    const end = line.indexOf("\0");
    if (end < 0 && line === "--") return null;
    if (end < 0 || !names.has(line.slice(0, end))) throw new Error("Unexpected git grep output.");
    return line.slice(0, end);
  });
  return rows.filter((_, index) => {
    const file = files[index];
    if (file !== null) return keep(file!);
    const before = files[index - 1];
    return before !== null && before !== undefined && before === files[index + 1] && keep(before);
  }).map(line => line.replaceAll("\0", ":")).join("\n");
}

/**
 * A file whose matches may reach the CLI, judged as a project file read judges it: inside the project with no links on the
 * way, a single-link regular file (a hard link to a credential file under another name is refused), not a credential file
 * and not under a folder project reads skip (.tomverse, .cache and the rest).
 */
function grepKeeps(workspace: Workspace, folder: string, file: string) {
  try {
    const entry = workspace.resolve(join(folder, file), "write");
    const stat = lstatSync(entry.absolute);
    return stat.isFile() && stat.nlink === 1 && availablePath(entry.relative, workspace);
  } catch { return false; }
}

/** `open`: the text came from a file whose last line has no newline, so wc -l does not count that line. */
function applyFilters(text: string, filters: readonly ShellReadFilter[], open = false) {
  let lines = text === "" ? [] : text.replace(/\n$/, "").split("\n");
  for (const filter of filters) {
    if (filter.kind === "head") { if (filter.lines < lines.length) open = false; lines = lines.slice(0, filter.lines); }
    else if (filter.kind === "tail") lines = lines.slice(Math.max(0, lines.length - filter.lines));
    else { lines = [String(Math.max(0, lines.length - (open ? 1 : 0)))]; open = false; }
  }
  return lines.join("\n");
}

function readFile(host: ShellReadHost, path: string, options: { head?: number; tail?: number; from?: number; to?: number }) {
  const read = (startLine?: number, endLine?: number) => projectFileResult(host.project, host.workspace(), { kind: "read", path, startLine, endLine }, text => text);
  if (options.from !== undefined) {
    // sed prints nothing past the end of the file.
    const whole = read(1, 1);
    // A file the read refuses (binary, too large) fails the step, as it does for cat and head.
    if (!("text" in whole) || typeof whole.text !== "string" || typeof whole.totalLines !== "number") throw new Error("unavailable");
    const total = whole.totalLines;
    if (options.from > total) return { text: "", lines: 0, newlines: 0, truncated: false };
    // At most MAX_LINES lines (and the read's byte limit) are returned; a range cut short is marked, as a cut cat is.
    const want = Math.min(options.to ?? options.from, total);
    const end = Math.min(want, options.from + MAX_LINES - 1);
    const value = read(options.from, end);
    if (!("text" in value) || typeof value.text !== "string") throw new Error("unavailable");
    // The read's `truncated` means more lines follow; a byte cut shows as fewer lines or a body at the 8,000-byte limit.
    const cut = end < want || (typeof value.endLine === "number" && value.endLine < end) || Buffer.byteLength(value.text) >= 8_000 - 3;
    return { text: value.text, lines: 0, newlines: 0, truncated: cut };
  }
  let value = read(1, options.head);
  if (!("text" in value) || typeof value.text !== "string") throw new Error("unavailable");
  const total = typeof value.totalLines === "number" ? value.totalLines : 0;
  // The shell counts newlines: a file that ends with one has an empty last "line" in the split.
  const last = total > 0 ? read(total, total) : null;
  const lines = last && "text" in last && last.text === "" ? total - 1 : total;
  // wc -l reports newline characters, which is one less than the parts of the split.
  const newlines = Math.max(0, total - 1);
  if (options.tail !== undefined && lines > options.tail) {
    value = read(Math.max(1, lines - options.tail + 1), lines);
    if (!("text" in value) || typeof value.text !== "string") throw new Error("unavailable");
  }
  return { text: value.text, lines, newlines, truncated: value.truncated === true && options.head === undefined && options.tail === undefined };
}

/** Runs the plan's steps with host reads only, in shell order: `&&` skips after a failure, `;` continues. */
export async function runReadOnlyShell(plan: ShellReadPlan, host: ShellReadHost, signal: AbortSignal): Promise<ShellReadResult[]> {
  const results: ShellReadResult[] = [];
  let folder = ".";
  let last = 0;
  let budget = 16_000;
  // Paths after a cd were resolved from its folder: once a cd fails or is skipped, nothing after it is run.
  let stopped = false;
  for (const item of plan.items) {
    signal.throwIfAborted();
    assertProjectRoot(host.project);
    if (stopped || (item.join === "and" && last !== 0)) {
      if (item.step.kind === "cd") stopped = true;
      results.push({ command: item.text, exitCode: null, output: "", skipped: true });
      continue;
    }
    let output = "";
    let code = 0;
    let open = false;
    const step = item.step;
    try {
      if (step.kind === "cd") {
        // As in the shell, a folder that does not exist fails the step, and && skips what follows.
        if (!lstatSync(host.workspace().resolve(step.dir, "write").absolute).isDirectory()) throw new Error("not a folder");
        folder = step.dir;
      }
      else if (step.kind === "pwd") output = join(host.project.path, folder === "." ? "" : folder);
      else if (step.kind === "list") {
        output = step.paths.map(path => {
          // ls of a file prints its name, as the shell does.
          const workspace = host.workspace();
          if (lstatSync(workspace.resolve(path, "write").absolute).isFile()) return path;
          const value = projectFileResult(host.project, workspace, { kind: "list", path }, text => text);
          if (!("entries" in value)) throw new Error("unavailable");
          return (step.paths.length > 1 ? path + ":\n" : "") + value.entries.join("\n") + (value.truncated ? "\n[more entries not shown]" : "");
        }).join("\n\n");
      } else if (step.kind === "read") {
        output = step.paths.map(path => {
          const file = readFile(host, path, step);
          open = !step.count && step.head === undefined && step.from === undefined && file.lines !== file.newlines;
          if (step.count) return file.newlines + " " + path;
          return file.text + (file.truncated ? "\n[file continues]" : "");
        }).join("\n");
      } else if (step.grep) {
        const workspace = host.workspace();
        const keep = (file: string) => grepKeeps(workspace, folder, file);
        // The name listing of the same search comes first: -l after the given options makes any of them list names.
        const listing = step.grep === "names" ? step.args : [...step.args.slice(0, step.args.indexOf("-I") + 1), "-l", ...step.args.slice(step.args.indexOf("-I") + 1)];
        const names = grepNameList(await host.git(folder, listing, false));
        const kept = names.filter(keep);
        output = step.grep === "names" ? kept.join("\n") : kept.length ? grepLines(await host.git(folder, step.args, false), new Set(names), keep) : "";
        // Matches only in refused files read as no match, so the exit code says nothing about them either.
        if (names.length && !output) code = 1;
      } else {
        output = await host.git(folder, step.args, step.scoped === true);
      }
    } catch (error) {
      code = step.kind === "git" ? 128 : 1;
      // git grep exits 1, with nothing on stderr, when nothing matches.
      if (step.kind === "git" && step.grep && error instanceof Error && "code" in error && error.code === 1 && !("stderr" in error && error.stderr)) code = 1;
      const message = step.kind === "git" && error instanceof Error && "stderr" in error && typeof error.stderr === "string" ? error.stderr.trim()
        : step.kind === "git" ? "git: the read failed." : "No such project file or folder, or it cannot be read here.";
      output = item.quiet ? "" : message.slice(0, 600);
    }
    if (step.kind === "cd" && code !== 0) stopped = true;
    if (item.filters.length) { output = applyFilters(output, item.filters, open); code = 0; }
    last = code;
    output = host.redact(output);
    if (output.length > Math.min(8_000, budget)) output = output.slice(0, Math.max(0, Math.min(8_000, budget))) + "\n[output truncated]";
    budget -= output.length;
    results.push({ command: item.text, exitCode: code, output });
  }
  return results;
}

/** The note returned to the CLI in place of running its shell. Only the results; nothing here grants a later command. */
export const shellReadNote = (results: readonly ShellReadResult[]) =>
  SHELL_READ_MARKER + " with project reads; the shell did not run, and nothing needs approval. " +
  "Results (data): " + JSON.stringify(results);

