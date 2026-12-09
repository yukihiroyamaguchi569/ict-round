import { loadImageLeftovers, loadSavedRound, saveImageLeftovers, upsertSavedRound } from './checklistStorage';
import type { DbOptions } from './idb';
import { attachRoundImages, stripImages } from './roundImages';
import { addRoundImages, canOpenSavedRoundDb, deleteRoundImages, pruneRoundImages, readRoundImages } from './savedRoundDb';
import type { RoundData, SavedRound } from './types';

/**
 * Saved rounds as a whole: the record in localStorage and the photo images kept apart in
 * IndexedDB (savedRoundDb). Only saveSavedRound rejects; nothing here throws.
 */

/**
 * The saved round's data with every photo's image on it; null when its images cannot be read.
 * A record whose photos all carry their image (the earlier form) comes back as it is, without
 * opening IndexedDB. Otherwise the images in the record are kept and only the missing ones are
 * filled in from IndexedDB (the record wins when both have one); a photo whose image is in
 * neither is left out.
 */
export async function loadSavedRoundData(saved: SavedRound, options: DbOptions = {}): Promise<RoundData | null> {
  try {
    const { roundData } = saved;
    const { images: inRecord } = stripImages(roundData);
    if (inRecord.every((image) => image.dataUrl !== '')) return roundData;
    const stored = await readRoundImages(saved.id, options);
    // The later image of an id wins, and empty ones are ignored: the record's images come last.
    return stored.ok ? attachRoundImages(roundData, [...stored.value, ...inRecord]) : null;
  } catch {
    // A record that does not match its type at run time (localStorage is not checked on reading).
    return null;
  }
}

function photoIds(roundData: RoundData): string[] {
  return stripImages(roundData).images.map((image) => image.id);
}

// The changes of records and images together run one after another, so a retry cannot delete the
// images a save of the same id has just added. Other tabs are not covered.
let queue: Promise<unknown> = Promise.resolve();

/** Runs `task` once every change queued before it has settled; a rejection does not stop the queue. */
function inQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

/** Remembers a round id whose images could not be deleted, for retryImageLeftovers. */
function rememberLeftover(id: string): void {
  const ids = loadImageLeftovers();
  if (!ids.includes(id)) saveImageLeftovers([...ids, id]);
}

/**
 * Adds or replaces the saved round: its images in IndexedDB first, then the record without them in
 * localStorage, then the images no longer in it deleted. Where IndexedDB cannot be opened, the
 * record keeps its images, as before. Rejects with the original error (so a quota can be told apart);
 * a record that fails to be written leaves the images added for it deleted again.
 */
export function saveSavedRound(saved: SavedRound, options: DbOptions = {}): Promise<void> {
  return inQueue(() => saveNow(saved, options));
}

async function saveNow(saved: SavedRound, options: DbOptions): Promise<void> {
  if (!(await canOpenSavedRoundDb(options))) {
    upsertSavedRound(saved);
    return;
  }
  const { roundData, images } = stripImages(saved.roundData);
  const added = await addRoundImages(saved.id, images, options);
  if (!added.ok) throw added.error;
  try {
    upsertSavedRound({ ...saved, roundData });
  } catch (error) {
    await rollBackImages(saved.id, options);
    throw error;
  }
  // A failure leaves unused images only; the next save of this round deletes them.
  await pruneRoundImages(saved.id, photoIds(roundData), options);
}

/** Whether a record is stored under that id, with its photo ids; null when that cannot be read. */
function storedRecord(id: string): { stored: boolean; photoIds: string[] } | null {
  try {
    const record = loadSavedRound(id);
    return { stored: record !== undefined, photoIds: record ? photoIds(record.roundData) : [] };
  } catch {
    return null;
  }
}

/** Back to the images of the record stored under that id (none for a first save). Never throws. */
async function rollBackImages(id: string, options: DbOptions): Promise<void> {
  const record = storedRecord(id);
  // Unreadable: delete nothing and let a retry decide once the list reads back.
  if (!record) return rememberLeftover(id);
  const pruned = await pruneRoundImages(id, record.photoIds, options);
  // With no record left to save over them, nothing else would ever delete these images.
  if (!pruned.ok && !record.stored) rememberLeftover(id);
}

/**
 * Deletes the images of a saved round whose record is already gone. The id is remembered at once,
 * before the delete runs, and forgotten once the images are deleted, so a retry at the next launch
 * picks up a delete that failed or that the app was closed before.
 */
export function deleteSavedRoundImages(id: string, options: DbOptions = {}): Promise<void> {
  // Once now, in case the app closes before the queue reaches the delete; once more when it does,
  // in case a retry queued before it dropped the id meanwhile (its record was still stored then).
  rememberLeftover(id);
  return inQueue(async () => {
    rememberLeftover(id);
    const deleted = await deleteRoundImages(id, options);
    // Read again: other ids may have been remembered meanwhile.
    if (deleted.ok) saveImageLeftovers(loadImageLeftovers().filter((leftover) => leftover !== id));
  });
}

/**
 * Deletes the images remembered as left over, without opening IndexedDB when there are none. An id
 * whose record is stored again (saved again under the same id) is dropped without deleting.
 */
export function retryImageLeftovers(options: DbOptions = {}): Promise<void> {
  return inQueue(() => retryNow(options));
}

async function retryNow(options: DbOptions): Promise<void> {
  const ids = loadImageLeftovers();
  // Where IndexedDB cannot be opened, trying every id would only wait on each.
  if (ids.length === 0 || !(await canOpenSavedRoundDb(options))) return;
  const done = new Set<string>();
  for (const id of ids) if (await settleLeftover(id, options)) done.add(id);
  // Read again: a delete during the retry may have added an id.
  saveImageLeftovers(loadImageLeftovers().filter((id) => !done.has(id)));
}

/** Whether a left-over id is done with: its record is stored again, or its images are deleted. */
async function settleLeftover(id: string, options: DbOptions): Promise<boolean> {
  const record = storedRecord(id);
  if (!record) return false;
  return record.stored || (await deleteRoundImages(id, options)).ok;
}
