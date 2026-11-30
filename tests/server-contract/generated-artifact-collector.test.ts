import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { visibleGeneratedArtifacts } from "../../lib/generatedArtifactCore";
import type { ArtifactToolReport } from "../../lib/generatedArtifactTool";
import { readSpreadsheetGrid } from "../../lib/spreadsheetDataRows";

/**
 * The per-turn collector's contract, with object storage replaced and nothing
 * else.
 *
 * What is under test is the part a real provider call cannot exercise on
 * demand: a duplicated tool call, a specification that will not build, a
 * storage failure, and every ending that does not persist a message. Each of
 * those has a rule about what is left behind afterwards, and "nothing broken
 * or duplicated" is the promise the whole domain rests on
 * (docs/policy/generated-artifacts.md section 8).
 */

const ROOT = resolve(import.meta.dirname, "..", "..");
const mod = (relativePath: string) =>
  pathToFileURL(resolve(ROOT, relativePath)).href;

const MESSAGE_MARKER = "SYNTHETIC_ERROR_MESSAGE_MARKER";

type StoredCall = {
  userId: string;
  conversationId: string;
  ordinal: number;
  format: string;
  filename: string;
  byteSize: number;
  modelId: string | null;
  bytes: Uint8Array;
};

const world = {
  puts: [] as StoredCall[],
  discarded: [] as string[],
  failNextPut: false,
  nextId: 0,
};

const resetWorld = () => {
  world.puts = [];
  world.discarded = [];
  world.failNextPut = false;
  world.nextId = 0;
};

let toolPromise: Promise<typeof import("../../lib/generatedArtifactTool")> | null =
  null;

const loadTool = () => {
  if (!toolPromise) {
    mock.module(mod("lib/generatedArtifactStorage.ts"), {
      namedExports: {
        putArtifactObject: async (input: {
          userId: string;
          conversationId: string;
          ordinal: number;
          format: string;
          filename: string;
          mediaType: string;
          bytes: Uint8Array;
          modelId: string | null;
        }) => {
          if (world.failNextPut) {
            world.failNextPut = false;
            throw Object.assign(new Error(`storage is unavailable ${MESSAGE_MARKER}`), {
              name: "NoSuchBucket",
              $metadata: { httpStatusCode: 404 },
            });
          }
          world.nextId += 1;
          const id = `art_${world.nextId}`;
          world.puts.push({
            userId: input.userId,
            conversationId: input.conversationId,
            ordinal: input.ordinal,
            format: input.format,
            filename: input.filename,
            byteSize: input.bytes.byteLength,
            modelId: input.modelId,
            bytes: Uint8Array.from(input.bytes),
          });
          return {
            id,
            ordinal: input.ordinal,
            format: input.format,
            filename: input.filename,
            mediaType: input.mediaType,
            byteSize: input.bytes.byteLength,
            objectKey: `message-artifacts/${input.userId}/${input.conversationId}/${id}.${input.format}`,
            modelId: input.modelId,
          };
        },
        discardStoredArtifacts: async (
          stored: Array<{ objectKey: string }>
        ) => {
          world.discarded.push(...stored.map((entry) => entry.objectKey));
        },
      },
    });
    toolPromise = import("../../lib/generatedArtifactTool");
  }
  return toolPromise;
};

const collector = async (overrides: Record<string, unknown> = {}) => {
  const { GeneratedArtifactCollector } = await loadTool();
  return new GeneratedArtifactCollector({
    mode: "generate",
    userId: "user_1",
    conversationId: "conv_1",
    modelId: "gpt-5-6-luna",
    traceId: "trace_1",
    ...overrides,
  } as ConstructorParameters<typeof GeneratedArtifactCollector>[0]);
};

const QUARTERLY = {
  filename: "분기별_매출.xlsx",
  worksheets: [
    {
      name: "2026",
      columns: [{ header: "분기" }, { header: "매출", type: "number" }],
      rows: [
        ["Q1", 125_000_000],
        ["Q2", 143_500_000],
      ],
    },
  ],
};

test("a valid call stores one file and reports it as created", async () => {
  resetWorld();
  const subject = await collector();
  const report = await subject.run("spreadsheet", QUARTERLY);

  assert.equal(report.status, "created");
  assert.equal(report.filename, "분기별_매출.xlsx");
  assert.equal(report.parts, "1 worksheet, 2 rows");
  assert.equal(world.puts.length, 1);
  assert.ok(world.puts[0].byteSize > 0);
  assert.equal(subject.stored.length, 1);
  assert.equal(subject.failed.length, 0);
});

test("the spreadsheet tool replaces stale monthly totals with local SUM formulas and correct cached values", async () => {
  resetWorld();
  const { buildGeneratedArtifactToolConfig, CREATE_SPREADSHEET_TOOL_NAME } = await loadTool();
  const spreadsheet = buildGeneratedArtifactToolConfig(await collector()).tools[CREATE_SPREADSHEET_TOOL_NAME];
  const monthlyRows = Array.from({ length: 12 }, (_, month) => {
    const revenue = 20 + month * 3;
    const cost = 10 + month * 2;
    return [month + 1, revenue, cost, revenue - cost];
  });
  const report = await spreadsheet.execute!({
    filename: "monthly.xlsx",
    worksheets: [{
      name: "Monthly",
      title: "Monthly report",
      columns: [
        { header: "Month" },
        ...["Revenue", "Cost", "Profit"].map(header => ({ header, type: "number", total: "sum" })),
      ],
      rows: monthlyRows,
      totalRow: ["Total", 450, 252, 198],
    }],
  }, { toolCallId: "monthly", messages: [], context: {} });
  assert.equal((report as { status: string }).status, "created");
  assert.equal(world.puts.length, 1);

  const { bytes } = world.puts[0];
  const parts = unzipSync(bytes);
  const xml = new TextDecoder().decode(parts["xl/worksheets/sheet1.xml"]);
  assert.deepEqual([...xml.matchAll(/<f>(.*?)<\/f>/g)].map(match => match[1]), [
    "SUM(B3:B14)", "SUM(C3:C14)", "SUM(D3:D14)",
  ]);
  assert.match(xml, /<autoFilter ref="A2:D14"\/>/);

  const { grid } = readSpreadsheetGrid(bytes, {
    mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    maxRows: 20,
    maxValueLength: 100,
  });
  const detail = grid.slice(2, -1);
  assert.deepEqual(detail, monthlyRows.map(row => row.map(String)));
  const totals = [1, 2, 3].map(column => detail.reduce((sum, row) => sum + Number(row[column]), 0));
  assert.deepEqual(totals, [438, 252, 186]);
  assert.deepEqual(grid.at(-1), ["Total", ...totals.map(String)]);
  for (const [, revenue, cost, profit] of grid.slice(2)) {
    assert.equal(Number(revenue) - Number(cost), Number(profit));
  }
});

