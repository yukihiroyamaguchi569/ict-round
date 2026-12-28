import {
  AlignmentType, BorderStyle, ImageRun, LineRuleType, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun, WidthType,
} from 'docx';
import { base64ToUint8Array, type DocxColors, type PhotoEntry } from '../docx';
import { groupRuns, isApplicable, type FacilityRound } from './facilityRound';
import {
  BESIDE_TABLE_W, FACILITY_CONTENT_H, FACILITY_CONTENT_W, MARK_SIZE, TABLE_TEXT_SIZE, exactLine, type MarkTableColumns,
} from './facilityDocxLayout';

/** Columns of a photo table, and the box (pixels at 96 dpi) each photo is fitted into. */
interface PhotoGrid {
  cols: number;
  colW: number;
  box: { width: number; height: number };
}

/** Space between the mark table and the photos on its right. */
const GAP = 170;
const BESIDE_COLS = 2;
/** Photos beside the mark table: two columns, 3.1 x 4.1 cm each. */
const BESIDE_GRID: PhotoGrid = {
  cols: BESIDE_COLS,
  colW: Math.floor((FACILITY_CONTENT_W - BESIDE_TABLE_W - GAP) / BESIDE_COLS),
  box: { width: 117, height: 155 },
};
const BELOW_COLS = 8;
/** Photos below the mark table: eight columns, 3.2 x 3.3 cm each, so an overall comment of a few lines still fits under them. */
const BELOW_GRID: PhotoGrid = { cols: BELOW_COLS, colW: Math.floor(FACILITY_CONTENT_W / BELOW_COLS), box: { width: 121, height: 124 } };
const PHOTO_CELL_MARGIN = 40;
const PHOTO_CELL_BOTTOM = 100;
/** Half-points of the department name and the comment of a photo. */
const PHOTO_TEXT_SIZE = 16;
const TWIPS_PER_PIXEL = 15;

/** Title (one line), date, legend and the spacing around them, as drawn with a tall fallback font. */
const HEADER_H = 1752;
const TITLE_LINE = 680;
const MEMBERS_LINE = 300;
const MEMBERS_SPACING = 60;
/** Border of a table row. */
const ROW_BORDER = 15;
/** Left and right margin of a cell when the table sets none (Word's own). */
const DEFAULT_CELL_MARGIN = 108;

/** Height of the empty paragraph that keeps two tables apart. */
const TABLE_GAP = 160;
/** Height of the paragraph that ends a cell or breaks the page. */
const TINY_LINE = 20;
/** A line of the comments, and the spacing after each comment, as in multiLine. */
const COMMENT_LINE = 300;
const COMMENT_SPACING = 80;
/** A section heading with the spacing around it. */
const HEADING_H = 240 + exactLine(24) + 120;

/** Kept free at the bottom of the page (about 1 cm): the section break's paragraph and what the estimates miss. */
const RESERVE_H = 600;
/** The same under a block that goes on after another's photos: no section break follows it. */
export const CONTINUED_RESERVE_H = 300;

/** Where a block starts on its page: the height used above it, and the height kept free at the bottom (RESERVE_H when absent). */
export interface PageStart {
  usedH: number;
  reserveH?: number;
}

/** Lines `text` takes in `width` twips, estimated on the high side: one character per line is lost to line-breaking rules. */
export function estimateLines(text: string, size: number, width: number): number {
  const fullWidth = size * 10;
  const length = [...text].reduce((sum, ch) => sum + (ch <= '\u007e' ? 0.6 : 1) * fullWidth, 0);
  return Math.max(1, length <= width ? 1 : Math.ceil(length / (width - fullWidth)));
}

/** Estimated height of the report's heading, down to the first mark table. */
export function estimateHeaderHeight(title: string, members: string[]): number {
  const extraTitleLines = estimateLines(title, 32, FACILITY_CONTENT_W) - 1;
  const memberHeights = members.map((line) => estimateLines(line, 20, FACILITY_CONTENT_W) * MEMBERS_LINE + MEMBERS_SPACING);
  return memberHeights.reduce((sum, h) => sum + h, HEADER_H + extraTitleLines * TITLE_LINE);
}

