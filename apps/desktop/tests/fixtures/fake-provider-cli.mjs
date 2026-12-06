// A stand-in for Codex `exec` and Claude Code's stream protocol, run through the Node binary by the provider CLI tests.
// argv[2] is a JSON object { scenario, record?, pidFile? }; the rest of argv is what the adapter would pass the real CLI.
// The scenario "auto" picks one from the prompt: "[hang]" waits (and starts a child), "[fail]" ends the turn badly, anything else succeeds.
// A Codex request whose current message holds "[hold]" waits until the test writes "<record>.release", then succeeds.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { browserPanel, computerPanel } from "./fake-browser-panel.mjs";

const options = JSON.parse(process.argv[2] ?? "{}");
const args = process.argv.slice(3);
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const record = (extra = {}) => {
  if (options.record) fs.writeFileSync(options.record, JSON.stringify({ args, env: Object.keys(process.env).sort(), noProxy: process.env.NO_PROXY, cwd: process.cwd(), ...extra }));
};
const readAll = () => new Promise((resolve) => {
  let text = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => { text += chunk; });
  process.stdin.on("end", () => resolve(text));
});
const hold = () => setInterval(() => undefined, 1000);
const taskPrompt = (prompt) => prompt.split("\n\n--- Tomverse Code external access guidance ---", 1)[0];

function verificationReply(prompt) {
  const marker = "Desktop project result (data):";
  const start = prompt.lastIndexOf(marker);
  return start >= 0 ? "Host verification received: " + prompt.slice(start, prompt.indexOf("\n", start))
    // Models often explain the step before the closing block; the block must still reach Desktop.
    : ["Running the trusted verification script.", "", "```tomverse-project", JSON.stringify({ kind: "script", name: "test" }), "```"].join("\n");
}

// A command that needs a variable the command environment withholds: the CLI asks Desktop for it with an env block. Once granted,
// it asks Desktop to run the command (only Desktop's commands get the value; the CLI's own shell never does), and the command prints
// the value, which Desktop must not show. The last pass reports the result and whether the CLI process itself had the variable.
function envReply(prompt) {
  const marker = "Desktop project result (data):";
  const start = prompt.lastIndexOf(marker);
  const passes = prompt.split(marker).length - 1;
  const last = start < 0 ? "" : prompt.slice(start, prompt.indexOf("\n", start));
  if (passes === 0) {
    return ["The submit command needs a withheld variable.", "", "```tomverse-project",
      JSON.stringify({ kind: "env", names: ["TOMVERSE_FIXTURE_GRANTED"], reason: "npm run amux:idea needs the intake secret" }), "```"].join("\n");
  }
  if (passes === 1 && last.includes('\\"status\\":\\"granted\\"')) {
    // process.env[...] rather than process.env.NAME: the latter names ".tomverse" (the app's data folder) and is refused before any card.
    const probe = "const v = process.env['TOMVERSE_FIXTURE_GRANTED']; console.log((v ? 'variable present ' : 'variable absent ') + (v ?? ''))";
    return ["Running the submit command through Desktop.", "", "```tomverse-project",
      JSON.stringify({ kind: "command", argv: [process.execPath, "-e", probe], reason: "the command needs the granted variable" }), "```"].join("\n");
  }
  return "Env result: " + last + " | cli shell " + (process.env.TOMVERSE_FIXTURE_GRANTED ? "has it" : "lacks it");
}

// A verification command the CLI's own sandbox stopped (spawn EPERM): the CLI asks Desktop to run it outside the sandbox with a
// command block, and the next pass reports what came back.
function sandboxCommandReply(prompt) {
  const marker = "Desktop project result (data):";
  const start = prompt.lastIndexOf(marker);
  if (start < 0) {
    return ["The test runner failed with spawn EPERM inside the sandbox.", "", "```tomverse-project",
      JSON.stringify({ kind: "command", argv: [process.execPath, "-e", "console.log('ran outside the sandbox')"], reason: "the e2e runner cannot start a process in the sandbox (spawn EPERM)" }), "```"].join("\n");
  }
  return "Command result: " + prompt.slice(start, prompt.indexOf("\n", start));
}

