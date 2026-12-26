/** Page margin (twips, 1.27 cm) on every side of the report. */
export const FACILITY_PAGE_MARGIN = 720;
/** Text width of an A4 landscape page (16838 twips) between the margins. */
export const FACILITY_CONTENT_W = 16838 - FACILITY_PAGE_MARGIN * 2;
/** Text height of an A4 landscape page (11906 twips) between the margins. */
export const FACILITY_CONTENT_H = 11906 - FACILITY_PAGE_MARGIN * 2;

/** Half-points of the text in the mark table. */
export const TABLE_TEXT_SIZE = 18;
/** Half-points; marks are large so ○ and × read at a glance. */
export const MARK_SIZE = 28;
/** Exact line height (twips) of text of `size` half-points: 1.4 times, as fallback fonts can make it nearly 3 times. */
export function exactLine(size: number): number {
  return size * 14;
}

/** Width of the item number column. */
export const NUMBER_COL_W = 500;
/** Department column width when there are few departments. */
export const DEPT_COL_W = 850;

/** Column widths of a mark table; `cellMargin` is the left and right margin of a cell, Word's own when absent. */
export interface MarkTableColumns {
  tableW: number;
  itemW: number;
  deptW: number;
  cellMargin?: number;
}

/** Width of the mark table with photos beside it, about 3/4 of the page. */
export const BESIDE_TABLE_W = 11500;
/** Beside photos the item column keeps at least this much. */
const BESIDE_ITEM_COL_MIN = 3200;
/** Fits "100%" on one line with BESIDE_CELL_MARGIN. */
const BESIDE_DEPT_COL_MIN = 600;
const BESIDE_CELL_MARGIN = 50;

/** Columns of the mark table with photos beside it; null when the department columns would be too narrow. */
export function besideColumns(departmentCount: number): MarkTableColumns | null {
  const deptW = Math.min(DEPT_COL_W, Math.floor((BESIDE_TABLE_W - NUMBER_COL_W - BESIDE_ITEM_COL_MIN) / departmentCount));
  if (deptW < BESIDE_DEPT_COL_MIN) return null;
  return { tableW: BESIDE_TABLE_W, itemW: BESIDE_TABLE_W - NUMBER_COL_W - deptW * departmentCount, deptW, cellMargin: BESIDE_CELL_MARGIN };
}