/** Estimated height of one mark table of all the round's departments, drawn with `columns`. */
export function estimateMarkTableHeight({ departments, items }: FacilityRound, columns: MarkTableColumns): number {
  const lineH = exactLine(TABLE_TEXT_SIZE);
  const margins = (columns.cellMargin ?? DEFAULT_CELL_MARGIN) * 2;
  const linesIn = (text: string, width: number) => estimateLines(text, TABLE_TEXT_SIZE, width - margins);
  const groupLines = Math.max(...groupRuns(departments).map((run) => linesIn(run[0].group, columns.deptW * run.length)));
  const nameLines = Math.max(...departments.map((d) => linesIn(d.name, columns.deptW)));
  const itemRows = items
    .filter((item) => departments.some((d) => isApplicable(item, d)))
    .map((item) => Math.max(linesIn(item.text, columns.itemW) * lineH, exactLine(MARK_SIZE)) + ROW_BORDER);
  const headerAndRate = (groupLines + nameLines + 1) * lineH + ROW_BORDER * 3;
  return itemRows.reduce((sum, h) => sum + h, headerAndRate);
}

/** The photo's size in the grid's box, keeping its proportions; 4:3 when its size is unknown. */
function photoSize({ photo }: PhotoEntry, { box }: PhotoGrid): { width: number; height: number } {
  const { width, height } = photo.width && photo.height ? { width: photo.width, height: photo.height } : { width: 4, height: 3 };
  const scale = Math.min(box.width / width, box.height / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function photoRows(entries: PhotoEntry[], { cols }: PhotoGrid): PhotoEntry[][] {
  return Array.from({ length: Math.ceil(entries.length / cols) }, (_, i) => entries.slice(i * cols, (i + 1) * cols));
}

function estimatePhotoHeight(entry: PhotoEntry, grid: PhotoGrid): number {
  const linesIn = (text: string) => estimateLines(text, PHOTO_TEXT_SIZE, grid.colW - PHOTO_CELL_MARGIN * 2);
  const lines = linesIn(entry.label) + (entry.photo.comment ? linesIn(entry.photo.comment) : 0);
  return lines * exactLine(PHOTO_TEXT_SIZE) + photoSize(entry, grid).height * TWIPS_PER_PIXEL + PHOTO_CELL_BOTTOM;
}

function estimatePhotosHeight(entries: PhotoEntry[], grid: PhotoGrid): number {
  return photoRows(entries, grid).reduce((sum, row) => sum + Math.max(...row.map((entry) => estimatePhotoHeight(entry, grid))), 0);
}

/** Estimated height of the photos beside a mark table. */
export function estimatePhotosBesideHeight(entries: PhotoEntry[]): number {
  return estimatePhotosHeight(entries, BESIDE_GRID);
}

/** Estimated height of the photos below a mark table (buildPhotosBelow), with the empty paragraph that sets them apart from another table. */
export function estimatePhotosBelowHeight(entries: PhotoEntry[]): number {
  return entries.length === 0 ? 0 : estimatePhotosHeight(entries, BELOW_GRID) + TABLE_GAP;
}

/** Estimated height of the department comments (with their prefix) and the overall comment, with their headings. */
export function estimateCommentsHeight(comments: string[], overall: string): number {
  const textH = (text: string) =>
    text.split('\n').reduce((sum, line) => sum + estimateLines(line, 20, FACILITY_CONTENT_W) * COMMENT_LINE, COMMENT_SPACING);
  // An overall comment left empty is one line of "not entered".
  return comments.reduce((sum, text) => sum + textH(text), comments.length > 0 ? HEADING_H : 0) + HEADING_H + textH(overall);
}

/** Whether content of this estimated height fits the rest of the page. */
export function fitsPage(height: number, { usedH, reserveH = RESERVE_H }: PageStart): boolean {
  return usedH + height <= FACILITY_CONTENT_H - reserveH;
}

/**
 * How many of the photos, from the first, go beside the mark table; the rest go below it.
 * 0 when the table itself may not fit the page: inside the outer table its heading rows would not repeat.
 */
export function countPhotosBeside(entries: PhotoEntry[], tableH: number, start: PageStart): number {
  if (!fitsPage(tableH, start)) return 0;
  let count = 0;
  while (count < entries.length && fitsPage(estimatePhotosBesideHeight(entries.slice(0, count + BESIDE_COLS)), start)) count += BESIDE_COLS;
  return Math.min(count, entries.length);
}

const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

/** A cell has to end with a paragraph after a table; this one takes almost no height. */
function endOfCell(): Paragraph {
  return new Paragraph({ spacing: { line: TINY_LINE, lineRule: LineRuleType.EXACT }, children: [] });
}

function smallText(text: string, color: string, bold = false): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { line: exactLine(PHOTO_TEXT_SIZE), lineRule: LineRuleType.EXACT },
    children: [new TextRun({ text, size: PHOTO_TEXT_SIZE, bold, color })],
  });
}

