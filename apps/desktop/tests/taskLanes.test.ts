import assert from "node:assert/strict";
import test from "node:test";
import type { ApprovalRequest, Task } from "../src/contract";
import { permissionForLane, STOP_GRACE_MS, TaskLanes, type LaneDeps, type LaneProcess, type LaneResult, type LaneSpec } from "../src/host/task-lanes";
import type { WorkerCommand, WorkerEvent } from "../src/host/messages";

class FakeProcess implements LaneProcess {
  readonly sent: WorkerCommand[] = [];
  killed = false;
  private message: (event: WorkerEvent) => void = () => undefined;
  private exit: () => void = () => undefined;
  postMessage(message: WorkerCommand) { this.sent.push(message); }
  onMessage(listener: (event: WorkerEvent) => void) { this.message = listener; }
  onExit(listener: () => void) { this.exit = listener; }
  kill() { this.killed = true; }
  emit(event: WorkerEvent) { this.message(event); }
  crash() { this.exit(); }
  answers() { return this.sent.filter((message) => message.type === "answer"); }
  stops() { return this.sent.filter((message) => message.type === "stop"); }
}

const project = (path: string) => ({ path, identity: "1:" + path.length });
let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
const task = (status: Task["status"], root = "/work"): Task => ({
  id: null, root, title: "task", status, entries: [{ role: "user", text: "do it" }], changes: [], checks: [], transmission: [],
});
const approval = (id = uuid(), over: Partial<ApprovalRequest> = {}): ApprovalRequest => ({ id, root: "/work", tool: "run_command", canRemember: false, ...over });

test("an interactive parallel API worktree follows its selected project mode without inheriting account script trust", () => {
  const root = project("/project");
  const branch = project("/worktree");
  const base = { type: "permissions", mode: "allow_all", home: "/user" } as const;
  const grant = { ...base, projectTrustKey: "person-and-folder", trustedScripts: [] };
  const start = { type: "start", project: branch, sourceProject: root, scope: {} as never, projectTrustKey: grant.projectTrustKey } as const;
  assert.deepEqual(permissionForLane(start, base, root, true, () => grant), base);
  assert.equal(permissionForLane(start, base, root, false, () => grant).mode, "ask");
  assert.equal(permissionForLane(start, base, branch, true, () => grant).mode, "ask");
  const local = { ...start, project: root, sourceProject: undefined };
  assert.deepEqual(permissionForLane(local, base, root, true, () => grant), grant);
  assert.deepEqual(permissionForLane({ ...local, projectTrustKey: undefined }, base, root, true, () => grant), base);
});

function setup(options: { limit?: number; external?: Array<{ folder: string }>; permissionMessage?: LaneDeps["permissionMessage"] } = {}) {
  const processes: FakeProcess[] = [];
  const settled: LaneResult[] = [];
  let now = 1_000_000;
  let limit = options.limit ?? 3;
  let external = options.external ?? [];
  let changed = 0;
  const lanes = new TaskLanes({
    spawn: () => { const child = new FakeProcess(); processes.push(child); return child; },
    now: () => now, limit: () => limit, external: () => external,
    permissionMessage: options.permissionMessage ?? (() => ({ type: "permissions", mode: "ask", home: "/home" })),
    changed: () => { changed++; },
    settled: (result) => { settled.push(result); },
  });
  const spec = (folder: string, extra: Partial<LaneSpec> = {}): LaneSpec => {
    const runId = uuid();
    return { kind: "parallel", title: `task in ${folder}`, folder, isolated: false, ...extra,
      start: { type: "start", runId, project: project(folder), scope: {} as never, protectedRoot: "/data", connection: { endpoint: "http://x", key: "k" },
        input: { prompt: "p", mode: "agent", model: "m", effort: "default" } as never, references: [], preference: "tomverse_api" } };
  };
  return {
    lanes, processes, settled, spec,
    advance: (ms: number) => { now += ms; },
    setLimit: (value: number) => { limit = value; },
    setExternal: (value: Array<{ folder: string }>) => { external = value; },
    changes: () => changed,
    submit(folder: string, extra: Partial<LaneSpec> = {}) {
      const value = spec(folder, extra);
      return { key: lanes.submit(value), value };
    },
    processOf: (key: string) => processes.find((child) => child.sent.some((message) => message.type === "start" && message.runId === key))!,
  };
}