test("Auto file intent reaches a real spreadsheet tool on the selected capable model", async () => {
  resetWorld();
  const { AVAILABLE_MODELS } = await import("../../lib/models");
  const { autoLlmRouterCandidates, parseAutoLlmRouterOutput } = await import("../../lib/autoLlmRouterCore");
  const { buildChatTurnSystemBlocks } = await import("../../lib/chatTurnSystemBlocks");
  const candidates = autoLlmRouterCandidates(
    ["deepseek-v4-flash", "gpt-5-6-luna"], AVAILABLE_MODELS,
    { "deepseek-v4-flash": 1, "gpt-5-6-luna": 2 },
    { isAuthenticated: true, canPersist: true, webSearchRequested: false }
  );
  const pick = parseAutoLlmRouterOutput({
    modelId: "deepseek-v4-flash", requiresFileGeneration: true,
    reason: "Deliver the quarterly revenue as a downloadable spreadsheet.",
  }, candidates);
  assert.equal(pick?.modelId, "gpt-5-6-luna");
  const model = AVAILABLE_MODELS.find(candidate => candidate.id === pick?.modelId)!;
  const blocks = buildChatTurnSystemBlocks({
    modelId: model.id, provider: model.provider, isDeepResearchTurn: false,
    autoRouted: true, isAuthenticated: true, canPersist: true,
    nativeSearchEnabled: false, nativeSearchForced: false, appManagedSearchEnabled: false,
    imageGenerationFlagEnabled: false, planAllowsImageGeneration: false, turnAttachments: [],
  });
  assert.equal(blocks.artifactPlan?.mode, "generate");
  assert.equal(blocks.artifactPlan?.registerTool, true);
  assert.ok(blocks.promptTokens > 0, "file instructions and schemas must be priced");
  const subject = await collector({ modelId: model.id, mode: blocks.artifactPlan!.mode });
  const report = await subject.run("spreadsheet", QUARTERLY);
  assert.equal(report.status, "created");
  assert.equal(subject.stored.length, 1);
  assert.equal(world.puts[0].modelId, model.id);
  assert.ok(world.puts[0].byteSize > 1000, "a real XLSX package was rendered before storage");
  assert.equal(subject.failed.length, 0);
});

test("the model is never handed a key, an id or a URL", async () => {
  resetWorld();
  const subject = await collector();
  const report = await subject.run("spreadsheet", QUARTERLY);
  const serialized = JSON.stringify(report);

  assert.ok(!serialized.includes("message-artifacts/"));
  assert.ok(!serialized.includes("art_1"));
  assert.ok(!serialized.includes("http"));
  // What it is handed instead: the rule it is most likely to break.
  assert.match(report.note, /Do not repeat the table/);
});

test("the same specification twice produces one file", async () => {
  // A provider that replays a step must not leave two copies of one file.
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);
  const second = await subject.run("spreadsheet", QUARTERLY);

  assert.equal(second.status, "unchanged");
  assert.equal(world.puts.length, 1);
  assert.equal(subject.stored.length, 1);
});

test("a changed specification is a new file, not an overwrite", async () => {
  // The follow-up-edit rule: the key is the content, not the name.
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);
  const edited = await subject.run("spreadsheet", {
    ...QUARTERLY,
    worksheets: [
      {
        ...QUARTERLY.worksheets[0],
        rows: [...QUARTERLY.worksheets[0].rows, ["Q3", 98_000_000]],
      },
    ],
  });

  assert.equal(edited.status, "created");
  assert.equal(world.puts.length, 2);
  assert.deepEqual(
    subject.stored.map((artifact) => artifact.ordinal),
    [0, 1]
  );
});

