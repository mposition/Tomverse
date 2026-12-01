import { CODE_GITHUB_PROMPT_CONTEXT } from "../../../../lib/codeTaskTitleContract";
import type { CliApproval } from "./provider-cli-exec";

export type DesktopGithubSignIn = "ready" | "unconfirmed";
export const mentionsGithub = (text: string) => /\b(?:github|gh|PRs?|pull[ -]requests?|git push)\b|깃허브|풀\s*리퀘스트|푸시/i.test(text.split("\n\n" + CODE_GITHUB_PROMPT_CONTEXT, 1)[0]!);

export function githubCliGuidance(state?: DesktopGithubSignIn) {
  const status = state === "ready" ? "Desktop verified an active github.com login on this computer."
    : state === "unconfirmed" ? "Desktop could not confirm its github.com login for this turn."
    : "The Desktop github.com login has not been checked for this turn.";
  return status + " Desktop's Git panel uses the host's own gh sign-in. The provider shell has a separate environment. Never infer the host's sign-in from the sandbox, inspect token variables or GitHub CLI settings, or ask the person to supply credentials. Continue local work with project tools. For a requested push or pull request, prepare the local changes and use the Desktop Git panel when the run is idle. Report publication only after a confirmed result.";
}

/** Recognize a redundant login probe only to skip it. Other shell commands keep their normal approval flow. */
export function isGithubSignInProbe({ tool, input }: CliApproval) {
  if ((tool !== "Bash" && tool !== "PowerShell") || typeof input.command !== "string") return false;
  const command = input.command.trim();
  if (/^gh(?:\.exe)?\s+auth\s+status(?:\s+(?:--active|-a|--hostname github\.com|-h github\.com))*$/i.test(command)) return true;
  const githubSetting = /(?:\$(?:\{|env:)?|env:)(?:GH_TOKEN|GITHUB_TOKEN|GH_CONFIG_DIR)\b|(?:~|\$HOME)[\\/]\.config[\\/]gh\b|\$(?:env:)?APPDATA[\\/]GitHub CLI\b/i;
  // Several shells print installation, environment and config checks together. Never discard an unrelated work step.
  const diagnostic = command.replaceAll("2>&1", "");
  if (/[&\x60]|\$\(|[<>]/.test(diagnostic)) return false;
  const steps = diagnostic.split(/[;|\n]/).map(step => step.trim()).filter(Boolean);
  return steps.length > 0 && steps.every(step => /^(?:which|where(?:\.exe)?|Get-Command)\s+(?:-a\s+)?gh$/i.test(step) ||
    /^head(?:\s+-\d+)?$/.test(step) ||
    (/^(?:echo|printf|printenv|Write-Output|Get-Item|Test-Path|ls|dir|Get-ChildItem)\s/i.test(step) &&
      (githubSetting.test(step) || /^echo\s+["']?\$(?:env:)?(?:HOME|USERPROFILE)["']?$/i.test(step)))) &&
    steps.some(step => githubSetting.test(step));
}