function cliSpec(folder: string, owner = new AbortController()) {
  return { kind: "parallel", title: "CLI task", folder, isolated: false, owner: owner.signal,
    initialTask: task("starting", folder), start: { type: "start-provider-cli", runId: uuid(), project: project(folder),
      provider: "openai", file: "/bin/codex", prompt: "Read the project", permission: "ask", protectedRoot: "/data",
      selection: "provider-cli:openai" } } satisfies LaneSpec;
}

test("an interactive CLI task is admitted immediately or refused before saving a starting record", () => {
  const { lanes, processes } = setup({ limit: 2, external: [{ folder: "/existing" }] });
  const cli = cliSpec("/next");
  const prepared: string[] = [];
  assert.throws(() => lanes.submit(cliSpec("/existing"), () => prepared.push("busy")), /workspace is busy/);
  assert.equal(lanes.submit(cli, () => prepared.push("saved")), cli.start.runId);
  assert.throws(() => lanes.submit(cliSpec("/full"), () => prepared.push("full")), /workspace is busy/);
  assert.deepEqual(prepared, ["saved"]);
  assert.deepEqual(lanes.rows().map((row) => [row.folder, row.state]), [["/next", "running"]]);
  assert.deepEqual(processes[0]!.sent.at(-1), cli.start);
});

test("parallel review results keep their account binding without retaining the launch command", () => {
  const world = setup();
  const api = world.spec("/api");
  assert.equal(api.start.type, "start");
  if (api.start.type !== "start") return;
  api.start.scope.keyIdentity = "api-key-digest";
  const apiKey = world.lanes.submit(api);
  const cliKey = world.lanes.submit(cliSpec("/cli"));
  const endedOwner = new AbortController();
  const endedKey = world.lanes.submit(cliSpec("/ended", endedOwner));
  const independentReview = { route: "api" as const, diff: "+change", providers: ["openai"] };
  world.processes[0]!.emit({ type: "finished", runId: apiKey, task: task("completed", "/api"), independentReview });
  world.processes[1]!.emit({ type: "finished", runId: cliKey, task: task("completed", "/cli"), independentReview });
  endedOwner.abort();
  world.processes[2]!.emit({ type: "finished", runId: endedKey, task: task("completed", "/ended"), independentReview });
  assert.deepEqual(world.settled.map((result) => result.independentReview), [
    { candidate: independentReview, keyIdentity: "api-key-digest" },
    { candidate: independentReview },
    undefined,
  ]);
  assert.ok(world.settled.every((result) => !("spec" in result)));
});

test("only eligible CLI approvals accept a note and an ended account cannot see or answer its card", () => {
  const { lanes, processes } = setup();
  const owner = new AbortController();
  const key = lanes.submit(cliSpec("/work", owner));
  const child = processes[0]!;
  const shell = approval(uuid(), { inlineCodeApproval: true });
  child.emit({ type: "approval", runId: key, request: shell });
  assert.equal(lanes.inlineApproval(key)?.id, shell.id);
  assert.equal(lanes.nextApproval(), null);
  assert.equal(lanes.decide({ id: shell.id, action: "deny", note: "Do something else" }), false);
  assert.deepEqual(child.answers(), []);
  assert.equal(lanes.decide({ id: shell.id, action: "deny" }), true);

  const eligible = approval(uuid(), { inlineCodeApproval: true, codeReply: true });
  child.emit({ type: "approval", runId: key, request: eligible });
  owner.abort();
  assert.deepEqual(lanes.rows(), []);
  assert.equal(lanes.task(key), null);
  assert.equal(lanes.inlineApproval(key), undefined);
  assert.equal(lanes.decide({ id: eligible.id, action: "deny", note: "Do something else" }), false);
  assert.equal(child.answers().length, 1);
});

