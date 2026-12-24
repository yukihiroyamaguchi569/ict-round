import { describe, expect, it } from 'vitest';
import { attachImages, parseStoredDraft, toStoredDraft, type RoundDraft, type StoredDraft } from '../roundDraft';
import type { Photo } from '../types';

function photo(id: string, extra: Partial<Photo> = {}): Photo {
  return { id, dataUrl: `data:image/jpeg;base64,${id}`, comment: `comment ${id}`, timestamp: '2026-12-09T10:00:00Z', ...extra };
}

function draft(): RoundDraft {
  return {
    checklistId: 'default',
    savedRoundId: 'saved-1',
    roundData: {
      inspectorName: 'Inspector',
      wardName: 'Ward',
      startTime: '2026-12-09T09:00:00Z',
      checklistName: 'Checklist',
      checklistResults: [
        { itemId: 'i1', rating: 'A', photos: [photo('p1', { width: 800, height: 600 }), photo('p2')] },
        { itemId: 'i2', rating: null, photos: [] },
      ],
      generalPhotos: [photo('g1')],
      overallEvaluation: 'Good',
    },
  };
}

function stored(): StoredDraft {
  return toStoredDraft(draft()).record;
}

describe('toStoredDraft and attachImages', () => {
  it('splits off every image and puts them back to the same draft', () => {
    const { record, images } = toStoredDraft(draft());
    expect(images).toEqual([
      { id: 'p1', dataUrl: 'data:image/jpeg;base64,p1' },
      { id: 'p2', dataUrl: 'data:image/jpeg;base64,p2' },
      { id: 'g1', dataUrl: 'data:image/jpeg;base64,g1' },
    ]);
    expect(record.version).toBe(1);
    const allPhotos = [...record.roundData.checklistResults.flatMap((r) => r.photos), ...record.roundData.generalPhotos];
    expect(allPhotos.map((p) => p.dataUrl)).toEqual(['', '', '']);
    expect(attachImages(record, images)).toEqual(draft());
  });

  it('round-trips a draft without photos', () => {
    const empty: RoundDraft = {
      ...draft(),
      savedRoundId: null,
      roundData: { ...draft().roundData, checklistResults: [{ itemId: 'i1', rating: 'C', photos: [] }], generalPhotos: [] },
    };
    const { record, images } = toStoredDraft(empty);
    expect(images).toEqual([]);
    expect(attachImages(record, images)).toEqual(empty);
  });

  it('leaves the draft passed in as it is', () => {
    const original = draft();
    toStoredDraft(original);
    expect(original).toEqual(draft());
  });

  it('leaves out a photo without an image', () => {
    const { record, images } = toStoredDraft(draft());
    const restored = attachImages(record, images.filter((image) => image.id !== 'p2' && image.id !== 'g1'));
    expect(restored.roundData.checklistResults[0].photos.map((p) => p.id)).toEqual(['p1']);
    expect(restored.roundData.generalPhotos).toEqual([]);
  });

  it('leaves out a photo whose only image has an empty dataUrl, and keeps the others', () => {
    const { record, images } = toStoredDraft(draft());
    const emptied = images.map((image) => (image.id === 'p2' ? { id: 'p2', dataUrl: '' } : image));
    const restored = attachImages(record, emptied);
    expect(restored.roundData.checklistResults[0].photos.map((p) => p.id)).toEqual(['p1']);
    expect(restored.roundData.generalPhotos.map((p) => p.id)).toEqual(['g1']);
  });

  it('ignores images of no photo and malformed image records', () => {
    const { record, images } = toStoredDraft(draft());
    const extra = [{ id: 'other', dataUrl: 'x' }, null, 'p1', { id: 'p1' }, { id: 1, dataUrl: 'x' }, { dataUrl: 'x' }];
    expect(attachImages(record, [...images, ...extra])).toEqual(draft());
  });
});