async function codex() {
  const wirePrompt = await readAll();
  const prompt = taskPrompt(wirePrompt);
  const scenario = options.scenario !== "auto" ? options.scenario : prompt.includes("[hang]") ? "codex-hang" : prompt.includes("[fail]") ? "codex-fail" : "codex-ok";
  record({ prompt, wirePrompt });
  if (prompt.includes("[computer-panel]")) {
    // The same server as the browser tools, handed over the same way.
    const setting = (key) => { const arg = args.find((value) => value.startsWith(`mcp_servers.tomverse_browser.${key}=`)); return arg?.slice(arg.indexOf("=") + 1); };
    const url = setting("url");
    const named = setting("bearer_token_env_var");
    const headers = named ? { Authorization: `Bearer ${process.env[JSON.parse(named)] ?? ""}` } : {};
    let text = "No screen server.";
    if (url) {
      const panel = await computerPanel({ url: JSON.parse(url), headers }, "fake-codex");
      text = panel.text;
      record({ prompt, wirePrompt, ...panel });
    }
    out({ type: "thread.started", thread_id: "thread-computer" });
    out({ type: "item.completed", item: { id: "final", type: "agent_message", text } });
    out({ type: "turn.completed" });
    return;
  }
  if (prompt.includes("[browser-panel]")) {
    // As Codex does with `-c mcp_servers.<name>.*`: the URL on the command line, the bearer read from the variable it names.
    const setting = (key) => { const arg = args.find((value) => value.startsWith(`mcp_servers.tomverse_browser.${key}=`)); return arg?.slice(arg.indexOf("=") + 1); };
    const url = setting("url");
    const named = setting("bearer_token_env_var");
    const headers = named ? { Authorization: `Bearer ${process.env[JSON.parse(named)] ?? ""}` } : {};
    let text = "No browser server.";
    if (url) {
      const panel = await browserPanel({ url: JSON.parse(url), headers }, /\[browser-panel\] (\S+)/.exec(prompt)[1], "fake-codex");
      text = panel.text;
      record({ prompt, wirePrompt, tools: panel.tools, opened: panel.opened, clicked: panel.clicked });
    }
    out({ type: "thread.started", thread_id: "thread-browser" });
    out({ type: "item.completed", item: { id: "final", type: "agent_message", text } });
    out({ type: "turn.completed" });
    return;
  }
  // Only the message of this turn counts: a continued task repeats the earlier ones as context.
  if (prompt.split("\n\nCurrent user request:\n").at(-1).includes("[hold]")) {
    const release = `${options.record}.release`;
    out({ type: "thread.started", thread_id: "thread-hold" });
    while (!fs.existsSync(release)) await new Promise((resolve) => setTimeout(resolve, 50));
    fs.rmSync(release, { force: true });
  }
  if (prompt.includes("[project-verification]")) {
    out({ type: "thread.started", thread_id: "thread-verification" });
    out({ type: "item.completed", item: { id: "final", type: "agent_message", text: verificationReply(prompt) } });
    out({ type: "turn.completed" });
    return;
  }
  if (prompt.includes("[write-approval]")) {
    const marker = "```";
    const writable = args.includes('default_permissions="tomverse"');
    if (writable) fs.writeFileSync(path.join(process.cwd(), "write-approved.txt"), "Approved write fixture\n");
    const text = writable ? "Wrote the file in this request."
      : `${marker}tomverse-write\n${JSON.stringify({ reason: "Write write-approved.txt for this request." })}\n${marker}`;
    out({ type: "thread.started", thread_id: "thread-project-write" });
    out({ type: "item.completed", item: { id: "final", type: "agent_message", text } });
    out({ type: "turn.completed" });
    return;
  }
  if (options.taskSshFolder && (prompt.includes("[ssh-task]") || prompt.includes("[ssh-manual]"))) {
    const marker = "```";
    const request = { destination: prompt.includes("[ssh-manual]") ? "badauth" : "builder@devbox",
      folder: options.taskSshFolder, argv: ["printf", "%s", "SSH fixture ready"],
      reason: "Check the server for this task.", expectedOutput: "Send only the printed readiness line." };
    const text = prompt.includes("user-approved SSH result") && prompt.includes('"stdout":"SSH fixture ready"')
      ? "Verified over SSH in the same Code task."
      : `${marker}tomverse-ssh\n${JSON.stringify(request)}\n${marker}`;
    out({ type: "thread.started", thread_id: "thread-ssh" });
    out({ type: "turn.started" });
    out({ type: "item.completed", item: { id: "final", type: "agent_message", text } });
    out({ type: "turn.completed", usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } });
    return;
  }
  if (scenario === "codex-hang") {
    out({ type: "thread.started", thread_id: "thread-hang" });
    const child = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore" });
    fs.writeFileSync(options.pidFile, JSON.stringify({ parent: process.pid, child: child.pid }));
    hold();
    return;
  }
  if (scenario === "codex-middle") {
    // The CLI starts a middle process that starts a background command and exits at once, so the command's parent is gone.
    const grandchildFile = options.pidFile + ".grandchild";
    const script = `const { spawn } = require("node:child_process"); const fs = require("node:fs");
      const g = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore" }); g.unref();
      fs.writeFileSync(${JSON.stringify(grandchildFile)}, String(g.pid)); setTimeout(() => process.exit(0), 100);`;
    const middle = spawn(process.execPath, ["-e", script], { stdio: "ignore" });
    fs.writeFileSync(options.pidFile, JSON.stringify({ cli: process.pid, middle: middle.pid }));
    out({ type: "thread.started", thread_id: "thread-middle" });
    hold();
    return;
  }
  if (scenario === "codex-orphan") {
    // The CLI finishes and exits, and leaves a background command running.
    const child = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore" });
    child.unref();
    fs.writeFileSync(options.pidFile, JSON.stringify({ parent: process.pid, child: child.pid }));
    out({ type: "thread.started", thread_id: "thread-orphan" });
    out({ type: "turn.completed", usage: {} });
    return;
  }
  if (scenario === "codex-flood") {
    out({ type: "thread.started", thread_id: "thread-flood" });
    process.stdout.write(`${"x".repeat(3 * 1024 * 1024)}\n`);
    process.stdout.write("not json\n");
    for (let index = 0; index < 5000; index += 1) {
      out({ type: "item.completed", item: { id: `item_${index}`, type: "command_execution", command: `echo ${index}`, aggregated_output: "y".repeat(2000), exit_code: 0, status: "completed" } });
    }
    out({ type: "item.completed", item: { id: "final", type: "agent_message", text: "flooded" } });
    out({ type: "turn.completed", usage: {} });
    return;
  }
  if (scenario === "codex-silent") return;
  if (scenario === "codex-fail") {
    out({ type: "thread.started", thread_id: "thread-fail" });
    out({ type: "turn.failed", error: { message: "The model is unavailable." } });
    process.exitCode = 1;
    return;
  }
  out({ type: "thread.started", thread_id: "thread-ok" });
  out({ type: "turn.started" });
  out({ type: "item.started", item: { id: "item_1", type: "command_execution", command: "git status", aggregated_output: "", exit_code: null, status: "in_progress" } });
  out({ type: "item.completed", item: { id: "item_1", type: "command_execution", command: "git status", aggregated_output: "clean\n", exit_code: 0, status: "completed" } });
  out({ type: "item.completed", item: { id: "item_2", type: "file_change", changes: [{ path: "src/a.ts", kind: "update" }, { path: "src/new.ts", kind: "add" }], status: "completed" } });
  if (prompt.endsWith("[test-handoff]")) out({ type: "item.completed", item: { id: "tests", type: "command_execution",
    command: "npm test", aggregated_output: "private tool output", exit_code: 1, status: "failed" } });
  if (prompt.endsWith("[markdown-reply]")) {
    const todo = (completed) => ({ id: "list", type: "todo_list", items: [{ text: "Inspect the permit", completed }, { text: "Publish the change", completed: false }] });
    out({ type: "item.started", item: todo(false) });
    out({ type: "item.updated", item: todo(true) });
  }
  const answer = prompt.endsWith("[markdown-reply]") ? [
    "## Permit summary", "", "**Ready** with `context_paths`.", "", "| Field | Value |", "| --- | --- |", "| Permit | Approved |",
    "", "```ts", "const permit = true;", "```", "", "[Documentation](https://example.com/docs) · [Local path](file:///C:/example)",
    "", "https://example.org/permit을 참고",
  ].join("\n") : `done: ${prompt}`;
  out({ type: "item.completed", item: { id: "item_3", type: "agent_message", text: answer } });
  out({ type: "turn.completed", usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } });
}

