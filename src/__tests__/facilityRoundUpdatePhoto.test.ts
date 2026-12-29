import { describe, expect, it } from 'vitest';
import { updatePhotoRef, type FacilityRound, type RoundPhotoRef } from '../facility/facilityRound';

function round(photos: RoundPhotoRef[]): FacilityRound {
  return {
    version: 1,
    id: 'r1',
    startedAt: '2026-11-18T01:02:03.000Z',
    themeName: '手指衛生',
    items: [{ id: 'h1', text: '消毒剤がある', targetGroups: [], excludedDepartments: [] }],
    departments: [{ name: '3階東', group: '病棟' }],
    members: [],
    marks: { '3階東': { h1: 'ng' } },
    departmentComments: {},
    overallComment: '',
    photos,
  };
}

function photo(patch: Partial<RoundPhotoRef> = {}): RoundPhotoRef {
  return { id: 'p1', department: '3階東', itemId: 'h1', comment: '', takenAt: '2026-11-18T01:05:00.000Z', ...patch };
}

describe('updatePhotoRef', () => {
  it('直しても id・部署・項目・並びの位置は変わらず、ほかの写真と元のラウンドはそのまま', () => {
    const r = round([photo(), photo({ id: 'p2' })]);
    const patch = { comment: '直した', takenAt: '2026-11-18T02:00:00.000Z', width: 640, height: 480 };
    const next = updatePhotoRef(r, 'p1', patch);
    expect(next.photos).toEqual([{ ...photo(), ...patch }, photo({ id: 'p2' })]);
    expect(r.photos[0]).toEqual(photo());
  });

  it('コメントだけを直し、空にもできる', () => {
    const r = round([photo({ comment: '汚れ', width: 640, height: 480 })]);
    expect(updatePhotoRef(r, 'p1', { comment: '' }).photos).toEqual([photo({ comment: '', width: 640, height: 480 })]);
  });

  it('無い id や、変わらない内容ならそのまま', () => {
    const r = round([photo({ comment: '汚れ' })]);
    expect(updatePhotoRef(r, 'zz', { comment: 'x' })).toBe(r);
    expect(updatePhotoRef(r, 'p1', { comment: '汚れ' })).toBe(r);
  });
});
