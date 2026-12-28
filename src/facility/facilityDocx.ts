import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, TableLayoutType, PageOrientation, VerticalAlign, LineRuleType, SectionType,
} from 'docx';
import { getDocxColors, type DocxColors, type PhotoEntry } from '../docx';
import { ITEM_COL_MIN } from '../merge/mergedTableWidths';
import {
  DEPT_COL_W, FACILITY_CONTENT_W, FACILITY_PAGE_MARGIN, MARK_SIZE, NUMBER_COL_W, TABLE_TEXT_SIZE, besideColumns, exactLine,
  type MarkTableColumns,
} from './facilityDocxLayout';
import {
  CONTINUED_RESERVE_H, buildBesideTable, buildPhotosBelow, countPhotosBeside, estimateCommentsHeight, estimateHeaderHeight,
  estimateMarkTableHeight, estimatePhotosBelowHeight, estimatePhotosBesideHeight, fitsPage, pageBreak, tableGap, type PageStart,
} from './facilityDocxPhotos';
import type { FacilityDepartment } from './facilitySettings';
import {
  cellState, complianceRateText, departmentComment, departmentCompliance, groupRuns, reportBlocks, type CellState, type FacilityRound,
} from './facilityRound';

/** Fill of a not-applicable cell. */
export const NOT_APPLICABLE_FILL = 'D9D9D9';
/** Narrower department columns make the names and marks hard to read. */
const DEPT_COL_MIN = 700;
/** Departments that fit one table at DEPT_COL_MIN; more are split into further tables. */
export const FACILITY_TABLE_DEPT_MAX = Math.floor((FACILITY_CONTENT_W - NUMBER_COL_W - ITEM_COL_MIN) / DEPT_COL_MIN);

/** Full-width space between a label and its text (a template literal cannot hold it as is). */
const WIDE_SPACE = '\u3000';
/**
 * Exact line height (twips) of the 10pt text lines, so lines whose characters fall back to
 * different fonts (Latin digits vs Japanese) are still evenly spaced.
 */
const TEXT_LINE = { line: 300, lineRule: LineRuleType.EXACT } as const;

const CELL_TEXT: Record<Exclude<CellState, 'notApplicable'>, { text: string; color: string }> = {
  ok: { text: '○', color: '006B3C' },
  ng: { text: '×', color: 'B00020' },
  skip: { text: '／', color: '808080' },
  unchecked: { text: '／', color: '808080' },
};

/** Device-local "yyyy/m/d H:mm"; the ISO text itself when it is not a date. */
export function formatReportDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "職種：名前、名前" per role, roles in order of first appearance. */
export function memberLines(round: FacilityRound): string[] {
  const byRole = new Map<string, string[]>();
  for (const m of round.members) byRole.set(m.role, [...(byRole.get(m.role) ?? []), m.name]);
  return [...byRole].map(([role, names]) => `${role}：${names.join('、')}`);
}

/** All roles in one line, separated by two full-width spaces; none when the round has no members. */
function membersLine(round: FacilityRound): string[] {
  const lines = memberLines(round);
  return lines.length === 0 ? [] : [lines.join('　　')];
}

/**
 * Departments split into tables of at most `max` columns, breaking between groups;
 * a group larger than `max` is itself split.
 */
export function splitDepartments(departments: FacilityDepartment[], max = FACILITY_TABLE_DEPT_MAX): FacilityDepartment[][] {
  const chunks: FacilityDepartment[][] = [];
  let current: FacilityDepartment[] = [];
  for (const group of groupRuns(departments)) {
    if (current.length > 0 && current.length + group.length > max) {
      chunks.push(current);
      current = [];
    }
    for (const d of group) {
      if (current.length === max) {
        chunks.push(current);
        current = [];
      }
      current.push(d);
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** `size` is in half-points. */
function textParagraph(text: string, opts: { size?: number; bold?: boolean; color?: string; center?: boolean } = {}): Paragraph {
  const size = opts.size ?? TABLE_TEXT_SIZE;
  return new Paragraph({
    alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT,
    spacing: { line: exactLine(size), lineRule: LineRuleType.EXACT },
    children: [new TextRun({ text, size, bold: opts.bold, color: opts.color })],
  });
}

function cell(width: number, children: Paragraph[], fill = 'FFFFFF', columnSpan?: number): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    columnSpan,
    verticalAlign: VerticalAlign.CENTER,
    shading: { type: ShadingType.SOLID, color: fill, fill },
    children,
  });
}

