import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { allowAllShellRuns } from "../src/host/provider-cli-allow-all-shell";

const shell = (command: string, tool = "Bash", extra: Record<string, unknown> = {}) => ({ id: "r1", tool, input: { command, ...extra } });

function project() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "tv-allow-all-")));
  mkdirSync(join(root, "apps", "desktop"), { recursive: true });
  writeFileSync(join(root, ".env"), "TOKEN=abc\n");
  return root;
}

test("the commands that showed a card under Allow all now run inside the project", () => {
  const root = project();
  for (const [command, tool] of [
    ['rg -n "selectTask|openTask|activeTask|switch|disabled|busy" apps/desktop/src/renderer', "Bash"],
    ['rg -n "Starting\\.\\.\\.|starting" desktop/ apps/ src/ 2>$null | head -n 50', "PowerShell"],
    ['rg -n "Code 작업 승인|승인 대기 중|Tomverse Code 승인" .; ls', "Bash"],
    ["Get-ChildItem -Name", "PowerShell"],
    ["awk 'NR>=5671 && NR<=5900 && /\\<connection\\>/ {print NR\": \"$0}' apps/desktop/src/host/main.ts | head", "Bash"],
    ["cd apps/desktop && npx tsc --noEmit 2>&1 | tail -15; node --import tsx --test tests/independentReview.test.ts 2>&1 | tail -12", "Bash"],
    ["sed -i -e '/^  consent: /d' -e '/^  enable: /d' locales/desktopIndependentReview.ts && git diff --stat && cat apps/desktop/package.json | grep -E '\"(typecheck|test|check)[^\"]*\"'", "Bash"],
    ['git grep -n -E "copy\\.(consent|enable)\\b" -- apps/desktop/src | grep -i review', "Bash"],
    ['rg -n "curl|rm -rf|git push" apps/', "Bash"],
    ["npm test && npm run lint", "Bash"],
    [`cd "${root}" && git status`, "Bash"],
  ] as const) assert.equal(allowAllShellRuns(shell(command, tool), root, process.platform), true, command);
});

test("network, deletion, history rewrites, secrets, hidden programs and paths outside the project keep the card", () => {
  const root = project();
  for (const command of [
    "curl https://example.com", "wget x", "git push origin main", "git fetch", "git pull", "git reset --hard HEAD~1", "git clean -fd",
    "git stash", "git checkout -- .", "git branch -D old", "gh pr create", "gh api repos/a/b", "rm -rf build", "rm notes.txt",
    "Remove-Item -Recurse x", "del x.txt", "npm install left-pad", "npm publish", "npx some-package", "pip install x", "go get x",
    "cat .env", "type .env", "Get-Content .env", "cat apps/../.env", "printenv", "env", "echo $GITHUB_TOKEN", "Get-ChildItem env:",
    "eval ls", "bash -c 'ls'", "powershell -Command ls", "pwsh -EncodedCommand abc", "echo $(whoami)", "ls `whoami`",
    "cd .. && ls", "ls ../other", "cat /etc/passwd", "cat ~/.ssh/id_rsa", "ls C:\\Windows", "sudo ls", "taskkill /f /im x.exe",
    "Stop-Process -Name x", "railway up", "docker push x", "psql -c 'drop table x'", "npx prisma migrate reset",
    "rg --hidden TOKEN", "rg -uu TOKEN", "grep -r TOKEN .", "grep -rn TOKEN src", "Select-String -Path * -Pattern x", "findstr /s x *",
    "git grep --no-index x", "Invoke-WebRequest https://x", "iwr x", "ssh host", "scp a b:c", "xargs rm < list",
  ]) assert.equal(allowAllShellRuns(shell(command), root, process.platform), false, command);
  // Only shell tools, with the known input fields.
  assert.equal(allowAllShellRuns({ id: "r", tool: "Write", input: { command: "ls" } }, root), false);
  assert.equal(allowAllShellRuns(shell("ls", "Bash", { unexpected: 1 }), root), false);
});

test("Git Bash and Windows spellings of the project folder stay inside it, others do not", () => {
  const root = "H:\\Project\\ai-chat-hub";
  assert.equal(allowAllShellRuns(shell('cd "H:/Project/ai-chat-hub" && rg -n x apps'), root, "win32"), true);
  assert.equal(allowAllShellRuns(shell("cd /h/Project/ai-chat-hub/apps && ls"), root, "win32"), true);
  assert.equal(allowAllShellRuns(shell("cd /h/Project/other && ls"), root, "win32"), false);
  assert.equal(allowAllShellRuns(shell("ls /tmp"), root, "win32"), false);
  assert.equal(allowAllShellRuns(shell("type C:\\Users\\me\\secrets.txt", "PowerShell"), root, "win32"), false);
});
