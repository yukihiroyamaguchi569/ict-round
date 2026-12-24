import { attachRoundImages, stripImages, type RoundImage } from './roundImages';
import type { ChecklistItemResult, Photo, Rating, RoundData } from './types';

/**
 * The copy of the round in progress kept on this device, so it survives a reload.
 * Pure conversions between the form the screen holds and the form stored in IndexedDB.
 */

/** The draft as the screen holds it: photos carry their dataUrl. */
export interface RoundDraft {
  checklistId: string;
  savedRoundId: string | null;
  roundData: RoundData;
}

/** The draft as stored: every photo's dataUrl is '' and the images are stored apart (DraftImage). */
export interface StoredDraft {
  version: 1;
  checklistId: string;
  savedRoundId: string | null;
  roundData: RoundData;
}

/** One photo's image, keyed by the photo id. */
export type DraftImage = RoundImage;

/** Splits the images off the photos. The draft passed in is left as it is. */
export function toStoredDraft(draft: RoundDraft): { record: StoredDraft; images: DraftImage[] } {
  const { roundData, images } = stripImages(draft.roundData);
  const record: StoredDraft = { version: 1, checklistId: draft.checklistId, savedRoundId: draft.savedRoundId, roundData };
  return { record, images };
}

/** Puts the images back on the photos. A photo without an image is left out; other images are ignored. */
export function attachImages(record: StoredDraft, images: unknown[]): RoundDraft {
  return {
    checklistId: record.checklistId,
    savedRoundId: record.savedRoundId,
    roundData: attachRoundImages(record.roundData, images),
  };
}

/**
 * Checks the shape of a draft read back from IndexedDB.
 * Returns a fresh copy with only the known fields, or null when anything is off.
 */
export function parseStoredDraft(value: unknown): StoredDraft | null {
  if (!isRecord(value) || value.version !== 1) return null;
  const { checklistId, savedRoundId } = value;
  if (typeof checklistId !== 'string') return null;
  if (savedRoundId !== null && typeof savedRoundId !== 'string') return null;
  const roundData = parseRoundData(value.roundData);
  if (!roundData) return null;
  return { version: 1, checklistId, savedRoundId, roundData };
}

function parseRoundData(value: unknown): RoundData | null {
  if (!isRecord(value)) return null;
  const texts = parseRoundTexts(value);
  const checklistResults = parseList(value.checklistResults, parseItemResult);
  const generalPhotos = parseList(value.generalPhotos, parsePhoto);
  if (!texts || !checklistResults || !generalPhotos) return null;
  return { ...texts, checklistResults, generalPhotos };
}

type RoundTexts = Omit<RoundData, 'checklistResults' | 'generalPhotos'>;

function parseRoundTexts(value: Record<string, unknown>): RoundTexts | null {
  const { inspectorName, wardName, startTime, overallEvaluation, checklistName } = value;
  if (typeof inspectorName !== 'string' || typeof wardName !== 'string') return null;
  if (typeof startTime !== 'string' || typeof overallEvaluation !== 'string') return null;
  if (checklistName !== undefined && typeof checklistName !== 'string') return null;
  const texts: RoundTexts = { inspectorName, wardName, startTime, overallEvaluation, ...parseImprovement(value) };
  if (checklistName !== undefined) texts.checklistName = checklistName;
  return texts;
}

type ImprovementFields = Pick<RoundData, 'improvementDueDate' | 'improvementHidden' | 'improvementRequest' | 'improvementConfirm'>;

/** Section 4 fields; a value of the wrong type is dropped alone and the rest of the draft is kept. */
function parseImprovement(value: Record<string, unknown>): ImprovementFields {
  const { improvementDueDate, improvementHidden, improvementRequest, improvementConfirm } = value;
  const fields: ImprovementFields = {};
  if (typeof improvementDueDate === 'string') fields.improvementDueDate = improvementDueDate;
  // Only true is kept; any other value means the section is included.
  if (improvementHidden === true) fields.improvementHidden = true;
  if (typeof improvementRequest === 'string') fields.improvementRequest = improvementRequest;
  // Only true is kept; any other value means no confirmation columns.
  if (improvementConfirm === true) fields.improvementConfirm = true;
  return fields;
}

function parseItemResult(value: unknown): ChecklistItemResult | null {
  if (!isRecord(value) || typeof value.itemId !== 'string') return null;
  const rating = parseRating(value.rating);
  const photos = parseList(value.photos, parsePhoto);
  if (rating === undefined || !photos) return null;
  return { itemId: value.itemId, rating, photos };
}

/** undefined when invalid, since null is a valid rating. */
function parseRating(value: unknown): Rating | undefined {
  return value === null || value === 'A' || value === 'B' || value === 'C' || value === 'unchecked' ? value : undefined;
}

function parsePhoto(value: unknown): Photo | null {
  if (!isRecord(value)) return null;
  const { id, dataUrl, comment, timestamp, width, height } = value;
  if (typeof id !== 'string' || typeof dataUrl !== 'string') return null;
  if (typeof comment !== 'string' || typeof timestamp !== 'string') return null;
  if (!isOptionalNumber(width) || !isOptionalNumber(height)) return null;
  const photo: Photo = { id, dataUrl, comment, timestamp };
  if (width !== undefined) photo.width = width;
  if (height !== undefined) photo.height = height;
  return photo;
}

function parseList<T>(value: unknown, parseItem: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items: T[] = [];
  for (const v of value) {
    const parsed = parseItem(v);
    if (parsed === null) return null;
    items.push(parsed);
  }
  return items;
}

function isOptionalNumber(value: unknown): value is number | undefined {
  return value === undefined || typeof value === 'number';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