function headerCell(text: string, width: number, clr: DocxColors, columnSpan?: number): TableCell {
  return cell(width, [textParagraph(text, { bold: true, color: clr.primary, center: true })], clr.primaryLt, columnSpan);
}

function markCell(state: CellState, width: number): TableCell {
  if (state === 'notApplicable') return cell(width, [new Paragraph({ children: [] })], NOT_APPLICABLE_FILL);
  const { text, color } = CELL_TEXT[state];
  return cell(width, [textParagraph(text, { size: MARK_SIZE, bold: true, color, center: true })]);
}

function complianceText(round: FacilityRound, departmentName: string): string {
  return complianceRateText(departmentCompliance(round, departmentName));
}

/** Group name row: consecutive departments of the same group share one merged cell. */
function groupRow(departments: FacilityDepartment[], itemW: number, deptW: number, clr: DocxColors): TableRow {
  const spans = groupRuns(departments).map((run) => ({ group: run[0].group, count: run.length }));
  return new TableRow({
    tableHeader: true,
    children: [
      headerCell('', NUMBER_COL_W + itemW, clr, 2),
      ...spans.map((s) => headerCell(s.group, deptW * s.count, clr, s.count)),
    ],
  });
}

/** Columns of a mark table over the whole text width. */
function fullColumns(departmentCount: number): MarkTableColumns {
  const deptW = Math.min(DEPT_COL_W, Math.floor((FACILITY_CONTENT_W - NUMBER_COL_W - ITEM_COL_MIN) / departmentCount));
  return { tableW: FACILITY_CONTENT_W, itemW: FACILITY_CONTENT_W - NUMBER_COL_W - deptW * departmentCount, deptW };
}

function buildMarkTable(round: FacilityRound, departments: FacilityDepartment[], columns: MarkTableColumns, clr: DocxColors): Table {
  const { tableW, itemW, deptW, cellMargin } = columns;
  const deptHeader = new TableRow({
    tableHeader: true,
    children: [
      headerCell('No', NUMBER_COL_W, clr),
      headerCell('項目', itemW, clr),
      ...departments.map((d) => headerCell(d.name, deptW, clr)),
    ],
  });
  // An item no department of this table is checked on is left out; the others keep their number in the theme.
  const itemRows = round.items.flatMap((item, i) => {
    const states = departments.map((d) => cellState(round, d, item));
    if (states.every((state) => state === 'notApplicable')) return [];
    return [new TableRow({
      cantSplit: true,
      children: [
        cell(NUMBER_COL_W, [textParagraph(String(i + 1), { center: true, color: clr.text })]),
        cell(itemW, [textParagraph(item.text, { color: clr.text })]),
        ...states.map((state) => markCell(state, deptW)),
      ],
    })];
  });
  const complianceRow = new TableRow({
    cantSplit: true,
    children: [
      headerCell('遵守率', NUMBER_COL_W + itemW, clr, 2),
      ...departments.map((d) => cell(deptW, [textParagraph(complianceText(round, d.name), { bold: true, color: clr.text, center: true })])),
    ],
  });
  return new Table({
    width: { size: tableW, type: WidthType.DXA },
    margins: cellMargin === undefined ? undefined : { left: cellMargin, right: cellMargin },
    columnWidths: [NUMBER_COL_W, itemW, ...departments.map(() => deptW)],
    layout: TableLayoutType.FIXED,
    rows: [groupRow(departments, itemW, deptW, clr), deptHeader, ...itemRows, complianceRow],
  });
}

function sectionHeading(text: string, clr: DocxColors): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    // Keep the heading on the page of what follows it (e.g. 総評 alone at the bottom of a page).
    keepNext: true,
    spacing: { before: 240, after: 120, line: exactLine(24), lineRule: LineRuleType.EXACT },
    children: [new TextRun({ text, bold: true, size: 24, color: clr.text })],
  });
}

function reportTitle(round: FacilityRound): string {
  return `感染対策ラウンド${WIDE_SPACE}${round.themeName}`;
}