function claude() {
  const lines = readline.createInterface({ input: process.stdin });
  const queue = [];
  let waiting;
  lines.on("line", (line) => {
    if (waiting) { const resolve = waiting; waiting = undefined; resolve(line); } else queue.push(line);
  });
  const next = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve) => { waiting = resolve; }));
  lines.on("close", () => process.exit(0));
  (async () => {
    const first = JSON.parse(await next());
    if (first.request?.subtype === "initialize") {
      if (options.catalogue) out({ type: "control_response", response: { subtype: "success", request_id: first.request_id,
        response: { current_permission_mode: "plan", models: [
          { value: "claude-fixture-opus-upstream", displayName: "Claude Fixture Opus" },
          { value: "claude-fable-5-2[1m]", displayName: "Fable" },
        ] } } });
      else lines.close();
      return;
    }
    const prompt = taskPrompt(first.message.content[0].text);
    const scenario = options.scenario !== "auto" ? options.scenario : prompt.includes("[hang]") ? "claude-hang" : "claude-approve";
    const model = args.includes("--model") ? args[args.indexOf("--model") + 1] : "claude-test";
    out({ type: "system", subtype: "init", session_id: first.session_id, model, permissionMode: "default" });
    if (prompt.includes("[env-request]")) {
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "env-request", message: { model, content: [{ type: "text", text: envReply(prompt) }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[sandbox-command]")) {
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "sandbox-command", message: { model, content: [{ type: "text", text: sandboxCommandReply(prompt) }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[project-verification]")) {
      const text = verificationReply(prompt);
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "verification", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[commit-proposal]")) {
      const answered = /Desktop Git result \(data\): (\{"status":"\w+"[^\n]*)/.exec(prompt);
      // As real models do: a sentence asking for approval, then the closing block.
      const text = answered ? "Commit outcome: " + answered[1]
        : ["Verified. Please approve the commit below.", "", "```tomverse-git",
          JSON.stringify({ kind: "commit", message: "Add fixture note", paths: ["commit-note.txt"] }), "```"].join("\n");
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "commit-proposal", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[new-task]")) {
      const proposal = { title: "Fixture follow-up", prompt: "Fix the fixture sidebar width and add its test. [follow-up]" };
      const text = ["Done here. One follow-up can run on its own.", "", "```tomverse-task", JSON.stringify(proposal), "```"].join(String.fromCharCode(10));
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "new-task", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[memory-keep]")) {
      // As a model told about project memory does: the answer, then the fact it learned in a closing block.
      const text = ["Chat models live in the Admin Console registry.", "", "```tomverse-memory",
        "- Chat models are added in Admin Console (model registry), not in lib/models.ts.", "```"].join(String.fromCharCode(10));
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "memory-keep", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[memory-search]")) {
      const marker = "Desktop project memory result (data): ";
      const at = prompt.lastIndexOf(marker);
      const text = at >= 0 ? "From memory: " + JSON.parse(prompt.slice(at + marker.length).split(String.fromCharCode(10), 1)[0]).notes.map((note) => note.text).join(" | ")
        : ["Checking the notes first.", "", "```tomverse-memory-search", JSON.stringify({ query: "chat models registry" }), "```"].join(String.fromCharCode(10));
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "memory-search", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[follow-up]")) {
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "follow-up", message: { model, content: [{ type: "text", text: "Follow-up started from the suggestion." }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[push-only]")) {
      const text = prompt.includes('Desktop Git result (data): {"status":"invalid"') ? "Desktop needs a draft PR, so nothing was pushed."
        : ["Pushing the base branch first.", "", "```tomverse-git", JSON.stringify({ kind: "publish", remote: "origin", remoteBranch: "base" }), "```"].join(String.fromCharCode(10));
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "push-only", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[pr-proposal]")) {
      const proposal = { kind: "publish", remote: "origin", remoteBranch: "feature", pullRequest: {
        title: "Fixture PR", body: "Fixture verification", base: "develop", draft: true, labels: ["ci:hold"] } };
      const text = prompt.includes('Desktop Git result (data): {"status":"denied"') ? "Desktop reported the PR was declined."
        : ["```tomverse-git", JSON.stringify(proposal), "```"].join("\n");
      record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "proposal", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("Recover this failed API request")) {
      out({ type: "assistant", uuid: "progress", message: { model, content: [{ type: "text",
        text: ["```tomverse-tasks", "[x] Review the request", "[~] Inspect the files", "```"].join("\n") }] } });
      for (const [id, file, failed] of [["file-1", "notes.txt", false], ["file-2", "unread.txt", true]]) {
        out({ type: "assistant", uuid: id, message: { model, content: [{ type: "tool_use", id, name: "Read", input: { file_path: file } }] } });
        out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: failed ? "failed" : "file text", is_error: failed }] } });
      }
    }
    if (prompt.includes("[repeat-read]")) {
      const reads = [];
      for (const [index, file_path] of ["notes.txt", "notes.txt", "other.txt"].entries()) {
        out({ type: "control_request", request_id: "read-" + index,
          request: { subtype: "can_use_tool", tool_name: "Read", input: { file_path } } });
        reads.push(JSON.parse(await next()).response.response.behavior);
      }
      record({ prompt, reads });
      out({ type: "assistant", uuid: "a-read", message: { model, content: [{ type: "text", text: "Read checks complete." }] } });
      out({ type: "result", subtype: "success", is_error: false, result: "finished" });
      return;
    }
    if (prompt.includes("[computer-panel]")) {
      const configArg = args[args.indexOf("--mcp-config") + 1];
      const configText = configArg.trimStart().startsWith("{") ? configArg : fs.readFileSync(configArg, "utf8");
      const server = JSON.parse(configText).mcpServers.tomverse_browser;
      let text = "No screen server.";
      if (server) {
        const panel = await computerPanel(server, "fake-claude");
        text = panel.text;
        record({ prompt, wirePrompt: first.message.content[0].text, args, ...panel });
      } else record({ prompt, wirePrompt: first.message.content[0].text, args });
      out({ type: "assistant", uuid: "computer-panel", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (prompt.includes("[browser-panel]")) {
      // As Claude Code does with --mcp-config: the Desktop's browser server of this run, called over MCP.
      const configArg = args[args.indexOf("--mcp-config") + 1];
      // As Claude Code does, --mcp-config is inline JSON or the path of a file holding it.
      const configText = configArg.trimStart().startsWith("{") ? configArg : fs.readFileSync(configArg, "utf8");
      const server = JSON.parse(configText).mcpServers.tomverse_browser;
      const url = /\[browser-panel\] (\S+)/.exec(prompt)[1];
      let text = "No browser server.";
      if (server) {
        const panel = await browserPanel(server, url, "fake-claude");
        text = panel.text;
        record({ prompt, wirePrompt: first.message.content[0].text, tools: panel.tools, opened: panel.opened, clicked: panel.clicked, configFile: configArg });
      } else record({ prompt, wirePrompt: first.message.content[0].text });
      out({ type: "assistant", uuid: "browser-panel", message: { model, content: [{ type: "text", text }] } });
      out({ type: "result", subtype: "success", is_error: false });
      return;
    }
    if (scenario === "claude-gone") {
      // The CLI asks, then ends without waiting for the answer.
      out({ type: "control_request", request_id: "r-gone", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "ls" }, tool_use_id: "t-gone" } });
      setTimeout(() => process.exit(3), 200);
      return;
    }
    if (scenario === "claude-hang") {
      record({ prompt });
      const child = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore" });
      fs.writeFileSync(options.pidFile, JSON.stringify({ parent: process.pid, child: child.pid }));
      out({ type: "control_request", request_id: "r-hang", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "sleep 100" }, tool_use_id: "t-hang" } });
      hold();
      return;
    }
    if (prompt.includes("[group-tools]")) {
      for (const [id, name, failed] of [["g", "Grep", true], ["r", "Read", false]]) {
        out({ type: "assistant", uuid: id, message: { model, content: [{ type: "tool_use", id, name, input: { file_path: "notes.txt" } }] } });
        out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: failed ? "failed" : "ok", is_error: failed }] } });
      }
    }
    const command = prompt.includes("[shell-read]") ? 'cd "' + process.cwd() + '" && ls notes.txt 2>/dev/null; git log --oneline -1 | head -1; git rev-list --count HEAD 2>/dev/null'
      : prompt.includes("[git-metadata]") ? 'git show --stat --format=%h HEAD | cat; for f in notes.txt missing.txt; do git cat-file -e origin/develop:$f 2>/dev/null && echo "develop has $f" || echo "develop lacks $f"; done'
      : prompt.includes("[github-read]") ? 'gh api repos/example/private-docs/contents/docs/AEO-03.md?ref=main -H "Accept: application/vnd.github.raw"'
      : prompt.includes("[github-status]") ? "which -a gh; echo \"GH_TOKEN set: ${GH_TOKEN:+yes}\"; echo \"GITHUB_TOKEN set: ${GITHUB_TOKEN:+yes}\"; ls \"$APPDATA/GitHub CLI\" 2>&1 | head; ls ~/.config/gh 2>&1 | head; echo $GH_CONFIG_DIR; echo $HOME" : "echo hi";
    out({ type: "assistant", uuid: "a1", message: { model, content: [{ type: "text", text: "I will run a command." },
      { type: "tool_use", id: "t1", name: "Bash", input: { command } }] } });
    out({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command }, tool_use_id: "t1" } });
    const response = JSON.parse(await next());
    const decision = response.response.response;
    record({ prompt, wirePrompt: first.message.content[0].text, response });
    if (decision.behavior === "allow") {
      out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "hi\n" }] } });
      out({ type: "assistant", uuid: "a2", message: { model, content: [{ type: "tool_use", id: "t2", name: "Write", input: { file_path: "docs/new.md", content: "x" } }] } });
      out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "ok" }] }, tool_use_result: { type: "create" } });
      out({ type: "assistant", uuid: "a3", message: { model, content: [{ type: "text", text: "ran it" }] } });
    } else {
      out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: decision.message, is_error: true }] } });
      out({ type: "assistant", uuid: "a4", message: { model, content: [{ type: "text", text: `denied: ${decision.message}` }] } });
    }
    out({ type: "result", subtype: "success", is_error: false, result: "finished" });
  })();
}

// The copy of the Node binary saved as an ACP CLI (Mistral Vibe's `vibe-acp`) is a stand-in ACP agent.
if (path.basename(process.execPath).toLowerCase().replace(/\.exe$/, "") === "vibe-acp") await import("./fake-acp-agent.mjs");
else if (args[0] === "app-server") {
  if (options.catalogue) {
    const lines = readline.createInterface({ input: process.stdin });
    lines.on("line", (line) => {
      const { id, method, params } = JSON.parse(line);
      if (method === "initialize") out({ id, result: { codexHome: process.cwd(),
        platformOs: process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : process.platform } });
      if (method === "model/list") out({ id, result: params.cursor
        ? { data: [{ id: "gpt-6.2-astra", displayName: "GPT-6.2-Astra" }], nextCursor: null }
        : { data: [{ id: "gpt-6-luna", displayName: "GPT 6 Luna", isDefault: true }], nextCursor: "second-page" } });
    });
  }
}
else if (options.scenario.startsWith("claude") || (options.scenario === "auto" && args.includes("--print"))) claude();
else void codex();
