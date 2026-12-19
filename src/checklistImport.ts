import type { ChecklistCategory, SavedChecklist } from './types';
import { CHECKLIST_NAME_LABEL } from './checklistExport';

/**
 * Why a checklist file could not be imported. Every import failure is told apart here, once, by what the
 * file holds (never by a library's message), so the screen can say in Japanese what happened and what to do.
 */
export type ChecklistImportFailure = 'no_rows' | 'not_xlsx' | 'old_or_locked' | 'unreadable';

const IMPORT_FAILURE_MESSAGES: Record<ChecklistImportFailure, string> = {
  no_rows:
    '取り込める行がありませんでした。A列にカテゴリ名、B列に点検項目を入れてください。「テンプレートをダウンロード」のファイルが見本になります。',
  old_or_locked:
    '古い形式のExcel（.xls）か、パスワード付きのファイルのようです。パスワードを外し、Excel（.xlsx）の形式で保存し直してから、もう一度選んでください。',
  not_xlsx:
    'Excel（.xlsx）として読めませんでした。ExcelやNumbersで開き、Excel（.xlsx）の形式で保存し直してから、もう一度選んでください。',
  unreadable:
    'ファイルを読み込めませんでした。Excelで開けるか確かめ、Excel（.xlsx）の形式で保存し直してから、もう一度選んでください。',
};

/** An import failure; its message is the one shown on the screen. */
export class ChecklistImportError extends Error {
  readonly failure: ChecklistImportFailure;

  constructor(failure: ChecklistImportFailure) {
    super(IMPORT_FAILURE_MESSAGES[failure]);
    this.name = 'ChecklistImportError';
    this.failure = failure;
  }
}

/** The reason checklist_import_error sends: the failure told apart here, or 'other' for any other throw (the file itself unreadable, the reader not loaded) */
export function checklistImportFailureReason(err: unknown): ChecklistImportFailure | 'other' {
  return err instanceof ChecklistImportError ? err.failure : 'other';
}

/** First bytes of a ZIP file (= .xlsx). */
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
/** First bytes of an OLE compound file: a legacy .xls, and also a password-protected .xlsx. */
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function startsWith(head: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, i) => head[i] === byte);
}

/** Why the bytes of a chosen .xlsx cannot be one, before the spreadsheet reader sees them; null when they look like a ZIP. */
function xlsxSignatureFailure(buf: ArrayBuffer): ChecklistImportFailure | null {
  const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, OLE_SIGNATURE.length));
  if (startsWith(head, ZIP_SIGNATURE)) return null;
  return startsWith(head, OLE_SIGNATURE) ? 'old_or_locked' : 'not_xlsx';
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w\u3040-\u9fff-]/g, '')
    .slice(0, 20);
}

/**
 * ID prefix of a new category: its slug, or `<slug>~<k>` (smallest free k from 2) when an earlier
 * category already took that slug. slugify always removes `~`, so a shifted prefix never equals a
 * natural one, and input without such clashes keeps exactly the IDs it had before.
 */
function uniqueIdPrefix(category: string, usedPrefixes: Set<string>): string {
  const slug = slugify(category);
  let prefix = slug;
  let k = 1;
  while (usedPrefixes.has(prefix)) {
    k++;
    prefix = `${slug}~${k}`;
  }
  usedPrefixes.add(prefix);
  return prefix;
}

