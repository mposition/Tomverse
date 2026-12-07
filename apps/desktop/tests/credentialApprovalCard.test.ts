import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classifyAcpPermission } from "../src/host/provider-cli-acp";
import { approvalRequestFor } from "../src/host/provider-cli-transcript";
import { cliPermissionPlan } from "../src/provider-cli-exec-contract";
import { desktopCodeEngineCopy } from "../../../locales/desktopCodeEngine";

// Owner decision 2026-12-07: a request the credential name filter catches goes to the person's card with that reason, in every
// mode, instead of being refused unseen. These are the two searches Antigravity was refused on 2026-12-06, which ended its turns.
const refusedSearches = [
  'rg -n "env-grant|host-command|provider-cli-project|credentialStartCard|approvalRequestFor" apps/desktop/src/',
  'rg -n "status:\s*\\"starting\\"|status === \\"starting\\"" apps/desktop/src',
];
const options = [{ optionId: "allow", name: "Allow" }, { optionId: "deny", name: "Deny" }];
const clean = (text: string) => text;
const permission = (toolCall: Record<string, unknown>) => ({ sessionId: "s", options, toolCall: { toolCallId: "t1", ...toolCall } });

async function withProject(run: (cwd: string) => Promise<void>) {
  const cwd = await mkdtemp(join(tmpdir(), "tomverse-credential-card-"));
  try {
    await writeFile(join(cwd, ".env"), "TOKEN=1\n");
    await run(cwd);
  } finally { await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}

test("The two searches Antigravity was refused on are marked for the card, with the reason, in Ask, Auto review and Allow all (where the runner then approves them)", async () => {
  await withProject(async (cwd) => {
    for (const command of refusedSearches) {
      for (const mode of ["ask", "auto_review", "allow_all"] as const) {
        const decision = classifyAcpPermission(permission({ kind: "execute", title: "Search", rawInput: { CommandLine: command } }), { cwd, plan: cliPermissionPlan("google", mode) });
        assert.deepEqual([decision.verdict, decision.approval.refused, decision.approval.credentialNamed], ["ask", undefined, true], `${mode}: ${command}`);
        const card = approvalRequestFor(decision.approval, cwd, clean);
        assert.ok(card, command);
        assert.deepEqual([card.credentialNamed, card.atPcOnly, card.canRemember, card.command?.display], [true, true, false, command], `${mode}: ${command}`);
      }
      // Read only never asks: the command is denied, as before.
      assert.equal(classifyAcpPermission(permission({ kind: "execute", title: "Search", rawInput: { CommandLine: command } }), { cwd, plan: cliPermissionPlan("google", "read_only") }).verdict, "deny");
    }
  });
});

test("A real read of a credential file is marked for the card too, Allow all included, and is never allowed by the classifier itself", async () => {
  await withProject(async (cwd) => {
    for (const mode of ["ask", "allow_all"] as const) {
      for (const toolCall of [{ kind: "read", title: "Read", locations: [{ path: join(cwd, ".env") }] }, { kind: "execute", title: "cat", rawInput: { command: "cat .env" } },
        { kind: "edit", title: "Write", content: [{ type: "diff", path: join(cwd, ".env"), oldText: "TOKEN=1\n", newText: "TOKEN=2\n" }] }]) {
        const decision = classifyAcpPermission(permission(toolCall), { cwd, plan: cliPermissionPlan("qwen", mode) });
        assert.deepEqual([decision.verdict, decision.approval.credentialNamed], ["ask", true], `${mode} ${JSON.stringify(toolCall)}`);
        assert.equal(approvalRequestFor(decision.approval, cwd, clean)?.credentialNamed, true);
      }
    }
    // Claude Code and Z.ai ask through the same card: a Read of the file is shown with the reason.
    assert.equal(approvalRequestFor({ id: "r", tool: "Read", input: { file_path: join(cwd, ".env") } }, cwd, clean)?.credentialNamed, true);
  });
});

test("Desktop answers a credential request before any host answer: on the card, or without it under Allow all", async () => {
  const source = await readFile(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "host", "runner-process.ts"), "latin1");
  // The live CLI run's answer to each request, from its start to the end of the run.
  const start = source.indexOf("approve: noteDeclined(async (approval, signal) => {");
  const runner = source.slice(start, source.indexOf("}).then(result => {", start));
  assert.ok(start > 0 && runner.length > 0);
  const at = (text: string) => { const index = runner.indexOf(text); assert.ok(index >= 0, text); assert.equal(runner.indexOf(text, index + 1), -1, text); return index; };
  const card = at("if (request.credentialNamed) {");
  // A request the card cannot show at all is still refused first, and a GitHub sign-in probe still gets its guidance.
  assert.ok(at("const request = holdsKey || approval.refused ? null : approvalRequestFor(") < card);
  for (const later of ["const github = command.project.remote ? null : githubReadForShell(approval);", "if (canInspect()) {",
    "const shellRead = claude && canInspect()", "if (canInspect(\"script\") && !hostReadFailed) return true;", "if (initial && rememberedReads.has(initial)) return true;"]) {
    assert.ok(card < at(later), later);
  }
  // Allow all approves it without the card (owner decision 2026-12-07); every other mode asks.
  assert.match(runner.slice(card, card + 400), /if \(request\.credentialNamed\) \{\s*if \(canInspect\("script"\)\) return true;\s*const decision = await askDecision\(\{ \.\.\.request, canRemember: false/);
});

test("The card says why it asks, in every language", () => {
  const languages = Object.keys(desktopCodeEngineCopy) as Array<keyof typeof desktopCodeEngineCopy>;
  assert.equal(languages.length, 8);
  for (const language of languages) {
    assert.ok(desktopCodeEngineCopy[language].approvalCredentialNamed.length > 40, language);
    if (language !== "en") assert.notEqual(desktopCodeEngineCopy[language].approvalCredentialNamed, desktopCodeEngineCopy.en.approvalCredentialNamed, language);
  }
});

test("An inline card that names a credential keeps its command details open, so the path it names is on screen", async () => {
  const renderer = await readFile(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "renderer", "main.tsx"), "utf8");
  assert.match(renderer, /<details open=\{request\.inlineCodeApproval && !request\.credentialNamed \? undefined : true\} className="approval-command-context">/);
  assert.match(renderer, /data-testid="approval-credential-named"/);
});
