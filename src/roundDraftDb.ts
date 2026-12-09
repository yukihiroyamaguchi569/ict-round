import { fail, ok, read, withDb, write, type DbOptions, type DbResult, type DbSpec } from './idb';
import { attachImages, parseStoredDraft, toStoredDraft, type RoundDraft, type StoredDraft } from './roundDraft';

/**
 * IndexedDB store of the round-in-progress draft: one draft record and the images of its photos.
 * Each operation opens the database and closes it when done, so no connection is held between them.
 * No function here throws: failures come back as { ok: false }.
 */

export const DRAFT_DB_NAME = 'icn-round-draft';
const DB_VERSION = 1;
const DRAFT = 'draft';
const IMAGES = 'images';
const DRAFT_KEY = 'current';

/** Options of every operation here: the indexedDB to use and the open timeout. */
export type DraftDbOptions = DbOptions;

function createStores(db: IDBDatabase): void {
  db.createObjectStore(DRAFT);
  db.createObjectStore(IMAGES, { keyPath: 'id' });
}

const DRAFT_DB: DbSpec = { name: DRAFT_DB_NAME, version: DB_VERSION, upgrade: createStores };

/** The draft record alone, without the images; null when there is none or it is malformed. */
export function readDraftRecord(options: DraftDbOptions = {}): Promise<DbResult<StoredDraft | null>> {
  return withDb(DRAFT_DB, options, async (db) => {
    const record = await read(db, DRAFT, (store) => store.get(DRAFT_KEY));
    return record.ok ? ok(parseStoredDraft(record.value)) : record;
  });
}

/** The draft with its images put back on the photos; null when there is none or it is malformed. */
export function readDraft(options: DraftDbOptions = {}): Promise<DbResult<RoundDraft | null>> {
  return withDb(DRAFT_DB, options, async (db) => {
    const [record, images] = await Promise.all([
      read(db, DRAFT, (store) => store.get(DRAFT_KEY)),
      read<unknown[]>(db, IMAGES, (store) => store.getAll()),
    ]);
    if (!record.ok) return record;
    if (!images.ok) return images;
    const stored = parseStoredDraft(record.value);
    return ok(stored && attachImages(stored, images.value));
  });
}

/**
 * Replaces the draft in one transaction: adds the images not stored yet (stored ones are not
 * written again), deletes the images of photos no longer in the draft, then puts the record.
 * On any failure the transaction is aborted and the previous draft stays as it was.
 * A draft that does not match its type at run time, so that reading it back would give nothing,
 * fails before the database is opened.
 */
export function writeDraft(draft: RoundDraft, options: DraftDbOptions = {}): Promise<DbResult<void>> {
  let stored: ReturnType<typeof toStoredDraft>;
  try {
    stored = toStoredDraft(draft);
  } catch (error) {
    return Promise.resolve(fail(error));
  }
  const { record, images } = stored;
  // What the read would reject must not replace a draft that can be read.
  if (!parseStoredDraft(record)) return Promise.resolve(fail(new Error('malformed draft')));
  const wanted = new Set<IDBValidKey>(images.map((image) => image.id));
  return withDb(DRAFT_DB, options, (db) =>
    write(db, [DRAFT, IMAGES], (tx) => {
      const imageStore = tx.objectStore(IMAGES);
      const keysRequest = imageStore.getAllKeys();
      keysRequest.onsuccess = () => {
        try {
          const stored = new Set(keysRequest.result);
          for (const image of images) if (!stored.has(image.id)) imageStore.put(image);
          for (const key of stored) if (!wanted.has(key)) imageStore.delete(key);
          tx.objectStore(DRAFT).put(record, DRAFT_KEY);
        } catch {
          // Out of write()'s try: abort so nothing of this draft is written.
          tx.abort();
        }
      };
    }),
  );
}

/** Empties both stores. */
export function clearDraft(options: DraftDbOptions = {}): Promise<DbResult<void>> {
  return withDb(DRAFT_DB, options, (db) =>
    write(db, [DRAFT, IMAGES], (tx) => {
      tx.objectStore(DRAFT).clear();
      tx.objectStore(IMAGES).clear();
    }),
  );
}