function buildHeader(round: FacilityRound, clr: DocxColors): Paragraph[] {
  return [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 120 },
      children: [new TextRun({ text: reportTitle(round), bold: true, size: 32, color: clr.text })],
    }),
    ...[formatReportDateTime(round.startedAt), ...membersLine(round)].map((line) => new Paragraph({
      spacing: { before: 0, after: 60, ...TEXT_LINE },
      children: [new TextRun({ text: line, size: 20, color: clr.text })],
    })),
    new Paragraph({
      spacing: { before: 120, after: 80 },
      children: [
        new TextRun({ text: '○', bold: true, size: 18, color: CELL_TEXT.ok.color }),
        new TextRun({ text: ' できている　', size: 18, color: clr.textMuted }),
        new TextRun({ text: '×', bold: true, size: 18, color: CELL_TEXT.ng.color }),
        new TextRun({ text: ' できていない　', size: 18, color: clr.textMuted }),
        new TextRun({ text: '／ 確認なし　', size: 18, color: clr.textMuted }),
        new TextRun({ text: '　　', size: 18, shading: { type: ShadingType.SOLID, color: NOT_APPLICABLE_FILL, fill: NOT_APPLICABLE_FILL } }),
        new TextRun({ text: ' 対象外', size: 18, color: clr.textMuted }),
      ],
    }),
  ];
}

/** One paragraph; the lines after the first are line breaks inside it, so they stay together. */
function multiLine(text: string, clr: DocxColors): Paragraph {
  return new Paragraph({
    spacing: { after: 80, ...TEXT_LINE },
    children: text.split('\n').map((line, i) =>
      new TextRun({ text: line, break: i === 0 ? undefined : 1, size: 20, color: clr.text })
    ),
  });
}

/** The comment of each department that has one, with the department's name. */
function commentTexts(round: FacilityRound): string[] {
  return round.departments.flatMap((d) => {
    const text = departmentComment(round, d.name).trim();
    return text ? [`・${d.name}${WIDE_SPACE}${text}`] : [];
  });
}

function buildComments(round: FacilityRound, clr: DocxColors): Paragraph[] {
  const comments = commentTexts(round).map((text) => multiLine(text, clr));
  const overall = round.overallComment.trim();
  return [
    ...(comments.length > 0 ? [sectionHeading('部署ごとのコメント', clr), ...comments] : []),
    sectionHeading('総評', clr),
    ...(overall ? [multiLine(overall, clr)] : [textParagraph('（未記入）', { size: 20, color: clr.textMuted })]),
  ];
}

/**
 * Photos in department order: the department's own photos first, then its × photos in item order,
 * each labelled with the department only; photos without an image are skipped.
 */
export function facilityPhotoEntries(round: FacilityRound, photoDataUrls: Record<string, string>): PhotoEntry[] {
  return round.departments.flatMap((d) => {
    const ofDepartment = round.photos.filter((p) => p.department === d.name);
    const ordered = [
      ...ofDepartment.filter((p) => p.itemId === undefined),
      ...round.items.flatMap((item) => ofDepartment.filter((p) => p.itemId === item.id)),
    ];
    return ordered.filter((p) => Object.hasOwn(photoDataUrls, p.id)).map((p) => ({
      label: d.name,
      photo: { id: p.id, dataUrl: photoDataUrls[p.id], comment: p.comment, timestamp: p.takenAt, width: p.width, height: p.height },
    }));
  });
}

/** How many photos go beside the block's mark table, which starts at `start`; 0 when it cannot be narrowed. */
function countBeside(round: FacilityRound, photos: PhotoEntry[], start: PageStart): number {
  // Null for the department counts that are split into several tables too.
  const columns = besideColumns(round.departments.length);
  return columns && photos.length > 0 ? countPhotosBeside(photos, estimateMarkTableHeight(round, columns), start) : 0;
}

/** Estimated height of the block with this many of its photos beside the table, whose departments fit one table. */
function blockHeight(round: FacilityRound, photos: PhotoEntry[], beside: number): number {
  const count = round.departments.length;
  const columns = beside > 0 ? besideColumns(count) : null;
  return Math.max(estimateMarkTableHeight(round, columns ?? fullColumns(count)), estimatePhotosBesideHeight(photos.slice(0, beside)))
    + estimatePhotosBelowHeight(photos.slice(beside));
}

/**
 * How many photos go beside the block's mark table: the most with which the whole block and the `tailH` after it fit the
 * page (`fits`); when there is no such number, as many as the page allows.
 */
function placePhotos(round: FacilityRound, photos: PhotoEntry[], start: PageStart, tailH: number): { beside: number; fits: boolean } {
  if (round.departments.length > FACILITY_TABLE_DEPT_MAX) return { beside: 0, fits: false };
  const most = countBeside(round, photos, start);
  for (let beside = most; beside >= 0; beside--) {
    if (fitsPage(blockHeight(round, photos, beside) + tailH, start)) return { beside, fits: true };
  }
  return { beside: most, fits: false };
}