// Deterministic tool fixtures exercise the real writers and extracted input.
// They are not a claim about a live model choosing or rewriting the tools.
for (const format of ["txt", "md", "json", "py", "csv", "docx", "pptx"] as const) {
  test(`${format} bytes can feed two new same-name results without changing their sources`, async () => {
    resetWorld();
    const { parseOfficeSafely } = await import("../../lib/officeSecurity");
    const filename = `revision.${format}`;
    const initial = format === "json"
      ? '{"target":"ORIGINAL","keep":"UNCHANGED"}'
      : format === "py"
        ? 'target = "ORIGINAL"\nkeep = "UNCHANGED"\n'
        : format === "csv"
          ? "target,keep\nORIGINAL,UNCHANGED\n"
          : "Target ORIGINAL\nKeep UNCHANGED";
    const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
    const outputIds: string[] = [];
    const hashes: string[] = [];
    let input = initial;
    for (let revision = 0; revision < 3; revision += 1) {
      if (revision > 0) {
        const source = world.puts[revision - 1];
        input = format === "docx" || format === "pptx"
          ? await parseOfficeSafely(Buffer.from(source.bytes), source.format === "docx"
            ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            : "application/vnd.openxmlformats-officedocument.presentationml.presentation", 300_000,
            { strictOverflow: true })
          : new TextDecoder("utf-8", { fatal: true }).decode(source.bytes);
        input = input.replace(revision === 1 ? "ORIGINAL" : "FIRST_EDIT", revision === 1 ? "FIRST_EDIT" : "SECOND_EDIT");
      }
      const subject = await collector();
      const kind = format === "docx" || format === "txt" || format === "md"
        ? "document"
        : format === "pptx" ? "presentation" : format === "csv" ? "spreadsheet" : "text";
      const spec = kind === "document"
        ? { filename, format, blocks: [{ type: "paragraph", text: input }] }
        : kind === "presentation"
          ? { filename, format, slides: [{ title: "Release", bullets: [input] }] }
          : kind === "spreadsheet"
            ? { filename, format, worksheets: [{ name: "Data", columns: [{ header: "target" }, { header: "keep" }], rows: input.trim().split(/\r?\n/).slice(1).map((row) => row.split(",")) }] }
            : { filename, format, content: input };
      const report = await subject.run(kind, spec);
      assert.equal(report.status, "created", JSON.stringify(report));
      const [card] = subject.toStreamArtifacts();
      assert.equal(card.status, "ready");
      assert.equal(card.filename, filename);
      outputIds.push(card.id);
      hashes.push(digest(world.puts[revision].bytes));
      assert.equal(subject.failed.length, 0);
      if (format === "json") assert.equal(JSON.parse(input).keep, "UNCHANGED");
    }
    assert.equal(new Set(outputIds).size, 3);
    assert.equal(new Set(hashes).size, 3);
    assert.deepEqual(world.puts.map((entry) => digest(entry.bytes)), hashes);
    const last = world.puts[2];
    const finalText = format === "docx" || format === "pptx"
      ? await parseOfficeSafely(Buffer.from(last.bytes), format === "docx"
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/vnd.openxmlformats-officedocument.presentationml.presentation", 300_000,
        { strictOverflow: true })
      : new TextDecoder().decode(last.bytes);
    assert.match(finalText, /SECOND_EDIT/);
    assert.match(finalText, /UNCHANGED/);
    assert.doesNotMatch(finalText, /ORIGINAL|FIRST_EDIT/);
    assert.deepEqual(world.discarded, []);
  });
}

test("a text-only revision response has no artifact and no fabricated failed card", async () => {
  resetWorld();
  const subject = await collector();
  assert.deepEqual(subject.toStreamArtifacts(), []);
  assert.deepEqual(subject.failed, []);
  assert.deepEqual(world.puts, []);
});

test("a rejected specification produces a failure card, never a file", async () => {
  resetWorld();
  const subject = await collector();
  const report = await subject.run("spreadsheet", { filename: "x.xlsx", worksheets: "nope" });

  assert.equal(report.status, "failed");
  assert.equal(world.puts.length, 0);
  assert.equal(subject.stored.length, 0);
  assert.equal(subject.failed[0].failureCode, "spec_rejected");
  assert.match(report.note, /Do not describe a file that does not exist/);
});

test("a storage failure is reported and leaves nothing stored", async () => {
  resetWorld();
  world.failNextPut = true;
  const subject = await collector();
  const report = await subject.run("spreadsheet", QUARTERLY);

  assert.equal(report.status, "failed");
  assert.equal(report.reason, "storage_failed");
  assert.equal(subject.stored.length, 0);
  assert.equal(subject.failed[0].failureCode, "storage_failed");
});

const capturedConsoleError = (t: { mock: typeof mock }) => {
  const errors = t.mock.method(console, "error", () => {});
  return () =>
    errors.mock.calls.map((call) => JSON.stringify(call.arguments)).join("\n");
};

test("a PDF with hanja is created; a character its font lacks is told to the model, not hidden", async () => {
  resetWorld();
  const subject = await collector();
  const clean = await subject.run("document", {
    filename: "contract.pdf",
    format: "pdf",
    blocks: [{ type: "paragraph", text: "甲은 乙에게 ㈜톰버스의 대금 100㎡ ①을 지급한다." }],
  });
  assert.equal(clean.status, "created", JSON.stringify(clean));
  assert.doesNotMatch(String(clean.note), /Notice:/);

  const stray = await subject.run("document", {
    filename: "contract2.pdf",
    format: "pdf",
    blocks: [{ type: "paragraph", text: "甲은 乙에게 대금을 지급한다. 계약 체결을 축하합니다 🎉" }],
  });
  assert.equal(stray.status, "created", JSON.stringify(stray));
  assert.match(String(stray.note), /Notice: The PDF font has no glyph for 1 character of this document \(🎉\)/);
  assert.match(String(stray.note), /download button/);
  assert.equal(world.puts.length, 2);
});

