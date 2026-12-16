import {
  Paragraph, TextRun, AlignmentType, Table, TableRow, TableCell, WidthType, VerticalAlign, ShadingType, TableLayoutType, HeightRule,
} from 'docx';
import type { DocxColors } from './docx';

/** Columns of the section 5 table (改善策および確認) and their widths in twips (15 / 55 / 15 / 15 % of the page's text width) */
export const CONFIRM_TABLE_HEADINGS = ['項目番号', '部署改善案', '入力者', '確認者'];
const CONFIRM_COL_WIDTHS = [1354, 4964, 1354, 1354];
/** Empty rows to write in, each at least 1.5 cm (850 twips) high */
export const CONFIRM_ROWS = 5;
const CONFIRM_ROW_MIN_H = 850;

function confirmCell(width: number, paragraph: Paragraph, fill: string): TableCell {
  return new TableCell({ width: { size: width, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, shading: { type: ShadingType.SOLID, color: fill, fill }, children: [paragraph] });
}

/**
 * The section 5 table the department and the ICT fill in by hand: the item number, the improvement, who wrote it and
 * who confirmed it. The heading row repeats on each page and keeps with the first row; no row splits across pages.
 */
export function buildConfirmTable(clr: DocxColors): Table {
  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: CONFIRM_TABLE_HEADINGS.map((text, i) => confirmCell(CONFIRM_COL_WIDTHS[i], new Paragraph({
      keepNext: true,
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text, bold: true, size: 18, color: clr.primary })],
    }), clr.primaryLt)),
  });
  const rows = Array.from({ length: CONFIRM_ROWS }, () => new TableRow({
    height: { value: CONFIRM_ROW_MIN_H, rule: HeightRule.ATLEAST },
    cantSplit: true,
    children: CONFIRM_COL_WIDTHS.map((width) => confirmCell(width, new Paragraph({ children: [] }), 'FFFFFF')),
  }));
  const tableWidth = CONFIRM_COL_WIDTHS.reduce((sum, width) => sum + width, 0);
  return new Table({ width: { size: tableWidth, type: WidthType.DXA }, columnWidths: CONFIRM_COL_WIDTHS, layout: TableLayoutType.FIXED, rows: [header, ...rows] });
}
