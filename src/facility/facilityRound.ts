import type { FacilityDepartment, FacilityGroup, FacilityMember, FacilitySettings, ThemeItem } from './facilitySettings';

/**
 * A cell's result: ○, ×, or "確認なし" pressed (skip). A cell without a mark is not entered yet;
 * "not applicable" is derived, never stored.
 */
export type Mark = 'ok' | 'ng' | 'skip';

/**
 * A photo of a department: on an × cell when it has `itemId`, otherwise of the department itself
 * (something noticed apart from the items). The image itself (dataUrl) is stored separately under `id`.
 */
export interface RoundPhotoRef {
  id: string;
  department: string;
  itemId?: string;
  comment: string;
  takenAt: string;
  width?: number;
  height?: number;
}

/**
 * One all-department round. Holds a copy of the settings taken at the start
 * (theme name, items, groups, departments, members), since reloading the settings changes the item IDs.
 */
export interface FacilityRound {
  version: 1;
  id: string;
  /** ISO 8601. */
  startedAt: string;
  themeName: string;
  items: ThemeItem[];
  /**
   * The visited groups that have a department in the round, in the order of the settings.
   * Merging another device's round adds its groups at the end.
   * Absent in rounds started before this field existed.
   */
  groups?: FacilityGroup[];
  /** In the order of the settings' departments. */
  departments: FacilityDepartment[];
  members: FacilityMember[];
  /** Department name -> item id -> mark. */
  marks: Record<string, Record<string, Mark>>;
  departmentComments: Record<string, string>;
  overallComment: string;
  photos: RoundPhotoRef[];
}

export interface Progress {
  marked: number;
  total: number;
}

export interface CreateRoundInput {
  settings: FacilitySettings;
  themeName: string;
  /** Groups picked for this round; `always` groups and unknown names are ignored. */
  selectedGroups: string[];
  members: FacilityMember[];
  startedAt: Date;
  id: string;
}

/** Starts a round, or null when the theme is missing or no department is visited. */
export function createFacilityRound(input: CreateRoundInput): FacilityRound | null {
  const { settings, themeName, selectedGroups } = input;
  const theme = settings.themes.find((t) => t.name === themeName);
  if (!theme) return null;
  const selected = new Set(selectedGroups);
  const visited = settings.groups.filter((g) => g.visit === 'always' || selected.has(g.name));
  const visitedNames = new Set(visited.map((g) => g.name));
  const departments = settings.departments.filter((d) => visitedNames.has(d.group)).map((d) => ({ ...d }));
  if (departments.length === 0) return null;
  return {
    version: 1,
    id: input.id,
    startedAt: input.startedAt.toISOString(),
    themeName: theme.name,
    items: theme.items.map(copyItem),
    groups: visited.filter((g) => departments.some((d) => d.group === g.name)).map((g) => ({ ...g })),
    departments,
    members: input.members.map((m) => ({ ...m })),
    marks: {},
    departmentComments: {},
    overallComment: '',
    photos: [],
  };
}

function copyItem(item: ThemeItem): ThemeItem {
  return { ...item, targetGroups: [...item.targetGroups], excludedDepartments: [...item.excludedDepartments] };
}

/** An item applies when its target groups are empty or include the department's group, and the department is not excluded. */
export function isApplicable(item: ThemeItem, department: FacilityDepartment): boolean {
  const targeted = item.targetGroups.length === 0 || item.targetGroups.includes(department.group);
  return targeted && !item.excludedDepartments.includes(department.name);
}

function findDepartment(round: FacilityRound, departmentName: string): FacilityDepartment | undefined {
  return round.departments.find((d) => d.name === departmentName);
}

/** Items applying to the department, in item order; [] when the department is not in the round. */
export function applicableItems(round: FacilityRound, departmentName: string): ThemeItem[] {
  const department = findDepartment(round, departmentName);
  if (!department) return [];
  return round.items.filter((item) => isApplicable(item, department));
}