test("a PDF in a language its font cannot draw fails with the characters named", async (t) => {
  resetWorld();
  capturedConsoleError(t);
  const subject = await collector();
  const report = await subject.run("document", {
    filename: "arabic.pdf",
    format: "pdf",
    blocks: [{ type: "paragraph", text: "مرحبا بكم في تقرير الربع الأول من هذا العام" }],
  });
  assert.equal(report.status, "failed");
  assert.match(String(report.reason), /does not cover this document's writing system/);
  assert.match(String(report.reason), /م/u);
  assert.equal(world.puts.length, 0);
  assert.equal(subject.stored.length, 0);
});

test("a render failure logs metadata, while the model still reads the parser's message", async (t) => {
  resetWorld();
  const logged = capturedConsoleError(t);
  const subject = await collector();
  // JSON.parse quotes the text it could not read, so this is the model's own
  // content arriving in `error.message`. It shortens a long input, hence a
  // marker this short.
  const content = "QZXV7 no";
  const report = await subject.run("text", {
    filename: "report.json",
    format: "json",
    content,
  });

  assert.equal(report.status, "failed");
  assert.match(String(report.reason), new RegExp(content));
  assert.equal(subject.failed[0].failureCode, "spec_rejected");

  const line = logged();
  assert.match(line, /Generated artifact rendering failed/);
  assert.match(line, /"name":"TextContentError"/);
  assert.match(line, /"code":"CONTENT_MALFORMED"/);
  assert.doesNotMatch(line, new RegExp(content));
});

test("a storage failure logs metadata, never the error's message", async (t) => {
  resetWorld();
  const logged = capturedConsoleError(t);
  world.failNextPut = true;
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);

  const line = logged();
  assert.match(line, /Generated artifact storage failed/);
  assert.match(line, /"name":"NoSuchBucket"/);
  assert.match(line, /"statusCode":404/);
  assert.doesNotMatch(line, new RegExp(MESSAGE_MARKER));
});

test("the per-message ceiling refuses a fourth file", async () => {
  resetWorld();
  const subject = await collector();
  for (let index = 0; index < 3; index += 1) {
    const report = await subject.run("spreadsheet", {
      ...QUARTERLY,
      filename: `part-${index}.xlsx`,
    });
    assert.equal(report.status, "created");
  }
  const fourth = await subject.run("spreadsheet", { ...QUARTERLY, filename: "part-3.xlsx" });
  assert.equal(fourth.status, "failed");
  assert.equal(fourth.reason, "too_many_files");
  assert.equal(world.puts.length, 3);
});

test("a guest call refuses without generating or storing anything", async () => {
  resetWorld();
  const subject = await collector({ mode: "sign_in_required", userId: null });
  const report = await subject.run("spreadsheet", QUARTERLY);

  assert.equal(report.status, "sign_in_required");
  assert.equal(world.puts.length, 0);
  const [card] = subject.toStreamArtifacts();
  assert.equal(card.status, "blocked");
  assert.equal(card.failureCode, "sign_in_required");
  assert.equal(card.byteSize, 0);
  // A blocked card has no download, so it needs no addressable id.
  assert.match(card.id, /^pending:/);
});

test("discarding reclaims every stored object and is safe to repeat", async () => {
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);
  await subject.run("spreadsheet", { ...QUARTERLY, filename: "second.xlsx" });

  await subject.discard();
  assert.equal(world.discarded.length, 2);

  // Every terminal path funnels through the same release, and several of them
  // release twice.
  await subject.discard();
  assert.equal(world.discarded.length, 2);
  assert.equal(subject.stored.length, 0);
});

test("the stream shape carries public fields only", async () => {
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);
  const [card] = subject.toStreamArtifacts();

  assert.deepEqual(Object.keys(card).sort(), [
    "byteSize",
    "filename",
    "format",
    "id",
    "mediaType",
    "modelId",
    "ordinal",
    "status",
  ]);
  assert.equal(card.status, "ready");
  assert.equal(card.modelId, "gpt-5-6-luna");
});

test("a failed card takes the id of its row once one exists", async () => {
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", { filename: "x.xlsx", worksheets: [] });
  assert.match(subject.toStreamArtifacts()[0].id, /^pending:/);

  const repointed = subject.withPersistedIds([{ id: "row_9", ordinal: 0 }]);
  assert.equal(repointed[0].id, "row_9");
});

test("a fallback re-attributes later files to the model that made them", async () => {
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);
  subject.setModelId("claude-sonnet-5");
  await subject.run("spreadsheet", { ...QUARTERLY, filename: "after.xlsx" });

  assert.deepEqual(
    subject.stored.map((artifact) => artifact.modelId),
    ["gpt-5-6-luna", "claude-sonnet-5"]
  );
});

test("a turn with no conversation reports a failure rather than throwing", async () => {
  resetWorld();
  const subject = await collector({ conversationId: null });
  const report = await subject.run("spreadsheet", QUARTERLY);

  assert.equal(report.status, "failed");
  assert.equal(report.reason, "no_conversation");
  assert.equal(world.puts.length, 0);
});

test("progress is announced before the work, not after it", async () => {
  resetWorld();
  const order: string[] = [];
  const subject = await collector({
    emitProgress: (format: string) => order.push(`progress:${format}`),
  });
  await subject.run("spreadsheet", QUARTERLY);
  order.push(`stored:${world.puts.length}`);

  assert.deepEqual(order, ["progress:xlsx", "stored:1"]);
});

test("a rejected specification announces no progress at all", async () => {
  resetWorld();
  const emitted: string[] = [];
  const subject = await collector({
    emitProgress: (format: string) => emitted.push(format),
  });
  await subject.run("spreadsheet", { filename: "x.xlsx", worksheets: "nope" });
  assert.deepEqual(emitted, []);
});

test("a refused call still counts as an invocation", async () => {
  // `isEmpty` and `wasInvoked` answer different questions, and the route needs
  // the second one: a call refused without recording anything still put a tool
  // call and a tool result into the provider's response messages, and storing
  // those for replay would send a later turn a tool it never declared.
  resetWorld();
  const subject = await collector({ conversationId: null });
  assert.equal(subject.wasInvoked, false);

  const report = await subject.run("spreadsheet", QUARTERLY);
  assert.equal(report.status, "failed");
  assert.equal(subject.isEmpty, true);
  assert.equal(subject.wasInvoked, true);
});

test("a turn that never called the tool was never invoked", async () => {
  resetWorld();
  const subject = await collector();
  assert.equal(subject.wasInvoked, false);
});

