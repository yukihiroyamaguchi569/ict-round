import { IDBDatabase as FakeDatabase, IDBFactory, IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DbOptions, DbResult } from '../idb';
import type { RoundImage } from '../roundImages';
import {
  addRoundImages,
  canOpenSavedRoundDb,
  deleteRoundImages,
  pruneRoundImages,
  readRoundImages,
  SAVED_ROUND_DB_NAME,
} from '../savedRoundDb';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function unwrap<T>(result: DbResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${String(result.error)}`);
  return result.value;
}

function image(id: string, dataUrl = `data:image/jpeg;base64,${id}`): RoundImage {
  return { id, dataUrl };
}

/** Each test gets its own in-memory IndexedDB, so nothing leaks between tests or into globals. */
function fresh() {
  return { factory: new IDBFactory() };
}

/** Every stored record, read without the module, to see exactly what is stored. */
function rawAll(factory: IDBFactory): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const open = factory.open(SAVED_ROUND_DB_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('images', 'readonly').objectStore('images').getAll();
      request.onsuccess = () => {
        db.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    };
  });
}

/** Rounds 'a' and 'ab' (one id the start of the other) with two images each. */
async function twoRounds(options: { factory: IDBFactory }): Promise<void> {
  unwrap(await addRoundImages('a', [image('p1'), image('p2')], options));
  unwrap(await addRoundImages('ab', [image('p1', 'data:ab1'), image('p3')], options));
}

async function idsOf(roundId: string, options: DbOptions): Promise<string[]> {
  const images = unwrap(await readRoundImages(roundId, options)) as RoundImage[];
  return images.map((stored) => stored.id).sort();
}

describe('addRoundImages and readRoundImages', () => {
  it('reads back the round images it added, with the round id', async () => {
    const options = fresh();
    unwrap(await addRoundImages('a', [image('p1'), image('p2')], options));
    expect(unwrap(await readRoundImages('a', options))).toEqual([
      { roundId: 'a', ...image('p1') },
      { roundId: 'a', ...image('p2') },
    ]);
  });

  it('returns an empty list for a round with no images', async () => {
    expect(unwrap(await readRoundImages('none', fresh()))).toEqual([]);
  });

  it('adds only the images not stored yet, keeping the stored value, and skips empty images', async () => {
    const options = fresh();
    unwrap(await addRoundImages('a', [image('p1')], options));
    const put = vi.spyOn(FakeObjectStore.prototype, 'put');
    unwrap(await addRoundImages('a', [image('p1', 'data:changed'), image('p2'), image('p3', '')], options));
    expect(put).toHaveBeenCalledTimes(1);
    expect(unwrap(await readRoundImages('a', options))).toEqual([
      { roundId: 'a', ...image('p1') },
      { roundId: 'a', ...image('p2') },
    ]);
  });

  it('keeps none of an add that fails partway (QuotaExceededError), and keeps the images stored before', async () => {
    const options = fresh();
    unwrap(await addRoundImages('a', [image('p1')], options));
    const realPut = FakeObjectStore.prototype.put;
    let puts = 0;
    vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (++puts === 2) throw new DOMException('full', 'QuotaExceededError');
      return realPut.apply(this, args);
    });
    expect((await addRoundImages('a', [image('p2'), image('p3')], options)).ok).toBe(false);
    expect(puts).toBe(2);
    vi.restoreAllMocks();
    expect(await rawAll(options.factory)).toEqual([{ roundId: 'a', ...image('p1') }]);
  });

  it('keeps rounds apart, also when one id is the start of the other', async () => {
    const options = fresh();
    await twoRounds(options);
    expect(await idsOf('a', options)).toEqual(['p1', 'p2']);
    expect(unwrap(await readRoundImages('ab', options))).toEqual([
      { roundId: 'ab', ...image('p1', 'data:ab1') },
      { roundId: 'ab', ...image('p3') },
    ]);
  });
});

describe('pruneRoundImages and deleteRoundImages', () => {
  it('deletes only the round images not in the list, leaving the other round alone', async () => {
    const options = fresh();
    await twoRounds(options);
    unwrap(await pruneRoundImages('a', ['p2', 'p9'], options));
    expect(await idsOf('a', options)).toEqual(['p2']);
    expect(await idsOf('ab', options)).toEqual(['p1', 'p3']);
  });

  it('deletes every image of the round, leaving the other round alone', async () => {
    const options = fresh();
    await twoRounds(options);
    unwrap(await deleteRoundImages('a', options));
    expect(await idsOf('a', options)).toEqual([]);
    expect(await idsOf('ab', options)).toEqual(['p1', 'p3']);
  });
});

/** Puts a record the module would never write: a photo id that is a number, as broken or future data might hold. */
function putRaw(factory: IDBFactory, record: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = factory.open(SAVED_ROUND_DB_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('images', 'readwrite');
      tx.objectStore('images').put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => reject(tx.error);
    };
  });
}

describe('records whose photo id is not a string', () => {
  const numeric = { roundId: 'a', id: 1, dataUrl: 'data:numeric' };

  async function withNumeric(): Promise<{ factory: IDBFactory }> {
    const options = fresh();
    unwrap(await addRoundImages('a', [image('p1')], options));
    await putRaw(options.factory, numeric);
    return options;
  }

  it('deleteRoundImages deletes them too', async () => {
    const options = await withNumeric();
    unwrap(await deleteRoundImages('a', options));
    expect(await rawAll(options.factory)).toEqual([]);
  });

  it('pruneRoundImages deletes them, even when the string of their id is kept', async () => {
    const options = await withNumeric();
    unwrap(await pruneRoundImages('a', ['1', 'p1'], options));
    expect(await rawAll(options.factory)).toEqual([{ roundId: 'a', ...image('p1') }]);
  });

  it('addRoundImages does not take them for the image of the string id', async () => {
    const options = await withNumeric();
    unwrap(await addRoundImages('a', [image('1')], options));
    expect(await rawAll(options.factory)).toContainEqual({ roundId: 'a', ...image('1') });
    expect(await rawAll(options.factory)).toContainEqual(numeric);
  });
});

describe('connections', () => {
  it('closes the connection after every operation', async () => {
    const options = fresh();
    const open = vi.spyOn(options.factory, 'open');
    const close = vi.spyOn(FakeDatabase.prototype, 'close');
    unwrap(await addRoundImages('a', [image('p1')], options));
    unwrap(await readRoundImages('a', options));
    unwrap(await pruneRoundImages('a', ['p1'], options));
    unwrap(await deleteRoundImages('a', options));
    expect(await canOpenSavedRoundDb(options)).toBe(true);
    expect(open).toHaveBeenCalledTimes(5);
    expect(close).toHaveBeenCalledTimes(5);
  });

  async function expectAllFail(options: DbOptions): Promise<void> {
    expect((await addRoundImages('a', [image('p1')], options)).ok).toBe(false);
    expect((await pruneRoundImages('a', [], options)).ok).toBe(false);
    expect((await deleteRoundImages('a', options)).ok).toBe(false);
    expect((await readRoundImages('a', options)).ok).toBe(false);
    expect(await canOpenSavedRoundDb(options)).toBe(false);
  }

  it('fails without throwing when there is no indexedDB (Node here)', async () => {
    expect(globalThis.indexedDB).toBeUndefined();
    await expectAllFail({});
  });

  it('fails without throwing when open throws', async () => {
    const options = fresh();
    vi.spyOn(options.factory, 'open').mockImplementation(() => {
      throw new Error('blocked');
    });
    await expectAllFail(options);
  });

  it('fails without throwing when opening does not answer in time', async () => {
    const options = { ...fresh(), openTimeoutMs: 10 };
    // A request whose events never fire, as from a browser that does not answer.
    vi.spyOn(options.factory, 'open').mockReturnValue({} as IDBOpenDBRequest);
    await expectAllFail(options);
  });

  it('uses the global indexedDB by default', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    unwrap(await addRoundImages('a', [image('p1')]));
    expect(await idsOf('a', {})).toEqual(['p1']);
    expect(await canOpenSavedRoundDb()).toBe(true);
  });
});