function isApplicableCell(round: FacilityRound, departmentName: string, itemId: string): boolean {
  const department = findDepartment(round, departmentName);
  const item = round.items.find((i) => i.id === itemId);
  return department !== undefined && item !== undefined && isApplicable(item, department);
}

/** Own-property lookup, so a name such as "__proto__" never reaches Object.prototype. */
function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The cell's mark; undefined when it has none ("not checked"). */
export function markOf(round: FacilityRound, departmentName: string, itemId: string): Mark | undefined {
  const departmentMarks = ownValue(round.marks, departmentName);
  return departmentMarks && ownValue(departmentMarks, itemId);
}

export function hasPhotos(round: FacilityRound, departmentName: string, itemId: string): boolean {
  return round.photos.some((p) => p.department === departmentName && p.itemId === itemId);
}

/**
 * Sets a cell's mark; the same mark again clears it (back to "not checked").
 * Unknown or not-applicable cells, and cells with photos, are left as they are.
 */
export function setMark(round: FacilityRound, departmentName: string, itemId: string, mark: Mark): FacilityRound {
  if (!isApplicableCell(round, departmentName, itemId) || hasPhotos(round, departmentName, itemId)) return round;
  const current = ownValue(round.marks, departmentName) ?? {};
  // Built with entries / computed keys (never assignment), so an item id such as "__proto__" stays an own key.
  const others = Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId));
  const departmentMarks = ownValue(current, itemId) === mark ? others : { ...others, [itemId]: mark };
  return { ...round, marks: { ...round.marks, [departmentName]: departmentMarks } };
}

/** The department's comment; '' when it has none. */
export function departmentComment(round: FacilityRound, departmentName: string): string {
  return ownValue(round.departmentComments, departmentName) ?? '';
}

export function setOverallComment(round: FacilityRound, text: string): FacilityRound {
  return { ...round, overallComment: text };
}

export function setMembers(round: FacilityRound, members: FacilityMember[]): FacilityRound {
  return { ...round, members: members.map((m) => ({ ...m })) };
}

/**
 * Members to choose from on the round: the roster of the settings on this device (null when none are saved),
 * then the round's members missing from it (the settings were reloaded since), so no chosen member disappears.
 */
export function memberChoices(roster: FacilityMember[] | null, chosen: FacilityMember[]): FacilityMember[] {
  const base = roster ?? [];
  const names = new Set(base.map((m) => m.name));
  return [...base, ...chosen.filter((m) => !names.has(m.name))];
}

/**
 * Adds a photo reference: with an item, only to an applicable cell marked ×; without one, to a department
 * of the round. A reference whose id is already present is ignored.
 */
export function addPhotoRef(round: FacilityRound, ref: RoundPhotoRef): FacilityRound {
  if (ref.itemId === undefined) {
    if (!findDepartment(round, ref.department)) return round;
  } else {
    if (!isApplicableCell(round, ref.department, ref.itemId)) return round;
    if (markOf(round, ref.department, ref.itemId) !== 'ng') return round;
  }
  if (round.photos.some((p) => p.id === ref.id)) return round;
  return { ...round, photos: [...round.photos, { ...ref }] };
}

export function removePhotoRef(round: FacilityRound, photoId: string): FacilityRound {
  if (!round.photos.some((p) => p.id === photoId)) return round;
  return { ...round, photos: round.photos.filter((p) => p.id !== photoId) };
}

/**
 * Corrects a photo in its place; the same round when there is no such photo or nothing differs.
 * The id stays, so importing the same record again does not bring the earlier photo back.
 */
export function updatePhotoRef(
  round: FacilityRound,
  photoId: string,
  patch: Partial<Pick<RoundPhotoRef, 'comment' | 'takenAt' | 'width' | 'height'>>
): FacilityRound {
  const current = round.photos.find((p) => p.id === photoId);
  if (!current) return round;
  const next = { ...current, ...patch };
  const keys = ['comment', 'takenAt', 'width', 'height'] as const;
  if (keys.every((key) => next[key] === current[key])) return round;
  return { ...round, photos: round.photos.map((p) => (p === current ? next : p)) };
}