/* -------------------------------------------------------------------------- */
/* The other four kinds                                                         */
/* -------------------------------------------------------------------------- */

/**
 * One lifecycle, five tools.
 *
 * Every kind uses the same storage lifecycle. Run the common assertions once
 * per kind so changes to a tool's delivery rules still exercise that path.
 */
const SPECS: Record<string, unknown> = {
  spreadsheet: QUARTERLY,
  document: {
    filename: "보고서.docx",
    format: "docx",
    title: "분기 보고서",
    blocks: [{ type: "paragraph", text: "매출이 늘었습니다." }],
  },
  presentation: {
    filename: "소개.pptx",
    format: "pptx",
    slides: [{ title: "Tomverse", bullets: ["빠릅니다"] }],
  },
  text: {
    filename: "설정.json",
    format: "json",
    content: '{"port": 3000}',
  },
  archive: {
    filename: "starter.zip",
    format: "zip",
    entries: [{ path: "README.md", format: "md", content: "# Starter\n" }],
  },
};

const EXPECTED = {
  spreadsheet: { format: "xlsx", filename: "분기별_매출.xlsx", parts: "1 worksheet, 2 rows" },
  document: { format: "docx", filename: "보고서.docx", parts: "1 block" },
  presentation: { format: "pptx", filename: "소개.pptx", parts: "1 slide" },
  text: { format: "json", filename: "설정.json", parts: "1 line" },
  archive: { format: "zip", filename: "starter.zip", parts: "1 entry" },
} as const;

for (const [kind, expected] of Object.entries(EXPECTED)) {
  test(`a ${kind} call stores one file and reports it as created`, async () => {
    resetWorld();
    const subject = await collector();
    const report = await subject.run(kind as never, SPECS[kind]);

    assert.equal(report.status, "created", JSON.stringify(report));
    assert.equal(report.format, expected.format);
    assert.equal(report.filename, expected.filename);
    assert.equal(report.parts, expected.parts);
    assert.equal(world.puts.length, 1);
    assert.equal(world.puts[0].format, expected.format);
    assert.ok(world.puts[0].byteSize > 0);
  });

  test(`a ${kind} call replayed produces one file`, async () => {
    resetWorld();
    const subject = await collector();
    await subject.run(kind as never, SPECS[kind]);
    const second = await subject.run(kind as never, SPECS[kind]);

    assert.equal(second.status, "unchanged");
    assert.equal(world.puts.length, 1);
  });

  test(`a rejected ${kind} call stores nothing and names its own format`, async () => {
    resetWorld();
    const subject = await collector();
    const report = await subject.run(kind as never, {
      ...(SPECS[kind] as Record<string, unknown>),
      filename: 42,
    });

    assert.equal(report.status, "failed");
    assert.equal(world.puts.length, 0);
    // The card names the format that was asked for, so a failed PDF request
    // does not draw a Word card.
    assert.equal(subject.failed[0].format, expected.format);
    assert.equal(subject.failed[0].failureCode, "spec_rejected");
  });
}

test("an xlsx request is never answered with a csv", async () => {
  resetWorld();
  const subject = await collector();
  await subject.run("spreadsheet", QUARTERLY);
  assert.equal(world.puts[0].format, "xlsx");
  assert.match(world.puts[0].filename, /\.xlsx$/);
});

test("content a generator refuses is a failure card, not a broken file", async () => {
  resetWorld();
  const subject = await collector();
  const report = await subject.run("text", {
    filename: "broken.json",
    format: "json",
    content: "{",
  });

  assert.equal(report.status, "failed");
  assert.equal(world.puts.length, 0);
  assert.equal(subject.failed[0].failureCode, "spec_rejected");
  assert.equal(subject.failed[0].format, "json");
});

test("an archive may not smuggle in what a direct request is refused", async () => {
  resetWorld();
  const subject = await collector();
  const report = await subject.run("archive", {
    filename: "payload.zip",
    format: "zip",
    entries: [{ path: "setup.exe", format: "exe", content: "MZ" }],
  });

  assert.equal(report.status, "failed");
  assert.equal(world.puts.length, 0);
});

const presentation = (filename: string, slideCount: number) => ({
  filename,
  slides: Array.from({ length: slideCount }, (_, index) => ({ title: `Slide ${index + 1}` })),
});

test("a corrected presentation attaches only the five-slide final file", async () => {
  resetWorld();
  const subject = await collector();
  const { buildGeneratedArtifactToolConfig } = await loadTool();
  const tool = buildGeneratedArtifactToolConfig(subject).tools.create_presentation;
  const draft = presentation("cafe-plan.pptx", 4);
  const final = { ...presentation("cafe-plan-5-slides.pptx", 5), deckNumber: 1 };
  await tool.execute!(draft, { toolCallId: "draft", messages: [], context: {} });
  const report = await tool.execute!(final, { toolCallId: "final", messages: [], context: {} }) as ArtifactToolReport;

  assert.ok(typeof tool.description === "string");
  assert.match(tool.description, /Use distinct numbers only when asked for separate decks/);
  assert.match(tool.description, /filename, slide count and difference; identify the final version/);
  assert.equal(report.status, "created");
  assert.equal(report.filename, final.filename);
  assert.equal(report.parts, "5 slides");
  assert.match(report.note, /replaces the earlier version/);
  assert.deepEqual(subject.stored.map(({ filename, ordinal }) => ({ filename, ordinal })), [
    { filename: final.filename, ordinal: 0 },
  ]);
  assert.deepEqual(subject.toStreamArtifacts().map(({ filename }) => filename), [final.filename]);
  const entries = Object.keys(unzipSync(world.puts[1].bytes));
  assert.equal(entries.filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path)).length, 5);
  assert.deepEqual(world.discarded, ["message-artifacts/user_1/conv_1/art_1.pptx"]);

  for (const replay of [{ ...draft, deckNumber: 1 }, { ...draft, deckNumber: undefined }, final]) {
    const replayReport = await subject.run("presentation", replay);
    assert.equal(replayReport.status, "unchanged");
    assert.equal(replayReport.filename, final.filename);
    assert.equal(replayReport.parts, "5 slides");
  }
  assert.equal(world.puts.length, 2);
});

