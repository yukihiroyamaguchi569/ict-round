import { describe, it, expect } from 'vitest';
import type { FacilityRound, RoundPhotoRef } from '../facility/facilityRound';
import { mergeFacilityRounds, type MergeResult } from '../facility/mergeFacilityRounds';

/**
 * Two devices' rounds of one theme: the same item texts under other ids (a* here, b* there).
 * 外来の掲示 applies to 外来 only; the other device also visited 内科外来.
 */
function deviceRound(side: 'a' | 'b', marks: FacilityRound['marks'], photos: RoundPhotoRef[] = []): FacilityRound {
  return {
    version: 1,
    id: `round-${side}`,
    startedAt: '2026-11-18T01:00:00.000Z',
    themeName: '手指衛生',
    items: [
      { id: `${side}1`, text: '消毒剤がある', targetGroups: [], excludedDepartments: [] },
      { id: `${side}2`, text: '手順の掲示', targetGroups: [], excludedDepartments: [] },
      { id: `${side}3`, text: '外来の掲示', targetGroups: ['外来'], excludedDepartments: [] },
    ],
    departments: side === 'a'
      ? [{ name: '3階東', group: '病棟' }]
      : [{ name: '3階東', group: '病棟' }, { name: '内科外来', group: '外来' }],
    members: [],
    marks,
    departmentComments: {},
    overallComment: '',
    photos,
  };
}

const base = (marks: FacilityRound['marks'] = {}) => deviceRound('a', marks);
const incoming = (marks: FacilityRound['marks'] = {}, photos: RoundPhotoRef[] = []) => deviceRound('b', marks, photos);

function merged(result: MergeResult) {
  if (!result.ok) throw new Error(`merge failed: ${result.reason}`);
  return result;
}

describe('mergeFacilityRounds with 確認なし (skip)', () => {
  it.each([
    ['skip', 'ok', 'ok'],
    ['skip', 'ng', 'ng'],
    ['ok', 'skip', 'ok'],
    ['ng', 'skip', 'ng'],
  ] as const)('takes ○ / × over skip without a conflict (here %s, other %s)', (mine, theirs, expected) => {
    const { round, report } = merged(mergeFacilityRounds(base({ '3階東': { a1: mine } }), incoming({ '3階東': { b1: theirs } })));
    expect(round.marks['3階東']).toEqual({ a1: expected });
    expect(report.conflicts).toEqual([]);
  });

  it('takes skip found on one side only, either side', () => {
    const fromBase = merged(mergeFacilityRounds(base({ '3階東': { a1: 'skip' } }), incoming()));
    expect(fromBase.round.marks['3階東']).toEqual({ a1: 'skip' });
    const fromIncoming = merged(mergeFacilityRounds(base(), incoming({ '3階東': { b1: 'skip' } })));
    expect(fromIncoming.round.marks['3階東']).toEqual({ a1: 'skip' });
    expect([...fromBase.report.conflicts, ...fromIncoming.report.conflicts]).toEqual([]);
  });

  it('keeps skip when both sides have it', () => {
    const { round, report } = merged(mergeFacilityRounds(base({ '3階東': { a1: 'skip' } }), incoming({ '3階東': { b1: 'skip' } })));
    expect(round.marks['3階東']).toEqual({ a1: 'skip' });
    expect(report.conflicts).toEqual([]);
  });

  it('takes × without a conflict when the other device has a photo on a cell marked skip here', () => {
    const photo: RoundPhotoRef = { id: 'p1', department: '3階東', itemId: 'b1', comment: '', takenAt: '2026-11-18T03:10:00.000Z' };
    const { round, report } = merged(mergeFacilityRounds(base({ '3階東': { a1: 'skip' } }), incoming({}, [photo])));
    expect(round.marks['3階東']).toEqual({ a1: 'ng' });
    expect(report.conflicts).toEqual([]);
    expect(round.photos).toEqual([{ ...photo, itemId: 'a1' }]);
  });

  it('still takes × and reports the cell when ○ and × differ next to skipped cells', () => {
    const { round, report } = merged(mergeFacilityRounds(
      base({ '3階東': { a1: 'ok', a2: 'skip' } }),
      incoming({ '3階東': { b1: 'ng', b2: 'ok' } }),
    ));
    expect(round.marks['3階東']).toEqual({ a1: 'ng', a2: 'ok' });
    expect(report.conflicts).toEqual([{ department: '3階東', itemText: '消毒剤がある' }]);
  });

  it('gives the same round when merged twice, in both directions', () => {
    const mine = base({ '3階東': { a1: 'skip', a2: 'ok' } });
    const theirs = incoming({ '3階東': { b1: 'ng', b2: 'skip' }, 内科外来: { b3: 'skip' } });
    const once = merged(mergeFacilityRounds(mine, theirs));
    expect(once.round.marks).toEqual({ '3階東': { a1: 'ng', a2: 'ok' }, 内科外来: { a3: 'skip' } });
    const twice = merged(mergeFacilityRounds(once.round, theirs));
    expect(twice.round).toEqual(once.round);
    expect(twice.report.conflicts).toEqual([]);

    const reverse = merged(mergeFacilityRounds(theirs, mine));
    expect(reverse.round.marks).toEqual({ '3階東': { b1: 'ng', b2: 'ok' }, 内科外来: { b3: 'skip' } });
    expect(merged(mergeFacilityRounds(reverse.round, mine)).round).toEqual(reverse.round);
  });
});
