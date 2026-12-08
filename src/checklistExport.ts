import type { SavedChecklist } from './types';

/** First cell of the row that carries the checklist name in an exported CSV. */
export const CHECKLIST_NAME_LABEL = 'チェックリスト名';

/**
 * One CSV cell. Line breaks become a single space, since the importer splits the file by line;
 * a cell with `,` or `"` is quoted with `"` doubled.
 */
function csvCell(value: string): string {
  const flat = value.replace(/\r\n|\r|\n/g, ' ');
  return /[",]/.test(flat) ? `"${flat.replace(/"/g, '""')}"` : flat;
}

/**
 * A checklist as a CSV file that the import reads back: a BOM (so Excel on Windows reads UTF-8),
 * the name row `チェックリスト名,,<name>` (its empty second cell makes older importers skip it),
 * the header row, then one `category,description` row per item in order.
 */
export function checklistToCsv(checklist: Pick<SavedChecklist, 'name' | 'categories'>): string {
  const rows = [
    [CHECKLIST_NAME_LABEL, '', checklist.name],
    ['category', 'description'],
    ...checklist.categories.flatMap((c) => c.items.map((item) => [c.category, item.description])),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** File name of a sent checklist. ASCII only: iOS AirDrop can fail on Japanese file names. */
export function checklistFileName(date: string, suffix: string): string {
  return `meguru_checklist_${date}_${suffix}.csv`;
}
