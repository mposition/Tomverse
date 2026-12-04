/**
 * The five artifact tools, and the per-turn collector behind them.
 *
 * Policy: docs/policy/generated-artifacts.md sections 3, 4 and 8.
 *
 * One tool per *kind*, not per format. A spreadsheet, a document, a deck, a
 * text file and an archive are five genuinely different things to describe;
 * xlsx and csv are one thing written two ways. So the format is a field on the
 * specification and the tool is chosen by what the model is making -- which is
 * also why adding a format costs a row in `lib/generatedArtifactFormats.ts`
 * and nothing here.
 *
 * Each tool's contract with the model is narrow on purpose: it accepts a
 * *specification* and returns a short report. It never returns bytes, a URL,
 * an object key or the artifact's own id -- everything a model is handed can
 * end up quoted in the answer, and a model that could quote a download link
 * could also invent one.
 *
 * The collector is what makes a tool call survivable. A chat turn can end four
 * ways after a tool has already run (finished, cancelled, failed over to
 * another model, or died mid-stream), and only the first of them writes a
 * message row for the artifact to hang from. So the collector holds what was
 * stored, the route persists it in the message transaction, and every other
 * ending calls `discard()`.
 */

import "server-only";

import { createHash } from "node:crypto";
import { tool } from "ai";
import type { ToolSet } from "ai";

import {
  ARTIFACT_LIMITS,
  admitArchiveSpec,
  admitDocumentBatchSpec,
  admitDocumentSpec,
  admitPresentationSpec,
  admitTextFileSpec,
  admitWorkbookSpecSafely,
  archiveSpecSchema,
  artifactFormat,
  documentBatchSpecSchema,
  isSupportedArtifactFormat,
  documentSpecSchema,
  presentationSpecSchema,
  requireArtifactFormat,
  sanitizeArtifactFilename,
  textFileSpecSchema,
  workbookSpecSchema,
  workbookRevisionToolSchema,
  artifactRevisionOfSchema,
  type ArtifactAdmission,
  type ArtifactFailureCode,
  type ArchiveSpec,
  type ArtifactKind,
  type AuthoredArtifactKind,
  type ChatStreamArtifact,
  type DocumentBatchSpec,
  type DocumentSpec,
  type PresentationSpec,
  type SupportedArtifactFormat,
  type TextFileSpec,
  type WorkbookSpec,
} from "@/lib/generatedArtifactCore";
import {
  ArtifactRenderError,
  renderArchiveArtifact,
  renderDocumentArtifact,
  renderDocumentBatchArtifact,
  renderPresentationArtifact,
  renderSpreadsheetArtifact,
  renderTextArtifact,
  type RenderedArtifact,
} from "@/lib/generatedArtifactRenderers";
import { ArtifactGenerationError } from "@/lib/generatedArtifactXlsx";
import { PdfGenerationError } from "@/lib/generatedArtifactPdf";
import { TextContentError } from "@/lib/generatedArtifactText";
import { prepareFileConversion } from "@/lib/fileConversion";
import { resolveDocumentImages } from "@/lib/documentImages";
import { canonicalWorkbookSpecFor, parseCanonicalWorkbookSpec, reviseCanonicalWorkbook,
  type CanonicalWorkbookSpec } from "@/lib/generatedArtifactWorkbookRevision";
import {
  FILE_CONVERSION_LIMITS,
  FileConversionError,
  admitFileConversionSpec,
  fileConversionSpecSchema,
  type FileConversionSpec,
  type PreparedConversion,
} from "@/lib/fileConversionCore";
import {
  discardStoredArtifacts,
  putArtifactObject,
  type StoredArtifact,
} from "@/lib/generatedArtifactStorage";
import type { ArtifactToolMode } from "@/lib/generatedArtifactToolPolicy";
import type {
  ArtifactToolRejectionCode,
  ArtifactToolRejectionDiagnostics,
} from "@/lib/generatedArtifactRejectionLog";
import { contentFreeErrorMetadata } from "@/lib/providerErrorClassification";

/**
 * The tool name for each kind.
 *
 * Named for what the user asked for rather than for the format, so the model
 * picking a tool is making the same decision the user already made. A model
 * that wants a `.py` file reaches for `create_text_file` with
 * `format: "py"` -- there is no `create_python_file`, and there is no format
 * whose support depends on a tool existing for it.
 */
export const ARTIFACT_TOOL_NAMES = {
  spreadsheet: "create_spreadsheet",
  document: "create_document",
  presentation: "create_presentation",
  text: "create_text_file",
  archive: "create_archive",
} as const satisfies Record<AuthoredArtifactKind, string>;

export const CREATE_SPREADSHEET_TOOL_NAME = ARTIFACT_TOOL_NAMES.spreadsheet;

/**
 * The batch tool, which is not one of the five.
 *
 * It is not keyed by kind because it is not a sixth kind of file: it produces
 * an `archive`, exactly like `create_archive`, from inputs the model does not
 * author. Registered only on a turn that actually carries a Word template, so
 * its schema is not priced into every request and a model with nothing to fill
 * cannot reach for it.
 */
export const CREATE_DOCUMENT_BATCH_TOOL_NAME = "create_document_batch";

/**
 * The conversion tool, which authors nothing.
 *
 * Every other tool here takes content the model writes. This one takes the
 * handles of files the user attached and an instruction -- images into a PDF,
 * PDFs merged or split, pages drawn as images, a table re-saved -- and the
 * application does the rest (lib/fileConversion.ts, policy section 14).
 * Registered only on a turn that carries a file it could read.
 */
export const CONVERT_FILES_TOOL_NAME = "convert_files";

export const ALL_ARTIFACT_TOOL_NAMES: readonly string[] = [
  ...Object.values(ARTIFACT_TOOL_NAMES),
  CREATE_DOCUMENT_BATCH_TOOL_NAME,
  CONVERT_FILES_TOOL_NAME,
];

/**
 * The kind behind a tool name, for a call that never produced a specification.
 *
 * The reverse of `ARTIFACT_TOOL_NAMES`, plus the batch tool, which is not a
 * sixth kind: it delivers an archive. Used only when a call has to be
 * described without anything the model wrote -- a truncated tool call has no
 * admitted format and no filename, and the honest label is the one its kind
 * falls back to.
 */
const ARTIFACT_KIND_BY_TOOL_NAME: Readonly<Record<string, AuthoredArtifactKind>> = {
  ...(Object.fromEntries(
    Object.entries(ARTIFACT_TOOL_NAMES).map(([kind, name]) => [name, kind])
  ) as Record<string, AuthoredArtifactKind>),
  [CREATE_DOCUMENT_BATCH_TOOL_NAME]: "archive",
  // A conversion can end as a PDF, an image, a table or an archive; a call
  // that never produced a specification is labelled as the commonest of them.
  [CONVERT_FILES_TOOL_NAME]: "document",
};

export const artifactKindForToolName = (
  toolName: string
): AuthoredArtifactKind | null => ARTIFACT_KIND_BY_TOOL_NAME[toolName] ?? null;

/**
 * Steps one turn may take when the tools are registered.
 *
 * Four, not two: one for the tool call, one for the answer that follows it,
 * and two of slack for a model that makes a second file (a report and the
 * spreadsheet behind it is an ordinary request, and it is two calls).
 * `maxArtifactsPerMessage` is the real ceiling on how much work that slack can
 * buy -- the step budget only bounds the round trips.
 */
export const GENERATED_ARTIFACT_MAX_STEPS = 4;

/** What a failed call is labelled with when the format never got decided. */
const FALLBACK_FORMAT = {
  spreadsheet: "xlsx",
  document: "docx",
  presentation: "pptx",
  text: "txt",
  archive: "zip",
} as const satisfies Record<AuthoredArtifactKind, string>;

/**
 * What a conversion that failed before it had an output is labelled with.
 *
 * Read from the specification where it says: a refused "these as JPG" draws a
 * JPG card. `to_pdf` is the default because it is the default request.
 */