test("parallel tasks report their own project when resolving permissions at launch and after a change", () => {
  let allowedFolder = "/a";
  const world = setup({ permissionMessage: ({ project }) => ({
    type: "permissions", mode: project.path === allowedFolder ? "allow_all" : "ask", home: "/home",
  }) });
  const a = world.submit("/a");
  const b = world.submit("/b");
  const mode = (key: string) => world.processOf(key).sent.findLast((message) => message.type === "permissions")?.mode;
  assert.equal(mode(a.key), "allow_all");
  assert.equal(mode(b.key), "ask");
  allowedFolder = "/b";
  world.lanes.permissionChanged();
  assert.equal(mode(a.key), "ask");
  assert.equal(mode(b.key), "allow_all");
});

test("a running CLI task keeps its own project grant while another project is open", () => {
  const root = project("/project");
  const other = project("/other");
  const base = { type: "permissions", mode: "allow_all", home: "/user" } as const;
  const grant = { ...base, projectTrustKey: "person-and-folder", trustedScripts: [] };
  const cli = { type: "start-provider-cli", project: root, projectTrustKey: grant.projectTrustKey } as const;
  const started = permissionForLane(cli, base, root, true, () => grant);
  assert.deepEqual(started, grant);
  // Opening another project used to drop the running task to read only, and its commit was refused without a card.
  assert.deepEqual(permissionForLane(cli, { ...base, mode: "ask" }, other, true, () => grant, started), grant);
  // It never gains more than it had: a task started away from its project, or a read-only one, stays read only.
  assert.equal(permissionForLane(cli, base, other, true, () => grant).mode, "read_only");
  const readOnly = { ...base, mode: "read_only" } as const;
  assert.deepEqual(permissionForLane(cli, base, other, true, () => grant, readOnly), readOnly);
  assert.equal(permissionForLane(cli, base, other, false, () => grant, started).mode, "read_only");
  // Back in its own project, the project's current mode applies again (the person may have lowered it).
  assert.equal(permissionForLane(cli, readOnly, root, true, () => grant, started).mode, "read_only");
});

test("a CLI lane follows its project's mode only while that project is open, and otherwise keeps what it had", () => {
  let selected = "/a";
  let mode: "allow_all" | "ask" = "allow_all";
  const world = setup({ permissionMessage: (workspace, kept) => permissionForLane({ ...workspace, type: "start-provider-cli" },
    { type: "permissions", mode, home: "/home" }, project(selected), true, () => ({ type: "permissions", mode, home: "/home" }), kept) });
  const a = world.submit("/a");
  const last = () => world.processOf(a.key).sent.findLast((message) => message.type === "permissions")?.mode;
  assert.equal(last(), "allow_all");
  selected = "/b";
  mode = "ask";
  world.lanes.permissionChanged();
  assert.equal(last(), "allow_all");
  selected = "/a";
  world.lanes.permissionChanged();
  assert.equal(last(), "ask");
});

test("tasks above the limit wait in a queue and start as slots free up", () => {
  const world = setup({ limit: 2 });
  const a = world.submit("/a");
  const b = world.submit("/b");
  const c = world.submit("/c");
  assert.deepEqual(world.lanes.rows().map((row) => row.state), ["running", "running", "queued"]);
  assert.equal(world.lanes.rows()[2]!.waiting, "limit");
  assert.equal(world.processes.length, 2);
  world.processOf(a.key).emit({ type: "finished", runId: a.key, task: task("completed", "/a") });
  assert.deepEqual(world.lanes.rows().map((row) => row.state), ["done", "running", "running"]);
  assert.equal(world.processes.length, 3);
  assert.equal(world.processOf(c.key) !== undefined, true);
  assert.equal(world.processOf(a.key).killed, true, "a finished task's process ends");
  assert.equal(world.settled[0]!.outcome, "completed");
  world.processOf(b.key).emit({ type: "finished", runId: b.key, task: task("failed", "/b") });
  assert.equal(world.settled[1]!.outcome, "failed");
});

