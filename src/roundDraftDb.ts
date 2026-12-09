import { fail, ok, openDb, read, write, type DbResult } from './idb';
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
const DEFAULT_OPEN_TIMEOUT_MS = 3000;

export interface DraftDbOptions {
  /** Defaults to the global indexedDB. */
  factory?: IDBFactory;
  /** How long opening may take before it counts as a failure. */
  openTimeoutMs?: number;
}

function createStores(db: IDBDatabase): void {
  db.createObjectStore(DRAFT);
  db.createObjectStore(IMAGES, { keyPath: 'id' });
}

/** Opens the database, failing after the timeout; a connection that opens after that is closed. */
function openWithTimeout(options: DraftDbOptions): Promise<DbResult<IDBDatabase>> {
  const opening = openDb(DRAFT_DB_NAME, DB_VERSION, createStores, options.factory);
  return new Promise((resolve) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      resolve(fail(new Error('opening IndexedDB timed out')));
    }, options.openTimeoutMs ?? DEFAULT_OPEN_TIMEOUT_MS);
    void opening.then((result) => {
      if (!timedOut) {
        clearTimeout(timer);
        resolve(result);
      } else if (result.ok) {
        result.value.close();
      }
    });
  });
}

/** Runs `work` on a freshly opened connection and closes it afterwards, whatever the outcome. */
async function withDb<T>(
  options: DraftDbOptions,
  work: (db: IDBDatabase) => Promise<DbResult<T>>,
): Promise<DbResult<T>> {
  const opened = await openWithTimeout(options);
  if (!opened.ok) return opened;
  try {
    return await work(opened.value);
  } finally {
    opened.value.close();
  }
}

/** The draft record alone, without the images; null when there is none or it is malformed. */
export function readDraftRecord(options: DraftDbOptions = {}): Promise<DbResult<StoredDraft | null>> {
  return withDb(options, async (db) => {
    const record = await read(db, DRAFT, (store) => store.get(DRAFT_KEY));
    return record.ok ? ok(parseStoredDraft(record.value)) : record;
  });
}

/** The draft with its images put back on the photos; null when there is none or it is malformed. */
export function readDraft(options: DraftDbOptions = {}): Promise<DbResult<RoundDraft | null>> {
  return withDb(options, async (db) => {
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
  return withDb(options, (db) =>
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
  return withDb(options, (db) =>
    write(db, [DRAFT, IMAGES], (tx) => {
      tx.objectStore(DRAFT).clear();
      tx.objectStore(IMAGES).clear();
    }),
  );
}