const conversionFallbackFormat = (
  spec: Partial<FileConversionSpec> | null
): SupportedArtifactFormat => {
  const named = (value: unknown, fallback: string): string =>
    typeof value === "string" && isSupportedArtifactFormat(value) ? value : fallback;
  switch (spec?.operation) {
    case "split_pdf":
      return "zip";
    case "pdf_to_images":
    case "convert_images":
      return named(spec.imageFormat, "png");
    case "convert_spreadsheet":
      return named(spec.targetFormat, "xlsx");
    default:
      return "pdf";
  }
};

/** The template a batch fills. Word only -- there is no other template shape. */
const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** What a batch may read records from: a workbook, or a plain CSV. */
const BATCH_DATA_MEDIA_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
]);

type FailedArtifact = {
  ordinal: number;
  format: SupportedArtifactFormat;
  filename: string;
  mediaType: string;
  failureCode: ArtifactFailureCode;
  modelId: string | null;
};

export type ArtifactToolReport =
  | {
      status: "created";
      filename: string;
      format: SupportedArtifactFormat;
      /** Human-readable size of the work, e.g. "2 worksheets, 40 rows". */
      parts: string;
      /** Restates the delivery rule at the moment the model is most likely to break it. */
      note: string;
    }
  | { status: "unchanged"; filename: string; parts?: string; note: string }
  | { status: "sign_in_required"; note: string }
  | { status: "failed"; reason: string; note: string };

/**
 * Every specification any tool can admit.
 *
 * A union rather than a generic, because the point of the table below is that
 * `run()` never learns which member it has: it admits, renders, describes and
 * stores through the same four calls whatever the model asked for.
 */
type ArtifactSpec =
  | WorkbookSpec
  | DocumentSpec
  | PresentationSpec
  | TextFileSpec
  | ArchiveSpec;

/**
 * Everything one kind needs, so `run()` has no per-kind branch in it.
 *
 * `admit` re-checks the input the provider already saw a schema for, `render`
 * turns an admitted specification into bytes, and `describe` says how much was
 * in it. Adding a kind is adding a row; the lifecycle around it -- idempotency,
 * ordinals, storage, failure recording, logging -- is written once.
 */
type KindHandler = {
  admit(input: unknown): ArtifactAdmission<ArtifactSpec>;
  render(spec: ArtifactSpec): RenderedArtifact;
  describe(spec: ArtifactSpec): string;
  /** What the provider is told the tool is for. */
  description: string;
};

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

const HANDLERS: Record<AuthoredArtifactKind, KindHandler> = {
  spreadsheet: {
    admit: admitWorkbookSpecSafely,
    render: renderSpreadsheetArtifact,
    describe: (spec: WorkbookSpec) =>
      `${plural(spec.worksheets.length, "worksheet")}, ` +
      plural(
        spec.worksheets.reduce((total, sheet) => total + sheet.rows.length + (sheet.totalRow ? 1 : 0), 0),
        "row"
      ),
    description:
      "Attach an .xlsx or .csv spreadsheet from structured data. Put detail rows in rows. " +
      "For totals, supply totalRow and set total:'sum' on additive number columns " +
      "with numeric or blank inputs. The app writes SUM in XLSX. Check derived " +
      "values (e.g. revenue minus cost gives profit) in every row and the total. " +
      "Never write file bytes, base64 or a download link.",
  },
  document: {
    admit: admitDocumentSpec,
    render: renderDocumentArtifact,
    describe: (spec: DocumentSpec) => plural(spec.blocks.length, "block"),
    description:
      "Create a real, downloadable document (.docx, .pdf, .md or .txt) and " +
      "attach it to your reply. Use this for reports, letters, summaries, " +
      "proposals and any prose document the user wants as a file. You supply " +
      "the content as a flow of blocks (headings, paragraphs, lists, tables, " +
      "quotes, code); the application writes the file. Match every heading and " +
      "table caption to the full time span and scope of the content below it. " +
      "For example, a schedule with first-day, first-week and first-month rows " +
      "needs a first-month heading, not a first-week heading; if the user asks " +
      "for only the first week, keep the rows within that week. For PDF amount or numeric " +
      "table columns, set pdfNumberColumns to their zero-based indices and supply " +
      "numeric cells as numbers for grouped, right-aligned display. Keep identifiers " +
      "and exact authored strings as strings. Name every numeric column's unit " +
      "in its header -- for a change column, whether it is a percent change (%) " +
      "or a point change (%p) -- and write changes with their sign (+3, -1). " +
      "For an index, state its base period and base value (for example " +
      "2024 Q1 = 100) in a paragraph below the table. For PDF tables, set " +
      "pdfColumnWeights to match the content: give description columns more " +
      "space than short item labels and amounts (for example [1, 4, 1]). An image " +
      "block places a picture from a file attached to this message -- a photo, " +
      "or a figure on a page of an attached PDF -- by handle, page and the crop " +
      "you read off the page; .docx and .pdf show it. Never write file " +
      "bytes, base64 or a download link yourself.",
  },
  presentation: {
    admit: admitPresentationSpec,
    render: renderPresentationArtifact,
    describe: (spec: PresentationSpec) => plural(spec.slides.length, "slide"),
    description:
      "Attach a downloadable PowerPoint (.pptx) when asked for slides. Check the requested " +
      "slide count before calling. Omit deckNumber for one deck. Corrections reuse the same " +
      "number, including the default of 1, and replace the earlier draft in this reply. " +
      "Use distinct numbers only when asked for separate decks. In the reply give each " +
      "filename, slide count and difference; identify the final version when applicable. " +
      "Use one short idea per bullet, with no slide carrying far more than the others. " +
      "Shorten the overview to fit a fixed count. For business-plan examples cover initial budget, " +
      "monthly revenue and costs, break-even and weekly milestones. Use one 'item: amount' bullet " +
      "per line ending in the total, and a short timeline ('Week 1-2: milestone'); " +
      "never pack them into one long sentence. Use separate slides when space allows. " +
      "Separate variable costs (a share of revenue) " +
      "and fixed costs, compute break-even revenue as fixed costs / (1 - " +
      "variable cost ratio) rather than reusing total costs, and show the cost " +
      "assumptions and that formula on the break-even slide. " +
      "Deliver what each slide title promises: a title naming risks lists each main risk " +
      "with its response ('risk: response'). " +
      "Label hypothetical figures as illustrative assumptions, keep their " +
      "arithmetic consistent and never present them as the user's actual figures. " +
      "Never write file bytes, base64 or a download link yourself.",
  },
  text: {
    admit: admitTextFileSpec,
    render: renderTextArtifact,
    describe: (spec: TextFileSpec) =>
      plural(spec.content.split("\n").length, "line"),
    description:
      "Create a real, downloadable text file and attach it to your reply. " +
      "This covers source code and structured text: json, yaml, xml, sql, " +
      "html, svg, css, and language files such as py, ts, tsx, js, go, rs, " +
      "java, sh and many more. You author the file's exact text; the " +
      "application stores it and gives the user a download. Use this instead " +
      "of a long code block whenever the user asks for a file. Never write " +
      "base64 or a download link yourself.",
  },
  archive: {
    admit: admitArchiveSpec,
    render: renderArchiveArtifact,
    describe: (spec: ArchiveSpec) => plural(spec.entries.length, "entry"),
    description:
      "Create a real, downloadable .zip archive of several files and attach " +
      "it to your reply. Use this whenever the user asks for more than one " +
      "file -- a project, a starter, a set of reports. Each entry is either " +
      "an authored text file (`path`, `format`, `content`) or a document the " +
      "application renders for you (`path`, `documentFormat` such as docx or " +
      "pdf, and `blocks`). One archive may hold up to " +
      `${ARTIFACT_LIMITS.maxArchiveEntries} entries and counts as ONE of the ` +
      `${ARTIFACT_LIMITS.maxArtifactsPerMessage} files an answer may attach, ` +
      "so this is how you deliver ten documents at once. Never write file " +
      "bytes, base64 or a download link yourself.",
  },
};

/**
 * Which failure the user's card should name.
 *
 * The distinction that earns its keep is "too big" against "broken": one has
 * an obvious next request (a smaller file) and the other does not, and the
 * card's copy differs accordingly.
 */