test("the task the person has open counts toward the limit and holds its folder", () => {
  const world = setup({ limit: 2, external: [{ folder: "/open" }] });
  world.submit("/a");
  const queued = world.submit("/b");
  assert.deepEqual(world.lanes.rows().map((row) => row.state), ["running", "queued"]);
  world.setExternal([]);
  world.lanes.tick();
  assert.equal(world.lanes.rows()[1]!.state, "running", "the queue moves when the open task ends");
  world.setExternal([{ folder: "/b" }]);
  assert.equal(world.lanes.folderBusy("/b"), true);
  assert.equal(world.lanes.hasRoomForOpenTask(), false, "two lanes already fill a limit of two");
  world.setLimit(3);
  assert.equal(world.lanes.hasRoomForOpenTask(), true);
  assert.equal(queued.key.length > 0, true);
});

test("two tasks never write the same folder; an isolated worktree is another folder", () => {
  const world = setup({ limit: 3 });
  world.submit("/repo");
  const second = world.submit("/repo");
  const other = world.submit("/repo-worktree", { isolated: true });
  const rows = world.lanes.rows();
  assert.deepEqual(rows.map((row) => row.state), ["running", "queued", "running"]);
  assert.equal(rows[1]!.waiting, "folder");
  assert.equal(world.lanes.folderBusy("/repo"), true);
  // A queued task that waits for its folder does not hold up the one behind it.
  assert.equal(world.processOf(other.key) !== undefined, true);
  const first = rows[0]!.key;
  world.processOf(first).emit({ type: "finished", runId: first, task: task("completed", "/repo") });
  assert.equal(world.lanes.rows().find((row) => row.key === second.key)!.state, "running");
});

test("the open task's folder keeps a lane out", () => {
  const world = setup({ external: [{ folder: "/repo" }] });
  world.submit("/repo");
  assert.equal(world.lanes.rows()[0]!.state, "queued");
  assert.equal(world.lanes.rows()[0]!.waiting, "folder");
});

test("an approval reaches only the task that asked for it", () => {
  const world = setup();
  const a = world.submit("/a");
  const b = world.submit("/b");
  const requestA = approval(uuid(), { canRemember: true });
  const requestB = approval(uuid());
  world.processOf(a.key).emit({ type: "approval", runId: a.key, request: requestA });
  world.processOf(b.key).emit({ type: "approval", runId: b.key, request: requestB });
  assert.deepEqual(world.lanes.rows().map((row) => [row.state, row.approvals]), [["approval", 1], ["approval", 1]]);
  assert.equal(world.lanes.nextApproval()!.id, requestA.id, "requests come one at a time, oldest first");
  assert.deepEqual(world.lanes.nextApproval()!.task, { title: a.value.title, folder: "/a", kind: "parallel" });

  assert.equal(world.lanes.decide({ id: requestA.id, action: "once" }), true);
  assert.deepEqual(world.processOf(a.key).answers(), [{ type: "answer", runId: a.key, decision: { id: requestA.id, action: "once" } }]);
  assert.deepEqual(world.processOf(b.key).answers(), []);
  assert.equal(world.lanes.nextApproval()!.id, requestB.id);

  assert.equal(world.lanes.decide({ id: requestA.id, action: "once" }), false, "a request is answered once");
  assert.equal(world.lanes.decide({ id: uuid(), action: "once" }), false, "an unknown request cannot be answered");
  assert.equal(world.lanes.decide({ id: requestB.id, action: "run" }), false, "a request that cannot be remembered refuses allow-for-run");
  assert.deepEqual(world.processOf(b.key).answers(), []);
  assert.equal(world.lanes.decide({ id: requestB.id, action: "deny" }), true);
  assert.deepEqual(world.processOf(b.key).answers(), [{ type: "answer", runId: b.key, decision: { id: requestB.id, action: "deny" } }]);
});

