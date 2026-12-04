/**
 * The trusted PDF writer.
 *
 * Policy: docs/policy/generated-artifacts.md sections 3, 4 and 6.
 *
 * A PDF is written rather than converted: the same document specification the
 * DOCX and Markdown writers read is laid out onto pages here. There is no
 * headless browser, no HTML intermediate and no template -- which is what
 * keeps the output free of anything the specification did not say.
 *
 * What the file deliberately does not contain, because nothing here writes it:
 * `/OpenAction` and `/AA` (a PDF that runs something when it opens),
 * `/JavaScript`, `/EmbeddedFile`, `/Launch`, `/URI` and `/GoToR` actions,
 * and AcroForm fields. A document produced from a specification has no links
 * and no scripts, because the specification has neither.
 *
 * ## Text is drawn, not typeset
 *
 * Line breaking measures every glyph against the embedded font's own advance
 * widths, so a line fits because it was measured rather than because a
 * character count guessed. Korean breaks at spaces, so an eojeol (a stem plus
 * its particles, "활용합니다.") is never split across two lines. Chinese and
 * Japanese have no spaces and break between characters. Latin breaks at
 * spaces too. All of them fall back to mid-word only when a single word is
 * wider than the column.
 *
 * ## A character the font cannot draw
 *
 * The embedded font is a subset (see `lib/generatedArtifactFont.ts`), so a
 * document can name a character it has no glyph for: an emoji, a rare hanja,
 * Arabic. One such character used to fail the whole file, which is the wrong
 * trade for a contract that has one stray emoji in it. Now it is drawn
 * as a replacement box and the writer reports which characters were replaced
 * and how often, so the caller can tell the user.
 *
 * What it will not do is hand over a document that is mostly boxes. When more
 * than `PDF_MAX_REPLACED_SHARE` of the visible characters have no glyph the
 * file would be unreadable rather than imperfect, so that case still fails --
 * with the characters named, so the model can say why and offer DOCX, where
 * the reader's own fonts apply. Invisible characters (variation selectors,
 * zero-width joiners, control codes) are dropped without a box and without
 * being counted.
 */

import "server-only";

// zlib, not raw deflate: PDF's `/FlateDecode` is RFC 1950, and fflate's
// `deflateSync` emits RFC 1951 without the two-byte header. The difference is
// invisible until a reader opens the file and finds an "unknown compression
// method" where the page content should be.
import { zlibSync } from "fflate";

import type {
  ArtifactDocumentBlock,
  DocumentSpec,
  ResolvedDocumentImages,
} from "@/lib/generatedArtifactCore";
import {
  PDF_FONT_NAME,
  glyphFor,
  glyphWithSubstitute,
  loadPdfFont,
  subsetPdfFont,
  type LoadedFont,
} from "@/lib/generatedArtifactFont";

export class PdfGenerationError extends Error {
  constructor(
    readonly code: "UNSUPPORTED_CHARACTERS" | "GENERATION_FAILED",
    message: string
  ) {
    super(message);
    this.name = "PdfGenerationError";
  }
}

/** A4 in PDF points, with a 56pt (~2cm) margin. */
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 56;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const CONTENT_TOP = PAGE_HEIGHT - MARGIN;
const CONTENT_BOTTOM = MARGIN;

type Style = {
  size: number;
  leading: number;
  spaceBefore: number;
  spaceAfter: number;
  indent: number;
  grey?: number;
  keepWords?: boolean;
};

const STYLES = {
  title: { size: 26, leading: 32, spaceBefore: 0, spaceAfter: 14, indent: 0, keepWords: true },
  subtitle: { size: 13, leading: 18, spaceBefore: 0, spaceAfter: 20, indent: 0, grey: 0.35 },
  h1: { size: 19, leading: 25, spaceBefore: 18, spaceAfter: 8, indent: 0 },
  h2: { size: 16, leading: 22, spaceBefore: 15, spaceAfter: 7, indent: 0 },
  h3: { size: 14, leading: 19, spaceBefore: 12, spaceAfter: 6, indent: 0 },
  h4: { size: 12, leading: 17, spaceBefore: 10, spaceAfter: 5, indent: 0 },
  body: { size: 10.5, leading: 15.5, spaceBefore: 0, spaceAfter: 9, indent: 0 },
  listItem: { size: 10.5, leading: 15.5, spaceBefore: 0, spaceAfter: 3, indent: 18 },
  quote: { size: 10.5, leading: 15.5, spaceBefore: 6, spaceAfter: 9, indent: 18, grey: 0.3 },
  code: { size: 9.5, leading: 13.5, spaceBefore: 6, spaceAfter: 9, indent: 10 },
  tableCell: { size: 9.5, leading: 13, spaceBefore: 0, spaceAfter: 0, indent: 0 },
} as const satisfies Record<string, Style>;