/** The photo itself; nothing when its image cannot be decoded, as in buildPhotoTables. */
function image(entry: PhotoEntry, grid: PhotoGrid): Paragraph[] {
  try {
    const run = new ImageRun({ data: base64ToUint8Array(entry.photo.dataUrl), transformation: photoSize(entry, grid), type: 'jpg' });
    return [new Paragraph({ alignment: AlignmentType.CENTER, children: [run] })];
  } catch {
    return [];
  }
}

function photoCell(entry: PhotoEntry | undefined, grid: PhotoGrid, clr: DocxColors): TableCell {
  return new TableCell({
    width: { size: grid.colW, type: WidthType.DXA },
    margins: { left: PHOTO_CELL_MARGIN, right: PHOTO_CELL_MARGIN, bottom: PHOTO_CELL_BOTTOM },
    children: entry ? [
      smallText(entry.label, clr.primary, true),
      ...image(entry, grid),
      ...(entry.photo.comment ? [smallText(entry.photo.comment, clr.text)] : []),
    ] : [endOfCell()],
  });
}

function borderlessTable(columnWidths: number[], rows: TableRow[]): Table {
  return new Table({
    width: { size: columnWidths.reduce((sum, w) => sum + w, 0), type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    borders: NO_BORDERS,
    rows,
  });
}

function photoTable(entries: PhotoEntry[], grid: PhotoGrid, clr: DocxColors): Table {
  const cells = Array.from({ length: grid.cols }, (_, i) => i);
  return borderlessTable(
    cells.map(() => grid.colW),
    photoRows(entries, grid).map((row) => new TableRow({ cantSplit: true, children: cells.map((i) => photoCell(row[i], grid, clr)) })),
  );
}

/** The photos that do not go beside the mark table. */
export function buildPhotosBelow(entries: PhotoEntry[], clr: DocxColors): Table {
  return photoTable(entries, BELOW_GRID, clr);
}

/** Keeps two tables apart (Word joins adjacent ones). */
export function tableGap(): Paragraph {
  return new Paragraph({ spacing: { line: TABLE_GAP, lineRule: LineRuleType.EXACT }, children: [] });
}

/** Starts a new page and takes almost no height on it. */
export function pageBreak(): Paragraph {
  return new Paragraph({ pageBreakBefore: true, spacing: { line: TINY_LINE, lineRule: LineRuleType.EXACT }, children: [] });
}

/** A borderless outer table: the mark table on the left, the photos in two columns on the right. */
export function buildBesideTable(markTable: Table, entries: PhotoEntry[], clr: DocxColors): Table {
  const widths = [BESIDE_TABLE_W, FACILITY_CONTENT_W - BESIDE_TABLE_W];
  const outerCell = (table: Table, width: number, left: number) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    margins: { left, right: 0 },
    children: [table, endOfCell()],
  });
  return borderlessTable(widths, [new TableRow({ children: [outerCell(markTable, widths[0], 0), outerCell(photoTable(entries, BESIDE_GRID, clr), widths[1], GAP)] })]);
}