/**
 * The card a failed conversion draws.
 *
 * Three answers, by what the user can do next: ask for less (`limit_exceeded`),
 * ask differently or attach the right file (`spec_rejected`), or nothing but
 * try again (`generation_failed`).
 */
const conversionFailureCode = (error: FileConversionError): ArtifactFailureCode => {
  switch (error.code) {
    case "OUTPUT_TOO_LARGE":
    case "TOO_MANY_PAGES":
      return "limit_exceeded";
    case "SOURCE_MISSING":
    case "SOURCE_TYPE":
    case "PAGES_INVALID":
    case "PDF_ENCRYPTED":
    // A file that cannot be read will not read on a second attempt either:
    // what helps is a different file, which is what this card says.
    case "PDF_UNREADABLE":
    case "IMAGE_UNREADABLE":
    case "SPREADSHEET_UNREADABLE":
    case "OFFICE_UNREADABLE":
      return "spec_rejected";
    default:
      return "generation_failed";
  }
};

const renderFailureCode = (error: unknown): ArtifactFailureCode => {
  if (error instanceof ArtifactRenderError) {
    return error.code === "OUTPUT_TOO_LARGE" ? "limit_exceeded" : "generation_failed";
  }
  if (error instanceof ArtifactGenerationError) {
    return error.code === "OUTPUT_TOO_LARGE" ? "limit_exceeded" : "generation_failed";
  }
  // A model wrote malformed JSON, YAML or XML. Rejected content, not a broken
  // generator -- and the model can fix it on a second attempt.
  if (error instanceof TextContentError) return "spec_rejected";
  if (error instanceof PdfGenerationError) return "generation_failed";
  if (error instanceof FileConversionError) return conversionFailureCode(error);
  return "generation_failed";
};

export type GeneratedArtifactCollectorOptions = {
  mode: ArtifactToolMode;
  userId: string | null;
  conversationId: string | null;
  /** Reported per artifact so a comparison turn attributes each file correctly. */
  modelId: string;
  traceId: string;
  revisionEnabled?: boolean;
  revisionSources?: ReadonlyMap<string, ArtifactRevisionSource>;
  /**
   * Announces that generation has started, as an out-of-band stream chunk.
   *
   * Optional because the collector is also driven directly by tests and by
   * the guest path, neither of which has a stream controller. Called once per
   * accepted specification, before any work, so the status is shown while it
   * is still true.
   */
  emitProgress?: (format: SupportedArtifactFormat) => void;
  /**
   * The files the user attached to the turn being answered, by opaque handle.
   *
   * Resolved and ownership-checked by the request layer before the collector
   * exists, which is the only reason a handle is safe to give a model: it
   * addresses this map and nothing else. Read by the batch tool and by
   * `convert_files`. Empty on a turn with no attachments, which is almost all of
   * them.
   */
  turnAttachments?: ReadonlyMap<
    string,
    { name: string; mediaType: string; bytes: Uint8Array }
  >;
  /**
   * Handles the system block listed whose bytes this request could not read
   * (a stored file that is gone), by display name.
   *
   * The model was told the file is here, so a tool that cannot find it must
   * not answer "nothing is attached" -- the model repeats that to the user,
   * who did attach it. A call naming one of these is refused with what
   * actually happened.
   */
  unreadTurnAttachments?: ReadonlyMap<string, string>;
  /** Injectable so a test can assert the date folder in a batch path. */
  now?: Date;
  /** Receives raw input; its diagnostic output must contain metadata only. */
  noteRejection?: (
    toolCallId: string | undefined,
    toolName: string,
    input: unknown,
    rejectionCode: ArtifactToolRejectionCode,
    diagnostics?: ArtifactToolRejectionDiagnostics
  ) => void;
};

/** Server-only receipt for a source attached to the latest turn. */
export type ArtifactRevisionSource = {
  sourceArtifactId: string | null;
  lineageId: string;
  canonicalSpec: unknown;
};

/**
 * Everything one turn's tool calls produced.
 *
 * `modelId` is mutable because a hard fallback replaces the model mid-turn:
 * the file was produced by whichever model actually called the tool, and
 * attributing it to the one the request was addressed to would put another
 * model's name on another model's work.
 */