/* ------------------------------------------------------------------------ */
/* Measuring and breaking                                                     */
/* ------------------------------------------------------------------------ */

/** `codePoint` is the character the author wrote, not the glyph drawn for it. */
type Glyph = { id: number; width: number; codePoint: number };

/** The box drawn in place of a character the font has no glyph for. */
const REPLACEMENT_CODE_POINT = 0x25a1;

/**
 * More than this share of a document's visible characters having no glyph
 * turns "a few boxes" into "a page of boxes", and the file is refused instead.
 */
export const PDF_MAX_REPLACED_SHARE = 0.25;

/** How many distinct characters an error or a notice names before "and N more". */
const LISTED_CHARACTERS = 24;
const NOTICE_CHARACTERS = 12;

const replacementGlyph = (font: LoadedFont): number =>
  glyphFor(font, REPLACEMENT_CODE_POINT) ?? 0;

/**
 * Characters that draw nothing: control codes and the format characters
 * (zero-width joiner and space, variation selectors, bidi marks, byte order
 * mark). A font without a glyph for them is not missing anything, so they are
 * dropped rather than boxed.
 */
const isInvisible = (codePoint: number): boolean =>
  /^[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]$/u.test(String.fromCodePoint(codePoint));

const isWhitespace = (codePoint: number): boolean =>
  /^\s$/u.test(String.fromCodePoint(codePoint));

/**
 * The glyph a character is drawn with: its own (or a same-meaning substitute
 * the font has, such as "~" for "∼"), the replacement box, or null
 * when it is invisible and nothing is drawn.
 */
const glyphForCharacter = (font: LoadedFont, codePoint: number): number | null => {
  const own = glyphWithSubstitute(font, codePoint);
  if (own !== null) return own.glyph;
  return isInvisible(codePoint) ? null : replacementGlyph(font);
};

/**
 * A string as glyphs.
 *
 * Never throws for a character the font cannot draw: it is drawn as a box
 * (see the file header). `renderDocumentPdf` counts those once, up front, in
 * `record`, which is the one place that sees every string the document draws.
 *
 * A tab becomes four spaces because the PDF text operator has no tab stop, and
 * silently dropping it would close up indentation the author wrote.
 */
const toGlyphs = (font: LoadedFont, value: string): Glyph[] => {
  const glyphs: Glyph[] = [];
  for (const character of value.replace(/\t/g, "    ")) {
    const codePoint = character.codePointAt(0)!;
    const id = glyphForCharacter(font, codePoint);
    if (id === null) continue;
    glyphs.push({ id, width: font.advances[id] ?? 0, codePoint });
  }
  return glyphs;
};

const glyphsWidth = (glyphs: readonly Glyph[], size: number, unitsPerEm: number) =>
  glyphs.reduce((total, glyph) => total + glyph.width, 0) * (size / unitsPerEm);

