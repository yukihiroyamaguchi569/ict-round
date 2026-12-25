import { describe, it, expect } from 'vitest';
import { createFacilityRound, type FacilityRound } from '../facility/facilityRound';
import type { FacilityGroup, FacilitySettings } from '../facility/facilitySettings';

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
