import {
  AlignmentType, BorderStyle, ImageRun, LineRuleType, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun, WidthType,
} from 'docx';
import { base64ToUint8Array, type DocxColors, type PhotoEntry } from '../docx';
import { isApplicable, type FacilityRound } from './facilityRound';
import {
  BESIDE_TABLE_W, FACILITY_CONTENT_H, FACILITY_CONTENT_W, MARK_SIZE, TABLE_TEXT_SIZE, exactLine, type MarkTableColumns,
} from './facilityDocxLayout';

/** Photos beside the mark table: two columns, right of a gap. */
const PHOTO_COLS = 2;
const GAP = 170;
const PHOTO_COL_W = Math.floor((FACILITY_CONTENT_W - BESIDE_TABLE_W - GAP) / PHOTO_COLS);
const PHOTO_CELL_MARGIN = 40;
const PHOTO_CELL_BOTTOM = 100;
/** Half-points of the department name and the comment of a photo. */
const PHOTO_TEXT_SIZE = 16;
/** A photo is fitted into 3.1 x 4.1 cm (pixels at 96 dpi). */
const PHOTO_BOX = { width: 117, height: 155 };
const TWIPS_PER_PIXEL = 15;

/** Title (one line), date, legend and the spacing around them, as drawn with a tall fallback font. */
const HEADER_H = 1752;
const TITLE_LINE = 680;
const MEMBERS_LINE = 300;
const MEMBERS_SPACING = 60;
/** Border of a table row. */
const ROW_BORDER = 15;
/** Kept free at the bottom of the page (about 1 cm): the section break's paragraph and what the estimates miss. */
const RESERVE_H = 600;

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
  const margins = (columns.cellMargin ?? 0) * 2;
  const linesIn = (text: string, width: number) => estimateLines(text, TABLE_TEXT_SIZE, width - margins);
  const groupWidths = new Map<string, number>();
  for (const d of departments) groupWidths.set(d.group, (groupWidths.get(d.group) ?? 0) + columns.deptW);
  const groupLines = Math.max(...[...groupWidths].map(([group, width]) => linesIn(group, width)));
  const nameLines = Math.max(...departments.map((d) => linesIn(d.name, columns.deptW)));
  const itemRows = items
    .filter((item) => departments.some((d) => isApplicable(item, d)))
    .map((item) => Math.max(linesIn(item.text, columns.itemW) * lineH, exactLine(MARK_SIZE)) + ROW_BORDER);
  const headerAndRate = (groupLines + nameLines + 1) * lineH + ROW_BORDER * 3;
  return itemRows.reduce((sum, h) => sum + h, headerAndRate);
}

/** The photo's size in the box, keeping its proportions; 4:3 when its size is unknown. */
function photoSize({ photo }: PhotoEntry): { width: number; height: number } {
  const { width, height } = photo.width && photo.height ? { width: photo.width, height: photo.height } : { width: 4, height: 3 };
  const scale = Math.min(PHOTO_BOX.width / width, PHOTO_BOX.height / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function photoRows(entries: PhotoEntry[]): PhotoEntry[][] {
  return Array.from({ length: Math.ceil(entries.length / PHOTO_COLS) }, (_, i) => entries.slice(i * PHOTO_COLS, (i + 1) * PHOTO_COLS));
}

function estimatePhotoHeight(entry: PhotoEntry): number {
  const linesIn = (text: string) => estimateLines(text, PHOTO_TEXT_SIZE, PHOTO_COL_W - PHOTO_CELL_MARGIN * 2);
  const lines = linesIn(entry.label) + (entry.photo.comment ? linesIn(entry.photo.comment) : 0);
  return lines * exactLine(PHOTO_TEXT_SIZE) + photoSize(entry).height * TWIPS_PER_PIXEL + PHOTO_CELL_BOTTOM;
}

/**
 * How many of the photos, from the first, go beside the mark table; the rest go below it.
 * 0 when the table itself may not fit the page: inside the outer table its heading rows would not repeat.
 */
export function countPhotosBeside(entries: PhotoEntry[], tableH: number, headerH: number): number {
  let left = FACILITY_CONTENT_H - headerH - RESERVE_H;
  if (tableH > left) return 0;
  let count = 0;
  for (const row of photoRows(entries)) {
    left -= Math.max(...row.map(estimatePhotoHeight));
    if (left < 0) break;
    count += row.length;
  }
  return count;
}

const NONE = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

/** A cell has to end with a paragraph after a table; this one takes almost no height. */
function endOfCell(): Paragraph {
  return new Paragraph({ spacing: { line: 20, lineRule: LineRuleType.EXACT }, children: [] });
}

function smallText(text: string, color: string, bold = false): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { line: exactLine(PHOTO_TEXT_SIZE), lineRule: LineRuleType.EXACT },
    children: [new TextRun({ text, size: PHOTO_TEXT_SIZE, bold, color })],
  });
}

/** The photo itself; nothing when its image cannot be decoded, as in buildPhotoTables. */
function image(entry: PhotoEntry): Paragraph[] {
  try {
    const run = new ImageRun({ data: base64ToUint8Array(entry.photo.dataUrl), transformation: photoSize(entry), type: 'jpg' });
    return [new Paragraph({ alignment: AlignmentType.CENTER, children: [run] })];
  } catch {
    return [];
  }
}

function photoCell(entry: PhotoEntry | undefined, clr: DocxColors): TableCell {
  return new TableCell({
    width: { size: PHOTO_COL_W, type: WidthType.DXA },
    margins: { left: PHOTO_CELL_MARGIN, right: PHOTO_CELL_MARGIN, bottom: PHOTO_CELL_BOTTOM },
    children: entry ? [
      smallText(entry.label, clr.primary, true),
      ...image(entry),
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

/** A borderless outer table: the mark table on the left, the photos in two columns on the right. */
export function buildBesideTable(markTable: Table, entries: PhotoEntry[], clr: DocxColors): Table {
  const photos = borderlessTable(
    Array.from({ length: PHOTO_COLS }, () => PHOTO_COL_W),
    photoRows(entries).map((row) => new TableRow({
      cantSplit: true,
      children: Array.from({ length: PHOTO_COLS }, (_, i) => photoCell(row[i], clr)),
    })),
  );
  const widths = [BESIDE_TABLE_W, FACILITY_CONTENT_W - BESIDE_TABLE_W];
  const outerCell = (table: Table, width: number, left: number) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    margins: { left, right: 0 },
    children: [table, endOfCell()],
  });
  return borderlessTable(widths, [new TableRow({ children: [outerCell(markTable, widths[0], 0), outerCell(photos, widths[1], GAP)] })]);
}