/** Whether a line may break *before* this character. */
const breaksBefore = (codePoint: number): boolean =>
  // Kana and ideographs: Japanese and Chinese wrap between characters because
  // they have no spaces. Hangul is deliberately absent -- Korean is spaced, and
  // a break inside an eojeol ("활용합니 / 다.") reads as a defect.
  (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
  (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
  (codePoint >= 0xf900 && codePoint <= 0xfaff);

const wrap = (
  font: LoadedFont,
  value: string,
  size: number,
  width: number,
  keepWords = false
): Glyph[][] => {
  const lines: Glyph[][] = [];
  for (const paragraph of value.split(/\r\n|\r|\n/)) {
    if (paragraph === "") {
      lines.push([]);
      continue;
    }
    const glyphs = toGlyphs(font, paragraph);
    let line: Glyph[] = [];
    let lineWidth = 0;
    let lastBreak = -1;
    let widthAtBreak = 0;

    for (let index = 0; index < glyphs.length; index += 1) {
      const glyph = glyphs[index]!;
      const advance = glyph.width * (size / font.unitsPerEm);
      const codePoint = glyph.codePoint;

      if (lineWidth + advance > width && line.length > 0) {
        if (lastBreak >= 0) {
          // Break at the remembered opportunity and re-run the tail.
          const kept = line.slice(0, lastBreak);
          lines.push(kept);
          const carried = line.slice(lastBreak);
          line = carried;
          lineWidth = lineWidth - widthAtBreak;
          lastBreak = -1;
        } else {
          // A forced word split should not leave only "s." (or one letter)
          // on its final line. Carry a few glyphs with that short tail when
          // the measured column can fit them; never overflow a narrow cell.
          let tailLength = 0;
          while (tailLength < 3 && index + tailLength < glyphs.length) {
            const next = glyphs[index + tailLength]!.codePoint;
            if (isWhitespace(next) || breaksBefore(next)) break;
            tailLength += 1;
          }
          const carryCount = tailLength > 0 && tailLength < 3 ? 3 - tailLength : 0;
          const carried = carryCount ? line.slice(-carryCount) : [];
          if (carryCount > 0 && line.length > carryCount &&
            glyphsWidth([...carried, ...glyphs.slice(index, index + tailLength)], size, font.unitsPerEm) <= width) {
            lines.push(line.slice(0, -carryCount));
            line = carried;
            lineWidth = glyphsWidth(line, size, font.unitsPerEm);
          } else {
            lines.push(line);
            line = [];
            lineWidth = 0;
          }
        }
      }

      line.push(glyph);
      lineWidth += advance;

      // Keep closing punctuation with its preceding Korean/CJK syllable.
      // Remember an earlier break so the pair moves together without overflow.
      const following = glyphs[index + 1];
      const nextCloses =
        following !== undefined &&
        /[.,!?;:%)\]}〉》」』】、。，！？：；…]/u.test(String.fromCodePoint(following.codePoint));
      if (codePoint === 0x20 || (!keepWords && breaksBefore(codePoint) && !nextCloses)) {
        lastBreak = line.length;
        widthAtBreak = lineWidth;
      }
    }
    lines.push(line);
  }
  return lines;
};

/* ------------------------------------------------------------------------ */
/* Content stream                                                             */
/* ------------------------------------------------------------------------ */

const hex = (glyphs: readonly Glyph[]) =>
  glyphs.map((glyph) => glyph.id.toString(16).padStart(4, "0")).join("");

class PageBuilder {
  readonly pages: string[] = [];
  private operations: string[] = [];
  private y = CONTENT_TOP;

  constructor(private readonly font: LoadedFont) {}

  /** How much room is left on this page, in points. */
  get remaining(): number {
    return this.y - CONTENT_BOTTOM;
  }

  /** The current baseline cursor, for a block that positions cells itself. */
  get cursorY(): number {
    return this.y;
  }

  advance(amount: number) {
    this.y -= amount;
  }

  break() {
    this.pages.push(this.operations.join("\n"));
    this.operations = [];
    this.y = CONTENT_TOP;
  }

  ensure(height: number) {
    if (this.y - height < CONTENT_BOTTOM) this.break();
  }

  /** One line of text at the current position, then move down by `leading`. */
  text(glyphs: readonly Glyph[], style: Style, indent = 0) {
    this.ensure(style.leading);
    if (glyphs.length > 0) {
      const grey = style.grey ?? 0;
      this.operations.push(
        `BT`,
        `${grey} ${grey} ${grey} rg`,
        `/F1 ${style.size} Tf`,
        `1 0 0 1 ${(MARGIN + style.indent + indent).toFixed(2)} ${(
          this.y - style.size
        ).toFixed(2)} Tm`,
        `<${hex(glyphs)}> Tj`,
        `ET`
      );
    }
    this.y -= style.leading;
  }

  /**
   * One line at an absolute position, leaving the cursor where it was.
   *
   * A table lays its own cells out -- several columns share one row's vertical
   * span -- so it needs to draw without the cursor moving under it.
   */
  textAt(glyphs: readonly Glyph[], style: Style, x: number, y: number) {
    if (glyphs.length === 0) return;
    const grey = style.grey ?? 0;
    this.operations.push(
      `BT`,
      `${grey} ${grey} ${grey} rg`,
      `/F1 ${style.size} Tf`,
      `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm`,
      `<${hex(glyphs)}> Tj`,
      `ET`
    );
  }