test("a task cannot raise an event for another run", () => {
  const world = setup();
  const a = world.submit("/a");
  const b = world.submit("/b");
  const forged = approval(uuid());
  world.processOf(b.key).emit({ type: "approval", runId: a.key, request: forged });
  world.processOf(b.key).emit({ type: "finished", runId: a.key, task: task("completed", "/a") });
  world.processOf(b.key).emit({ type: "task", runId: a.key, task: task("running", "/a") });
  assert.equal(world.lanes.hasApproval(forged.id), false);
  assert.deepEqual(world.lanes.rows().map((row) => row.state), ["running", "running"]);
  assert.equal(world.lanes.task(a.key), null);
});

test("the label on an approval comes from the lane, not from the task", () => {
  const world = setup();
  const a = world.submit("/a");
  world.processOf(a.key).emit({ type: "approval", runId: a.key,
    request: approval(uuid(), { task: { title: "Looks like another task", folder: "/elsewhere", kind: "scheduled" } }) });
  assert.deepEqual(world.lanes.nextApproval()!.task, { title: a.value.title, folder: "/a", kind: "parallel" });
});

test("an agent's commit or push is approved on a card of its own task and nobody else's", async () => {
  const world = setup();
  const asked: Array<{ folder: string; id: string }> = [];
  const lanes = new TaskLanes({
    spawn: () => { const child = new FakeProcess(); world.processes.push(child); return child; },
    now: () => 0, limit: () => 3, external: () => [], permissionMessage: () => undefined, changed: () => undefined,
    async gitAction(lane, _action, ask) {
      const id = uuid();
      asked.push({ folder: lane.folder, id });
      const answer = await ask({ id, root: lane.folder, tool: "git push", canRemember: false });
      return answer === "once" ? { status: "ok" } as never : { status: "denied" } as never;
    },
  });
  const a = world.spec("/a");
  const b = world.spec("/b");
  lanes.submit(a);
  lanes.submit(b);
  const [pa, pb] = world.processes as [FakeProcess, FakeProcess];
  const action = { kind: "publish" as const };
  pa.emit({ type: "git-action", runId: a.start.runId, requestId: "ra", action });
  pb.emit({ type: "git-action", runId: b.start.runId, requestId: "rb", action });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked.length, 2);
  assert.equal(lanes.nextApproval()!.id, asked[0]!.id);
  assert.equal(lanes.nextApproval()!.task!.folder, "/a");
  assert.equal(lanes.decide({ id: asked[1]!.id, action: "once" }), true);
  await new Promise((resolve) => setImmediate(resolve));
  const results = (child: FakeProcess) => child.sent.filter((message) => message.type === "git-action-result");
  assert.equal(results(pa).length, 0, "answering B's card does not release A's push");
  assert.deepEqual(results(pb), [{ type: "git-action-result", runId: b.start.runId, requestId: "rb", result: { status: "ok" } }]);
  assert.equal(lanes.decide({ id: asked[0]!.id, action: "deny" }), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(results(pa), [{ type: "git-action-result", runId: a.start.runId, requestId: "ra", result: { status: "denied" } }]);
});

test("a crashing task ends alone and frees its slot", () => {
  const world = setup({ limit: 2 });
  const a = world.submit("/a");
  const b = world.submit("/b");
  const c = world.submit("/c");
  world.processOf(a.key).emit({ type: "task", runId: a.key, task: task("running", "/a") });
  world.processOf(a.key).crash();
  const rows = world.lanes.rows();
  assert.deepEqual(rows.map((row) => row.state), ["done", "running", "running"]);
  assert.equal(rows[0]!.outcome, "crashed");
  assert.equal(rows[0]!.status, "unknown");
  assert.equal(world.processOf(b.key).killed, false);
  assert.equal(world.processOf(b.key).stops().length, 0);
  assert.equal(world.processOf(c.key) !== undefined, true);
  assert.equal(world.settled[0]!.outcome, "crashed");
  // The crash of a process that already finished is not a second result.
  world.processOf(b.key).emit({ type: "finished", runId: b.key, task: task("completed", "/b") });
  world.processOf(b.key).crash();
  assert.equal(world.settled.length, 2);
});

