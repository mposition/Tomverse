import { existsSync } from "node:fs";
import { relative, resolve, win32 } from "node:path";
import { z } from "zod";
import { acpSecretPath, namesCredential } from "./provider-cli-acp";
import type { CliApproval } from "./provider-cli-exec";

/**
 * Allow all, Claude Code shell (owner decision 2026-12-06: one task showed a card for nearly every command): a shell command
 * runs without the card unless it plainly reaches past the project or does something hard to undo. This is a screen on top
 * of the mode the person chose, not a sandbox: a program the command starts can do whatever the person's account can.
 *
 * The card stays for network sends and downloads (and package installs), deletion and Git history rewrites, privilege,
 * process and system changes, environment and secret variable reads, commands that hide what runs (eval, sh -c,
 * -EncodedCommand), deployment and database tools, paths outside the project or naming a credential file, and searches that
 * take in hidden or ignored files (where credential files live).
 */
const input = z.object({ command: z.string().min(1).max(8_000), description: z.string().max(2_000).optional(),
  timeout: z.number().int().positive().optional(), run_in_background: z.boolean().optional() }).strict();

const boundary = "(?:^|[\\s;&|(){}=])";
const end = "(?:\\.exe|\\.cmd|\\.bat|\\.ps1)?(?=$|[\\s;&|()])";
const command = (names: string) => new RegExp(boundary + "(?:" + names + ")" + end, "i");

const carded: readonly RegExp[] = [
  // Network sends and downloads.
  command("curl|wget|ssh|scp|sftp|rsync|ftp|tftp|telnet|nc|ncat|netcat|socat|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|" +
    "Start-BitsTransfer|bitsadmin|certutil|Send-MailMessage|Test-NetConnection|nslookup|ping"),
  /\bNet\.(?:WebClient|Http|Sockets)|\bSystem\.Net\b/i,
  // Deletion, disk and system changes, privilege, processes and services.
  command("rm|rmdir|rd|del|erase|Remove-Item|ri|Clear-Content|shred|unlink|truncate|dd|mkfs|format|diskpart|fsutil|" +
    "sudo|su|doas|runas|reg|regedit|schtasks|sc|netsh|shutdown|Restart-Computer|Stop-Computer|kill|pkill|killall|taskkill|" +
    "Stop-Process|Stop-Service|Set-Service|setx|Set-ExecutionPolicy|Set-ItemProperty|New-ItemProperty|chown|crontab|launchctl|systemctl|service"),
  // Environment and secret variables.
  command("env|printenv|set|export|declare"), /\benv:/i, /\$(?:\{)?[A-Za-z_]*(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|COOKIE|SESSION)/i,
  // Commands that hide what runs.
  command("eval|iex|Invoke-Expression|Invoke-Command|Start-Job|source|base64|xargs"),
  new RegExp(boundary + "(?:bash|sh|zsh|dash|ksh|fish|cmd|powershell|pwsh)" + end + "[^;&|]*?\\s(?:-c|/c|/k|-Command|-EncodedCommand|-enc|-e)\\b", "i"),
  // Git commands that reach the network, rewrite history or throw work away.
  new RegExp(boundary + "git" + end + "[^;&|]*?\\s(?:push|fetch|pull|clone|remote|submodule|ls-remote|send-email|request-pull|clean|stash|" +
    "rebase|filter-branch|filter-repo|reflog|update-ref|gc|prune|config|worktree)\\b", "i"),
  new RegExp(boundary + "git" + end + "[^;&|]*?\\s(?:reset\\s[^;&|]*--hard|checkout\\s[^;&|]*--(?:\\s|$)|restore\\b|branch\\s[^;&|]*-[dD]\\b|tag\\s[^;&|]*-d\\b)", "i"),
  // GitHub CLI, except reads.
  new RegExp(boundary + "gh" + end + "(?!\\s+(?:pr|issue|run|repo|release|workflow)\\s+(?:view|list|status|diff|checks)\\b|\\s+auth\\s+status\\b)", "i"),
  // Package installs and publishing; npx only for the local tools named here.
  new RegExp(boundary + "(?:npm|pnpm|yarn|bun)" + end + "\\s+(?:i|install|add|ci|publish|unpublish|login|logout|adduser|update|upgrade|up|remove|uninstall|rm|dlx|create|init|link|exec|x|dedupe|audit\\s+fix)\\b", "i"),
  new RegExp(boundary + "(?:npx|bunx|pnpx)" + end + "(?!\\s+(?:--no-install\\s+)?(?:tsc|tsx|vitest|jest|eslint|prettier|playwright\\s+test|vite\\s+build|next\\s+(?:build|lint))(?=$|[\\s;&|]))", "i"),
  new RegExp(boundary + "(?:pip|pip3|pipx|uv|poetry|conda|gem|cargo|go)" + end + "\\s+(?:install|add|get|sync|publish|upload|update|upgrade|remove|uninstall|lock|login)\\b", "i"),
  command("brew|winget|choco|scoop|apt|apt-get|yum|dnf|pacman|snap|Install-Module|Install-Package"),
  // Deployment, cloud and database tools.
  command("railway|vercel|netlify|fly|flyctl|heroku|docker|podman|kubectl|helm|terraform|pulumi|aws|gcloud|az|firebase|wrangler|" +
    "psql|pg_dump|pg_restore|mysql|mongo|mongosh|redis-cli|sqlcmd|prisma|stripe"),
];

// Searches that take in hidden or ignored files, where .env and keys live; the host read answers the plain forms itself.
const broadSearch: readonly RegExp[] = [
  new RegExp(boundary + "rg" + end + "[^;&|]*?\\s(?:--hidden|--no-ignore\\S*|-u+|-\\.|-[a-zA-Z]*u[a-zA-Z]*|--unrestricted|-L|--follow)(?=$|[\\s;&|])", "i"),
  new RegExp(boundary + "(?:grep|egrep|fgrep)" + end + "[^;&|]*?\\s(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive|--dereference-recursive)(?=$|[\\s;&|])", "i"),
  command("findstr|ag|ack|Select-String|sls"),
  new RegExp(boundary + "git" + end + "[^;&|]*?\\sgrep\\b[^;&|]*?\\s--no-index\\b", "i"),
];

/** The words of a shell line with quotes removed; `quoted` marks a word that had any quoted part. */
function words(line: string) {
  const out: Array<{ text: string; quoted: boolean }> = [];
  let text = "", quoted = false, started = false;
  const flush = () => { if (started) out.push({ text, quoted }); text = ""; quoted = false; started = false; };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === "'" || c === '"') {
      const close = line.indexOf(c, i + 1);
      const stop = close < 0 ? line.length : close;
      text += line.slice(i + 1, stop); quoted = true; started = true; i = stop; continue;
    }
    if (/[\s;&|()<>]/.test(c)) { flush(); continue; }
    text += c; started = true;
  }
  flush();
  return out;
}