/** A block of the report: `round` holds its departments only, `tailH` is the height of what has to follow it on its page. */
interface Block {
  round: FacilityRound;
  photos: PhotoEntry[];
  tailH: number;
}

/**
 * Where the second block starts when it goes on under the first block's photos that run over to the second page.
 * Null when it starts a new page: the first block fits its page, its end cannot be told (its table fills more
 * than a page or its photos more than the second), or the second block's table may not fit under the photos.
 */
function continuedStart(first: Block, second: Block, firstStart: PageStart): PageStart | null {
  const { beside, fits } = placePhotos(first.round, first.photos, firstStart, first.tailH);
  if (fits || beside === 0 || beside === first.photos.length) return null;
  const start = { usedH: estimatePhotosBelowHeight(first.photos.slice(beside)), reserveH: CONTINUED_RESERVE_H };
  const placed = placePhotos(second.round, second.photos, start, second.tailH);
  if (placed.fits || placed.beside > 0) return start;
  // The table alone, over the whole width.
  return second.round.departments.length <= FACILITY_TABLE_DEPT_MAX && fitsPage(blockHeight(second.round, [], 0), start) ? start : null;
}

/**
 * The mark tables and photos of one block. When the table can be narrowed and fits the page, photos go beside it (placePhotos)
 * and the rest below, from a new page with `breakBelow`; otherwise all go below.
 */
function buildBlock({ round, photos, tailH }: Block, start: PageStart, breakBelow: boolean, clr: DocxColors): (Paragraph | Table)[] {
  const { departments } = round;
  const columns = besideColumns(departments.length);
  const { beside } = placePhotos(round, photos, start, tailH);
  const tables = columns && beside > 0
    ? [buildBesideTable(buildMarkTable(round, departments, columns, clr), photos.slice(0, beside), clr)]
    : splitDepartments(departments).flatMap((chunk, i) => [
      ...(i > 0 ? [tableGap()] : []), buildMarkTable(round, chunk, fullColumns(chunk.length), clr),
    ]);
  const below = photos.slice(beside);
  return below.length === 0 ? tables : [...tables, breakBelow ? pageBreak() : tableGap(), buildPhotosBelow(below, clr)];
}

/**
 * The report of one all-department round: A4 landscape, header, then per block (reportBlocks) its mark tables
 * and photos, and last the comments and the overall comment. The second block starts a new page, or goes on
 * under the first one's photos when these run over to the second page (continuedStart).
 */
export async function buildFacilityDocxBlob(round: FacilityRound, photoDataUrls: Record<string, string>): Promise<Blob> {
  const clr = getDocxColors();
  const firstStart = { usedH: estimateHeaderHeight(reportTitle(round), membersLine(round)) };
  const commentsH = estimateCommentsHeight(commentTexts(round), round.overallComment.trim());
  const blocks = reportBlocks(round).map((departments, i, all): Block => {
    const ofBlock = { ...round, departments };
    return { round: ofBlock, photos: facilityPhotoEntries(ofBlock, photoDataUrls), tailH: i === all.length - 1 ? commentsH : 0 };
  });
  const continued = blocks.length === 2 ? continuedStart(blocks[0], blocks[1], firstStart) : null;
  const bodies = blocks.map((block, i) => (i === 0
    ? buildBlock(block, firstStart, continued !== null, clr)
    : buildBlock(block, continued ?? { usedH: 0 }, false, clr)));
  const sections = continued === null ? bodies : [[...bodies[0], tableGap(), ...bodies[1]]];
  const doc = new Document({
    sections: sections.map((body, i) => ({
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { orientation: PageOrientation.LANDSCAPE },
          margin: { top: FACILITY_PAGE_MARGIN, right: FACILITY_PAGE_MARGIN, bottom: FACILITY_PAGE_MARGIN, left: FACILITY_PAGE_MARGIN },
        },
      },
      children: [
        ...(i === 0 ? buildHeader(round, clr) : []),
        // The section break is a paragraph of its own; a blank one before it could spill onto an empty page.
        ...body,
        ...(i === sections.length - 1 ? buildComments(round, clr) : []),
      ],
    })),
  });
  return Packer.toBlob(doc);
}
