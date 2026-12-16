import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { improvementExportParams } from '../improvementExportParams';
import type { RoundData } from '../types';

const REQUEST = '次回ラウンドまでに改善してください';

function round(overrides: Partial<RoundData> = {}): RoundData {
  return { inspectorName: '山田', wardName: '3階東病棟', startTime: '2026/10/06 07:00', checklistResults: [], generalPhotos: [], overallEvaluation: '', ...overrides };
}

beforeEach(() => vi.stubEnv('TZ', 'Asia/Tokyo'));
afterEach(() => vi.unstubAllEnvs());

describe('improvementExportParams', () => {
  it('4 の節を出さないときは out だけで、期限と依頼のキーを持たない', () => {
    expect(improvementExportParams(round({ improvementHidden: true, improvementDueDate: '2026-10-13', improvementRequest: REQUEST }))).toEqual({ improvement: 'out' });
  });

  it.each([
    ['期限なし', undefined, 'none'],
    ['報告書で空欄になる値', '2026-02-30', 'none'],
    ['3 日後', '2026-10-09', '3'],
    ['7 日後', '2026-10-13', '7'],
    ['ほかの日数', '2026-10-20', 'other'],
    ['実施日と同じ日', '2026-10-06', 'other'],
    ['実施日より前', '2026-10-03', 'other'],
  ])('期限の区分: %s', (_label, improvementDueDate, expected) => {
    expect(improvementExportParams(round({ improvementDueDate }))).toEqual({ improvement: 'in', due_days: expected, ict_request: 'none' });
  });

  it('実施日が読めなければ、期限があれば other', () => {
    expect(improvementExportParams(round({ startTime: '', improvementDueDate: '2026-10-13' }))).toMatchObject({ due_days: 'other' });
  });

  it('依頼を選んでいれば selected', () => {
    expect(improvementExportParams(round({ improvementRequest: REQUEST }))).toEqual({ improvement: 'in', due_days: 'none', ict_request: 'selected' });
  });

  it('期限の日付・ほかの日数・依頼の文は、値のどこにも含まない', () => {
    const sent = JSON.stringify(improvementExportParams(round({ improvementDueDate: '2026-10-20', improvementRequest: REQUEST })));

    expect(sent).not.toContain('2026');
    expect(sent).not.toContain('10-20');
    expect(sent).not.toContain('14');
    expect(sent).not.toContain(REQUEST);
  });
});
