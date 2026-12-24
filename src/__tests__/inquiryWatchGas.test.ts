import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Runs gas/inquiry-watch/Code.js as Apps Script does: a plain script with global services.
const code = readFileSync('gas/inquiry-watch/Code.js', 'utf-8');

interface Script {
  setup: () => void;
  recordLastResponse: () => void;
  doGet: () => string;
}

function load(responses: unknown[][], sheetName = 'フォームの回答 1') {
  const props = new Map<string, string>();
  const triggers: string[] = [];
  const getRange = vi.fn((row: number, col: number, rows: number, cols: number) => ({
    getValues: () => responses.slice(row - 2, row - 2 + rows).map((r) => r.slice(col - 1, col - 1 + cols)),
  }));
  const sheet = { getLastRow: () => responses.length + 1, getRange };
  const spreadsheet = { getSheetByName: (name: string) => (name === sheetName ? sheet : null) };
  const releaseLock = vi.fn();
  const services = {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) => props.get(key) ?? null,
        setProperty: (key: string, value: string) => props.set(key, value),
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((name) => ({ getHandlerFunction: () => name })),
      newTrigger: (name: string) => ({
        forSpreadsheet: () => ({ onFormSubmit: () => ({ create: () => triggers.push(name) }) }),
      }),
    },
    // Stands in for the one pattern the script uses: Japan time with its offset.
    Utilities: {
      formatDate: (date: Date) => new Date(date.getTime() + 9 * 3600_000).toISOString().replace('.000Z', '+09:00'),
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text: string) => ({ setMimeType: () => text }),
    },
  };
  // eslint-disable-next-line sonarjs/code-eval -- runs this repository's own file
  const script = new Function(...Object.keys(services), `${code}; return { setup, recordLastResponse, doGet };`)(
    ...Object.values(services),
  ) as Script;
  return { script, getRange, triggers, releaseLock };
}

const at = new Date('2026-01-01T18:04:05Z');

describe('inquiry-watch script', () => {
  it('returns only the row, time and kind of the last response', () => {
    const { script, getRange } = load([
      [new Date('2026-01-01T00:00:00Z'), '質問・使い方', '前の内容', 'a@example.com', '前の名前'],
      [at, 'ご意見・ご要望', '秘密の内容', 'b@example.com', '秘密の名前'],
    ]);
    script.setup();
    expect(JSON.parse(script.doGet())).toEqual({ last: 3, time: '2026-01-02T03:04:05+09:00', kind: 'ご意見・ご要望' });
    expect(getRange).toHaveBeenCalledExactlyOnceWith(2, 1, 2, 2);
  });

  it('does not pass on free text written as the kind', () => {
    const { script } = load([[at, '自由に書かれた文']]);
    script.setup();
    expect(JSON.parse(script.doGet()).kind).toBe('その他');
  });

  it('skips trailing rows without a timestamp', () => {
    const { script } = load([[at, '不具合報告'], ['', ''], ['メモ', '']]);
    script.setup();
    expect(JSON.parse(script.doGet())).toMatchObject({ last: 2, kind: '不具合報告' });
  });

  it('returns 0 when there is no response', () => {
    const { script } = load([]);
    script.setup();
    expect(JSON.parse(script.doGet())).toEqual({ last: 0, time: null, kind: null });
  });

  it('updates the record when a response arrives', () => {
    const responses: unknown[][] = [[at, '質問・使い方']];
    const { script } = load(responses);
    script.setup();
    responses.push([at, '不具合報告']);
    expect(JSON.parse(script.doGet()).last).toBe(2);
    script.recordLastResponse();
    expect(JSON.parse(script.doGet())).toMatchObject({ last: 3, kind: '不具合報告' });
  });

  it('installs the trigger once however often setup runs', () => {
    const { script, triggers } = load([]);
    script.setup();
    script.setup();
    expect(triggers).toEqual(['recordLastResponse']);
  });

  it('returns an error without last before setup', () => {
    expect(JSON.parse(load([]).script.doGet())).toEqual({ error: 'not set up' });
  });

  it('fails and frees the lock when the response sheet is missing', () => {
    const { script, releaseLock } = load([[at, '不具合報告']], '別の名前');
    expect(() => script.recordLastResponse()).toThrow('response sheet not found');
    expect(releaseLock).toHaveBeenCalledOnce();
  });
});
