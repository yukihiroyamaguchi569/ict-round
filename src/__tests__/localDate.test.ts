import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daysUntilDate, formatDueDate, localDateAfterDays, localDateString } from '../localDate';

// Node re-reads process.env.TZ when it changes, so this pins the zone regardless of the machine or CI.
beforeEach(() => {
  vi.stubEnv('TZ', 'Asia/Tokyo');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('localDateString', () => {
  it('JST の早朝（UTC ではまだ前日）でも端末のローカル日付を返す', () => {
    // 2026-10-06 07:00 JST
    expect(localDateString(new Date('2026-10-05T22:00:00Z'))).toBe('2026-10-06');
  });

  it('JST の 0:00 ちょうどはその日、直前の 23:59 は前日になる', () => {
    expect(localDateString(new Date('2026-10-05T15:00:00Z'))).toBe('2026-10-06');
    expect(localDateString(new Date('2026-10-05T14:59:59Z'))).toBe('2026-10-05');
  });

  it('年をまたぐ早朝も年月日すべてローカルで返す', () => {
    // 2027-01-01 00:30 JST
    expect(localDateString(new Date('2026-12-31T15:30:00Z'))).toBe('2027-01-01');
  });

  it('1桁の月と日は 0 で埋める', () => {
    expect(localDateString(new Date('2026-01-02T03:00:00Z'))).toBe('2026-01-02');
  });

  it('引数を省くと現在時刻のローカル日付を返す', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-05T22:00:00Z'));
    expect(localDateString()).toBe('2026-10-06');
  });
});

describe('formatDueDate', () => {
  it.each([
    ['2026-12-26', '12月26日'],
    ['2027-01-05', '1月5日'],
    ['2028-02-29', '2月29日'],
    ['2026-12-31', '12月31日'],
  ])('%s を月日（ゼロ埋めなし）にする', (value, expected) => {
    expect(formatDueDate(value)).toBe(expected);
  });

  it.each([
    ['undefined', undefined],
    ['空文字', ''],
    ['時刻付き', '2026-12-26T10:00'],
    ['スラッシュ区切り', '2026/12/26'],
    ['ゼロ埋めなし', '2026-1-5'],
    ['前後の空白', ' 2026-12-26'],
    ['存在しない 2 月 30 日', '2026-02-30'],
    ['うるう年でない 2 月 29 日', '2027-02-29'],
    ['13 月', '2026-13-01'],
    ['0 日', '2026-12-00'],
  ])('%s は null', (_label, value) => {
    expect(formatDueDate(value)).toBeNull();
  });

  it('端末の地域で飛ばされた日（Pacific/Apia の 2011-12-30）も暦の上の日付として扱う', () => {
    vi.stubEnv('TZ', 'Pacific/Apia');
    // Guard: the zone really skips this day here, so the test would catch a local-time check.
    expect(new Date(2011, 11, 30).getDate()).toBe(31);
    expect(formatDueDate('2011-12-30')).toBe('12月30日');
  });

  it('0〜99 年も 1900 年代に読み替えず、その年の暦で判定する', () => {
    expect(formatDueDate('0004-02-29')).toBe('2月29日');
    expect(formatDueDate('0100-02-29')).toBeNull();
  });
});

describe('localDateAfterDays', () => {
  // Plain numbers (year, month 1-12, day, hour, minute): the Date is made in the test, after the zone is set.
  it.each([
    ['同じ月の中', [2026, 10, 6, 7, 0], 7, '2026-10-13'],
    ['月末を越える', [2026, 10, 28, 9, 0], 7, '2026-11-04'],
    ['年末を越える', [2026, 12, 28, 9, 0], 7, '2027-01-04'],
    ['うるう年の 2 月 29 日に止まる', [2028, 2, 22, 9, 0], 7, '2028-02-29'],
    ['うるう年でない年は 3 月に進む', [2027, 2, 22, 9, 0], 7, '2027-03-01'],
    ['0 日後はその日', [2026, 10, 6, 23, 59], 0, '2026-10-06'],
  ])('%s', (_label, [year, month, day, hour, minute], days, expected) => {
    expect(localDateAfterDays(new Date(year, month - 1, day, hour, minute), days)).toBe(expected);
  });

  it('JST の早朝（UTC ではまだ前日）でも端末の日付から数える', () => {
    // 2026-10-06 07:00 JST
    expect(localDateAfterDays(new Date('2026-10-05T22:00:00Z'), 7)).toBe('2026-10-13');
  });

  it('端末の地域で飛ばされた日（Pacific/Apia の 2011-12-30）もずれずに数える', () => {
    vi.stubEnv('TZ', 'Pacific/Apia');
    // 2011-12-29 09:00 in Apia; the next local day there is 12-31
    const date = new Date(2011, 11, 29, 9, 0);
    expect(localDateAfterDays(date, 1)).toBe('2011-12-30');
    expect(localDateAfterDays(date, 7)).toBe('2012-01-05');
  });

  it('夏時間の切り替えをまたいでも日付がずれない', () => {
    vi.stubEnv('TZ', 'America/New_York');
    // 2026-03-07 23:30; the clocks go forward on 03-08
    expect(localDateAfterDays(new Date(2026, 2, 7, 23, 30), 7)).toBe('2026-03-14');
    // 2026-10-31 23:30; the clocks go back on 11-01
    expect(localDateAfterDays(new Date(2026, 9, 31, 23, 30), 7)).toBe('2026-11-07');
  });
});

describe('daysUntilDate', () => {
  it.each([
    ['同じ日は 0', [2026, 10, 6, 23, 59], '2026-10-06', 0],
    ['7 日後', [2026, 10, 6, 7, 0], '2026-10-13', 7],
    ['年をまたぐ', [2026, 12, 28, 9, 0], '2027-01-04', 7],
    ['うるう日をまたぐ', [2028, 2, 22, 9, 0], '2028-03-01', 8],
    ['前の日は負', [2026, 10, 6, 7, 0], '2026-10-05', -1],
  ])('%s', (_label, [year, month, day, hour, minute], value, expected) => {
    expect(daysUntilDate(new Date(year, month - 1, day, hour, minute), value)).toBe(expected);
  });

  it.each([undefined, '', '2026-02-30', '2026/10/13'])('日付でない %j は null', (value) => {
    expect(daysUntilDate(new Date(2026, 9, 6), value)).toBeNull();
  });

  it('夏時間の切り替えをまたいでも日数がずれない', () => {
    vi.stubEnv('TZ', 'America/New_York');
    expect(daysUntilDate(new Date(2026, 2, 7, 23, 30), '2026-03-14')).toBe(7);
  });
});
