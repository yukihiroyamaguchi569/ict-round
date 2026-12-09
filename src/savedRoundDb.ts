import { ok, read, withDb, write, type DbOptions, type DbResult, type DbSpec } from './idb';
import type { RoundImage } from './roundImages';

/**
 * IndexedDB store of the photo images of saved rounds, one record per photo keyed by
 * [round id, photo id], so the rounds in localStorage can be kept without their images.
 * Each operation opens the database and closes it when done, so no connection is held between them.
 * No function here throws: failures come back as { ok: false }.
 */

export const SAVED_ROUND_DB_NAME = 'icn-round-saved';
const DB_VERSION = 1;
const IMAGES = 'images';
const BY_ROUND = 'roundId';

/** One stored image: the photo's image with the id of the round it belongs to. */
interface StoredImage extends RoundImage {
  roundId: string;
}

function createStores(db: IDBDatabase): void {
  const images = db.createObjectStore(IMAGES, { keyPath: ['roundId', 'id'] });
  // Looking a round's images up by an index needs no IDBKeyRange, so the factory alone is enough.
  images.createIndex(BY_ROUND, 'roundId');
}

const SAVED_ROUND_DB: DbSpec = { name: SAVED_ROUND_DB_NAME, version: DB_VERSION, upgrade: createStores };

/** The photo id of a stored key; null when it is not a string, which this module never writes. */
function photoIdOf(key: IDBValidKey): string | null {
  const id = Array.isArray(key) ? key[1] : undefined;
  return typeof id === 'string' ? id : null;
}

/**
 * Runs `edit` in one readwrite transaction with the keys of the round's stored images, as stored.
 * Any failure aborts the transaction, so nothing of that edit is written.
 */
function editRound(
  roundId: string,
  options: DbOptions,
  edit: (store: IDBObjectStore, keys: IDBValidKey[]) => void,
): Promise<DbResult<void>> {
  return withDb(SAVED_ROUND_DB, options, (db) =>
    write(db, [IMAGES], (tx) => {
      const store = tx.objectStore(IMAGES);
      const keysRequest = store.index(BY_ROUND).getAllKeys(roundId);
      keysRequest.onsuccess = () => {
        try {
          edit(store, keysRequest.result);
        } catch {
          // Out of write()'s try: abort so nothing of this edit is written.
          tx.abort();
        }
      };
    }),
  );
}

/**
 * Adds the round's images not stored yet in one transaction. A stored image is not written again,
 * since a photo's image does not change; an image with an empty dataUrl is not written.
 */
export function addRoundImages(roundId: string, images: RoundImage[], options: DbOptions = {}): Promise<DbResult<void>> {
  return editRound(roundId, options, (store, keys) => {
    const storedIds = new Set(keys.map(photoIdOf));
    for (const { id, dataUrl } of images) {
      if (dataUrl === '' || storedIds.has(id)) continue;
      const record: StoredImage = { roundId, id, dataUrl };
      store.put(record);
      storedIds.add(id);
    }
  });
}

/** Deletes the round's images whose photo id is not in `keepIds`; other rounds' images are untouched. */
export function pruneRoundImages(roundId: string, keepIds: string[], options: DbOptions = {}): Promise<DbResult<void>> {
  const keep = new Set(keepIds);
  return editRound(roundId, options, (store, keys) => {
    for (const key of keys) {
      const id = photoIdOf(key);
      // Deleted by its own key, so a record with a photo id that is not a string goes too.
      if (id === null || !keep.has(id)) store.delete(key);
    }
  });
}

/** Deletes every image of the round. */
export function deleteRoundImages(roundId: string, options: DbOptions = {}): Promise<DbResult<void>> {
  return pruneRoundImages(roundId, [], options);
}

/** The round's stored images as read back, for attachRoundImages; [] when there are none. */
export function readRoundImages(roundId: string, options: DbOptions = {}): Promise<DbResult<unknown[]>> {
  return withDb(SAVED_ROUND_DB, options, (db) =>
    read<unknown[]>(db, IMAGES, (store) => store.index(BY_ROUND).getAll(roundId)),
  );
}

/** Whether this database can be opened on this device (whether it can be written is not checked). */
export async function canOpenSavedRoundDb(options: DbOptions = {}): Promise<boolean> {
  const opened = await withDb(SAVED_ROUND_DB, options, () => Promise.resolve(ok(undefined)));
  return opened.ok;
}
