import { describe, it, expect } from 'vitest';
import { itemRowKey, mergeRounds } from '../merge/mergeRounds';
import type { Rating } from '../types';
import { ROUND_CATEGORIES, makeRoundExport } from './fixtures/roundDocx';

const [HYGIENE] = ROUND_CATEGORIES;
const H1 = itemRowKey(HYGIENE.category, HYGIENE.items[0]);
const H2 = itemRowKey(HYGIENE.category, HYGIENE.items[1]);

const splitWarnings = (warnings: string[]) => warnings.filter((w) => w.includes('担当者間で評価が分かれました'));

function round(wardName: string, inspectorName: string, ratings: Record<string, Rating>) {
  return makeRoundExport({ wardName, inspectorName, ratings });
}

describe('mergeRounds（未確認）', () => {
  it('同じ病棟で A・B・C と未確認が重なると、読み込み順に関係なく A・B・C を採用する', () => {
    for (const order of [['A', 'unchecked'], ['unchecked', 'A']] as const) {
      const merged = mergeRounds([round('1病棟', '山田', { h1: order[0] }), round('1病棟', '田中', { h1: order[1] })]);
      expect(merged.columns[0].ratings.get(H1)).toBe('A');
    }
  });

  it('未確認だけの違いでは評価が分かれた警告を出さない', () => {
    const merged = mergeRounds([
      round('1病棟', '山田', { h1: 'C', h2: 'unchecked' }),
      round('1病棟', '田中', { h1: 'unchecked', h2: 'unchecked' }),
    ]);

    expect(splitWarnings(merged.warnings)).toEqual([]);
    expect(merged.columns[0].ratings.get(H1)).toBe('C');
    expect(merged.columns[0].ratings.get(H2)).toBe('unchecked');
  });

  it('A・B・C が分かれた警告には、未確認にした担当者を含めない', () => {
    const merged = mergeRounds([
      round('1病棟', '山田', { h1: 'A' }),
      round('1病棟', '田中', { h1: 'C' }),
      round('1病棟', '佐藤', { h1: 'unchecked' }),
    ]);

    const [warning] = splitWarnings(merged.warnings);
    expect(warning).toContain('山田: A');
    expect(warning).toContain('田中: C');
    expect(warning).not.toContain('佐藤');
  });

  it('ほかの病棟の未確認は、その病棟の列に未確認として残る', () => {
    const merged = mergeRounds([round('1病棟', '山田', { h1: 'A' }), round('2病棟', '田中', { h1: 'unchecked' })]);

    expect(merged.columns[0].ratings.get(H1)).toBe('A');
    expect(merged.columns[1].ratings.get(H1)).toBe('unchecked');
    expect(splitWarnings(merged.warnings)).toEqual([]);
  });
});
