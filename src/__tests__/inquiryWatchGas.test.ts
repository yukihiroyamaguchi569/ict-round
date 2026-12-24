import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Runs gas/inquiry-watch/Code.js as Apps Script does: a plain script with global services.
const code = readFileSync('gas/inquiry-watch/Code.js', 'utf-8');

function runDoGet(responses: unknown[][], sheetName = 'フォームの回答 1') {
  const getRange = vi.fn((row: number, col: number, rows: number, cols: number) => ({
    getValues: () => responses.slice(row - 2, row - 2 + rows).map((r) => r.slice(col - 1, col - 1 + cols)),
  }));
  const sheet = { getLastRow: () => responses.length + 1, getRange };
  const spreadsheet = { getSheetByName: (name: string) => (name === sheetName ? sheet : null) };
  const services = {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text: string) => ({ setMimeType: () => text }),
    },
  };
  // eslint-disable-next-line sonarjs/code-eval -- runs this repository's own file
  const doGet = new Function('SpreadsheetApp', 'ContentService', `${code}; return doGet;`)(
    services.SpreadsheetApp, services.ContentService,
  ) as () => string;
  return { text: doGet(), getRange };
}

const at = new Date('2026-12-24T07:52:22Z');

describe('inquiry-watch web app', () => {
  it('returns only the row, time and kind of the last response', () => {
    const { text, getRange } = runDoGet([
      [new Date('2026-12-09T07:17:08Z'), '質問・使い方', '前の内容', 'a@example.com', '前の名前'],
      [at, 'ご意見・ご要望', '秘密の内容', 'b@example.com', '秘密の名前'],
    ]);
    expect(JSON.parse(text)).toEqual({ row: 3, time: '2026-12-24T07:52:22.000Z', kind: 'ご意見・ご要望' });
    expect(getRange).toHaveBeenCalledExactlyOnceWith(2, 1, 2, 2);
  });

  it('does not pass on free text written as the kind', () => {
    const { text } = runDoGet([[at, '090-0000-0000 に電話してください']]);
    expect(JSON.parse(text).kind).toBe('その他');
  });

  it('skips trailing rows without a timestamp', () => {
    const { text } = runDoGet([[at, '不具合報告'], ['', ''], ['メモ', '']]);
    expect(JSON.parse(text)).toMatchObject({ row: 2, kind: '不具合報告' });
  });

  it('returns row 0 when there is no response', () => {
    const { text, getRange } = runDoGet([]);
    expect(JSON.parse(text)).toEqual({ row: 0, time: null, kind: null });
    expect(getRange).not.toHaveBeenCalled();
  });

  it('fails when the response sheet is missing', () => {
    expect(() => runDoGet([[at, '不具合報告']], '別の名前')).toThrow('response sheet not found');
  });
});
