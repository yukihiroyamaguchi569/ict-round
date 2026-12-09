import type { DbOptions } from './idb';
import { attachRoundImages, stripImages } from './roundImages';
import { readRoundImages } from './savedRoundDb';
import type { RoundData, SavedRound } from './types';

/**
 * Saved rounds as a whole: the record in localStorage and the photo images kept apart in
 * IndexedDB (savedRoundDb). No function here throws.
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
