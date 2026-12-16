import { describe, expect, it } from 'vitest';
import { dueDaysTextFor } from '../useImprovementSettings';
import type { RoundData } from '../types';

function round(overrides: Partial<RoundData> = {}): RoundData {
  return { inspectorName: '山田', wardName: '3階東病棟', startTime: '2026/10/06 07:00', checklistResults: [], generalPhotos: [], overallEvaluation: '', ...overrides };
}

describe('dueDaysTextFor', () => {
  it.each([
    ['実施日の 7 日後', '2026-10-13', '7'],
    ['実施日の 1 日後', '2026-10-07', '1'],
    ['実施日の 365 日後', '2027-10-06', '365'],
    ['実施日の 366 日後は空', '2027-10-07', ''],
    ['実施日と同じ日は空', '2026-10-06', ''],
    ['実施日より前は空', '2026-10-01', ''],
    ['期限なしは空', undefined, ''],
    ['読めない期限は空', '2026-13-01', ''],
  ])('%s', (_label, improvementDueDate, expected) => {
    expect(dueDaysTextFor(round({ improvementDueDate }))).toBe(expected);
  });

  it('実施日が読めなければ空', () => {
    expect(dueDaysTextFor(round({ startTime: '', improvementDueDate: '2026-10-13' }))).toBe('');
  });
});