  rule(grey = 0.75) {
    this.ensure(12);
    this.y -= 6;
    this.operations.push(
      `${grey} ${grey} ${grey} RG`,
      `0.75 w`,
      `${MARGIN} ${this.y.toFixed(2)} m ${(PAGE_WIDTH - MARGIN).toFixed(2)} ${this.y.toFixed(2)} l S`
    );
    this.y -= 6;
  }

  /**
   * A picture, centred, `width` by `height` points. Moved to a new page when
   * it does not fit what is left of this one; the caller has already made it
   * no taller than a page.
   */
  image(name: string, width: number, height: number) {
    this.ensure(height + 6);
    const x = MARGIN + (CONTENT_WIDTH - width) / 2;
    this.operations.push(
      `q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${(this.y - height).toFixed(2)} cm /${name} Do Q`
    );
    this.y -= height + 6;
  }

  fill(x: number, width: number, height: number, grey: number) {
    this.operations.push(
      `${grey} ${grey} ${grey} rg`,
      `${x.toFixed(2)} ${(this.y - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`
    );
  }

  finish(): string[] {
    if (this.operations.length > 0 || this.pages.length === 0) this.break();
    return this.pages;
  }
}

/* ------------------------------------------------------------------------ */
/* Layout                                                                     */
/* ------------------------------------------------------------------------ */

const HEADING_STYLES: Record<number, Style> = {
  1: STYLES.h1,
  2: STYLES.h2,
  3: STYLES.h3,
  4: STYLES.h4,
};

const paragraph = (
  builder: PageBuilder,
  font: LoadedFont,
  value: string,
  style: Style,
  extraIndent = 0
) => {
  builder.advance(style.spaceBefore);
  const width = CONTENT_WIDTH - style.indent - extraIndent;
  for (const line of wrap(font, value, style.size, width, style.keepWords)) {
    builder.text(line, style, extraIndent);
  }
  builder.advance(style.spaceAfter);
};

const listBlock = (
  builder: PageBuilder,
  font: LoadedFont,
  items: readonly string[],
  marker: (index: number) => string
) => {
  const style = STYLES.listItem;
  builder.advance(6);
  items.forEach((item, index) => {
    const label = toGlyphs(font, marker(index));
    const labelWidth = glyphsWidth(label, style.size, font.unitsPerEm);
    const lines = wrap(
      font,
      item,
      style.size,
      CONTENT_WIDTH - style.indent - labelWidth - 4
    );
    lines.forEach((line, lineIndex) => {
      builder.ensure(style.leading);
      if (lineIndex === 0) builder.text(label, { ...style, leading: 0 });
      builder.text(line, style, labelWidth + 4);
    });
  });
  builder.advance(style.spaceAfter);
};

const cellText = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

const pdfNumberFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 21 });
type TableBlock = Extract<ArtifactDocumentBlock, { type: "table" }>;
const tableCellText = (block: TableBlock, column: number, value: unknown): string =>
  block.pdfNumberColumns?.includes(column) && typeof value === "number"
    ? pdfNumberFormat.format(value)
    : cellText(value);

