import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fail, ok, openDb, read, withDb, write, type DbResult, type DbSpec } from '../idb';

const NAME = 'idb-test';
const STORE = 'items';
const opened: IDBDatabase[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function unwrap<T>(result: DbResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${String(result.error)}`);
  return result.value;
}

function createStore(db: IDBDatabase): void {
  db.createObjectStore(STORE, { keyPath: 'id' });
}

async function openFresh(): Promise<IDBDatabase> {
  const db = unwrap(await openDb(NAME, 1, createStore, new IDBFactory()));
  opened.push(db);
  return db;
}

describe('openDb', () => {
  it('runs upgrade on a new database and opens it with the stores it created', async () => {
    const factory = new IDBFactory();
    const upgrade = vi.fn(createStore);
    const db = unwrap(await openDb(NAME, 1, upgrade, factory));
    opened.push(db);
    expect(upgrade).toHaveBeenCalledTimes(1);
    expect(db.name).toBe(NAME);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames]).toEqual([STORE]);
    expect(await factory.databases()).toEqual([{ name: NAME, version: 1 }]);
  });

  it('does not run upgrade again when the database already exists at that version', async () => {
    const factory = new IDBFactory();
    unwrap(await openDb(NAME, 1, createStore, factory)).close();
    const upgrade = vi.fn(createStore);
    opened.push(unwrap(await openDb(NAME, 1, upgrade, factory)));
    expect(upgrade).not.toHaveBeenCalled();
  });

  it('uses the global indexedDB when no factory is given', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    opened.push(unwrap(await openDb(NAME, 1, createStore)));
    expect(await indexedDB.databases()).toEqual([{ name: NAME, version: 1 }]);
  });

  it('fails without throwing when there is neither a factory nor a global indexedDB', async () => {
    expect(globalThis.indexedDB).toBeUndefined();
    const upgrade = vi.fn();
    const result = await openDb(NAME, 1, upgrade);
    expect(result.ok).toBe(false);
    expect(upgrade).not.toHaveBeenCalled();
  });

  it('fails without throwing when open throws', async () => {
    const factory = new IDBFactory();
    const error = new Error('blocked');
    vi.spyOn(factory, 'open').mockImplementation(() => {
      throw error;
    });
    expect(await openDb(NAME, 1, createStore, factory)).toEqual({ ok: false, error });
  });

  it('fails without throwing, and creates no database, when upgrade throws', async () => {
    const factory = new IDBFactory();
    const result = await openDb(
      NAME,
      1,
      () => {
        throw new Error('broken');
      },
      factory,
    );
    expect(result.ok).toBe(false);
    expect(await factory.databases()).toEqual([]);
  });
});

describe('write and read', () => {
  it('write succeeds on complete and read returns what was written', async () => {
    const db = await openFresh();
    expect(await write(db, [STORE], (tx) => tx.objectStore(STORE).put({ id: 'a', v: 1 }))).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await read(db, STORE, (store) => store.get('a'))).toEqual({ ok: true, value: { id: 'a', v: 1 } });
  });

  it('read returns ok with undefined for a key that is not stored', async () => {
    const db = await openFresh();
    expect(await read(db, STORE, (store) => store.get('missing'))).toEqual({ ok: true, value: undefined });
  });

  it('write fails with the error work throws, and writes nothing', async () => {
    const db = await openFresh();
    const error = new Error('bad record');
    const result = await write(db, [STORE], (tx) => {
      tx.objectStore(STORE).put({ id: 'a' });
      throw error;
    });
    expect(result).toEqual({ ok: false, error });
    expect(unwrap(await read(db, STORE, (store) => store.getAll()))).toEqual([]);
  });

  it('write fails when a request fails, and keeps none of that transaction', async () => {
    const db = await openFresh();
    unwrap(await write(db, [STORE], (tx) => tx.objectStore(STORE).add({ id: 'a', v: 1 })));
    const result = await write(db, [STORE], (tx) => {
      const store = tx.objectStore(STORE);
      store.put({ id: 'b', v: 2 });
      store.add({ id: 'a', v: 3 });
    });
    expect(result).toMatchObject({ ok: false, error: { name: 'ConstraintError' } });
    expect(unwrap(await read(db, STORE, (store) => store.getAll()))).toEqual([{ id: 'a', v: 1 }]);
  });

  it('write fails without throwing for a store that does not exist', async () => {
    const db = await openFresh();
    const work = vi.fn();
    const result = await write(db, ['nope'], work);
    expect(result.ok).toBe(false);
    expect(work).not.toHaveBeenCalled();
  });

  it('read fails without throwing for a store that does not exist', async () => {
    const db = await openFresh();
    const result = await read(db, 'nope', (store) => store.get('a'));
    expect(result.ok).toBe(false);
  });
});

// Closing after success and the open timeout are covered through the draft store (roundDraftDb.test.ts).
describe('withDb', () => {
  const spec: DbSpec = { name: NAME, version: 1, upgrade: createStore };

  it('closes the connection when work comes back with a failure, and returns that failure', async () => {
    let close: ReturnType<typeof vi.spyOn> | undefined;
    const failure = fail<number>(new Error('quota'));
    const result = await withDb(spec, { factory: new IDBFactory() }, (db) => {
      close = vi.spyOn(db, 'close');
      return Promise.resolve(failure);
    });
    expect(result).toBe(failure);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes the connection when work throws, and passes the error on', async () => {
    let close: ReturnType<typeof vi.spyOn> | undefined;
    const error = new Error('broken');
    const running = withDb(spec, { factory: new IDBFactory() }, (db) => {
      close = vi.spyOn(db, 'close');
      throw error;
    });
    await expect(running).rejects.toBe(error);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('opens the database the spec names, with its version and stores', async () => {
    const factory = new IDBFactory();
    const other: DbSpec = { name: 'other', version: 2, upgrade: (db) => db.createObjectStore('things') };
    for (const [given, store] of [
      [spec, STORE],
      [other, 'things'],
    ] as const) {
      const seen = await withDb(given, { factory }, (db) =>
        Promise.resolve(ok([db.name, db.version, [...db.objectStoreNames]])),
      );
      expect(unwrap(seen)).toEqual([given.name, given.version, [store]]);
    }
  });

  it('does not run work when the database cannot be opened', async () => {
    const work = vi.fn();
    const result = await withDb(spec, {}, work);
    expect(result.ok).toBe(false);
    expect(work).not.toHaveBeenCalled();
  });
});
