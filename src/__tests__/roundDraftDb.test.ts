import { IDBDatabase as FakeDatabase, IDBFactory, IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DbResult } from '../idb';
import type { RoundDraft } from '../roundDraft';
import { clearDraft, DRAFT_DB_NAME, readDraft, readDraftRecord, writeDraft } from '../roundDraftDb';
import type { Photo } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function unwrap<T>(result: DbResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${String(result.error)}`);
  return result.value;
}

function photo(id: string): Photo {
  return { id, dataUrl: `data:image/jpeg;base64,${id}`, comment: '', timestamp: '2026-12-09T10:00:00Z' };
}

function draft(itemPhotos: string[], generalPhotos: string[] = []): RoundDraft {
  return {
    checklistId: 'default',
    savedRoundId: null,
    roundData: {
      inspectorName: 'Inspector',
      wardName: 'Ward',
      startTime: '2026-12-09T09:00:00Z',
      checklistResults: [{ itemId: 'i1', rating: 'B', photos: itemPhotos.map(photo) }],
      generalPhotos: generalPhotos.map(photo),
      overallEvaluation: '',
    },
  };
}

/** Each test gets its own in-memory IndexedDB, so nothing leaks between tests or into globals. */
function fresh() {
  return { factory: new IDBFactory() };
}

/** Reads one store without the module, to see exactly what is stored. */
function rawRead(factory: IDBFactory, store: string, query: 'getAll' | 'getAllKeys'): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const open = factory.open(DRAFT_DB_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction(store, 'readonly').objectStore(store)[query]();
      request.onsuccess = () => {
        db.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    };
  });
}

/** Puts a raw draft record, for records the module would never write. */
async function putRawRecord(factory: IDBFactory, record: unknown): Promise<void> {
  unwrap(await clearDraft({ factory }));
  await new Promise<void>((resolve, reject) => {
    const open = factory.open(DRAFT_DB_NAME);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('draft', 'readwrite');
      tx.objectStore('draft').put(record, 'current');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => reject(tx.error);
    };
  });
}

describe('writeDraft and reading back', () => {
  it('reads back the draft as it was written', async () => {
    const options = fresh();
    const written = draft(['p1', 'p2'], ['g1']);
    unwrap(await writeDraft(written, options));
    expect(unwrap(await readDraft(options))).toEqual(written);
  });

  it('readDraftRecord returns the record alone, with every dataUrl empty', async () => {
    const options = fresh();
    unwrap(await writeDraft(draft(['p1'], ['g1']), options));
    const record = unwrap(await readDraftRecord(options));
    expect(record?.version).toBe(1);
    expect(record?.roundData.checklistResults[0].photos[0]).toMatchObject({ id: 'p1', dataUrl: '' });
    expect(record?.roundData.generalPhotos[0]).toMatchObject({ id: 'g1', dataUrl: '' });
  });

  it('returns null when nothing is stored', async () => {
    const options = fresh();
    expect(unwrap(await readDraftRecord(options))).toBeNull();
    expect(unwrap(await readDraft(options))).toBeNull();
  });

  it('returns null for a malformed record', async () => {
    const options = fresh();
    await putRawRecord(options.factory, { version: 2 });
    expect(unwrap(await readDraftRecord(options))).toBeNull();
    expect(unwrap(await readDraft(options))).toBeNull();
  });

  it('adds only the new image and deletes the removed one, without writing the kept ones again', async () => {
    const options = fresh();
    unwrap(await writeDraft(draft(['p1', 'p2'], ['g1']), options));
    const realPut = FakeObjectStore.prototype.put;
    const imagePuts: unknown[] = [];
    vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === 'images') imagePuts.push(args[0]);
      return realPut.apply(this, args);
    });
    const next = draft(['p1', 'p3'], ['g1']);
    unwrap(await writeDraft(next, options));
    expect(imagePuts).toEqual([{ id: 'p3', dataUrl: 'data:image/jpeg;base64,p3' }]);
    vi.restoreAllMocks();
    expect((await rawRead(options.factory, 'images', 'getAllKeys')).sort()).toEqual(['g1', 'p1', 'p3']);
    expect(unwrap(await readDraft(options))).toEqual(next);
  });

  it('keeps the whole previous draft when an image put fails (QuotaExceededError)', async () => {
    const options = fresh();
    const previous = draft(['p1']);
    unwrap(await writeDraft(previous, options));
    const realPut = FakeObjectStore.prototype.put;
    let imagePuts = 0;
    vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === 'images' && ++imagePuts === 2) throw new DOMException('full', 'QuotaExceededError');
      return realPut.apply(this, args);
    });
    const close = vi.spyOn(FakeDatabase.prototype, 'close');
    const result = await writeDraft(draft(['p2', 'p3'], ['g1']), options);
    expect(result.ok).toBe(false);
    expect(imagePuts).toBe(2);
    expect(close).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    expect(unwrap(await readDraft(options))).toEqual(previous);
    expect(await rawRead(options.factory, 'images', 'getAllKeys')).toEqual(['p1']);
  });

  it('fails without throwing for a malformed draft, and keeps the previous draft', async () => {
    const options = fresh();
    const previous = draft(['p1'], ['g1']);
    unwrap(await writeDraft(previous, options));
    // A round from an older saved version may not match the type at run time.
    const malformed = draft(['p2']);
    Reflect.deleteProperty(malformed.roundData, 'checklistResults');
    const result = await writeDraft(malformed, options);
    expect(result.ok).toBe(false);
    expect(unwrap(await readDraft(options))).toEqual(previous);
    expect((await rawRead(options.factory, 'images', 'getAllKeys')).sort()).toEqual(['g1', 'p1']);
  });

  it('fails for a draft the read would reject, and keeps the previous draft', async () => {
    const options = fresh();
    const previous = draft(['p1'], ['g1']);
    unwrap(await writeDraft(previous, options));
    // Converts without throwing, but parseStoredDraft would return null for it on the way back.
    const unreadable = draft(['p2']);
    Reflect.set(unreadable.roundData.checklistResults[0], 'rating', 'D');
    const result = await writeDraft(unreadable, options);
    expect(result.ok).toBe(false);
    expect(unwrap(await readDraft(options))).toEqual(previous);
    expect((await rawRead(options.factory, 'images', 'getAllKeys')).sort()).toEqual(['g1', 'p1']);
  });

  it('clearDraft empties both stores, and reading afterwards returns null', async () => {
    const options = fresh();
    unwrap(await writeDraft(draft(['p1'], ['g1']), options));
    unwrap(await clearDraft(options));
    expect(await rawRead(options.factory, 'draft', 'getAll')).toEqual([]);
    expect(await rawRead(options.factory, 'images', 'getAll')).toEqual([]);
    expect(unwrap(await readDraft(options))).toBeNull();
    expect(unwrap(await readDraftRecord(options))).toBeNull();
  });
});

describe('connections', () => {
  it('closes the connection after every operation', async () => {
    const options = fresh();
    const open = vi.spyOn(options.factory, 'open');
    const close = vi.spyOn(FakeDatabase.prototype, 'close');
    unwrap(await writeDraft(draft(['p1']), options));
    unwrap(await readDraftRecord(options));
    unwrap(await readDraft(options));
    unwrap(await clearDraft(options));
    expect(open).toHaveBeenCalledTimes(4);
    expect(close).toHaveBeenCalledTimes(4);
  });

  it('fails when opening does not answer in time, and closes the connection that opens later', async () => {
    const options = { ...fresh(), openTimeoutMs: 10 };
    const open = vi.spyOn(options.factory, 'open');
    const close = vi.spyOn(FakeDatabase.prototype, 'close');
    const pending = readDraftRecord(options);
    // Hold back the success event, as a browser that does not answer would.
    const request: IDBOpenDBRequest = open.mock.results[0].value;
    const onsuccess = request.onsuccess;
    request.onsuccess = null;
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(close).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(request.readyState).toBe('done'));
    onsuccess?.call(request, new Event('success'));
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(close.mock.contexts[0]).toBe(request.result);
  });

  it('fails without throwing when there is no indexedDB (Node here)', async () => {
    expect(globalThis.indexedDB).toBeUndefined();
    expect((await readDraftRecord()).ok).toBe(false);
    expect((await readDraft()).ok).toBe(false);
    expect((await writeDraft(draft([]))).ok).toBe(false);
    expect((await clearDraft()).ok).toBe(false);
  });

  it('uses the global indexedDB by default', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    unwrap(await writeDraft(draft(['p1'])));
    expect(unwrap(await readDraft())).toEqual(draft(['p1']));
  });

  it('fails without throwing when open throws', async () => {
    const options = fresh();
    const error = new Error('blocked');
    vi.spyOn(options.factory, 'open').mockImplementation(() => {
      throw error;
    });
    expect(await writeDraft(draft(['p1']), options)).toEqual({ ok: false, error });
  });
});