test("separately numbered presentations keep separate attachments and can be corrected at the file limit", async () => {
  resetWorld();
  const subject = await collector();
  const pitch = await subject.run("presentation", presentation("pitch.pptx", 5));
  const appendix = { ...presentation("appendix.pptx", 2), deckNumber: 2 };
  const second = await subject.run("presentation", appendix);
  assert.equal(pitch.status, "created");
  assert.equal(pitch.parts, "5 slides");
  assert.equal(second.status, "created");
  assert.equal(second.parts, "2 slides");
  await subject.run("text", SPECS.text);

  const extra = await subject.run("presentation", { ...appendix, deckNumber: 3 });
  assert.equal(extra.status, "failed");
  assert.equal(extra.reason, "too_many_files");
  const updated = await subject.run("presentation", { ...appendix, filename: "appendix-final.pptx" });
  assert.equal(updated.status, "created");
  assert.deepEqual(subject.toStreamArtifacts().map(({ filename }) => filename), [
    "pitch.pptx", "appendix-final.pptx", "설정.json",
  ]);
  assert.deepEqual(world.discarded, ["message-artifacts/user_1/conv_1/art_2.pptx"]);
});

test("a failed presentation correction keeps the previous attachment and can be retried", async () => {
  resetWorld();
  const subject = await collector();
  const draft = presentation("draft.pptx", 4);
  const final = presentation("final.pptx", 5);
  await subject.run("presentation", draft);
  world.failNextPut = true;

  const failure = await subject.run("presentation", final);
  assert.equal(failure.status, "failed");
  assert.match(failure.note, /draft\.pptx \(4 slides\) remains attached/);
  assert.deepEqual(subject.toStreamArtifacts().map(({ filename }) => filename), [draft.filename]);
  assert.deepEqual(world.discarded, []);

  const [retried] = await Promise.all([subject.run("presentation", final), subject.discard()]);
  assert.equal(retried.status, "created");
  assert.deepEqual(subject.toStreamArtifacts(), []);
  assert.deepEqual(world.discarded, [
    "message-artifacts/user_1/conv_1/art_1.pptx",
    "message-artifacts/user_1/conv_1/art_2.pptx",
  ]);
});

test("an initial presentation storage failure can be retried without duplicating its failure card", async () => {
  resetWorld();
  const subject = await collector();
  const deck = presentation("final.pptx", 5);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    world.failNextPut = true;
    const failure = await subject.run("presentation", deck);
    assert.equal(failure.status, "failed");
    assert.equal(failure.reason, "storage_failed");
  }
  assert.equal(subject.failed.length, 1);

  assert.equal((await subject.run("presentation", deck)).status, "created");
  assert.equal(subject.failed.length, 1);
  const visible = visibleGeneratedArtifacts(subject.toStreamArtifacts());
  assert.deepEqual(visible.map(({ filename, status }) => ({ filename, status })), [
    { filename: deck.filename, status: "ready" },
  ]);
});

test("ordinals keep counting across kinds within one answer", async () => {
  resetWorld();
  const subject = await collector();
  await subject.run("document", SPECS.document);
  await subject.run("text", SPECS.text);

  assert.deepEqual(
    subject.stored.map((artifact) => artifact.ordinal),
    [0, 1]
  );
  assert.deepEqual(
    subject.stored.map((artifact) => artifact.format),
    ["docx", "json"]
  );
});

test("every kind has a tool, and every tool a kind", async () => {
  const { ARTIFACT_TOOL_NAMES, ALL_ARTIFACT_TOOL_NAMES, buildGeneratedArtifactToolConfig } =
    await loadTool();
  const subject = await collector();
  const { tools } = buildGeneratedArtifactToolConfig(subject);

  // The five kind tools go out on every turn that may make a file. The batch
  // and conversion tools are the two exceptions and they are conditional by
  // design -- each acts on an attached file, and a tool with nothing to act on
  // is priced input the request had no use for
  // (docs/policy/generated-artifacts.md sections 13 and 14).
  assert.deepEqual(Object.keys(tools).sort(), Object.values(ARTIFACT_TOOL_NAMES).sort());
  assert.deepEqual(Object.keys(ARTIFACT_TOOL_NAMES).sort(), [
    "archive",
    "document",
    "presentation",
    "spreadsheet",
    "text",
  ]);
  const withBatch = buildGeneratedArtifactToolConfig(subject, {
    registerDocumentBatch: true,
    registerFileConversion: true,
  });
  assert.deepEqual(
    Object.keys(withBatch.tools).sort(),
    [...ALL_ARTIFACT_TOOL_NAMES].sort()
  );
  for (const definition of Object.values(withBatch.tools)) {
    const description = definition.description;
    assert.equal(typeof description, "string");
    assert.ok(definition.inputSchema);
    // The rule every description has to restate, because it is the one a model
    // breaks by writing a link instead of calling the tool.
    assert.match(description as string, /Never write (file bytes|base64)/);
  }
});

/* -------------------------------------------------------------------------- */
/* convert_files                                                                */
/* -------------------------------------------------------------------------- */

// docs/policy/generated-artifacts.md section 14.

