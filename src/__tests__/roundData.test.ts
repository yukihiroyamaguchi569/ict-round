import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_ROUND,
  formatStartTime,
  createRound,
  setRating,
  addPhoto,
  deleteItemPhoto,
  deleteGeneralPhoto,
  setEvaluation,
  setImprovementConfirm,
  reportHasConfirm,
  setInspectorName,
  setImprovementDueDate,
  setImprovementHidden,
  setImprovementRequest,
  savedRoundTitle,
  buildSavedRound,
  buildPhoto,
  saveErrorMessage,
  saveErrorReason,
  roundSaveErrorMessage,
  parseStartDate,
} from '../roundData';
import type { Photo, RoundData, SavedChecklist } from '../types';

const CHECKLIST: SavedChecklist = {
  id: 'ward',
  name: '病棟用',
  createdAt: '2026-01-01T00:00:00.000Z',
  categories: [
    {
      category: '手指衛生',
      items: [
        { id: 'h1', category: '手指衛生', description: '消毒剤' },
        { id: 'h2', category: '手指衛生', description: '掲示' },
      ],
    },
    { category: '環境', items: [{ id: 'e1', category: '環境', description: '清掃' }] },
  ],
};

function photo(id: string): Photo {
  return { id, dataUrl: 'data:image/jpeg;base64,AA', comment: id, timestamp: '07:05' };
}

function round(): RoundData {
  return {
    inspectorName: '山田',
    wardName: '3東',
    startTime: '2026/10/06 07:00',
    checklistResults: [
      { itemId: 'h1', rating: 'A', photos: [photo('p1'), photo('p2')] },
      { itemId: 'h2', rating: null, photos: [] },
    ],
    generalPhotos: [photo('g1'), photo('g2')],
    overallEvaluation: '良好',
    checklistName: '病棟用',
  };
}

const QUOTA_MESSAGE =
  '保存容量の上限に達したため保存できませんでした。写真の枚数を減らすか、「保存済みラウンド」から不要なデータを削除してください。';
const GENERIC_MESSAGE = '保存に失敗しました。しばらくしてからもう一度お試しください。';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('EMPTY_ROUND', () => {
  it('has no participant, results, photos or evaluation', () => {
    expect(EMPTY_ROUND).toEqual({
      inspectorName: '',
      wardName: '',
      startTime: '',
      checklistResults: [],
      generalPhotos: [],
      overallEvaluation: '',
    });
  });
});

describe('formatStartTime', () => {
  it('formats the local date and time with zero padding', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    // 2026-01-02 03:04 in Tokyo
    expect(formatStartTime(new Date('2026-01-01T18:04:59Z'))).toBe('2026/01/02 03:04');
  });
});

describe('createRound', () => {
  it('lists every item of every category, unrated and without photos', () => {
    expect(createRound(CHECKLIST, '山田', '3東', 'T')).toEqual({
      inspectorName: '山田',
      wardName: '3東',
      startTime: 'T',
      checklistResults: [
        { itemId: 'h1', rating: null, photos: [] },
        { itemId: 'h2', rating: null, photos: [] },
        { itemId: 'e1', rating: null, photos: [] },
      ],
      generalPhotos: [],
      overallEvaluation: '',
      checklistName: '病棟用',
    });
  });

  it('gives an empty checklist no results', () => {
    expect(createRound({ ...CHECKLIST, categories: [] }, '山田', '', 'T').checklistResults).toEqual([]);
  });
});

describe('setRating', () => {
  it('rates only the matching item', () => {
    const next = setRating(round(), 'h2', 'C');
    expect(next.checklistResults.map((r) => r.rating)).toEqual(['A', 'C']);
  });

  it('clears a rating with null', () => {
    expect(setRating(round(), 'h1', null).checklistResults[0].rating).toBeNull();
  });

  it('keeps the photos of the rated item and the rest of the round', () => {
    const before = round();
    const next = setRating(before, 'h1', 'B');
    expect(next.checklistResults[0].photos).toEqual(before.checklistResults[0].photos);
    expect({ ...next, checklistResults: [] }).toEqual({ ...before, checklistResults: [] });
  });

  it('changes nothing for an unknown item and does not mutate the input', () => {
    const before = round();
    const snapshot = structuredClone(before);
    expect(setRating(before, 'missing', 'A')).toEqual(snapshot);
    setRating(before, 'h2', 'C');
    expect(before).toEqual(snapshot);
  });
});