/** Marked cells out of the applicable items of one department. */
export function departmentProgress(round: FacilityRound, departmentName: string): Progress {
  const items = applicableItems(round, departmentName);
  const marked = items.filter((item) => markOf(round, departmentName, item.id) !== undefined).length;
  return { marked, total: items.length };
}

/** What a cell shows: its mark, "not checked", or "not applicable" (even when a mark was left on it). */
export type CellState = Mark | 'unchecked' | 'notApplicable';

export function cellState(round: FacilityRound, department: FacilityDepartment, item: ThemeItem): CellState {
  if (!isApplicable(item, department)) return 'notApplicable';
  return markOf(round, department.name, item.id) ?? 'unchecked';
}

export interface Compliance {
  ok: number;
  ng: number;
  /** ok / (ok + ng); null when neither is marked. */
  rate: number | null;
}

/** ○ and × over the applicable items of one department; marks on not-applicable items are not counted. */
export function departmentCompliance(round: FacilityRound, departmentName: string): Compliance {
  const marks = applicableItems(round, departmentName).map((item) => markOf(round, departmentName, item.id));
  const ok = marks.filter((m) => m === 'ok').length;
  const ng = marks.filter((m) => m === 'ng').length;
  return { ok, ng, rate: ok + ng === 0 ? null : ok / (ok + ng) };
}

/** "67%", or "－" when neither ○ nor × is marked. */
export function complianceRateText({ rate }: Compliance): string {
  return rate === null ? '－' : `${Math.round(rate * 100)}%`;
}

/** Departments of the round by group, groups in the order they first appear. */
export function departmentsByGroup(round: FacilityRound): { group: string; departments: FacilityDepartment[] }[] {
  const groups = new Map<string, FacilityDepartment[]>();
  for (const department of round.departments) {
    groups.set(department.group, [...(groups.get(department.group) ?? []), department]);
  }
  return [...groups].map(([group, departments]) => ({ group, departments }));
}

/** Hospitals that pick every group each time are still split into wards and outpatient clinics by this word in the group name. */
const OUTPATIENT_WORD = '外来';

/**
 * The report's blocks: the departments of the groups visited every time, then those of the groups
 * picked for this round. When all are of picked groups, those of the outpatient groups (by name) come second instead.
 * One block of all departments when either is empty or a department's visit mode is unknown.
 */
export function reportBlocks(round: FacilityRound): FacilityDepartment[][] {
  const { departments } = round;
  const visits = new Map(round.groups?.map((g) => [g.name, g.visit]));
  if (departments.some((d) => !visits.has(d.group))) return [departments];
  const allPicked = departments.every((d) => visits.get(d.group) === 'select');
  const isSecond = (d: FacilityDepartment) => (allPicked ? d.group.includes(OUTPATIENT_WORD) : visits.get(d.group) === 'select');
  const blocks = [departments.filter((d) => !isSecond(d)), departments.filter(isSecond)];
  return blocks.every((block) => block.length > 0) ? blocks : [departments];
}

/** Consecutive departments of the same group. */
export function groupRuns(departments: FacilityDepartment[]): FacilityDepartment[][] {
  const runs: FacilityDepartment[][] = [];
  for (const d of departments) {
    const last = runs.at(-1);
    if (last && last[0].group === d.group) last.push(d);
    else runs.push([d]);
  }
  return runs;
}

export function roundProgress(round: FacilityRound): Progress {
  return round.departments.reduce<Progress>(
    (sum, d) => {
      const p = departmentProgress(round, d.name);
      return { marked: sum.marked + p.marked, total: sum.total + p.total };
    },
    { marked: 0, total: 0 }
  );
}