function buildCategories(rows: [string, string][]): ChecklistCategory[] {
  const map = new Map<string, ChecklistCategory>();
  const counters = new Map<string, number>();
  const idPrefixes = new Map<string, string>();
  const usedPrefixes = new Set<string>();

  for (const [category, description] of rows) {
    const cat = category.trim();
    const desc = description.trim();

    if (!map.has(cat)) {
      map.set(cat, { category: cat, items: [] });
      counters.set(cat, 0);
      idPrefixes.set(cat, uniqueIdPrefix(cat, usedPrefixes));
    }

    const n = (counters.get(cat) ?? 0) + 1;
    counters.set(cat, n);

    map.get(cat)!.items.push({
      id: `${idPrefixes.get(cat)}-${n}`,
      category: cat,
      description: desc,
    });
  }

  if (map.size === 0) throw new ChecklistImportError('no_rows');
  return Array.from(map.values());
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

/**
 * A `category` row before any data row is the header, even after blank or title rows.
 * Only one header is skipped: once it is, a later `category` row is a category of that name.
 * Callers drop rows with an empty cell first, so a title row never counts as data.
 */
function isHeaderRow(col0: string, rows: [string, string][], headerSkipped: boolean): boolean {
  return !headerSkipped && rows.length === 0 && col0.trim().toLowerCase() === 'category';
}

export function parseCsv(text: string): ChecklistCategory[] {
  const lines = text.split(/\r?\n/);
  const rows: [string, string][] = [];
  let headerSkipped = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const cols = parseCsvLine(line);
    if (cols.length < 2) continue;

    const [col0, col1] = cols;
    if (!col0.trim() || !col1.trim()) continue;
    if (isHeaderRow(col0, rows, headerSkipped)) {
      headerSkipped = true;
      continue;
    }

    rows.push([col0, col1]);
  }

  return buildCategories(rows);
}

/**
 * The checklist name from a `チェックリスト名,,<name>` row (as written by checklistToCsv), or ''.
 * Only rows before the first data row count, so a category named チェックリスト名 is never taken as the name.
 */
export function checklistNameFromCsv(text: string): string {
  let headerSkipped = false;
  for (const line of text.split(/\r?\n/)) {
    const cols = parseCsvLine(line.trim()).map((col) => col.trim());
    const [col0, col1 = '', col2 = ''] = cols;
    if (col0 && col1) {
      if (!isHeaderRow(col0, [], headerSkipped)) return '';
      headerSkipped = true;
    } else if (col0 === CHECKLIST_NAME_LABEL && col2) {
      return col2;
    }
  }
  return '';
}

export async function parseXlsx(buf: ArrayBuffer): Promise<ChecklistCategory[]> {
  const signatureFailure = xlsxSignatureFailure(buf);
  if (signatureFailure) throw new ChecklistImportError(signatureFailure);
  const { readSheet } = await import('read-excel-file/browser');
  // 先頭シートを行の配列として読む。セルは string | number | boolean | Date で返る。
  // A ZIP the reader cannot make sense of is 'unreadable'; the reader's own (English) message is never shown.
  const raw = await readSheet(buf).catch(() => {
    throw new ChecklistImportError('unreadable');
  });

  const rows: [string, string][] = [];
  let headerSkipped = false;
  for (let i = 0; i < raw.length; i++) {
    const row = raw[i];
    if (!Array.isArray(row) || row.length < 2) continue;
    const col0 = String(row[0] ?? '').trim();
    const col1 = String(row[1] ?? '').trim();
    if (!col0 || !col1) continue;
    if (isHeaderRow(col0, rows, headerSkipped)) {
      headerSkipped = true;
      continue;
    }
    rows.push([col0, col1]);
  }

  return buildCategories(rows);
}

export type ChecklistFileType = 'csv' | 'xlsx';

/** .xlsx by its extension; any other file is read as CSV. */
export function checklistFileType(fileName: string): ChecklistFileType {
  return fileName.endsWith('.xlsx') ? 'xlsx' : 'csv';
}

export async function readChecklistFile(file: File, type: ChecklistFileType): Promise<ChecklistCategory[]> {
  if (type === 'xlsx') {
    const buf = await file.arrayBuffer();
    return parseXlsx(buf);
  }
  const text = await file.text();
  return parseCsv(text);
}

/** The typed name, else the file name without its last extension, else a fixed default. */
export function importedChecklistName(typedName: string, fileName: string): string {
  return typedName.trim() || fileName.replace(/\.[^.]+$/, '') || '取込チェックリスト';
}

export function buildImportedChecklist(
  source: { typedName: string; fileName: string; categories: ChecklistCategory[] },
  id: string,
  createdAt: string
): SavedChecklist {
  return {
    id,
    name: importedChecklistName(source.typedName, source.fileName),
    createdAt,
    categories: source.categories,
  };
}