const turnFiles = async () => {
  const sharp = (await import("sharp")).default;
  const { PDFDocument } = await import("pdf-lib");
  const photo = async (width: number, height: number) =>
    new Uint8Array(
      await sharp({
        create: { width, height, channels: 3, background: "#225588" },
      })
        .jpeg()
        .toBuffer()
    );
  const document = await PDFDocument.create();
  document.addPage([200, 300]);
  document.addPage([200, 300]);
  return new Map([
    ["att_1", { name: "id-card.jpg", mediaType: "image/jpeg", bytes: await photo(640, 400) }],
    ["att_2", { name: "letter.jpg", mediaType: "image/jpeg", bytes: await photo(400, 640) }],
    [
      "att_3",
      {
        name: "contract.pdf",
        mediaType: "application/pdf",
        bytes: new Uint8Array(await document.save()),
      },
    ],
  ]);
};

test("two attached images become one stored PDF, which is the request that used to be refused", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });
  const report = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "combined",
    sources: [{ attachment: "att_1" }, { attachment: "att_2" }],
  });

  assert.equal(report.status, "created");
  assert.equal(report.filename, "combined.pdf");
  assert.equal(report.format, "pdf");
  assert.equal(report.parts, "2 pages from 2 files");
  assert.deepEqual(
    world.puts.map((put) => [put.format, put.filename, put.ordinal]),
    [["pdf", "combined.pdf", 0]]
  );
  assert.equal(subject.toStreamArtifacts()[0].mediaType, "application/pdf");
  // Nothing a model is handed may address the file.
  assert.equal(JSON.stringify(report).includes("message-artifacts/"), false);
});

test("a conversion's format follows the files: one drawn page is an image", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });
  const single = await subject.runFileConversion({
    operation: "pdf_to_images",
    filename: "first page",
    imageFormat: "jpg",
    dpi: 72,
    sources: [{ attachment: "att_3", pages: "1" }],
  });
  assert.equal(single.status, "created");
  assert.equal(single.filename, "first page.jpg");

  const both = await subject.runFileConversion({
    operation: "pdf_to_images",
    filename: "all pages",
    dpi: 72,
    sources: [{ attachment: "att_3" }],
  });
  assert.equal(both.status, "created");
  assert.equal(both.filename, "all pages.zip");
  assert.deepEqual(
    subject.toStreamArtifacts().map((artifact) => artifact.mediaType),
    ["image/jpeg", "application/zip"]
  );
});

test("a replayed conversion is one file, and the same instruction over other files is another", async () => {
  resetWorld();
  const files = await turnFiles();
  const subject = await collector({ turnAttachments: files });
  const call = {
    operation: "to_pdf",
    filename: "merged",
    sources: [{ attachment: "att_3" }, { attachment: "att_1" }],
  };
  assert.equal((await subject.runFileConversion(call)).status, "created");
  assert.equal((await subject.runFileConversion(call)).status, "unchanged");
  assert.equal(world.puts.length, 1);
});

test("a conversion that cannot be done draws one failed card and says why", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });

  const missing = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "scan",
    sources: [{ attachment: "att_7" }],
  });
  assert.equal(missing.status, "failed");
  assert.match(missing.status === "failed" ? missing.reason : "", /att_1 \("id-card\.jpg"\)/);

  const wrongType = await subject.runFileConversion({
    operation: "convert_images",
    filename: "photo",
    imageFormat: "webp",
    sources: [{ attachment: "att_3" }],
  });
  assert.equal(wrongType.status, "failed");

  const malformed = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "x",
    sources: [{ attachment: "s3://bucket/key" }],
  });
  assert.equal(malformed.status, "failed");

  assert.equal(world.puts.length, 0);
  assert.deepEqual(
    subject.failed.map((entry) => [entry.format, entry.failureCode, entry.filename]),
    [
      ["pdf", "spec_rejected", "scan.pdf"],
      ["webp", "spec_rejected", "photo.webp"],
      ["pdf", "spec_rejected", "x.pdf"],
    ]
  );
});

test("a file the model was told is attached but the server could not read is never called missing", async () => {
  // 2026-11-13 production: two photos were listed to the model, their bytes
  // were not read, and the conversion answered "No files are attached" --
  // which the model told the user, who had attached them.
  resetWorld();
  const notes: unknown[][] = [];
  const subject = await collector({
    turnAttachments: new Map(),
    unreadTurnAttachments: new Map([
      ["att_1", "id-card.jpg"],
      ["att_2", "letter.jpg"],
    ]),
    noteRejection: (...args: unknown[]) => notes.push(args),
  });

  const conversion = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "combined",
    sources: [{ attachment: "att_1" }, { attachment: "att_2" }],
  });
  assert.equal(conversion.status, "failed");
  const reason = conversion.status === "failed" ? conversion.reason : "";
  assert.match(reason, /att_1 \("id-card\.jpg"\) IS attached/);
  assert.match(reason, /upload it again/);
  assert.doesNotMatch(reason, /No files are attached/);

  const document = await subject.run("document", {
    format: "pdf",
    filename: "with photo",
    blocks: [{ type: "image", attachment: "att_2" }],
  });
  assert.equal(document.status, "failed");
  assert.match(document.status === "failed" ? document.reason : "", /att_2 \("letter\.jpg"\) IS attached/);

  // Not "the data is wrong": the user did nothing wrong.
  assert.deepEqual(
    subject.failed.map((entry) => entry.failureCode),
    ["generation_failed", "generation_failed"]
  );
  assert.deepEqual(
    notes.map((args) => args[4]),
    [
      { failure: "SOURCE_UNREAD", listedAttachments: 2, readAttachments: 0 },
      { failure: "SOURCE_UNREAD", listedAttachments: 2, readAttachments: 0 },
    ]
  );
  assert.equal(world.puts.length, 0);
});