export class GeneratedArtifactCollector {
  private readonly seenSpecHashes = new Map<string, StoredArtifact | FailedArtifact>();
  private readonly storedArtifacts: StoredArtifact[] = [];
  private readonly failedArtifacts: FailedArtifact[] = [];
  private readonly presentationDecks = new Map<number, { artifact: StoredArtifact; parts: string }>();
  private nextOrdinal = 0;
  private invocations = 0;
  /** Artifact tool calls the model began and the turn never ran (`turn_incomplete`). */
  private abandonedInvocations = 0;
  private modelId: string;
  /**
   * The tail of the calls this answer has made, run one at a time.
   *
   * A provider may ask for several tools in one step, and the SDK runs them
   * together. Every call reads the per-answer ceiling and takes the next
   * ordinal *before* its first await and writes them *after* its last, so two
   * calls in flight could both pass the ceiling and store under one ordinal --
   * and the second row is then dropped by the (messageId, ordinal) index,
   * leaving a card whose download fails. Queuing them costs nothing a user
   * could see: the files are made one after another either way.
   */
  private tail: Promise<unknown> = Promise.resolve();

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => undefined);
    return next;
  }

  constructor(private readonly options: GeneratedArtifactCollectorOptions) {
    this.modelId = options.modelId;
  }

  get revisionEnabled(): boolean { return this.options.revisionEnabled === true; }

  /** Called when a fallback swapped the model that is answering. */
  setModelId(modelId: string) {
    this.modelId = modelId;
  }

  get stored(): StoredArtifact[] {
    return this.storedArtifacts;
  }

  get failed(): FailedArtifact[] {
    return this.failedArtifacts;
  }

  get isEmpty(): boolean {
    return this.storedArtifacts.length === 0 && this.failedArtifacts.length === 0;
  }

  /**
   * Whether the model called a tool at all, however that call ended.
   *
   * Distinct from `isEmpty`, and the distinction matters exactly once: a call
   * this collector refused without recording anything (no conversation to
   * attach to, one file too many) still put a tool call and a tool result into
   * the provider's response messages. The route reads this to decide whether
   * those messages are safe to store for replay -- see
   * `serializeProviderResponseMessages`.
   *
   * A call that was cut off before it ran counts too, and for a sharper
   * reason: the response messages then carry a tool call the provider never
   * finished writing. Replaying a half-written `tool_use` on a later turn is
   * a request the provider rejects, so the truncated turn must not leave one
   * behind.
   */
  get wasInvoked(): boolean {
    return this.invocations > 0 || this.abandonedInvocations > 0;
  }

  /**
   * What the client is told.
   *
   * Built from the collector rather than from the database, because a guest
   * turn and a failed turn have no rows and still have something to say. Every
   * field here is in the `ChatStreamArtifact` allowlist; nothing else can get
   * out through this method.
   */
  toStreamArtifacts(): ChatStreamArtifact[] {
    return [
      ...this.storedArtifacts.map(
        (artifact): ChatStreamArtifact => ({
          id: artifact.id,
          ordinal: artifact.ordinal,
          format: artifact.format,
          filename: artifact.filename,
          mediaType: artifact.mediaType,
          byteSize: artifact.byteSize,
          status: "ready",
          ...(artifact.parentArtifactId !== undefined ? { parentArtifactId: artifact.parentArtifactId } : {}),
          ...(artifact.lineageId ? { lineageId: artifact.lineageId } : {}),
          ...(artifact.modelId ? { modelId: artifact.modelId } : {}),
        })
      ),
      ...this.failedArtifacts.map(
        (artifact): ChatStreamArtifact => ({
          // A failed artifact has no row while the turn is still streaming, so
          // the id is synthetic and names the position rather than a record.
          // The card it draws has no download button, so there is nothing for
          // an id to address.
          id: `pending:${artifact.ordinal}`,
          ordinal: artifact.ordinal,
          format: artifact.format,
          filename: artifact.filename,
          mediaType: artifact.mediaType,
          byteSize: 0,
          status:
            artifact.failureCode === "sign_in_required" ? "blocked" : "failed",
          failureCode: artifact.failureCode,
          ...(artifact.modelId ? { modelId: artifact.modelId } : {}),
        })
      ),
    ].sort((left, right) => left.ordinal - right.ordinal);
  }

  /**
   * The same list, re-pointed at the rows that were just written.
   *
   * A failed artifact gets a real id once its row exists, so the card the user
   * sees after a reload and the card they saw while it streamed are the same
   * card. Matching is by ordinal, which is exactly what the unique index is
   * on.
   */
  withPersistedIds(rows: Array<{ id: string; ordinal: number; parentArtifactId?: string | null; lineageId?: string | null }>): ChatStreamArtifact[] {
    const byOrdinal = new Map(rows.map((row) => [row.ordinal, row]));
    return this.toStreamArtifacts().map((artifact) => {
      const persisted = byOrdinal.get(artifact.ordinal);
      if (!persisted) return artifact;
      // Persistence may have dropped an unverifiable edge or disabled metadata.
      // The final card must describe the committed row, just as a reload does.
      const card: ChatStreamArtifact = { ...artifact, id: persisted.id };
      delete card.parentArtifactId;
      delete card.lineageId;
      return { ...card,
        ...(persisted.lineageId ? { lineageId: persisted.lineageId, parentArtifactId: persisted.parentArtifactId ?? null } : {}) };
    });
  }

  /** Reclaims the objects this turn stored. Used by every non-persisting exit. */
  discard(): Promise<void> {
    return this.exclusive(async () => {
      if (this.storedArtifacts.length === 0) return;
      const toDiscard = this.storedArtifacts.splice(0, this.storedArtifacts.length);
      this.seenSpecHashes.clear();
      this.presentationDecks.clear();
      await discardStoredArtifacts(toDiscard);
    });
  }

  /**
   * Records the files a truncated turn began and never made.
   *
   * Called once, at the end of a turn the provider ended with `length`, with
   * the calls `ArtifactToolCallTracker` saw start and never saw execute
   * (lib/generatedArtifactTurnTracker.ts). Without it the answer ends on "I
   * will now create the web page:" and nothing follows -- policy section 1:
   * if the app did not make the file, it says so.
   *
   * Three things it deliberately does not do:
   *
   *   * it does not read the partial input. A truncated specification is
   *     half-written JSON; the card is labelled from the tool's kind, exactly
   *     as any other call that never produced an admitted format is.
   *   * it does not raise the per-answer ceiling. Three top-level files is
   *     three, and a call that would be the fourth card is counted as a call
   *     and left uncarded rather than allowed to exceed it.
   *   * it does not touch a call the collector already answered. The tracker
   *     has already removed everything that reached `execute`, so a file that
   *     failed, succeeded or was refused for sign-in keeps its own single
   *     card.
   *
   * Returns how many cards were added, for the caller's log.
   */
  recordIncompleteToolCalls(
    calls: readonly { toolName: string }[]
  ): number {
    const recorded: SupportedArtifactFormat[] = [];
    const abandoned: string[] = [];
    for (const call of calls) {
      const kind = artifactKindForToolName(call.toolName);
      // A name this build does not register. Never a generated file, and the
      // native search tools are the reason the check is here at all.
      if (!kind) continue;
      this.abandonedInvocations += 1;
      abandoned.push(call.toolName);
      if (
        this.storedArtifacts.length + this.failedArtifacts.length >=
        ARTIFACT_LIMITS.maxArtifactsPerMessage
      ) {
        continue;
      }
      const format =
        call.toolName === CONVERT_FILES_TOOL_NAME
          ? conversionFallbackFormat(null)
          : FALLBACK_FORMAT[kind];
      this.recordFailure(
        sanitizeArtifactFilename("generated", format),
        format,
        "turn_incomplete",
        null
      );
      recorded.push(format);
    }

    if (abandoned.length > 0) {
      // Tool names only: everything here is this application's own
      // vocabulary, and none of it is the model's partial input.
      console.warn(
        JSON.stringify({
          event: "generated_artifact_turn_incomplete",
          traceId: this.options.traceId,
          conversationId: this.options.conversationId,
          modelId: this.modelId,
          tools: abandoned,
          carded: recorded.length,
          timestamp: new Date().toISOString(),
        })
      );
    }

    return recorded.length;
  }

  private recordFailure(
    filename: string,
    format: SupportedArtifactFormat,
    failureCode: ArtifactFailureCode,
    specHash: string | null
  ): FailedArtifact {
    const entry: FailedArtifact = {
      ordinal: this.nextOrdinal,
      format,
      filename,
      mediaType: requireArtifactFormat(format).mediaType,
      failureCode,
      modelId: this.modelId,
    };
    this.nextOrdinal += 1;
    this.failedArtifacts.push(entry);
    if (specHash) this.seenSpecHashes.set(specHash, entry);
    return entry;
  }

  /**
   * The first of these handles that was listed to the model but could not be
   * read, with what to tell it instead of "there is no such file".
   */
  private unreadAttachment(handles: readonly string[]): string | null {
    const unread = this.options.unreadTurnAttachments;
    if (!unread?.size) return null;
    const handle = handles.find((candidate) => unread.has(candidate));
    if (!handle) return null;
    return (
      `${handle} ("${unread.get(handle)}") IS attached to this message, but the ` +
      "server could not read it: the stored copy is no longer available. Tell " +
      "the user that this file could not be opened and ask them to upload it " +
      "again as a new attachment. Do not say they did not attach it."
    );
  }

  private noteRejection(
    toolCallId: string | undefined,
    toolName: string,
    input: unknown,
    rejectionCode: ArtifactToolRejectionCode,
    failure?: string
  ): void {
    // Counts and a fixed code only: which files, and what was in them, never
    // reach a log line.
    // Only on a turn with files: "0 of 0" says nothing.
    const read = this.options.turnAttachments?.size ?? 0;
    const listed = read + (this.options.unreadTurnAttachments?.size ?? 0);
    const diagnostics: ArtifactToolRejectionDiagnostics = {
      ...(failure ? { failure } : {}),
      ...(listed > 0 ? { listedAttachments: listed, readAttachments: read } : {}),
    };
    try {
      void Promise.resolve(
        this.options.noteRejection?.(toolCallId, toolName, input, rejectionCode, diagnostics)
      ).catch(() => undefined);
    } catch {
      // Diagnostics are best-effort; preserve the rejection report and card.
    }
  }

  /**
   * The format a *rejected* call should be labelled with.
   *
   * Read back off the raw input when it named one this kind actually has, so a
   * failed `.pdf` request draws a PDF card rather than a Word one. A rejected
   * specification is untrusted by definition, hence the membership check
   * rather than a cast.
   */
  private failureFormat(
    kind: AuthoredArtifactKind,
    rawInput: unknown
  ): SupportedArtifactFormat {
    const requested =
      rawInput && typeof rawInput === "object"
        ? (rawInput as Record<string, unknown>).format
        : undefined;
    if (typeof requested === "string") {
      const descriptor = artifactFormat(requested);
      if (descriptor && descriptor.kind === kind) return requested;
    }
    return FALLBACK_FORMAT[kind];
  }

  /**
   * One tool call, whichever tool it was.
   *
   * Idempotent on the specification, not on the call: a provider that replays
   * an identical tool call (a retried step, a duplicated stream frame) gets
   * `unchanged` and the turn keeps one file. A different specification normally
   * creates a new file. The presentation tool can replace its own staged deck
   * within this answer (policy section 9).
   */
  run(
    kind: AuthoredArtifactKind,
    rawInput: unknown,
    toolCallId?: string
  ): Promise<ArtifactToolReport> {
    return this.exclusive(() => this.runAuthored(kind, rawInput, toolCallId));
  }

  private async runAuthored(
    kind: AuthoredArtifactKind,
    rawInput: unknown,
    toolCallId?: string
  ): Promise<ArtifactToolReport> {
    this.invocations += 1;
    const handler = HANDLERS[kind];

    if (this.options.mode === "sign_in_required") {
      const format = this.failureFormat(kind, rawInput);
      const requestedName =
        rawInput && typeof rawInput === "object"
          ? (rawInput as Record<string, unknown>).filename
          : undefined;
      const filename = sanitizeArtifactFilename(
        typeof requestedName === "string" ? requestedName : "generated",
        format
      );
      this.recordFailure(filename, format, "sign_in_required", null);
      return {
        status: "sign_in_required",
        note:
          "File generation requires a signed-in account. Tell the user that, " +
          "briefly. Do not write the contents as a table, as code, or as a link.",
      };
    }

    if (!this.options.userId || !this.options.conversationId) {
      // Nothing to attach the file to. Reported rather than thrown so the turn
      // still produces an answer.
      return {
        status: "failed",
        reason: "no_conversation",
        note: "The file could not be attached to this conversation. Say so.",
      };
    }

    const rawDeckNumber = rawInput && typeof rawInput === "object"
      ? (rawInput as Record<string, unknown>).deckNumber
      : undefined;
    const deck = kind === "presentation"
      ? presentationSpecSchema.shape.deckNumber.safeParse(rawDeckNumber)
      : undefined;
    const deckNumber = deck?.success ? deck.data ?? 1 : undefined;
    const previousDeck = deckNumber === undefined ? undefined : this.presentationDecks.get(deckNumber);

    if (
      !previousDeck && this.storedArtifacts.length + this.failedArtifacts.length >=
      ARTIFACT_LIMITS.maxArtifactsPerMessage
    ) {
      return {
        status: "failed",
        reason: "too_many_files",
        note:
          `This answer already has ${ARTIFACT_LIMITS.maxArtifactsPerMessage} ` +
          "top-level files, which is the limit. It is not a limit on how many " +
          "documents you can deliver: put them in one archive instead, which " +
          `holds up to ${ARTIFACT_LIMITS.maxArchiveEntries} files.`,
      };
    }

    let admittedInput = rawInput;
    let revisionSource: ArtifactRevisionSource | undefined;
    let revisionRejection: string | null = null;
    if (this.revisionEnabled && rawInput && typeof rawInput === "object") {
      const raw = rawInput as Record<string, unknown>;
      if (raw.revisionOf !== undefined || raw.cellUpdates !== undefined) {
        const handle = artifactRevisionOfSchema.safeParse(raw.revisionOf);
        if (!handle.success || !this.options.turnAttachments?.has(handle.data)) {
          revisionRejection = "A revision must name a readable source attached to this turn by its att_1 handle.";
        } else {
          revisionSource = this.options.revisionSources?.get(handle.data);
          if (!revisionSource) revisionRejection = "The named attachment is not a generated-file revision source in this conversation.";
          else {
            const { revisionOf: _source, ...withoutSource } = raw;
            void _source;
            admittedInput = withoutSource;
            const workbook = parseCanonicalWorkbookSpec(revisionSource.canonicalSpec);
            if (kind === "spreadsheet" && workbook) {
              const parsed = workbookRevisionToolSchema.safeParse(raw);
              if (!parsed.success || !parsed.data.cellUpdates || parsed.data.worksheets !== undefined || parsed.data.format !== "xlsx") {
                revisionRejection = "For an XLSX revision, omit worksheets and provide revisionOf plus only the changed data cells in cellUpdates.";
              } else {
                try { admittedInput = reviseCanonicalWorkbook(workbook, parsed.data.filename, parsed.data.cellUpdates); }
                catch { revisionRejection = "Cell updates must name distinct editable cells and preserve numeric inputs to SUM totals; the source was not changed."; }
              }
            } else if (raw.cellUpdates !== undefined) {
              revisionRejection = "Cell updates require an attached XLSX source with a supported workbook specification.";
            }
          }
        }
      }
    }
    const admission: ArtifactAdmission<ArtifactSpec> = revisionRejection
      ? { ok: false, code: "SCHEMA_INVALID", detail: revisionRejection }
      : handler.admit(admittedInput);
    if (!admission.ok) {
      const format = this.failureFormat(kind, rawInput);
      const rejectionCode =
        admission.code === "TOO_MANY_CELLS" ||
        admission.code === "ARCHIVE_TOO_LARGE" ||
        admission.code === "OUTPUT_TOO_LARGE"
          ? "limit_exceeded"
          : "spec_rejected";
      this.noteRejection(
        toolCallId,
        ARTIFACT_TOOL_NAMES[kind],
        rawInput,
        rejectionCode
      );
      if (!previousDeck) {
        this.recordFailure(sanitizeArtifactFilename("generated", format), format, rejectionCode, null);
      }
      return {
        status: "failed",
        reason: admission.detail.slice(0, 300),
        note: previousDeck
          ? `The update failed. ${previousDeck.artifact.filename} (${previousDeck.parts}) remains attached.`
          : "The file was not created. Tell the user what went wrong and offer a " +
            "smaller or corrected version. Do not describe a file that does not exist.",
      };
    }

    const spec = admission.spec;
    const format: SupportedArtifactFormat = spec.format;
    const filename = sanitizeArtifactFilename(spec.filename, format);

    // The hash covers the normalised specification and the resolved name, so
    // two calls that differ only in a character the sanitiser removes are one
    // file rather than two.
    const specHash = createHash("sha256")
      .update(JSON.stringify({ kind, ...spec, filename, deckNumber,
        ...(revisionSource ? { revision: [revisionSource.lineageId, revisionSource.sourceArtifactId] } : {}) }))
      .digest("hex");

    const already = this.seenSpecHashes.get(specHash);
    if (already && previousDeck) {
      return {
        status: "unchanged",
        filename: previousDeck.artifact.filename,
        parts: previousDeck.parts,
        note: "This deck is already attached in its current version. Describe the attached file.",
      };
    }
    if (already && deckNumber === undefined) {
      return {
        status: "unchanged",
        filename: already.filename,
        note:
          "That exact file was already created for this answer. Do not call the " +
          "tool again for it; just describe it.",
      };
    }

    // A document that places the user's pictures resolves them first, from
    // this turn's own files, and may then be as large as a converted file.
    const placesPictures =
      kind === "document" &&
      (spec as DocumentSpec).blocks.some((block) => block.type === "image");
    const unreadPicture = placesPictures
      ? this.unreadAttachment(
          (spec as DocumentSpec).blocks.flatMap((block) =>
            block.type === "image" ? [block.attachment] : []
          )
        )
      : null;
    if (unreadPicture) {
      this.noteRejection(
        toolCallId,
        ARTIFACT_TOOL_NAMES[kind],
        rawInput,
        "spec_rejected",
        "SOURCE_UNREAD"
      );
      this.recordFailure(filename, format, "generation_failed", null);
      return {
        status: "failed",
        reason: unreadPicture,
        note: "The file was not created. Do not describe a file that does not exist.",
      };
    }
    return this.renderAndStore({
      kind,
      format,
      filename,
      specHash,
      deckNumber,
      ...(revisionSource ? { parentArtifactId: revisionSource.sourceArtifactId, lineageId: revisionSource.lineageId } : {}),
      ...(this.revisionEnabled && kind === "spreadsheet" && format === "xlsx"
        ? { canonicalSpec: canonicalWorkbookSpecFor({ ...(spec as WorkbookSpec), filename },
          parseCanonicalWorkbookSpec(revisionSource?.canonicalSpec)?.fidelity) ?? undefined } : {}),
      ...(placesPictures ? { maxBytes: ARTIFACT_LIMITS.maxConvertedOutputBytes } : {}),
      render: placesPictures
        ? async () =>
            renderDocumentArtifact(
              spec as DocumentSpec,
              await resolveDocumentImages(
                spec as DocumentSpec,
                this.options.turnAttachments ?? new Map()
              )
            )
        : () => handler.render(spec),
      describe: () => handler.describe(spec),
    });
  }

  /**
   * `create_document_batch`: one archive, one document per spreadsheet row.
   *
   * Shares the whole lifecycle above -- the per-answer ceiling, the ordinal,
   * the idempotency hash, storage, failure recording -- and differs only in
   * where the bytes come from. The model supplies two opaque handles and a
   * naming rule; the files themselves are the user's own, resolved before this
   * collector was constructed.
   */
  runDocumentBatch(
    rawInput: unknown,
    toolCallId?: string
  ): Promise<ArtifactToolReport> {
    return this.exclusive(() => this.runDocumentBatchNow(rawInput, toolCallId));
  }

  private async runDocumentBatchNow(
    rawInput: unknown,
    toolCallId?: string
  ): Promise<ArtifactToolReport> {
    this.invocations += 1;

    if (this.options.mode === "sign_in_required") {
      const filename = sanitizeArtifactFilename("documents", "zip");
      this.recordFailure(filename, "zip", "sign_in_required", null);
      return {
        status: "sign_in_required",
        note:
          "File generation requires a signed-in account. Tell the user that, " +
          "briefly. Do not write the contents as a table, as code, or as a link.",
      };
    }
    if (!this.options.userId || !this.options.conversationId) {
      return {
        status: "failed",
        reason: "no_conversation",
        note: "The file could not be attached to this conversation. Say so.",
      };
    }
    if (
      this.storedArtifacts.length + this.failedArtifacts.length >=
      ARTIFACT_LIMITS.maxArtifactsPerMessage
    ) {
      return {
        status: "failed",
        reason: "too_many_files",
        note:
          `This answer already has ${ARTIFACT_LIMITS.maxArtifactsPerMessage} files. ` +
          "That is the limit on top-level files, not on documents: one archive " +
          "can hold up to " +
          `${ARTIFACT_LIMITS.maxArchiveEntries} of them.`,
      };
    }

    const admission = admitDocumentBatchSpec(rawInput);
    if (!admission.ok) {
      this.noteRejection(
        toolCallId,
        CREATE_DOCUMENT_BATCH_TOOL_NAME,
        rawInput,
        "spec_rejected"
      );
      this.recordFailure(
        sanitizeArtifactFilename("documents", "zip"),
        "zip",
        "spec_rejected",
        null
      );
      return {
        status: "failed",
        reason: admission.detail.slice(0, 300),
        note:
          "The files were not created. Tell the user what went wrong. Do not " +
          "describe files that do not exist.",
      };
    }

    const spec: DocumentBatchSpec = admission.spec;
    const unreadSource = this.unreadAttachment([spec.templateAttachment, spec.dataAttachment]);
    if (unreadSource) {
      this.noteRejection(
        toolCallId,
        CREATE_DOCUMENT_BATCH_TOOL_NAME,
        rawInput,
        "spec_rejected",
        "SOURCE_UNREAD"
      );
      this.recordFailure(
        sanitizeArtifactFilename(spec.filename, "zip"),
        "zip",
        "generation_failed",
        null
      );
      return {
        status: "failed",
        reason: unreadSource,
        note: "The files were not created. Do not describe files that do not exist.",
      };
    }
    const attachments = this.options.turnAttachments;
    const template = attachments?.get(spec.templateAttachment);
    const data = attachments?.get(spec.dataAttachment);
    const missing = !template
      ? spec.templateAttachment
      : !data
        ? spec.dataAttachment
        : null;
    if (missing || !template || !data) {
      const available = attachments ? Array.from(attachments.keys()) : [];
      this.noteRejection(
        toolCallId,
        CREATE_DOCUMENT_BATCH_TOOL_NAME,
        rawInput,
        "spec_rejected"
      );
      this.recordFailure(
        sanitizeArtifactFilename(spec.filename, "zip"),
        "zip",
        "spec_rejected",
        null
      );
      return {
        status: "failed",
        reason: `attachment_not_on_turn:${missing}`,
        note:
          `There is no file called ${missing} on this message. ` +
          (available.length
            ? `The files attached here are: ${available.join(", ")}. `
            : "No files are attached to this message. ") +
          "Ask the user to attach the template and the data, and do not invent a file.",
      };
    }
    if (template.mediaType !== DOCX_MEDIA_TYPE) {
      this.noteRejection(
        toolCallId,
        CREATE_DOCUMENT_BATCH_TOOL_NAME,
        rawInput,
        "spec_rejected"
      );
      this.recordFailure(
        sanitizeArtifactFilename(spec.filename, "zip"),
        "zip",
        "spec_rejected",
        null
      );
      return {
        status: "failed",
        reason: "template_not_docx",
        note:
          `${spec.templateAttachment} ("${template.name}") is not a Word document. ` +
          "The template has to be a .docx file. Say so.",
      };
    }
    if (!BATCH_DATA_MEDIA_TYPES.has(data.mediaType)) {
      this.noteRejection(
        toolCallId,
        CREATE_DOCUMENT_BATCH_TOOL_NAME,
        rawInput,
        "spec_rejected"
      );
      this.recordFailure(
        sanitizeArtifactFilename(spec.filename, "zip"),
        "zip",
        "spec_rejected",
        null
      );
      return {
        status: "failed",
        reason: "data_not_tabular",
        note:
          `${spec.dataAttachment} ("${data.name}") is not a spreadsheet. ` +
          "The data has to be an .xlsx or a .csv with one row per document. Say so.",
      };
    }

    const filename = sanitizeArtifactFilename(spec.filename, "zip");
    const specHash = createHash("sha256")
      .update(
        JSON.stringify({
          kind: "documentBatch",
          ...spec,
          filename,
          template: template.name,
          data: data.name,
        })
      )
      .digest("hex");
    const already = this.seenSpecHashes.get(specHash);
    if (already) {
      return {
        status: "unchanged",
        filename: already.filename,
        note:
          "That exact archive was already created for this answer. Do not call " +
          "the tool again for it; just describe it.",
      };
    }

    let entryCount = 0;
    let sheetName = "";
    return this.renderAndStore({
      kind: "archive",
      format: "zip",
      filename,
      specHash,
      render: () => {
        const rendered = renderDocumentBatchArtifact(spec, {
          templateBytes: template.bytes,
          dataBytes: data.bytes,
          dataMediaType: data.mediaType,
          ...(this.options.now ? { now: this.options.now } : {}),
        });
        entryCount = rendered.entryCount;
        sheetName = rendered.sheetName;
        return rendered;
      },
      describe: () =>
        `${plural(entryCount, "document")} from "${sheetName}"`,
      createdNote:
        "The archive is attached to your message and the user has a download " +
        "button. Say how many documents it contains and where they came from, " +
        "in one or two sentences. Do not list every file and do not write a link.",
    });
  }

  /**
   * `convert_files`: a file made from the files the user attached.
   *
   * Shares the lifecycle of every other tool -- the per-answer ceiling, the
   * ordinal, the idempotency hash, storage, failure recording -- and differs in
   * two ways. The bytes come from the user's own attachments rather than from
   * anything the model wrote, and the output's format is only known once those
   * files have been looked at, which is why the conversion is prepared before
   * it is rendered.
   */
  runFileConversion(
    rawInput: unknown,
    toolCallId?: string
  ): Promise<ArtifactToolReport> {
    return this.exclusive(() => this.runFileConversionNow(rawInput, toolCallId));
  }

  private async runFileConversionNow(
    rawInput: unknown,
    toolCallId?: string
  ): Promise<ArtifactToolReport> {
    this.invocations += 1;
    const rawSpec =
      rawInput && typeof rawInput === "object"
        ? (rawInput as Partial<FileConversionSpec>)
        : null;

    if (this.options.mode === "sign_in_required") {
      const format = conversionFallbackFormat(null);
      this.recordFailure(
        sanitizeArtifactFilename("converted", format),
        format,
        "sign_in_required",
        null
      );
      return {
        status: "sign_in_required",
        note:
          "Converting files requires a signed-in account. Tell the user that, " +
          "briefly. Do not write the contents as a table, as code, or as a link.",
      };
    }
    if (!this.options.userId || !this.options.conversationId) {
      return {
        status: "failed",
        reason: "no_conversation",
        note: "The file could not be attached to this conversation. Say so.",
      };
    }
    const refuse = (
      spec: Partial<FileConversionSpec> | null,
      failureCode: ArtifactFailureCode,
      reason: string,
      failure: string
    ): ArtifactToolReport => {
      const format = conversionFallbackFormat(spec);
      // The rejection log has two buckets and the card has more: everything
      // that is not "ask for less" is logged as a rejected specification,
      // while the card below keeps the exact code -- and the log line carries
      // the fixed failure code, so "the input was malformed" and "the file
      // was not there" are no longer one bucket.
      this.noteRejection(
        toolCallId,
        CONVERT_FILES_TOOL_NAME,
        rawInput,
        failureCode === "limit_exceeded" ? "limit_exceeded" : "spec_rejected",
        failure
      );
      this.recordFailure(
        sanitizeArtifactFilename(
          typeof spec?.filename === "string" ? spec.filename : "converted",
          format
        ),
        format,
        failureCode,
        null
      );
      return {
        status: "failed",
        reason: reason.slice(0, 400),
        note:
          "The file was not created. Tell the user why in their language and " +
          "say what would work. Do not describe a file that does not exist.",
      };
    };

    const attachments: NonNullable<
      GeneratedArtifactCollectorOptions["turnAttachments"]
    > = this.options.turnAttachments ?? new Map();
    const admission = admitFileConversionSpec(rawInput);

    // The same instruction over different files is a different file, so the
    // hash covers what each handle resolved to, not only the handle. Checked
    // before the files are opened -- a replayed call costs a hash, not a
    // parse -- and before the per-answer ceiling, so replaying a file this
    // answer already has says "unchanged" rather than "too many files".
    const specHash = admission.ok
      ? createHash("sha256")
          .update(
            JSON.stringify({
              kind: "fileConversion",
              ...admission.spec,
              files: admission.spec.sources.map((source) => {
                const file = attachments.get(source.attachment);
                return [source.attachment, file?.name, file?.bytes.byteLength];
              }),
            })
          )
          .digest("hex")
      : null;
    const already = specHash ? this.seenSpecHashes.get(specHash) : undefined;
    if (already) {
      return {
        status: "unchanged",
        filename: already.filename,
        note:
          "That exact conversion was already done for this answer. Do not call " +
          "the tool again for it; just describe the file.",
      };
    }

    if (
      this.storedArtifacts.length + this.failedArtifacts.length >=
      ARTIFACT_LIMITS.maxArtifactsPerMessage
    ) {
      return {
        status: "failed",
        reason: "too_many_files",
        note:
          `This answer already has ${ARTIFACT_LIMITS.maxArtifactsPerMessage} files, ` +
          "which is the limit on top-level files. Say so, and offer to do the " +
          "remaining conversion in the next message.",
      };
    }

    if (!admission.ok) {
      return refuse(rawSpec, "spec_rejected", admission.detail, "ADMISSION_REJECTED");
    }
    const spec = admission.spec;
    const unread = this.unreadAttachment(spec.sources.map((source) => source.attachment));
    if (unread) return refuse(spec, "generation_failed", unread, "SOURCE_UNREAD");
    // Set whenever the specification was admitted, which it was by here.
    const hash = specHash as string;

    let prepared: PreparedConversion;
    try {
      prepared = await prepareFileConversion(spec, attachments);
    } catch (error) {
      if (error instanceof FileConversionError) {
        return refuse(spec, conversionFailureCode(error), error.message, error.code);
      }
      console.error("File conversion preparation failed:", {
        traceId: this.options.traceId,
        conversationId: this.options.conversationId,
        operation: spec.operation,
        ...contentFreeErrorMetadata(error),
      });
      return refuse(
        spec,
        "generation_failed",
        "The conversion could not be started.",
        "PREPARATION_FAILED"
      );
    }

    const format = prepared.format;
    const filename = sanitizeArtifactFilename(spec.filename, format);

    let parts = "";
    return this.renderAndStore({
      kind: requireArtifactFormat(format).kind,
      format,
      filename,
      specHash: hash,
      maxBytes: FILE_CONVERSION_LIMITS.maxOutputBytes,
      render: async () => {
        const converted = await prepared.render();
        parts = converted.parts;
        return {
          format,
          mediaType: requireArtifactFormat(format).mediaType,
          bytes: converted.bytes,
          ...(converted.notices?.length ? { notices: converted.notices } : {}),
        };
      },
      describe: () => parts,
      createdNote:
        "The converted file is attached to your message and the user has a " +
        "download button. Say in one or two sentences what it is -- how many " +
        "pages, images or rows it holds. Do not write a link, a path or the " +
        "file's contents.",
    });
  }

  /**
   * Everything that happens once a specification has been accepted.
   *
   * Shared by the five kind tools and by the batch tool, so the ordering that
   * makes a tool call survivable -- progress signal, render, store bytes, take
   * the ordinal, record the hash -- is written once and cannot drift between
   * them.
   */
  private async renderAndStore(job: {
    kind: ArtifactKind;
    format: SupportedArtifactFormat;
    filename: string;
    specHash: string;
    render: () => RenderedArtifact | Promise<RenderedArtifact>;
    describe: (rendered: RenderedArtifact) => string;
    createdNote?: string;
    deckNumber?: number;
    /** The storage ceiling, when it is not the authoring one. Conversions only. */
    maxBytes?: number;
    canonicalSpec?: CanonicalWorkbookSpec;
    parentArtifactId?: string | null;
    lineageId?: string;
  }): Promise<ArtifactToolReport> {
    const { kind, format, filename, specHash, deckNumber } = job;
    const previousDeck = deckNumber === undefined ? undefined : this.presentationDecks.get(deckNumber);
    const recordNewFailure = !previousDeck && (deckNumber === undefined || !this.seenSpecHashes.has(specHash));
    const retainedDeckNote = previousDeck
      ? `The update failed. ${previousDeck.artifact.filename} (${previousDeck.parts}) remains attached.`
      : undefined;

    // Before the work, not after: a status that appears once the file is
    // finished is a status nobody needed.
    this.options.emitProgress?.(format);

    let rendered: RenderedArtifact;
    try {
      rendered = await job.render();
    } catch (error) {
      if (recordNewFailure) this.recordFailure(filename, format, renderFailureCode(error), specHash);
      // Not `error.message`: a parser or font error quotes the model's content.
      // The model still gets the message below, so it can correct the file.
      console.error("Generated artifact rendering failed:", {
        traceId: this.options.traceId,
        conversationId: this.options.conversationId,
        kind,
        format,
        ...contentFreeErrorMetadata(error),
      });
      return {
        status: "failed",
        reason:
          error instanceof Error ? error.message.slice(0, 300) : "generation_failed",
        note: retainedDeckNote ??
          "The file was not created. Tell the user, and offer a smaller or " +
          "corrected version. Do not describe a file that does not exist.",
      };
    }

    let storedArtifact: StoredArtifact;
    try {
      storedArtifact = await putArtifactObject({
        userId: this.options.userId!,
        conversationId: this.options.conversationId!,
        ordinal: previousDeck?.artifact.ordinal ?? this.nextOrdinal,
        format,
        filename,
        mediaType: rendered.mediaType,
        bytes: rendered.bytes,
        modelId: this.modelId,
        ...(job.maxBytes !== undefined ? { maxBytes: job.maxBytes } : {}),
        ...(job.canonicalSpec ? { canonicalSpec: job.canonicalSpec } : {}),
        ...(job.parentArtifactId !== undefined ? { parentArtifactId: job.parentArtifactId } : {}),
        ...(job.lineageId ? { lineageId: job.lineageId } : {}),
      });
    } catch (error) {
      if (recordNewFailure) this.recordFailure(filename, format, "storage_failed", specHash);
      console.error("Generated artifact storage failed:", {
        traceId: this.options.traceId,
        conversationId: this.options.conversationId,
        ...contentFreeErrorMetadata(error),
      });
      return {
        status: "failed",
        reason: "storage_failed",
        note: retainedDeckNote ??
          "The file could not be saved. Tell the user it failed and offer to try " +
          "again. Do not describe a file that does not exist.",
      };
    }

    const parts = job.describe(rendered);
    if (previousDeck) {
      const index = this.storedArtifacts.indexOf(previousDeck.artifact);
      this.storedArtifacts[index] = storedArtifact;
    } else {
      this.nextOrdinal += 1;
      this.storedArtifacts.push(storedArtifact);
    }
    if (deckNumber !== undefined) {
      this.presentationDecks.set(deckNumber, { artifact: storedArtifact, parts });
    }
    this.seenSpecHashes.set(specHash, storedArtifact);
    if (previousDeck) {
      // This collector owns both staged objects. Only the new one can reach message persistence.
      await discardStoredArtifacts([previousDeck.artifact]);
    }

    console.info(
      JSON.stringify({
        event: "generated_artifact_created",
        traceId: this.options.traceId,
        conversationId: this.options.conversationId,
        modelId: this.modelId,
        kind,
        format,
        parts,
        byteSize: storedArtifact.byteSize,
        timestamp: new Date().toISOString(),
      })
    );

    return {
      status: "created",
      filename,
      format,
      parts,
      note:
        (job.createdNote ??
          "The file is attached to your message and the user has a download " +
            "button. Do not repeat the table, the CSV text, the code, or a link. " +
            "Write one or two short sentences about what it contains.") +
        (previousDeck ? " This file replaces the earlier version of this deck in the reply." : "") +
        // The file exists but is not exactly what was written (a PDF with a
        // box where its font has no glyph). The model is the only channel to
        // the user here, so it is told in the same breath as the success.
        (rendered.notices?.length ? ` Notice: ${rendered.notices.join(" ")}` : ""),
    };
  }
}