/** The line without the text inside quotes, so a search pattern such as "curl|rm" is not read as a command. */
const unquoted = (line: string) => line.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''");

export function allowAllShellRuns(approval: CliApproval, root: string, platform: NodeJS.Platform = process.platform): boolean {
  if (approval.tool !== "Bash" && approval.tool !== "PowerShell") return false;
  const parsed = input.safeParse(approval.input);
  if (!parsed.success) return false;
  const line = parsed.data.command;
  if (/[\0\r\u0001]/.test(line) || /`/.test(approval.tool === "Bash" ? line : "")) return false;
  const plain = unquoted(line);
  // Command substitution and process substitution can run anything inside a word.
  if (/\$\(|<\(|>\(/.test(plain)) return false;
  if (carded.some(pattern => pattern.test(plain)) || broadSearch.some(pattern => pattern.test(plain))) return false;
  const path = platform === "win32" ? win32 : { resolve, relative, isAbsolute: (value: string) => value.startsWith("/"), sep: "/" };
  const base = path.resolve(root);
  const inside = (value: string) => {
    const rel = path.relative(base, value);
    return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
  };
  for (const word of words(line)) {
    for (const part of word.text.split(/[=,]/)) {
      const value = part.trim();
      if (!value || /^(?:\/dev\/null|nul|\$null|&1|&2|-)$/i.test(value)) continue;
      // A credential file named anywhere in the line, quoted or not, keeps the card.
      if (acpSecretPath(value.replace(/^[-+]+/, ""))) return false;
      const drive = /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\");
      const unixRoot = value.startsWith("/");
      // A quoted word starting with / is usually a pattern; a drive path is a path wherever it appears.
      const absolute = drive || (unixRoot && !word.quoted) || value === "~" || value.startsWith("~/") || value.startsWith("~\\");
      const climbs = /(^|[\\/])\.\.([\\/]|$)/.test(value);
      if (!absolute && !climbs) continue;
      if (value.startsWith("~")) return false;
      const gitBash = platform === "win32" && unixRoot ? /^\/([a-zA-Z])(\/.*)?$/.exec(value) : null;
      const target = gitBash ? gitBash[1]!.toUpperCase() + ":" + (gitBash[2] ?? "/") : value;
      if (platform === "win32" && unixRoot && !gitBash) return false;
      const full = path.resolve(base, target);
      if (!inside(full)) return false;
      if (existsSync(full) && namesCredential(full, root)) return false;
    }
  }
  return true;
}