const tableBlock = (
  builder: PageBuilder,
  font: LoadedFont,
  block: Extract<ArtifactDocumentBlock, { type: "table" }>
) => {
  const style = STYLES.tableCell;
  const columnCount = block.columns.length;
  const padding = 4;
  const weights = block.pdfColumnWeights ?? Array<number>(columnCount).fill(1);
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  // Reserve a drawable cell even when one column receives a very small weight.
  const minimumWidth = padding * 2 + style.size;
  const remainingWidth = CONTENT_WIDTH - minimumWidth * columnCount;
  const columnWidths = weights.map(weight => minimumWidth + remainingWidth * weight / totalWeight);
  const columnOffsets = columnWidths.map((_, index) =>
    columnWidths.slice(0, index).reduce((total, width) => total + width, 0)
  );

  const rowFor = (values: readonly string[]) =>
    values.map((value, column) =>
      wrap(font, value, style.size, columnWidths[column] - padding * 2)
    );

  // A row taller than a page is drawn in page-sized pieces. Drawn whole it
  // ran off the bottom of the page: the file was made and the text was not in
  // it. A row that fits is one piece, exactly as before.
  const linesPerPage = Math.max(
    1,
    Math.floor((CONTENT_TOP - CONTENT_BOTTOM - padding * 2) / style.leading)
  );
  const drawRow = (cells: Glyph[][][], header: boolean) => {
    const total = Math.max(...cells.map((lines) => lines.length));
    for (let start = 0; start === 0 || start < total; start += linesPerPage) {
      drawRowPiece(
        cells.map((lines) => lines.slice(start, start + linesPerPage)),
        header
      );
    }
  };
  const drawRowPiece = (cells: Glyph[][][], header: boolean) => {
    const height = Math.max(...cells.map((lines) => lines.length)) * style.leading + padding * 2;
    builder.ensure(height);
    if (header) builder.fill(MARGIN, CONTENT_WIDTH, height, 0.94);
    const top = builder.cursorY;
    cells.forEach((lines, column) => {
      lines.forEach((line, lineIndex) => {
        builder.textAt(
          line,
          { ...style, grey: header ? 0 : 0.1 },
          MARGIN + columnOffsets[column] + (block.pdfNumberColumns?.includes(column)
            ? columnWidths[column] - padding - glyphsWidth(line, style.size, font.unitsPerEm)
            : padding),
          top - padding - (lineIndex + 1) * style.leading + 3
        );
      });
    });
    builder.advance(height);
    builder.rule(0.85);
  };

  builder.advance(8);
  drawRow(rowFor(block.columns), true);
  for (const row of block.rows) {
    drawRow(
      rowFor(block.columns.map((_, index) => tableCellText(block, index, row[index] ?? null))),
      false
    );
  }
  builder.advance(8);
};

/* ------------------------------------------------------------------------ */
/* PDF object graph                                                           */
/* ------------------------------------------------------------------------ */

const latin1 = (value: string) => Buffer.from(value, "latin1");

/**
 * A PDF string, escaped.
 *
 * Only used for the `ToUnicode` CMap's literals, which are already hexadecimal
 * -- but the escaping is here rather than assumed, because a writer that
 * assumes its inputs are safe is the writer that stops being true later.
 */
const pdfString = (value: string) =>
  `(${value.replace(/[\\()]/g, (match) => `\\${match}`)})`;

/**
 * The `ToUnicode` CMap, so the text can be selected and copied.
 *
 * Without it a reader has glyph ids and no idea what they mean: the PDF looks
 * right and every copy out of it produces mojibake. Written from the same
 * glyph-to-code-point pairs the content stream used, so the two cannot drift.
 */
const toUnicodeCMap = (mapping: ReadonlyMap<number, number>): string => {
  const entries = [...mapping.entries()].sort((a, b) => a[0] - b[0]);
  const chunks: string[] = [];
  for (let index = 0; index < entries.length; index += 100) {
    const slice = entries.slice(index, index + 100);
    chunks.push(
      `${slice.length} beginbfchar\n` +
        slice
          .map(([glyph, codePoint]) => {
            const source = glyph.toString(16).padStart(4, "0");
            const target =
              codePoint > 0xffff
                ? // Above the BMP the destination is a surrogate pair, which is
                  // what a UTF-16BE CMap destination has to be.
                  (() => {
                    const value = codePoint - 0x10000;
                    const high = 0xd800 + (value >> 10);
                    const low = 0xdc00 + (value & 0x3ff);
                    return (
                      high.toString(16).padStart(4, "0") +
                      low.toString(16).padStart(4, "0")
                    );
                  })()
                : codePoint.toString(16).padStart(4, "0");
            return `<${source}> <${target}>`;
          })
          .join("\n") +
        `\nendbfchar`
    );
  }

  return (
    `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n` +
    `/CIDSystemInfo << /Registry ${pdfString("Adobe")} /Ordering ${pdfString(
      "UCS"
    )} /Supplement 0 >> def\n` +
    `/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n` +
    `1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n` +
    `${chunks.join("\n")}\n` +
    `endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`
  );
};

type PdfObject = { body: string; stream?: Uint8Array };