/**
 * The tool definitions sent to the provider.
 *
 * `inputSchema` is the same Zod schema the handler's `admit` re-checks inside
 * `execute`, and the duplication is intentional. The schema the provider sees
 * is a hint that a well-behaved model follows; the check inside is what
 * actually decides. Trusting the first would mean trusting that every provider
 * enforces a JSON schema it was handed, which is not a property any of them
 * promises.
 */
/**
 * What the provider is told `create_document_batch` is for.
 *
 * Written to close the exact refusal this feature exists to remove: a model
 * that had been told "at most three files" concluded it could not make ten
 * contracts, and said so. The limit is real and unchanged; what it bounds is
 * top-level attachments, and one archive is one of them.
 */
const DOCUMENT_BATCH_TOOL_DESCRIPTION =
  "Fill an attached Word template once per row of an attached spreadsheet, " +
  "and deliver the finished documents as one .zip. Use this whenever the " +
  "user attaches a .docx template with {{placeholder}} fields and a table of " +
  "people, orders or items and asks for one document per row -- contracts, " +
  "certificates, letters, invoices. You never read or write the files: you " +
  "name them by the handles listed in this turn's attachment section " +
  "(att_1, att_2, ...) and give a naming rule such as " +
  '"{{name}}_contract"; the application reads the spreadsheet, fills the ' +
  "template run by run, keeps the template's styles, tables, headers, " +
  "footers, sections and images, and writes every document. The archive " +
  "counts as ONE attached file, so a hundred documents is one call. Never " +
  "write file bytes, base64, XML, a storage key or a local path yourself, " +
  "and never ask for them: a handle is the whole of what this tool accepts.";