test("a process that cannot start fails its lane and nothing else", () => {
  const settled: LaneResult[] = [];
  let attempt = 0;
  const lanes = new TaskLanes({
    spawn: () => { if (attempt++ === 0) throw new Error("no process"); return new FakeProcess(); },
    now: () => 0, limit: () => 2, external: () => [], permissionMessage: () => undefined, changed: () => undefined, settled: (result) => settled.push(result),
  });
  const base = setup();
  lanes.submit(base.spec("/a"));
  lanes.submit(base.spec("/b"));
  assert.deepEqual(lanes.rows().map((row) => row.state), ["done", "running"]);
  assert.equal(settled[0]!.outcome, "launch-failed");
});

test("stop asks the runtime to stop, denies what waits and kills a task that does not end", () => {
  const world = setup();
  const a = world.submit("/a");
  world.submit("/a");
  world.processOf(a.key).emit({ type: "task", runId: a.key, task: task("running", "/a") });
  const request = approval(uuid());
  world.processOf(a.key).emit({ type: "approval", runId: a.key, request });
  assert.equal(world.lanes.stop(a.key), true);
  assert.deepEqual(world.processOf(a.key).stops(), [{ type: "stop", runId: a.key }]);
  assert.equal(world.lanes.hasApproval(request.id), false);
  assert.equal(world.lanes.rows()[0]!.status, "stopping");
  assert.equal(world.lanes.rows()[0]!.canStop, false);
  world.advance(STOP_GRACE_MS + 1);
  world.lanes.tick();
  assert.equal(world.lanes.rows()[0]!.outcome, "stopped");
  assert.equal(world.processOf(a.key).killed, true);
  assert.equal(world.lanes.rows()[1]!.state, "running", "the task waiting for the folder takes it");
});

test("a queued task that is stopped never starts", () => {
  const world = setup({ limit: 1 });
  world.submit("/a");
  const waiting = world.submit("/b");
  assert.equal(world.lanes.stop(waiting.key), true);
  assert.equal(world.lanes.rows()[1]!.outcome, "cancelled");
  assert.equal(world.processes.length, 1);
});

test("quit ends every lane process and denies every waiting request", () => {
  const world = setup({ limit: 2 });
  const a = world.submit("/a");
  const b = world.submit("/b");
  world.submit("/c");
  world.processOf(a.key).emit({ type: "approval", runId: a.key, request: approval(uuid()) });
  world.lanes.shutdown();
  assert.deepEqual(world.processes.map((child) => child.killed), [true, true]);
  assert.equal(world.lanes.nextApproval(), null);
  assert.equal(world.processOf(b.key).killed, true);
  assert.throws(() => world.submit("/d"), /cannot start/);
});

test("a scheduled run never opens a card by itself and fails when its request waits too long", () => {
  const world = setup();
  const run = world.submit("/work", { kind: "scheduled", scheduleId: "s1", approvalWaitMs: 60_000 });
  const request = approval(uuid());
  world.processOf(run.key).emit({ type: "task", runId: run.key, task: task("running", "/work") });
  world.processOf(run.key).emit({ type: "approval", runId: run.key, request });
  assert.equal(world.lanes.nextApproval(), null, "no card opens without a person");
  assert.equal(world.lanes.rows()[0]!.state, "approval");
  assert.equal(world.lanes.rows()[0]!.unattendedApproval, true);
  assert.deepEqual(world.processOf(run.key).answers(), [], "nothing is answered for the person");
  world.advance(59_000);
  world.lanes.tick();
  assert.equal(world.lanes.rows()[0]!.state, "approval");
  world.advance(2_000);
  world.lanes.tick();
  assert.deepEqual(world.processOf(run.key).stops(), [{ type: "stop", runId: run.key }]);
  world.processOf(run.key).emit({ type: "finished", runId: run.key, task: task("stopped", "/work") });
  assert.equal(world.settled[0]!.outcome, "approval-timeout");
  assert.equal(world.settled[0]!.reason, "approval-timeout");
  assert.equal(world.lanes.rows()[0]!.outcome, "approval-timeout");
});