describe('addPhoto', () => {
  it('appends to the general photos when no item is given', () => {
    const next = addPhoto(round(), photo('g3'));
    expect(next.generalPhotos.map((p) => p.id)).toEqual(['g1', 'g2', 'g3']);
    expect(next.checklistResults).toEqual(round().checklistResults);
  });

  it('treats an empty item id as a general photo', () => {
    expect(addPhoto(round(), photo('g3'), '').generalPhotos).toHaveLength(3);
  });

  it('appends to the photos of the given item only', () => {
    const next = addPhoto(round(), photo('p3'), 'h1');
    expect(next.checklistResults[0].photos.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(next.checklistResults[1].photos).toEqual([]);
    expect(next.generalPhotos).toEqual(round().generalPhotos);
  });

  it('keeps the rating of the item and does not mutate the input', () => {
    const before = round();
    const snapshot = structuredClone(before);
    expect(addPhoto(before, photo('p3'), 'h1').checklistResults[0].rating).toBe('A');
    addPhoto(before, photo('g3'));
    expect(before).toEqual(snapshot);
  });
});

describe('deleteItemPhoto', () => {
  it('removes the photo from the given item only', () => {
    const next = deleteItemPhoto(round(), 'h1', 'p1');
    expect(next.checklistResults[0]).toEqual({ itemId: 'h1', rating: 'A', photos: [photo('p2')] });
    expect(next.generalPhotos).toEqual(round().generalPhotos);
  });

  it('does not remove a photo with the same id from another item', () => {
    const before = addPhoto(round(), photo('p1'), 'h2');
    const next = deleteItemPhoto(before, 'h1', 'p1');
    expect(next.checklistResults[1].photos.map((p) => p.id)).toEqual(['p1']);
  });

  it('changes nothing for an unknown photo and does not mutate the input', () => {
    const before = round();
    const snapshot = structuredClone(before);
    expect(deleteItemPhoto(before, 'h1', 'missing')).toEqual(snapshot);
    deleteItemPhoto(before, 'h1', 'p1');
    expect(before).toEqual(snapshot);
  });
});

describe('deleteGeneralPhoto', () => {
  it('removes only the matching general photo', () => {
    const next = deleteGeneralPhoto(round(), 'g1');
    expect(next.generalPhotos.map((p) => p.id)).toEqual(['g2']);
    expect(next.checklistResults).toEqual(round().checklistResults);
  });

  it('changes nothing for an unknown photo and does not mutate the input', () => {
    const before = round();
    const snapshot = structuredClone(before);
    expect(deleteGeneralPhoto(before, 'missing')).toEqual(snapshot);
    deleteGeneralPhoto(before, 'g1');
    expect(before).toEqual(snapshot);
  });
});

describe('setImprovementDueDate', () => {
  it('日付を入れ、元のラウンドは変えない', () => {
    const before = round();
    expect(setImprovementDueDate(before, '2026-12-26')).toEqual({ ...round(), improvementDueDate: '2026-12-26' });
    expect(before).toEqual(round());
  });

  it('日付を入れ直すと置き換わる', () => {
    const withDate = setImprovementDueDate(round(), '2026-12-26');
    expect(setImprovementDueDate(withDate, '2027-01-05').improvementDueDate).toBe('2027-01-05');
  });

  it('空にすると項目ごと消え、開いたときと同じ JSON に戻る', () => {
    const cleared = setImprovementDueDate(setImprovementDueDate(round(), '2026-12-26'), '');
    expect('improvementDueDate' in cleared).toBe(false);
    expect(JSON.stringify(cleared)).toBe(JSON.stringify(round()));
  });

  it('日付の無いラウンドを空にしても項目は増えない', () => {
    expect('improvementDueDate' in setImprovementDueDate(round(), '')).toBe(false);
  });

  it('同じ日付なら元のラウンドをそのまま返す（変更にしない）', () => {
    const withDate = setImprovementDueDate(round(), '2026-12-26');
    expect(setImprovementDueDate(withDate, '2026-12-26')).toBe(withDate);
    const without = round();
    expect(setImprovementDueDate(without, '')).toBe(without);
  });
});

describe('setImprovementHidden', () => {
  it('出さないときだけ true を持ち、入れ直すと項目ごと消えて開いたときと同じ JSON に戻る', () => {
    const hidden = setImprovementHidden(round(), true);
    expect(hidden.improvementHidden).toBe(true);

    const shown = setImprovementHidden(hidden, false);
    expect('improvementHidden' in shown).toBe(false);
    expect(JSON.stringify(shown)).toBe(JSON.stringify(round()));
  });

  it('提出期限は隠しても残す', () => {
    const hidden = setImprovementHidden(setImprovementDueDate(round(), '2026-12-26'), true);
    expect(hidden.improvementDueDate).toBe('2026-12-26');
  });
});

describe('setImprovementRequest', () => {
  it('選んだ文を持ち、「選ばない」で項目ごと消えて開いたときと同じ JSON に戻る', () => {
    const chosen = setImprovementRequest(round(), '早急に改善が必要です。ICTが介入します。');
    expect(chosen.improvementRequest).toBe('早急に改善が必要です。ICTが介入します。');

    const cleared = setImprovementRequest(chosen, '');
    expect('improvementRequest' in cleared).toBe(false);
    expect(JSON.stringify(cleared)).toBe(JSON.stringify(round()));
  });
});

describe('setImprovementConfirm / reportHasConfirm', () => {
  it('付けるときだけ true を持ち、外すと項目ごと消えて開いたときと同じ JSON に戻る', () => {
    const on = setImprovementConfirm(round(), true);
    expect(on.improvementConfirm).toBe(true);

    const off = setImprovementConfirm(on, false);
    expect('improvementConfirm' in off).toBe(false);
    expect(JSON.stringify(off)).toBe(JSON.stringify(round()));
  });

  it('4 を報告書に入れ、確認欄がオンのときだけ確認欄を出す', () => {
    expect(reportHasConfirm(round())).toBe(false);
    expect(reportHasConfirm(setImprovementConfirm(round(), true))).toBe(true);
    expect(reportHasConfirm(setImprovementHidden(setImprovementConfirm(round(), true), true))).toBe(false);
    expect(reportHasConfirm(setImprovementHidden(round(), true))).toBe(false);
  });
});

describe('setEvaluation / setInspectorName', () => {
  it('replaces the overall evaluation as typed', () => {
    const before = round();
    expect(setEvaluation(before, '  要改善  ')).toEqual({ ...round(), overallEvaluation: '  要改善  ' });
    expect(before.overallEvaluation).toBe('良好');
  });

  it('replaces the participant name', () => {
    const before = round();
    expect(setInspectorName(before, '鈴木')).toEqual({ ...round(), inspectorName: '鈴木' });
    expect(before.inspectorName).toBe('山田');
  });
});

describe('savedRoundTitle', () => {
  it('joins the name and ward, followed by the start time', () => {
    expect(savedRoundTitle(round())).toBe('山田 / 3東（2026/10/06 07:00）');
  });

  it('leaves out the ward when it is empty', () => {
    expect(savedRoundTitle({ ...round(), wardName: '' })).toBe('山田（2026/10/06 07:00）');
  });
});

describe('buildSavedRound', () => {
  it('wraps the round with its id, title, save time, format version and checklist', () => {
    const data = round();
    expect(buildSavedRound('r1', data, 'ward', '2026-10-05T22:00:00.000Z')).toEqual({
      id: 'r1',
      title: '山田 / 3東（2026/10/06 07:00）',
      savedAt: '2026-10-05T22:00:00.000Z',
      version: 1,
      checklistId: 'ward',
      roundData: data,
    });
  });
});

describe('saveErrorMessage', () => {
  it.each(['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'])('explains a full storage for %s', (name) => {
    expect(saveErrorMessage(new DOMException('full', name))).toBe(QUOTA_MESSAGE);
  });

  it('gives the generic message for another DOMException', () => {
    expect(saveErrorMessage(new DOMException('denied', 'SecurityError'))).toBe(GENERIC_MESSAGE);
  });

  it('gives the generic message for an Error named like a quota error', () => {
    const err = new Error('full');
    err.name = 'QuotaExceededError';
    expect(saveErrorMessage(err)).toBe(GENERIC_MESSAGE);
  });

  it('gives the generic message for a non-error value', () => {
    expect(saveErrorMessage('boom')).toBe(GENERIC_MESSAGE);
    expect(saveErrorMessage(undefined)).toBe(GENERIC_MESSAGE);
  });
});

describe('saveErrorReason', () => {
  it.each(['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'])('is quota for a DOMException named %s', (name) => {
    expect(saveErrorReason(new DOMException('full', name))).toBe('quota');
  });

  it('is other for another DOMException', () => {
    expect(saveErrorReason(new DOMException('denied', 'SecurityError'))).toBe('other');
  });

  it('is other for an Error named like a quota error', () => {
    const err = new Error('full');
    err.name = 'QuotaExceededError';
    expect(saveErrorReason(err)).toBe('other');
  });

  it('is other for a non-error value', () => {
    expect(saveErrorReason('boom')).toBe('other');
    expect(saveErrorReason(undefined)).toBe('other');
    expect(saveErrorReason(null)).toBe('other');
  });
});

describe('roundSaveErrorMessage', () => {
  it.each(['quota', 'other'] as const)('for %s says the input is still on screen and points to the report', (reason) => {
    const message = roundSaveErrorMessage(reason);
    expect(message).toContain('入力した内容は、まだ画面に残っています。');
    expect(message).toContain('「レポート」ボタンから Word に出力');
    expect(message).toContain('アプリを閉じたり開始画面に戻ったりする前に');
  });

  it('for quota explains the full storage and how to free space', () => {
    const message = roundSaveErrorMessage('quota');
    expect(message.startsWith('保存容量の上限に達したため、この端末に保存できませんでした。\n\n')).toBe(true);
    expect(message).toContain('開始画面の「保存済みラウンド」から古いラウンドを削除');
  });

  it('for other asks to try again and does not mention saved rounds', () => {
    const message = roundSaveErrorMessage('other');
    expect(message.startsWith('保存に失敗しました。しばらくしてからもう一度お試しください。\n\n')).toBe(true);
    expect(message).not.toContain('保存済みラウンド');
    expect(message).not.toContain('保存容量');
  });
});

describe('buildPhoto', () => {
  const addedAt = new Date(2026, 9, 6, 9, 5, 3);

  it('builds the photo with the given ID, the local time, the trimmed comment and the size', () => {
    const p = buildPhoto({ dataUrl: 'data:image/jpeg;base64,AA', comment: '  床に汚れ \n', size: { width: 640, height: 480 } }, 'id1', addedAt);
    expect(p).toStrictEqual({
      id: 'id1',
      dataUrl: 'data:image/jpeg;base64,AA',
      comment: '床に汚れ',
      timestamp: addedAt.toLocaleString('ja-JP'),
      width: 640,
      height: 480,
    });
    // The photo is embedded in the exported report as JSON, so keep the field order stable
    expect(Object.keys(p)).toEqual(['id', 'dataUrl', 'comment', 'timestamp', 'width', 'height']);
  });

  it('formats the time as a Japanese local date and time', () => {
    expect(buildPhoto({ dataUrl: 'd', comment: '', size: null }, 'id', addedAt).timestamp).toBe('2026/10/6 9:05:03');
  });

  it('leaves the size undefined when it is unknown', () => {
    const p = buildPhoto({ dataUrl: 'd', comment: '   ', size: null }, 'id', addedAt);
    expect(p.comment).toBe('');
    expect(p.width).toBeUndefined();
    expect(p.height).toBeUndefined();
  });
});

describe('parseStartDate', () => {
  it('formatStartTime の形から端末の日付を読む', () => {
    const date = parseStartDate('2026/10/06 07:00');
    expect([date?.getFullYear(), date?.getMonth(), date?.getDate()]).toEqual([2026, 9, 6]);
  });

  it.each(['', '2026-10-06', '2026/02/30 07:00', '不明'])('読めない %j は null', (value) => {
    expect(parseStartDate(value)).toBeNull();
  });
});
