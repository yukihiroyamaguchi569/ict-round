/**
 * Promise helpers over IndexedDB that know nothing about a particular database's name or contents.
 * No function here throws: failures come back as { ok: false }. The one exception is withDb, which
 * passes on a throw or reject from the work it is given (after closing the connection).
 */

export type DbResult<T> = { ok: true; value: T } | { ok: false; error: unknown };

export function ok<T>(value: T): DbResult<T> {
  return { ok: true, value };
}

export function fail<T>(error: unknown): DbResult<T> {
  return { ok: false, error };
}

/**
 * Runs `work` in a readwrite transaction. Success is the transaction's complete event; a failed
 * request, an abort (QuotaExceededError included) or a synchronous throw from `work` is a failure.
 */
export function write(
  db: IDBDatabase,
  stores: string[],
  work: (tx: IDBTransaction) => void,
): Promise<DbResult<void>> {
  return new Promise((resolve) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(stores, 'readwrite');
    } catch (error) {
      resolve(fail(error));
      return;
    }
    tx.oncomplete = () => resolve(ok(undefined));
    // No onerror: a failed request aborts the transaction with tx.error set to that request's error,
    // while on an abort from elsewhere (QuotaExceededError at commit) every pending request first
    // fires an AbortError, which would hide the real cause. tx.error is null after abort().
    tx.onabort = () => resolve(fail(tx.error ?? new Error('transaction aborted')));
    try {
      work(tx);
    } catch (error) {
      // e.g. a record without an id: put throws without aborting, so abort here to write nothing.
      resolve(fail(error));
      tx.abort();
    }
  });
}

/** Runs one read request in a readonly transaction on `store`. */
export function read<T>(
  db: IDBDatabase,
  store: string,
  query: (objectStore: IDBObjectStore) => IDBRequest<T>,
): Promise<DbResult<T>> {
  return new Promise((resolve) => {
    try {
      const request = query(db.transaction(store, 'readonly').objectStore(store));
      request.onsuccess = () => resolve(ok(request.result));
      request.onerror = () => resolve(fail(request.error));
    } catch (error) {
      resolve(fail(error));
    }
  });
}

/** The global indexedDB; reading it can throw (e.g. SecurityError in a sandboxed context). */
function globalIndexedDb(): IDBFactory | undefined {
  return globalThis.indexedDB;
}

/**
 * Opens (and on first use creates, through `upgrade`) the database. `factory` is the boundary tests
 * replace; it defaults to the global indexedDB, and its absence comes back as a failure.
 */
export function openDb(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void,
  factory?: IDBFactory,
): Promise<DbResult<IDBDatabase>> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      const source = factory ?? globalIndexedDb();
      if (!source) throw new Error('IndexedDB is not available');
      request = source.open(name, version);
    } catch (error) {
      resolve(fail(error));
      return;
    }
    request.onupgradeneeded = () => {
      try {
        upgrade(request.result);
      } catch {
        // Aborting the upgrade makes the open request fail, which onerror turns into a result.
        request.transaction?.abort();
      }
    };
    request.onsuccess = () => resolve(ok(request.result));
    request.onerror = () => resolve(fail(request.error));
  });
}

/** How long opening may take by default before it counts as a failure. */
export const DEFAULT_OPEN_TIMEOUT_MS = 3000;

/** Which database to open, and how to create it on first use. */
export interface DbSpec {
  name: string;
  version: number;
  upgrade: (db: IDBDatabase) => void;
}

export interface DbOptions {
  /** Defaults to the global indexedDB. */
  factory?: IDBFactory;
  /** How long opening may take before it counts as a failure. */
  openTimeoutMs?: number;
}

/** Opens the database, failing after the timeout; a connection that opens after that is closed. */
function openWithTimeout(spec: DbSpec, options: DbOptions): Promise<DbResult<IDBDatabase>> {
  const opening = openDb(spec.name, spec.version, spec.upgrade, options.factory);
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

/**
 * Runs `work` on a freshly opened connection and closes it afterwards, whatever the outcome.
 * A throw or reject from `work` is passed on once the connection is closed.
 */
export async function withDb<T>(
  spec: DbSpec,
  options: DbOptions,
  work: (db: IDBDatabase) => Promise<DbResult<T>>,
): Promise<DbResult<T>> {
  const opened = await openWithTimeout(spec, options);
  if (!opened.ok) return opened;
  try {
    return await work(opened.value);
  } finally {
    opened.value.close();
  }
}