/**
 * What the provider is told `convert_files` is for.
 *
 * Written against the refusal this tool exists to remove: a model that could
 * see two attached photographs, had a tool that writes PDFs, and still said it
 * could not turn the photographs into one -- because every tool it had took
 * content, and a photograph is not content a model can write.
 */
const CONVERT_FILES_TOOL_DESCRIPTION =
  "Convert files the user attached to THIS message into another file, and " +
  "attach the result to your reply. The application reads and writes every " +
  "byte; you only name the files by the handles in this turn's attachment " +
  "section (att_1, att_2, ...). Use it for: putting images into one PDF " +
  "(one image per page); merging PDFs, or PDFs and images, into one PDF; " +
  "taking, reordering or rotating pages of a PDF; splitting a PDF into " +
  "several files; drawing PDF pages as PNG/JPG/WebP images; changing an " +
  "image's format, shrinking or compressing it; and re-saving an .xlsx or " +
  ".csv as xlsx, csv or a PDF table. Several outputs come back as one .zip. " +
  "This is the only tool that can use an attached image or PDF as a file -- " +
  "never say an attached image cannot be put into a PDF, and never rewrite " +
  "an attached file's content through another tool when this one converts " +
  "it. Never write file bytes, base64, a storage key or a path yourself.";

export const buildGeneratedArtifactToolConfig = (
  collector: GeneratedArtifactCollector,
  {
    registerDocumentBatch = false,
    registerFileConversion = false,
    noteExecutionStarted,
  }: {
    registerDocumentBatch?: boolean;
    /** Whether `convert_files` is sent. Only on a turn with a convertible file. */
    registerFileConversion?: boolean;
    /**
     * Says that this call reached the tool, before any of its work.
     *
     * The turn tracker's second and surest signal that a begun tool call is
     * not an abandoned one (lib/generatedArtifactTurnTracker.ts). Reported
     * from inside `execute` rather than only from the SDK's own
     * `onToolExecutionStart` because this line is this application's code:
     * if it ran, the call ran, whatever the SDK reported.
     */
    noteExecutionStarted?: (toolCallId: string) => void;
  } = {}
): { tools: ToolSet } => ({
  tools: {
    [ARTIFACT_TOOL_NAMES.spreadsheet]: collector.revisionEnabled
      ? tool({
          description: HANDLERS.spreadsheet.description,
          inputSchema: workbookRevisionToolSchema,
          execute: async (input, { toolCallId }) => {
            noteExecutionStarted?.(toolCallId);
            return collector.run("spreadsheet", input, toolCallId);
          },
        })
      : tool({
          description: HANDLERS.spreadsheet.description,
          inputSchema: workbookSpecSchema,
          execute: async (input, { toolCallId }) => {
            noteExecutionStarted?.(toolCallId);
            return collector.run("spreadsheet", input, toolCallId);
          },
        }),
    [ARTIFACT_TOOL_NAMES.document]: tool({
      description: HANDLERS.document.description,
      inputSchema: collector.revisionEnabled ? documentSpecSchema.extend({ revisionOf: artifactRevisionOfSchema.optional() }) : documentSpecSchema,
      execute: async (input, { toolCallId }) => {
        noteExecutionStarted?.(toolCallId);
        return collector.run("document", input, toolCallId);
      },
    }),
    [ARTIFACT_TOOL_NAMES.presentation]: tool({
      description: HANDLERS.presentation.description,
      inputSchema: collector.revisionEnabled ? presentationSpecSchema.extend({ revisionOf: artifactRevisionOfSchema.optional() }) : presentationSpecSchema,
      execute: async (input, { toolCallId }) => {
        noteExecutionStarted?.(toolCallId);
        return collector.run("presentation", input, toolCallId);
      },
    }),
    [ARTIFACT_TOOL_NAMES.text]: tool({
      description: HANDLERS.text.description,
      inputSchema: collector.revisionEnabled ? textFileSpecSchema.extend({ revisionOf: artifactRevisionOfSchema.optional() }) : textFileSpecSchema,
      execute: async (input, { toolCallId }) => {
        noteExecutionStarted?.(toolCallId);
        return collector.run("text", input, toolCallId);
      },
    }),
    [ARTIFACT_TOOL_NAMES.archive]: tool({
      description: HANDLERS.archive.description,
      inputSchema: collector.revisionEnabled ? archiveSpecSchema.extend({ revisionOf: artifactRevisionOfSchema.optional() }) : archiveSpecSchema,
      execute: async (input, { toolCallId }) => {
        noteExecutionStarted?.(toolCallId);
        return collector.run("archive", input, toolCallId);
      },
    }),
    ...(registerDocumentBatch
      ? {
          [CREATE_DOCUMENT_BATCH_TOOL_NAME]: tool({
            description: DOCUMENT_BATCH_TOOL_DESCRIPTION,
            inputSchema: documentBatchSpecSchema,
            execute: async (input, { toolCallId }) => {
              noteExecutionStarted?.(toolCallId);
              return collector.runDocumentBatch(input, toolCallId);
            },
          }),
        }
      : {}),
    ...(registerFileConversion
      ? {
          [CONVERT_FILES_TOOL_NAME]: tool({
            description: CONVERT_FILES_TOOL_DESCRIPTION,
            inputSchema: fileConversionSpecSchema,
            execute: async (input, { toolCallId }) => {
              noteExecutionStarted?.(toolCallId);
              return collector.runFileConversion(input, toolCallId);
            },
          }),
        }
      : {}),
  },
});
