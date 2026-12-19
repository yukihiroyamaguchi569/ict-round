import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SheetData } from 'read-excel-file/browser';
import { parseXlsx, readChecklistFile, ChecklistImportError, checklistImportFailureReason } from '../checklistImport';

// The real reader by default; individual tests can make it fail or feed rows directly.
const readSheetMock = vi.hoisted(() => vi.fn<(input: ArrayBuffer) => Promise<SheetData>>());
vi.mock('read-excel-file/browser', () => ({ readSheet: readSheetMock }));
const { readSheet: actualReadSheet } =
  await vi.importActual<typeof import('read-excel-file/browser')>('read-excel-file/browser');

beforeEach(() => {
  readSheetMock.mockReset();
  readSheetMock.mockImplementation((input) => actualReadSheet(input));
});

/** Bytes starting with the ZIP signature, so parseXlsx hands them to the reader. */
function zipHead(): ArrayBuffer {
  return new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]).buffer;
}

const NO_ROWS = '取り込める行がありませんでした。A列にカテゴリ名、B列に点検項目を入れてください。「テンプレートをダウンロード」のファイルが見本になります。';
const OLD_OR_LOCKED = '古い形式のExcel（.xls）か、パスワード付きのファイルのようです。パスワードを外し、Excel（.xlsx）の形式で保存し直してから、もう一度選んでください。';
const NOT_XLSX = 'Excel（.xlsx）として読めませんでした。ExcelやNumbersで開き、Excel（.xlsx）の形式で保存し直してから、もう一度選んでください。';
const UNREADABLE = 'ファイルを読み込めませんでした。Excelで開けるか確かめ、Excel（.xlsx）の形式で保存し直してから、もう一度選んでください。';

describe('checklist import failures', () => {
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;
  const failureOf = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (err: unknown) => (err instanceof ChecklistImportError ? [err.failure, err.message] : err),
    );

  it.each([
    ['an empty file', new ArrayBuffer(0)],
    ['text saved as .xlsx', new TextEncoder().encode('category,description\n手指衛生,項目1').buffer as ArrayBuffer],
    ['fewer bytes than a signature', bytes(0x50, 0x4b)],
  ])('reads %s as not_xlsx without calling the reader', async (_label, buf) => {
    expect(await failureOf(parseXlsx(buf))).toEqual(['not_xlsx', NOT_XLSX]);
    expect(readSheetMock).not.toHaveBeenCalled();
  });

  it('reads the OLE signature (legacy .xls or a password-protected .xlsx) as old_or_locked without calling the reader', async () => {
    const buf = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0);
    expect(await failureOf(parseXlsx(buf))).toEqual(['old_or_locked', OLD_OR_LOCKED]);
    expect(readSheetMock).not.toHaveBeenCalled();
  });

  it('reads only part of the OLE signature as not_xlsx', async () => {
    expect(await failureOf(parseXlsx(bytes(0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0)))).toEqual(['not_xlsx', NOT_XLSX]);
  });

  it('reads a ZIP the real reader cannot open as unreadable, never with its English message', async () => {
    const result = await failureOf(parseXlsx(bytes(0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8)));
    expect(result).toEqual(['unreadable', UNREADABLE]);
    expect(readSheetMock).toHaveBeenCalledTimes(1);
  });

  it('reads any error of the reader on a ZIP as unreadable', async () => {
    readSheetMock.mockRejectedValueOnce('not an Error');
    expect(await failureOf(parseXlsx(zipHead()))).toEqual(['unreadable', UNREADABLE]);
  });

  it('reads an .xlsx sheet without rows to import as no_rows', async () => {
    readSheetMock.mockResolvedValueOnce([['category', 'description'], ['手指衛生', null]]);
    expect(await failureOf(parseXlsx(zipHead()))).toEqual(['no_rows', NO_ROWS]);
  });

  it('passes the failure on through readChecklistFile', async () => {
    expect(await failureOf(readChecklistFile(new File(['abc'], 'a.xlsx'), 'xlsx'))).toEqual(['not_xlsx', NOT_XLSX]);
    expect(await failureOf(readChecklistFile(new File(['abc'], 'a.csv'), 'csv'))).toEqual(['no_rows', NO_ROWS]);
  });
});

describe('checklistImportFailureReason', () => {
  it.each(['no_rows', 'not_xlsx', 'old_or_locked', 'unreadable'] as const)('passes on the failure %s', (failure) => {
    expect(checklistImportFailureReason(new ChecklistImportError(failure))).toBe(failure);
  });

  it.each([
    ['an Error from the browser', new Error('NotReadableError: The requested file could not be read')],
    ['a value that is not an Error', 'boom'],
    ['an Error carrying a failure-like field', Object.assign(new Error('x'), { failure: 'no_rows' })],
  ])('reads %s as other', (_label, err) => {
    expect(checklistImportFailureReason(err)).toBe('other');
  });
});