describe('parseStoredDraft', () => {
  it('accepts a stored draft and returns a fresh copy with only the known fields', () => {
    const record = stored();
    const parsed = parseStoredDraft({ ...record, extra: 1 });
    expect(parsed).toEqual(record);
    expect(parsed).not.toBe(record);
  });

  it('accepts a draft without checklistName, savedRoundId null and photos without width / height', () => {
    const record = stored();
    delete record.roundData.checklistName;
    record.savedRoundId = null;
    expect(parseStoredDraft(record)).toEqual(record);
  });

  it('keeps the improvement due date', () => {
    const record = stored();
    record.roundData.improvementDueDate = '2026-12-26';
    expect(parseStoredDraft(record)?.roundData.improvementDueDate).toBe('2026-12-26');
  });

  it.each([1, null, {}])('drops an improvement due date of %j alone and keeps the draft', (value) => {
    const record: StoredDraft = structuredClone(stored());
    Object.assign(record.roundData, { improvementDueDate: value });
    const parsed = parseStoredDraft(record);
    expect(parsed).toEqual(stored());
    expect(parsed && 'improvementDueDate' in parsed.roundData).toBe(false);
  });

  it('keeps improvementHidden only when it is true, dropping other values alone', () => {
    const record = stored();
    record.roundData.improvementHidden = true;
    expect(parseStoredDraft(record)?.roundData.improvementHidden).toBe(true);

    for (const value of [false, 'true', 1, null]) {
      const broken: StoredDraft = structuredClone(stored());
      Object.assign(broken.roundData, { improvementHidden: value });
      expect(parseStoredDraft(broken)).toEqual(stored());
    }
  });

  it('keeps improvementConfirm only when it is true, dropping other values alone', () => {
    const record = stored();
    record.roundData.improvementConfirm = true;
    expect(parseStoredDraft(record)?.roundData.improvementConfirm).toBe(true);

    for (const value of [false, 'true', 1, null]) {
      const broken: StoredDraft = structuredClone(stored());
      Object.assign(broken.roundData, { improvementConfirm: value });
      expect(parseStoredDraft(broken)).toEqual(stored());
    }
  });

  it('keeps a string improvementRequest and drops other values alone', () => {
    const record = stored();
    record.roundData.improvementRequest = '部署の改善策を記入して下さい';
    expect(parseStoredDraft(record)?.roundData.improvementRequest).toBe('部署の改善策を記入して下さい');

    const broken: StoredDraft = structuredClone(stored());
    Object.assign(broken.roundData, { improvementRequest: 3 });
    expect(parseStoredDraft(broken)).toEqual(stored());
  });

  it('accepts every rating', () => {
    for (const rating of ['A', 'B', 'C', 'unchecked', null] as const) {
      const record = stored();
      record.roundData.checklistResults[0].rating = rating;
      expect(parseStoredDraft(record)?.roundData.checklistResults[0].rating).toBe(rating);
    }
  });

  it.each([null, undefined, 'draft', [], 1])('returns null for %j', (value) => {
    expect(parseStoredDraft(value)).toBeNull();
  });

  const REMOVE = Symbol('remove');
  const R = ['roundData'];
  const RESULT0 = [...R, 'checklistResults', 0];
  const PHOTO0 = [...RESULT0, 'photos', 0];
  const GENERAL0 = [...R, 'generalPhotos', 0];
  const breakers: [string, (string | number)[], unknown][] = [
    ['version 2', ['version'], 2],
    ['no version', ['version'], REMOVE],
    ['checklistId a number', ['checklistId'], 1],
    ['savedRoundId a number', ['savedRoundId'], 1],
    ['savedRoundId missing', ['savedRoundId'], REMOVE],
    ['roundData missing', R, REMOVE],
    ['roundData an array', R, []],
    ['inspectorName missing', [...R, 'inspectorName'], REMOVE],
    ['wardName a number', [...R, 'wardName'], 1],
    ['startTime null', [...R, 'startTime'], null],
    ['overallEvaluation missing', [...R, 'overallEvaluation'], REMOVE],
    ['checklistName a number', [...R, 'checklistName'], 1],
    ['checklistResults not an array', [...R, 'checklistResults'], {}],
    ['generalPhotos not an array', [...R, 'generalPhotos'], null],
    ['a result not an object', [...R, 'checklistResults', 1], 'i2'],
    ['itemId missing', [...RESULT0, 'itemId'], REMOVE],
    ['rating D', [...RESULT0, 'rating'], 'D'],
    ['rating 未確認 as text', [...RESULT0, 'rating'], '未確認'],
    ['rating missing', [...RESULT0, 'rating'], REMOVE],
    ['photos not an array', [...RESULT0, 'photos'], 'p1'],
    ['a photo not an object', GENERAL0, null],
    ['photo id missing', [...PHOTO0, 'id'], REMOVE],
    ['photo id a number', [...GENERAL0, 'id'], 1],
    ['photo dataUrl missing', [...GENERAL0, 'dataUrl'], REMOVE],
    ['photo comment missing', [...GENERAL0, 'comment'], REMOVE],
    ['photo timestamp a number', [...GENERAL0, 'timestamp'], 1],
    ['photo width a string', [...PHOTO0, 'width'], '800'],
    ['photo height null', [...PHOTO0, 'height'], null],
  ];

  /** Sets (or removes) the value at `path` in a copy of a valid stored draft. */
  function brokenAt(path: (string | number)[], value: unknown): unknown {
    const record: unknown = structuredClone(stored());
    let target: unknown = record;
    for (const key of path.slice(0, -1)) target = Reflect.get(Object(target), key);
    const last = path[path.length - 1];
    if (value === REMOVE) Reflect.deleteProperty(Object(target), last);
    else Reflect.set(Object(target), last, value);
    return record;
  }

  it.each(breakers)('returns null when %s', (_name, path, value) => {
    expect(parseStoredDraft(brokenAt(path, value))).toBeNull();
  });
});