test("a refused conversion logs which refusal it was", async () => {
  resetWorld();
  const notes: unknown[][] = [];
  const subject = await collector({
    turnAttachments: await turnFiles(),
    noteRejection: (...args: unknown[]) => notes.push(args),
  });
  await subject.runFileConversion({ operation: "to_pdf", filename: "x", sources: [{ attachment: "att_9" }] });
  await subject.runFileConversion({ operation: "to_pdf", filename: "x", sources: [{ attachment: "bucket/key" }] });
  assert.deepEqual(
    notes.map((args) => args[4]),
    [
      { failure: "SOURCE_MISSING", listedAttachments: 3, readAttachments: 3 },
      { failure: "ADMISSION_REJECTED", listedAttachments: 3, readAttachments: 3 },
    ]
  );
});

test("a conversion on a turn with no attachments refuses instead of inventing a file", async () => {
  resetWorld();
  const subject = await collector();
  const report = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "photos",
    sources: [{ attachment: "att_1" }],
  });
  assert.equal(report.status, "failed");
  assert.match(report.status === "failed" ? report.reason : "", /No files are attached/);
  assert.equal(world.puts.length, 0);
});

test("a conversion respects the per-answer ceiling and the missing-conversation rule", async () => {
  resetWorld();
  const files = await turnFiles();
  const noConversation = await collector({ conversationId: null, turnAttachments: files });
  const refused = await noConversation.runFileConversion({
    operation: "to_pdf",
    filename: "a",
    sources: [{ attachment: "att_1" }],
  });
  assert.equal(refused.status, "failed");
  assert.equal(refused.status === "failed" ? refused.reason : "", "no_conversation");

  const subject = await collector({ turnAttachments: files });
  for (const name of ["a", "b", "c"]) {
    const report = await subject.runFileConversion({
      operation: "to_pdf",
      filename: name,
      sources: [{ attachment: "att_1" }],
    });
    assert.equal(report.status, "created");
  }
  const fourth = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "d",
    sources: [{ attachment: "att_1" }],
  });
  assert.equal(fourth.status, "failed");
  assert.equal(fourth.status === "failed" ? fourth.reason : "", "too_many_files");
  assert.equal(world.puts.length, 3);
});

test("a storage failure after a conversion leaves a failed card and no object", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });
  world.failNextPut = true;
  const report = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "scan",
    sources: [{ attachment: "att_1" }],
  });
  assert.equal(report.status, "failed");
  assert.equal(JSON.stringify(report).includes(MESSAGE_MARKER), false);
  assert.deepEqual(
    subject.failed.map((entry) => entry.failureCode),
    ["storage_failed"]
  );
});

test("a source that cannot be read asks for another file, not another try", async () => {
  resetWorld();
  const files = await turnFiles();
  files.set("att_4", {
    name: "broken.pdf",
    mediaType: "application/pdf",
    bytes: new TextEncoder().encode("not a pdf"),
  });
  const subject = await collector({ turnAttachments: files });
  const report = await subject.runFileConversion({
    operation: "to_pdf",
    filename: "scan",
    sources: [{ attachment: "att_4" }],
  });
  assert.equal(report.status, "failed");
  assert.deepEqual(
    subject.failed.map((entry) => entry.failureCode),
    ["spec_rejected"]
  );
});

test("fourth review: replaying a conversion on a full answer says unchanged, not too many files", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });
  const calls = ["a", "b", "c"].map((name) => ({
    operation: "to_pdf",
    filename: name,
    sources: [{ attachment: "att_1" }],
  }));
  for (const call of calls) {
    assert.equal((await subject.runFileConversion(call)).status, "created");
  }
  assert.equal((await subject.runFileConversion(calls[0])).status, "unchanged");
  const fourth = await subject.runFileConversion({ ...calls[0], filename: "d" });
  assert.equal(fourth.status === "failed" ? fourth.reason : fourth.status, "too_many_files");
  // A malformed call on a full answer draws no fourth card either.
  await subject.runFileConversion({ operation: "nope" });
  assert.equal(subject.toStreamArtifacts().length, 3);
});

test("eighth review: tool calls made together are run one at a time, with one ordinal each", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });
  const call = (name: string) => ({
    operation: "to_pdf",
    filename: name,
    sources: [{ attachment: "att_1" }],
  });
  // Five at once, as a provider's parallel tool calls arrive: three fit.
  const reports = await Promise.all(
    ["a", "b", "c", "d", "e"].map((name) => subject.runFileConversion(call(name)))
  );
  assert.deepEqual(
    reports.map((report) => report.status),
    ["created", "created", "created", "failed", "failed"]
  );
  assert.deepEqual(
    world.puts.map((put) => put.ordinal),
    [0, 1, 2]
  );
  assert.equal(subject.toStreamArtifacts().length, 3);
});

test("a document placing an attached picture is stored, under the converted-file ceiling", async () => {
  resetWorld();
  const subject = await collector({ turnAttachments: await turnFiles() });
  const report = await subject.run("document", {
    filename: "photo report",
    format: "docx",
    blocks: [
      { type: "heading", level: 1, text: "Inspection" },
      { type: "image", attachment: "att_1", caption: "Front" },
      { type: "image", attachment: "att_3", page: 2, crop: { x: 0, y: 0, width: 1, height: 0.5 } },
    ],
  });
  assert.equal(report.status, "created");
  assert.equal(world.puts.length, 1);
  assert.equal(world.puts[0].format, "docx");

  const missing = await subject.run("document", {
    filename: "x",
    format: "pdf",
    blocks: [{ type: "image", attachment: "att_9" }],
  });
  assert.equal(missing.status, "failed");
  assert.deepEqual(subject.failed.map((entry) => entry.failureCode), ["spec_rejected"]);
});
