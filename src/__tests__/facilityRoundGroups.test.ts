import { describe, it, expect } from 'vitest';
import { createFacilityRound, type FacilityRound } from '../facility/facilityRound';
import type { FacilityGroup, FacilitySettings } from '../facility/facilitySettings';
import { mergeFacilityRounds } from '../facility/mergeFacilityRounds';

const WARD: FacilityGroup = { name: '病棟', visit: 'always' };
const CLINIC: FacilityGroup = { name: '外来', visit: 'select' };
const LAB: FacilityGroup = { name: '検査', visit: 'select' };

/** Departments are listed in another order than their groups. */
function settings(): FacilitySettings {
  return {
    version: 1,
    groups: [{ ...WARD }, { ...CLINIC }, { ...LAB }],
    departments: [
      { name: '検査室', group: '検査' },
      { name: '内科外来', group: '外来' },
      { name: '3階東', group: '病棟' },
    ],
    themes: [{ name: '環境', items: [{ id: 'e1', text: '棚', targetGroups: [], excludedDepartments: [] }] }],
    members: [],
  };
}

function start(selectedGroups: string[], from: FacilitySettings = settings()): FacilityRound {
  const startedAt = new Date('2026-11-18T01:00:00.000Z');
  const round = createFacilityRound({ settings: from, themeName: '環境', selectedGroups, members: [], startedAt, id: 'r1' });
  if (!round) throw new Error('round expected');
  return round;
}

/** A round as started before the groups were recorded. */
function startWithoutGroups(selectedGroups: string[]): FacilityRound {
  const round = start(selectedGroups);
  delete round.groups;
  return round;
}

function merge(base: FacilityRound, incoming: FacilityRound): FacilityRound {
  const result = mergeFacilityRounds(base, incoming);
  if (!result.ok) throw new Error(`merge failed: ${result.reason}`);
  return result.round;
}

describe('createFacilityRound groups', () => {
  it('records only the visited groups, in the order of the settings', () => {
    expect(start(['検査', '外来']).groups).toEqual([WARD, CLINIC, LAB]);
    expect(start(['検査']).groups).toEqual([WARD, LAB]);
  });

  it('leaves out a visited group without a department', () => {
    const s = settings();
    s.departments = s.departments.filter((d) => d.group !== '病棟');
    expect(start(['外来'], s).groups).toEqual([CLINIC]);
  });

  it('does not share the groups with the settings', () => {
    const s = settings();
    const round = start([], s);
    s.groups[0].visit = 'select';
    expect(round.groups).toEqual([WARD]);
  });
});

describe('mergeFacilityRounds groups', () => {
  it('adds the groups only the other device has, after the ones here', () => {
    expect(merge(start(['検査']), start(['外来'])).groups).toEqual([WARD, LAB, CLINIC]);
  });

  it('keeps the visit mode of this round for the same name', () => {
    const incoming = { ...start([]), groups: [{ ...WARD, visit: 'select' as const }] };
    expect(merge(start([]), incoming).groups).toEqual([WARD]);
  });

  it('adds a group of the other device even when its department is in another group here', () => {
    const incoming = start([]);
    incoming.groups = [{ name: '別', visit: 'select' }];
    incoming.departments = [{ name: '3階東', group: '別' }];
    expect(merge(start([]), incoming).groups).toEqual([WARD, { name: '別', visit: 'select' }]);
  });

  it('uses the groups of the side that has them', () => {
    expect(merge(startWithoutGroups([]), start(['外来'])).groups).toEqual([WARD, CLINIC]);
    // The added clinic is not listed: its visit mode is unknown.
    const round = merge(start([]), startWithoutGroups(['外来']));
    expect(round.departments.map((d) => d.group)).toEqual(['病棟', '外来']);
    expect(round.groups).toEqual([WARD]);
  });

  it('stays without the key when neither side has groups', () => {
    expect(merge(startWithoutGroups([]), startWithoutGroups(['外来']))).not.toHaveProperty('groups');
  });

  it.each([
    ['both sides', start(['検査']), start(['外来'])],
    ['the other device only', startWithoutGroups(['検査']), start(['外来'])],
    ['this device only', start(['検査']), startWithoutGroups(['外来'])],
  ])('gives the same result when merged twice (groups on %s)', (_label, base, incoming) => {
    const once = merge(base, incoming);
    expect(merge(once, incoming)).toEqual(once);
  });

  it('changes neither input and shares no group with them', () => {
    const base = start(['検査']);
    const incoming = start(['外来']);
    const before = structuredClone([base, incoming]);
    for (const group of merge(base, incoming).groups ?? []) group.name = '変更';
    expect([base, incoming]).toEqual(before);
  });
});
