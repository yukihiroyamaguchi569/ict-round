import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, TableLayoutType, PageOrientation, VerticalAlign, LineRuleType, SectionType,
} from 'docx';
import { getDocxColors, buildPhotoTables, type DocxColors, type PhotoEntry } from '../docx';
import { ITEM_COL_MIN } from '../merge/mergedTableWidths';
import {
  DEPT_COL_W, FACILITY_CONTENT_W, FACILITY_PAGE_MARGIN, MARK_SIZE, NUMBER_COL_W, TABLE_TEXT_SIZE, besideColumns, exactLine,
  type MarkTableColumns,
} from './facilityDocxLayout';
import { buildBesideTable, countPhotosBeside, estimateHeaderHeight, estimateMarkTableHeight } from './facilityDocxPhotos';
import type { FacilityDepartment } from './facilitySettings';
import {
  cellState, complianceRateText, departmentComment, departmentCompliance, reportBlocks, type CellState, type FacilityRound,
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

/** Consecutive departments of the same group. */
function groupRuns(departments: FacilityDepartment[]): FacilityDepartment[][] {
  const runs: FacilityDepartment[][] = [];
  for (const d of departments) {
    const last = runs.at(-1);
    if (last && last[0].group === d.group) last.push(d);
    else runs.push([d]);
  }
  return runs;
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
    spacing: { before: 240, after: 120 },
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

/** One paragraph; the lines after the first are line breaks inside it, so they stay with the prefix. */
function multiLine(text: string, prefix: string, clr: DocxColors): Paragraph {
  return new Paragraph({
    spacing: { after: 80, ...TEXT_LINE },
    children: text.split('\n').map((line, i) =>
      new TextRun({ text: i === 0 ? `${prefix}${line}` : line, break: i === 0 ? undefined : 1, size: 20, color: clr.text })
    ),
  });
}

function buildComments(round: FacilityRound, clr: DocxColors): Paragraph[] {
  const comments = round.departments.flatMap((d) => {
    const text = departmentComment(round, d.name).trim();
    return text ? [multiLine(text, `・${d.name}${WIDE_SPACE}`, clr)] : [];
  });
  const overall = round.overallComment.trim();
  return [
    ...(comments.length > 0 ? [sectionHeading('部署ごとのコメント', clr), ...comments] : []),
    sectionHeading('総評', clr),
    ...(overall ? [multiLine(overall, '', clr)] : [textParagraph('（未記入）', { size: 20, color: clr.textMuted })]),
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

/**
 * The mark tables and photos of one block; `round` holds the departments of the block only. When the table can be narrowed and
 * fits the page, the photos go beside it as far as the page allows and the rest below; otherwise all go below.
 */
function buildBlock(round: FacilityRound, photoDataUrls: Record<string, string>, headerH: number, clr: DocxColors): (Paragraph | Table)[] {
  const { departments } = round;
  const photos = facilityPhotoEntries(round, photoDataUrls);
  const spacer = () => new Paragraph({ spacing: { after: 120 }, children: [] });
  // Null for the department counts that are split into several tables too.
  const columns = besideColumns(departments.length);
  const beside = columns && photos.length > 0 ? countPhotosBeside(photos, estimateMarkTableHeight(round, columns), headerH) : 0;
  const tables = columns && beside > 0
    ? [buildBesideTable(buildMarkTable(round, departments, columns, clr), photos.slice(0, beside), clr), spacer()]
    : splitDepartments(departments).flatMap((chunk) => [buildMarkTable(round, chunk, fullColumns(chunk.length), clr), spacer()]);
  return [...tables, ...buildPhotoTables(photos.slice(beside), clr, FACILITY_CONTENT_W)];
}

/**
 * The report of one all-department round: A4 landscape, header, then per block (reportBlocks) its mark tables
 * and photos, each block from a new page, and last the comments and the overall comment.
 */
export async function buildFacilityDocxBlob(round: FacilityRound, photoDataUrls: Record<string, string>): Promise<Blob> {
  const clr = getDocxColors();
  const blocks = reportBlocks(round);
  const doc = new Document({
    sections: blocks.map((departments, i) => {
      const headerH = i === 0 ? estimateHeaderHeight(reportTitle(round), membersLine(round)) : 0;
      const block = buildBlock({ ...round, departments }, photoDataUrls, headerH, clr);
      const isLast = i === blocks.length - 1;
      return {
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
          ...(isLast ? [...block, ...buildComments(round, clr)] : block.slice(0, -1)),
        ],
      };
    }),
  });
  return Packer.toBlob(doc);
}
