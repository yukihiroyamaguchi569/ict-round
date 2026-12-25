import type { FacilityRound, Mark, RoundPhotoRef } from './facilityRound';
import { isRecord, parseDepartment, parseGroup, parseItem, parseList, parseMember } from './storedFacilitySettings';

/**
 * Checks the shape of a round read back from storage.
 * Returns a fresh copy with only the known fields, or null when anything is off.
 */
export function parseStoredRound(value: unknown): FacilityRound | null {
  if (!isRecord(value) || value.version !== 1) return null;
  const texts = parseTexts(value);
  const settings = parseSettingsCopy(value);
  const marks = parseRecord(value.marks, parseDepartmentMarks);
  const departmentComments = parseRecord(value.departmentComments, parseString);
  const photos = parseList(value.photos, parsePhotoRef);
  if (!texts || !settings || !marks || !departmentComments || !photos) return null;
  return { version: 1, ...texts, ...settings, marks, departmentComments, photos };
}

type SettingsCopy = Pick<FacilityRound, 'items' | 'groups' | 'departments' | 'members'>;

function parseSettingsCopy(value: Record<string, unknown>): SettingsCopy | null {
  const items = parseList(value.items, parseItem);
  const departments = parseList(value.departments, parseDepartment);
  const members = parseList(value.members, parseMember);
  if (!items || !departments || !members) return null;
  // Rounds started before the field existed have no groups; the key is left out.
  if (value.groups === undefined) return { items, departments, members };
  const groups = parseList(value.groups, parseGroup);
  return groups && { items, groups, departments, members };
}

type RoundTexts = Pick<FacilityRound, 'id' | 'startedAt' | 'themeName' | 'overallComment'>;

function parseTexts(value: Record<string, unknown>): RoundTexts | null {
  const { id, startedAt, themeName, overallComment } = value;
  if (typeof id !== 'string' || typeof startedAt !== 'string' || typeof themeName !== 'string') return null;
  if (typeof overallComment !== 'string') return null;
  return { id, startedAt, themeName, overallComment };
}

/**
 * Parses every value of a plain object; null when the value is not one or any value is invalid.
 * Object.fromEntries defines own properties, so a key such as "__proto__" stays an ordinary key.
 */
function parseRecord<T>(value: unknown, parseValue: (v: unknown) => T | null): Record<string, T> | null {
  if (!isRecord(value)) return null;
  const entries: [string, T][] = [];
  for (const [key, v] of Object.entries(value)) {
    const parsed = parseValue(v);
    if (parsed === null) return null;
    entries.push([key, parsed]);
  }
  return Object.fromEntries(entries);
}

function parseString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function parseMark(value: unknown): Mark | null {
  return value === 'ok' || value === 'ng' || value === 'skip' ? value : null;
}

function parseDepartmentMarks(value: unknown): Record<string, Mark> | null {
  return parseRecord(value, parseMark);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function parsePhotoRef(value: unknown): RoundPhotoRef | null {
  if (!isRecord(value)) return null;
  const { id, department, itemId, comment, takenAt, width, height } = value;
  if (typeof id !== 'string' || typeof department !== 'string' || !isOptionalString(itemId)) return null;
  if (typeof comment !== 'string' || typeof takenAt !== 'string') return null;
  const ref: RoundPhotoRef = { id, department, comment, takenAt };
  // No item: a photo of the department itself.
  if (itemId !== undefined) ref.itemId = itemId;
  if (typeof width === 'number') ref.width = width;
  if (typeof height === 'number') ref.height = height;
  return ref;
}