test("a person can bring a scheduled run's request up and answer it", () => {
  const world = setup();
  const run = world.submit("/work", { kind: "scheduled", scheduleId: "s1", approvalWaitMs: 60_000 });
  const request = approval(uuid());
  world.processOf(run.key).emit({ type: "approval", runId: run.key, request });
  assert.equal(world.lanes.reveal(run.key), true);
  assert.equal(world.lanes.nextApproval()!.id, request.id);
  assert.equal(world.lanes.nextApproval()!.task!.kind, "scheduled");
  assert.equal(world.lanes.decide({ id: request.id, action: "once" }), true);
  assert.equal(world.lanes.rows()[0]!.state, "running");
  world.advance(10 * 60_000);
  world.lanes.tick();
  assert.deepEqual(world.processOf(run.key).stops(), [], "an answered request stops the clock");
});

test("a scheduled run keeps its own mode; the others follow the person's", () => {
  const world = setup();
  const own = world.submit("/a", { kind: "scheduled", permission: { type: "permissions", mode: "read_only", home: "/h" } });
  const following = world.submit("/b");
  assert.deepEqual(world.processOf(own.key).sent[0], { type: "permissions", mode: "read_only", home: "/h" });
  assert.deepEqual(world.processOf(following.key).sent[0], { type: "permissions", mode: "ask", home: "/home" });
  world.lanes.permissionChanged();
  assert.equal(world.processOf(own.key).sent.filter((message) => message.type === "permissions").length, 1);
  assert.equal(world.processOf(following.key).sent.filter((message) => message.type === "permissions").length, 2);
});

test("a schedule's runs are counted so it never overlaps itself", () => {
  const world = setup({ limit: 1 });
  const first = world.submit("/a", { kind: "scheduled", scheduleId: "s1" });
  world.submit("/b", { kind: "scheduled", scheduleId: "s2" });
  assert.equal(world.lanes.activeFor("s1"), 1);
  assert.equal(world.lanes.activeFor("s2"), 1, "a queued run counts too");
  world.processOf(first.key).emit({ type: "finished", runId: first.key, task: task("completed", "/a") });
  assert.equal(world.lanes.activeFor("s1"), 0);
});

test("only observed tasks travel in full and finished rows can be dismissed", () => {
  const world = setup();
  const a = world.submit("/a");
  const b = world.submit("/b");
  world.processOf(a.key).emit({ type: "task", runId: a.key, task: task("running", "/a") });
  world.processOf(b.key).emit({ type: "task", runId: b.key, task: task("running", "/b") });
  world.lanes.observe([b.key, uuid()]);
  assert.deepEqual(Object.keys(world.lanes.observedTasks()), [b.key]);
  assert.equal(world.lanes.dismiss(a.key), false, "a running task cannot be dismissed");
  world.processOf(a.key).emit({ type: "finished", runId: a.key, task: task("completed", "/a") });
  assert.equal(world.lanes.dismiss(a.key), true);
  assert.equal(world.lanes.rows().length, 1);
});

test("browser, terminal and plugin requests of a lane are not answered with anything of the open task", () => {
  const world = setup();
  const a = world.submit("/a");
  const child = world.processOf(a.key);
  const before = child.sent.length;
  child.emit({ type: "terminal-read", runId: a.key, requestId: "t", lines: 10 });
  child.emit({ type: "browser-snapshot", runId: a.key, requestId: "b" });
  child.emit({ type: "code-plugin", runId: a.key, requestId: "c", action: {} as never });
  assert.equal(child.sent.length, before);
});

