import { describe, it, expect } from 'vitest';
import { departmentProgress, markOf, roundProgress, setMark, type FacilityRound } from '../facility/facilityRound';

/** 3階東 and 内科外来 check h1; h3 applies to 病棟 only. */
function round(marks: FacilityRound['marks'] = {}): FacilityRound {
  return {
    version: 1,
    id: 'r1',
    startedAt: '2026-11-18T01:02:03.000Z',
    themeName: '手指衛生',
    items: [
      { id: 'h1', text: '消毒剤がある', targetGroups: [], excludedDepartments: [] },
      { id: 'h3', text: '床が清潔', targetGroups: ['病棟'], excludedDepartments: [] },
    ],
    departments: [
      { name: '3階東', group: '病棟' },
      { name: '内科外来', group: '外来' },
    ],
    members: [],
    marks,
    departmentComments: {},
    overallComment: '',
    photos: [],
  };
}

describe('setMark with 確認なし (skip)', () => {
  it('sets skip, and clears it when pressed again', () => {
    const r1 = setMark(round(), '3階東', 'h1', 'skip');
    expect(r1.marks).toEqual({ '3階東': { h1: 'skip' } });
    expect(markOf(r1, '3階東', 'h1')).toBe('skip');
    expect(setMark(r1, '3階東', 'h1', 'skip').marks).toEqual({ '3階東': {} });
  });

  it('changes ○ to skip, and skip to ×', () => {
    const r1 = setMark(round({ '3階東': { h1: 'ok' } }), '3階東', 'h1', 'skip');
    expect(r1.marks).toEqual({ '3階東': { h1: 'skip' } });
    expect(setMark(r1, '3階東', 'h1', 'ng').marks).toEqual({ '3階東': { h1: 'ng' } });
  });

  it('ignores skip on a cell that does not apply', () => {
    const r = round();
    expect(setMark(r, '内科外来', 'h3', 'skip')).toBe(r);
  });
});

describe('progress with 確認なし (skip)', () => {
  it('counts skip as entered', () => {
    const r = round({ '3階東': { h1: 'skip', h3: 'ok' }, 内科外来: { h1: 'skip' } });
    expect(departmentProgress(r, '3階東')).toEqual({ marked: 2, total: 2 });
    expect(departmentProgress(r, '内科外来')).toEqual({ marked: 1, total: 1 });
    expect(roundProgress(r)).toEqual({ marked: 3, total: 3 });
  });

  it('does not count skip once it is cleared', () => {
    const r = setMark(round({ '3階東': { h1: 'skip' } }), '3階東', 'h1', 'skip');
    expect(departmentProgress(r, '3階東')).toEqual({ marked: 0, total: 2 });
  });
});
