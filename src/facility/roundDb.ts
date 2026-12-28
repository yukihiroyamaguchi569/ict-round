/**
 * Thin Promise wrapper over IndexedDB for the all-department round: round records and their photos.
 * It knows nothing about the round's shape; records are written as given and read back as unknown,
 * so the caller checks the shape. No function here throws: failures come back as { ok: false }.
 */

import { fail, ok, openDb, read, write, type DbResult } from '../idb';

export type { DbResult };

export const FACILITY_DB_NAME = 'icn-round-facility';
const DB_VERSION = 1;
const ROUNDS = 'rounds';
const PHOTOS = 'photos';
const PHOTO_ROUND_INDEX = 'roundId';

export interface FacilityDb {
  /** Generic so a record with more fields than id can be passed as a literal. */
  putRound<T extends { id: string }>(record: T): Promise<DbResult<void>>;
  getRound(id: string): Promise<DbResult<unknown>>;
  listRounds(): Promise<DbResult<unknown[]>>;
  /** Deletes the round and every photo of it in one transaction. */
  deleteRound(id: string): Promise<DbResult<void>>;
  /** Stored under the round and photo id together, so one photo imported into two rounds stays in both. */
  putPhoto<T extends { id: string; roundId: string; dataUrl: string }>(photo: T): Promise<DbResult<void>>;
  /** The photos of a round, each with its photo id as `id` (also those stored before the key held the round). */
  getPhotos(roundId: string): Promise<DbResult<unknown[]>>;
  deletePhoto(roundId: string, photoId: string): Promise<DbResult<void>>;
  close(): void;
}

function deletePhotosOfRound(photos: IDBObjectStore, roundId: string): void {
  const cursorRequest = photos.index(PHOTO_ROUND_INDEX).openKeyCursor(roundId);
  cursorRequest.onsuccess = () => {
    try {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      photos.delete(cursor.primaryKey);
      cursor.continue();
    } catch {
      // Out of write()'s try: abort so the round is not deleted without its photos.
      photos.transaction.abort();
    }
  };
}

/** The key of a photo record. Records stored before had the photo id alone as their key, and no photoId. */
function photoKey(roundId: string, photoId: string): string {
  return `${roundId}:${photoId}`;
}

function putPhotoRecord(photos: IDBObjectStore, photo: { id: string; roundId: string }): void {
  // The key is built from the id, so a missing id would otherwise be stored as "undefined".
  if (typeof photo.id !== 'string') throw new TypeError('photo without an id');
  photos.put({ ...photo, id: photoKey(photo.roundId, photo.id), photoId: photo.id });
  // Otherwise a replaced image of the earlier form would still be read beside the new one.
  deleteLegacyRecord(photos, photo.roundId, photo.id);
}

/** A record as the caller stored it: the photo id back as `id`. Records of the earlier form are returned as they are. */
function fromPhotoRecord(record: unknown): unknown {
  if (typeof record !== 'object' || record === null || !('photoId' in record) || typeof record.photoId !== 'string') {
    return record;
  }
  const { photoId, ...rest } = record;
  return { ...rest, id: photoId };
}

function deletePhotoRecords(photos: IDBObjectStore, roundId: string, photoId: string): void {
  photos.delete(photoKey(roundId, photoId));
  deleteLegacyRecord(photos, roundId, photoId);
}

/** Deletes the record of the earlier form, under the photo id alone, when it belongs to this round. */
function deleteLegacyRecord(photos: IDBObjectStore, roundId: string, photoId: string): void {
  const legacy = photos.get(photoId);
  legacy.onsuccess = () => {
    try {
      const record: unknown = legacy.result;
      if (typeof record === 'object' && record !== null && 'roundId' in record && record.roundId === roundId) {
        photos.delete(photoId);
      }
    } catch {
      // Out of write()'s try: abort so a failure is reported.
      photos.transaction.abort();
    }
  };
}

function wrap(db: IDBDatabase): FacilityDb {
  return {
    putRound: (record) => write(db, [ROUNDS], (tx) => tx.objectStore(ROUNDS).put(record)),
    getRound: (id) => read(db, ROUNDS, (store) => store.get(id)),
    listRounds: () => read(db, ROUNDS, (store) => store.getAll()),
    deleteRound: (id) =>
      write(db, [ROUNDS, PHOTOS], (tx) => {
        tx.objectStore(ROUNDS).delete(id);
        deletePhotosOfRound(tx.objectStore(PHOTOS), id);
      }),
    putPhoto: (photo) => write(db, [PHOTOS], (tx) => putPhotoRecord(tx.objectStore(PHOTOS), photo)),
    getPhotos: async (roundId) => {
      const records = await read(db, PHOTOS, (store) => store.index(PHOTO_ROUND_INDEX).getAll(roundId));
      return records.ok ? ok(records.value.map(fromPhotoRecord)) : records;
    },
    deletePhoto: (roundId, photoId) => write(db, [PHOTOS], (tx) => deletePhotoRecords(tx.objectStore(PHOTOS), roundId, photoId)),
    close: () => db.close(),
  };
}

function createStores(db: IDBDatabase): void {
  db.createObjectStore(ROUNDS, { keyPath: 'id' });
  db.createObjectStore(PHOTOS, { keyPath: 'id' }).createIndex(PHOTO_ROUND_INDEX, 'roundId');
}

/**
 * Opens (and on first use creates) the database. `factory` is the boundary tests replace;
 * it defaults to the global indexedDB, and its absence comes back as a failure.
 */
export async function openFacilityDb(factory?: IDBFactory): Promise<DbResult<FacilityDb>> {
  const opened = await openDb(FACILITY_DB_NAME, DB_VERSION, createStores, factory);
  return opened.ok ? ok(wrap(opened.value)) : fail(opened.error);
}

/**
 * Asks the browser to keep this site's storage from being evicted. Returns false when the
 * Storage API is missing, the browser declines, or the request throws.
 */
export async function requestPersistentStorage(
  storage?: Pick<StorageManager, 'persist'>,
): Promise<boolean> {
  try {
    const source = storage ?? globalThis.navigator?.storage;
    if (!source) return false;
    return await source.persist();
  } catch {
    return false;
  }
}