test("a scheduled run's push is never approved for the person: its card stays down and the push is denied when the wait ends", async () => {
  const processes: FakeProcess[] = [];
  let now = 0;
  const pushed: string[] = [];
  const lanes = new TaskLanes({
    spawn: () => { const child = new FakeProcess(); processes.push(child); return child; },
    now: () => now, limit: () => 3, external: () => [], permissionMessage: () => undefined, changed: () => undefined,
    async gitAction(lane, _action, ask) {
      const answer = await ask({ id: uuid(), root: lane.folder, tool: "git push", canRemember: false });
      if (answer === "once") pushed.push(lane.key);
      return answer === "once" ? { status: "published", remote: "origin", branch: "b", sha: "s" } : { status: "denied", code: "denied" };
    },
  });
  const key = uuid();
  lanes.submit({ kind: "scheduled", title: "Nightly", folder: "/work", isolated: true, scheduleId: "s1", approvalWaitMs: 60_000,
    start: { type: "start", runId: key, project: project("/work"), scope: {} as never, protectedRoot: "/d", connection: { endpoint: "http://x", key: "k" },
      input: { prompt: "p", mode: "agent", model: "m", effort: "default" } as never, references: [], preference: "tomverse_api" } });
  const child = processes[0]!;
  child.emit({ type: "git-action", runId: key, requestId: "push-1", action: { kind: "publish" } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lanes.rows()[0]!.state, "approval");
  assert.equal(lanes.nextApproval(), null, "no card opens for a run nobody is watching");
  now = 61_000;
  lanes.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(pushed, []);
  assert.deepEqual(child.stops(), [{ type: "stop", runId: key }]);
  assert.deepEqual(child.sent.filter((message) => message.type === "git-action-result"),
    [{ type: "git-action-result", runId: key, requestId: "push-1", result: { status: "denied", code: "denied" } }]);
});

test("a waiting request names the lane that asked, and nothing once it is answered", () => {
  const world = setup();
  const a = world.submit("/a");
  const b = world.submit("/b");
  const request = approval();
  world.processOf(b.key).emit({ type: "approval", runId: b.key, request });
  assert.equal(world.lanes.approvalKey(request.id), b.key);
  assert.notEqual(world.lanes.approvalKey(request.id), a.key);
  assert.equal(world.lanes.approvalKey(uuid()), null);
  assert.equal(world.lanes.decide({ id: request.id, action: "once" }), true);
  assert.equal(world.lanes.approvalKey(request.id), null);
});

test("a scheduled run answers a request naming a credential no, at once and without a card; a person's run shows it", () => {
  const world = setup();
  const run = world.submit("/work", { kind: "scheduled", scheduleId: "s1", approvalWaitMs: 60_000 });
  const credential = approval(uuid(), { credentialNamed: true, atPcOnly: true });
  world.processOf(run.key).emit({ type: "task", runId: run.key, task: task("running", "/work") });
  world.processOf(run.key).emit({ type: "approval", runId: run.key, request: credential });
  assert.deepEqual(world.processOf(run.key).answers(), [{ type: "answer", runId: run.key, decision: { id: credential.id, action: "deny" } }]);
  assert.equal(world.lanes.reveal(run.key), false, "nothing waits to be revealed");
  assert.equal(world.lanes.nextApproval(), null);
  assert.equal(world.lanes.rows()[0]!.state, "running");
  // A schedule with only its own mode is unattended too.
  const own = world.submit("/own", { kind: "scheduled", permission: { type: "permissions", mode: "allow_all", home: "/h" } });
  world.processOf(own.key).emit({ type: "approval", runId: own.key, request: approval(uuid(), { credentialNamed: true }) });
  assert.equal(world.processOf(own.key).answers().length, 1);
  // A run a person started puts the same request on the card.
  const watched = world.submit("/b");
  const shown = approval(uuid(), { credentialNamed: true, atPcOnly: true });
  world.processOf(watched.key).emit({ type: "approval", runId: watched.key, request: shown });
  assert.deepEqual(world.processOf(watched.key).answers(), []);
  assert.equal(world.lanes.nextApproval()!.id, shown.id);
});