const buildPdf = (objects: PdfObject[]): Uint8Array => {
  const chunks: Buffer[] = [latin1("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  let offset = chunks[0]!.length;
  const offsets: number[] = [];

  objects.forEach((object, index) => {
    offsets.push(offset);
    const header = latin1(`${index + 1} 0 obj\n${object.body}\n`);
    chunks.push(header);
    offset += header.length;
    if (object.stream) {
      const open = latin1("stream\n");
      const close = latin1("\nendstream\n");
      chunks.push(open, Buffer.from(object.stream), close);
      offset += open.length + object.stream.length + close.length;
    }
    const end = latin1("endobj\n");
    chunks.push(end);
    offset += end.length;
  });

  const xrefOffset = offset;
  const xref = [
    `xref`,
    `0 ${objects.length + 1}`,
    `0000000000 65535 f `,
    ...offsets.map((value) => `${String(value).padStart(10, "0")} 00000 n `),
    ``,
  ].join("\n");
  const trailer =
    `trailer\n<< /Size ${objects.length + 1} /Root ${objects.length} 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  chunks.push(latin1(xref), latin1(trailer));
  return new Uint8Array(Buffer.concat(chunks));
};

/* ------------------------------------------------------------------------ */
/* Entry point                                                                */
/* ------------------------------------------------------------------------ */

/** One kind of character drawn as a box, and how many times. */
export type PdfReplacedCharacter = {
  character: string;
  codePoint: number;
  count: number;
};

export type PdfRenderResult = {
  bytes: Uint8Array;
  /** Every character the font has no glyph for, most frequent first. */
  replaced: PdfReplacedCharacter[];
  /** The total of `replaced[].count`. */
  replacedCount: number;
};

const replacedCharacters = (counts: ReadonlyMap<number, number>): PdfReplacedCharacter[] =>
  [...counts.entries()]
    .map(([codePoint, count]) => ({ character: String.fromCodePoint(codePoint), codePoint, count }))
    // Most frequent first; the code point breaks ties so the order, and the
    // sentence made from it, is the same on every run.
    .sort((a, b) => b.count - a.count || a.codePoint - b.codePoint);

const listCharacters = (replaced: readonly PdfReplacedCharacter[], limit: number, withCounts: boolean) => {
  const shown = replaced
    .slice(0, limit)
    .map((entry) => (withCounts && entry.count > 1 ? `${entry.character}x${entry.count}` : entry.character))
    .join(" ");
  const kinds = replaced.length;
  return kinds > limit ? `${shown} and ${kinds - limit} more kinds` : shown;
};

/**
 * What the caller should tell the user when a PDF was made with boxes in it,
 * or null when nothing was replaced. Written for the model, which relays it.
 */
export const describePdfReplacements = (result: PdfRenderResult): string | null => {
  if (result.replacedCount === 0) return null;
  const one = result.replacedCount === 1;
  return (
    `The PDF font has no glyph for ${result.replacedCount} character${one ? "" : "s"} of this ` +
    `document (${listCharacters(result.replaced, NOTICE_CHARACTERS, true)}), so ` +
    `${one ? "it is" : "each is"} drawn as a box. Tell the user which characters were ` +
    `replaced, and offer a Word (.docx) version, where their own fonts apply.`
  );
};

/** The PDF for an admitted document specification. */
export const renderDocumentPdf = (
  spec: DocumentSpec,
  images: ResolvedDocumentImages = new Map()
): Uint8Array => renderDocumentPdfWithReport(spec, images).bytes;

/**
 * The PDF, and which characters had to be drawn as a box to make it.
 *
 * Throws `PdfGenerationError("UNSUPPORTED_CHARACTERS")` when so much of the
 * document has no glyph that a PDF of it would be mostly boxes.
 */
export const renderDocumentPdfWithReport = (
  spec: DocumentSpec,
  images: ResolvedDocumentImages = new Map()
): PdfRenderResult => {
  const font = loadPdfFont();
  const builder = new PageBuilder(font);
  const used = new Map<number, number>();
  const replacedCounts = new Map<number, number>();
  let visible = 0;
  let replacedCount = 0;

  // Every glyph the document draws, recorded up front so the subset and the
  // content stream cannot disagree about what was used -- and so a document
  // that cannot be drawn is refused before any of it is laid out.
  const record = (value: string, counted = true) => {
    for (const character of value.replace(/\t/g, "    ")) {
      const codePoint = character.codePointAt(0)!;
      const drawn = glyphWithSubstitute(font, codePoint);
      if (drawn !== null) {
        used.set(drawn.glyph, drawn.codePoint);
        if (counted && !isWhitespace(codePoint)) visible += 1;
      } else if (!isInvisible(codePoint)) {
        used.set(replacementGlyph(font), REPLACEMENT_CODE_POINT);
        replacedCounts.set(codePoint, (replacedCounts.get(codePoint) ?? 0) + 1);
        replacedCount += 1;
        visible += 1;
      }
    }
  };

  record(spec.title ?? "");
  record(spec.subtitle ?? "");
  for (const block of spec.blocks) {
    switch (block.type) {
      case "heading":
      case "paragraph":
      case "quote":
      case "code":
        record(block.text);
        break;
      case "bullets":
      case "numbers":
        block.items.forEach((item) => record(item));
        // The list markers are glyphs to keep, not text the author wrote.
        record("•0123456789. ", false);
        break;
      case "table":
        block.columns.forEach((column) => record(column));
        block.rows.forEach((row) => row.forEach((value, column) => record(tableCellText(block, column, value))));
        break;
      case "image":
        record(block.caption ?? "");
        break;
      default:
        break;
    }
  }

  const replaced = replacedCharacters(replacedCounts);
  if (replacedCount > 0 && replacedCount / visible > PDF_MAX_REPLACED_SHARE) {
    throw new PdfGenerationError(
      "UNSUPPORTED_CHARACTERS",
      `The PDF font does not cover this document's writing system: ${replacedCount} of ` +
        `${visible} characters (${Math.round((replacedCount / visible) * 100)}%) have no glyph. ` +
        `Characters it cannot draw: ${listCharacters(replaced, LISTED_CHARACTERS, false)}. ` +
        `Make a .docx instead, or write in a language the PDF font covers.`
    );
  }

  if (spec.title) {
    const titleWidth = Math.max(...spec.title.split(/\r\n|\r|\n/).map((line) =>
      glyphsWidth(toGlyphs(font, line), STYLES.title.size, font.unitsPerEm)
    ));
    const size = titleWidth > CONTENT_WIDTH
      ? Math.max(20, STYLES.title.size * CONTENT_WIDTH / titleWidth)
      : STYLES.title.size;
    paragraph(builder, font, spec.title, { ...STYLES.title, size, leading: size + 6 });
  }
  if (spec.subtitle) paragraph(builder, font, spec.subtitle, STYLES.subtitle);

  for (const [index, block] of spec.blocks.entries()) {
    if (index === 0 && spec.title && block.type === "heading" && block.text.trim() === spec.title.trim()) {
      continue;
    }
    switch (block.type) {
      case "heading":
        paragraph(
          builder,
          font,
          block.text,
          HEADING_STYLES[block.level] ?? STYLES.h4
        );
        break;
      case "paragraph":
        paragraph(builder, font, block.text, STYLES.body);
        break;
      case "bullets":
        listBlock(builder, font, block.items, () => "•");
        break;
      case "numbers":
        listBlock(builder, font, block.items, (index) => `${index + 1}.`);
        break;
      case "quote":
        paragraph(builder, font, block.text, STYLES.quote);
        break;
      case "code":
        paragraph(builder, font, block.text, STYLES.code);
        break;
      case "table":
        tableBlock(builder, font, block);
        break;
      case "divider":
        builder.rule();
        break;
      case "pageBreak":
        builder.break();
        break;
      case "image": {
        const image = images.get(index);
        if (image) {
          // 0.75 pt a pixel is 96 dpi: never larger than the picture's own
          // size, never wider than the text, never taller than a page.
          let width = Math.min(
            image.width * 0.75,
            (CONTENT_WIDTH * (block.widthPercent ?? 100)) / 100
          );
          let height = (width * image.height) / image.width;
          const tallest = CONTENT_TOP - CONTENT_BOTTOM - STYLES.subtitle.leading - 12;
          if (height > tallest) {
            width = (width * tallest) / height;
            height = tallest;
          }
          builder.image(`Im${index}`, width, height);
        }
        if (block.caption) {
          paragraph(builder, font, block.caption, { ...STYLES.subtitle, size: 10, leading: 14, spaceAfter: 10 });
        }
        break;
      }
    }
  }

  const pages = builder.finish();
  const fontProgram = subsetPdfFont(font, used.keys());
  const scale = 1000 / font.unitsPerEm;

  // --- objects ------------------------------------------------------------
  const objects: PdfObject[] = [];
  const add = (body: string, stream?: Uint8Array) => {
    objects.push({ body, stream });
    return objects.length;
  };

  // Compressed: `loca` and `hmtx` have an entry for every glyph in the face
  // (the subset keeps glyph ids stable, see lib/generatedArtifactFont.ts), and
  // they are almost all repeats, so Flate takes a few hundred KB to a few tens.
  const compressedFont = zlibSync(fontProgram, { level: 6 });
  const fontFile = add(
    `<< /Length ${compressedFont.length} /Length1 ${fontProgram.length} /Filter /FlateDecode >>`,
    compressedFont
  );
  const descriptor = add(
    `<< /Type /FontDescriptor /FontName /${PDF_FONT_NAME} /Flags 4 ` +
      `/FontBBox [${font.bbox.map((value) => Math.round(value * scale)).join(" ")}] ` +
      `/ItalicAngle 0 /Ascent ${Math.round(font.ascent * scale)} ` +
      `/Descent ${Math.round(font.descent * scale)} /CapHeight ${Math.round(
        font.ascent * scale * 0.7
      )} /StemV 80 /FontFile2 ${fontFile} 0 R >>`
  );

  const widths = [...used.keys()]
    .sort((a, b) => a - b)
    .map((glyph) => `${glyph} [${Math.round((font.advances[glyph] ?? 0) * scale)}]`)
    .join(" ");
  const descendant = add(
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${PDF_FONT_NAME} ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
      `/FontDescriptor ${descriptor} 0 R /DW 1000 /W [${widths}] ` +
      `/CIDToGIDMap /Identity >>`
  );

  const toUnicodeStream = zlibSync(
    new TextEncoder().encode(toUnicodeCMap(used)),
    { level: 6 }
  );
  const toUnicode = add(
    `<< /Length ${toUnicodeStream.length} /Filter /FlateDecode >>`,
    toUnicodeStream
  );

  const fontObject = add(
    `<< /Type /Font /Subtype /Type0 /BaseFont /${PDF_FONT_NAME} ` +
      `/Encoding /Identity-H /DescendantFonts [${descendant} 0 R] ` +
      `/ToUnicode ${toUnicode} 0 R >>`
  );

  // Each picture once, shared by every page's resources; a page that does
  // not draw one simply does not name it.
  const imageObjects: string[] = [];
  for (const [index, image] of images) {
    const object = add(
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.jpeg.length} >>`,
      image.jpeg
    );
    imageObjects.push(`/Im${index} ${object} 0 R`);
  }
  const xObjects = imageObjects.length ? ` /XObject << ${imageObjects.join(" ")} >>` : "";

  const contentObjects = pages.map((content) => {
    const compressed = zlibSync(new TextEncoder().encode(content), {
      level: 6,
    });
    return add(
      `<< /Length ${compressed.length} /Filter /FlateDecode >>`,
      compressed
    );
  });

  // The page tree's own object number is only known after its children, and
  // the children have to name it -- so it is reserved by writing a placeholder
  // and patching the body once every page exists.
  const pagesObjectNumber = objects.length + pages.length + 1;
  const pageObjects = contentObjects.map((content) =>
    add(
      `<< /Type /Page /Parent ${pagesObjectNumber} 0 R ` +
        `/MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
        `/Resources << /Font << /F1 ${fontObject} 0 R >>${xObjects} >> ` +
        `/Contents ${content} 0 R >>`
    )
  );

  const pagesObject = add(
    `<< /Type /Pages /Count ${pageObjects.length} ` +
      `/Kids [${pageObjects.map((number) => `${number} 0 R`).join(" ")}] >>`
  );
  if (pagesObject !== pagesObjectNumber) {
    throw new PdfGenerationError(
      "GENERATION_FAILED",
      "The page tree object number was mispredicted."
    );
  }

  add(`<< /Type /Catalog /Pages ${pagesObject} 0 R >>`);

  return { bytes: buildPdf(objects), replaced, replacedCount };
};
