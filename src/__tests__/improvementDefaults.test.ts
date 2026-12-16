import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDueDays, readImprovementDefaults, rememberImprovementDefault, withImprovementDefaults } from '../improvementDefaults';
import type { RoundData } from '../types';

const KEY = 'icn-round:improvement-defaults';

afterEach(() => {
  vi.restoreAllMocks();
});

function round(): RoundData {
  return { inspectorName: '山田', wardName: '3階東病棟', startTime: '2026/10/06 07:00', checklistResults: [], generalPhotos: [], overallEvaluation: '' };
}

describe('readImprovementDefaults / rememberImprovementDefault', () => {
  it('何も覚えていなければ「入れる」「選ばない」', () => {
    expect(readImprovementDefaults()).toEqual({ hidden: false, request: '', dueDays: 7, confirm: false });
  });

  it('変えた設定を覚え、もう一方の設定は残す', () => {
    rememberImprovementDefault({ hidden: true });
    rememberImprovementDefault({ request: '次回ラウンドまでに改善してください' });

    expect(readImprovementDefaults()).toEqual({ hidden: true, request: '次回ラウンドまでに改善してください', dueDays: 7, confirm: false });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ hidden: true, request: '次回ラウンドまでに改善してください' });
  });

  it('既定の値に戻した設定は消え、両方戻すとキーごと消える', () => {
    rememberImprovementDefault({ hidden: true });
    rememberImprovementDefault({ request: '部署の改善策を記入して下さい' });

    rememberImprovementDefault({ hidden: false });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ request: '部署の改善策を記入して下さい' });
    rememberImprovementDefault({ request: '' });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ['壊れた JSON', '{hidden'],
    ['配列', '[true]'],
    ['文字列', '"hidden"'],
    ['null', 'null'],
    ['型の違う値', '{"hidden":"true","request":3}'],
    ['空の依頼の文', '{"hidden":1,"request":""}'],
  ])('%s は覚えていないものとして扱う', (_label, raw) => {
    localStorage.setItem(KEY, raw);
    expect(readImprovementDefaults()).toEqual({ hidden: false, request: '', dueDays: 7, confirm: false });
  });

  it('型の違う項目だけを捨て、読める項目は使う', () => {
    localStorage.setItem(KEY, '{"hidden":"yes","request":"以前の文言の依頼です"}');
    expect(readImprovementDefaults()).toEqual({ hidden: false, request: '以前の文言の依頼です', dueDays: 7, confirm: false });
  });

  it('書き込みに失敗しても throw しない', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => rememberImprovementDefault({ hidden: true })).not.toThrow();
  });

  it('読み出しに失敗したら覚えていないものとして扱う', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readImprovementDefaults()).toEqual({ hidden: false, request: '', dueDays: 7, confirm: false });
  });
});

describe('confirm', () => {
  it('監査用の確認欄を覚え、オフに戻すと忘れる', () => {
    rememberImprovementDefault({ confirm: true });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ confirm: true });
    expect(readImprovementDefaults().confirm).toBe(true);

    rememberImprovementDefault({ confirm: false });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('confirm の無い今までの設定はそのまま読み、確認欄はオフ', () => {
    localStorage.setItem(KEY, '{"hidden":true,"request":"部署の改善策を記入して下さい","dueDays":3}');
    expect(readImprovementDefaults()).toEqual({ hidden: true, request: '部署の改善策を記入して下さい', dueDays: 3, confirm: false });
  });

  it.each(['true', 1, null])('true 以外の値 %j はオフとして扱う', (value) => {
    localStorage.setItem(KEY, JSON.stringify({ confirm: value }));
    expect(readImprovementDefaults().confirm).toBe(false);
  });
});

describe('withImprovementDefaults', () => {
  it('覚えた設定をラウンドに入れる', () => {
    expect(withImprovementDefaults(round(), { hidden: true, request: '早急に改善が必要です。ICTが介入します。', dueDays: 7, confirm: false })).toEqual({
      ...round(),
      improvementHidden: true,
      improvementRequest: '早急に改善が必要です。ICTが介入します。',
    });
  });

  it('覚えた確認欄をラウンドに入れる', () => {
    expect(withImprovementDefaults(round(), { hidden: false, request: '', dueDays: 7, confirm: true })).toEqual({ ...round(), improvementConfirm: true });
  });

  it('既定の値ならラウンドに項目を足さない', () => {
    expect(JSON.stringify(withImprovementDefaults(round(), { hidden: false, request: '', dueDays: 7, confirm: false }))).toBe(JSON.stringify(round()));
  });
});

describe('due days', () => {
  it('覚えた日数を読み、7 日に戻すと忘れる', () => {
    rememberImprovementDefault({ dueDays: 3 });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ dueDays: 3 });
    expect(readImprovementDefaults().dueDays).toBe(3);

    rememberImprovementDefault({ dueDays: 7, confirm: false });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('空欄から始めることを覚え、覚えていない（7 日）とは区別する', () => {
    rememberImprovementDefault({ dueDays: null });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ dueDays: null });
    expect(readImprovementDefaults().dueDays).toBeNull();
  });

  it.each([0, 366, 2.5, -3, '3', true])('読めない日数 %j は覚えていないもの（7）として扱う', (value) => {
    localStorage.setItem(KEY, JSON.stringify({ hidden: true, dueDays: value }));
    expect(readImprovementDefaults()).toEqual({ hidden: true, request: '', dueDays: 7, confirm: false });
  });
});

describe('parseDueDays', () => {
  it.each([
    ['1', 1],
    ['365', 365],
    [' 14 ', 14],
    ['７', 7],
    ['１４', 14],
    ['１4', 14],
    ['３６５', 365],
    ['３６６', undefined],
    ['０', undefined],
    ['２．５', undefined],
    ['　', null],
    ['', null],
    ['  ', null],
    ['0', undefined],
    ['366', undefined],
    ['2.5', undefined],
    ['-3', undefined],
    ['1e2', undefined],
    ['あ', undefined],
  ])('%j -> %j', (text, expected) => {
    expect(parseDueDays(text)).toBe(expected);
  });
});
