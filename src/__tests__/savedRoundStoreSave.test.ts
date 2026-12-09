import { IDBFactory, IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteSavedRound, loadImageLeftovers, loadSavedRound, saveImageLeftovers, upsertSavedRound } from '../checklistStorage';
import { fail, type DbOptions } from '../idb';
import { deleteRoundImages, pruneRoundImages, readRoundImages, addRoundImages } from '../savedRoundDb';
import { deleteSavedRoundImages, loadSavedRoundData, retryImageLeftovers, saveSavedRound } from '../savedRoundStore';
import type { Photo, SavedRound } from '../types';

// The real store, each operation open to a one-off failure.
vi.mock('../savedRoundDb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../savedRoundDb')>();
  return {
    ...actual,
    addRoundImages: vi.fn(actual.addRoundImages),
    pruneRoundImages: vi.fn(actual.pruneRoundImages),
    deleteRoundImages: vi.fn(actual.deleteRoundImages),
  };
});

const ROUNDS_KEY = 'icn-round:saved-rounds';
const QUOTA = new DOMException('full', 'QuotaExceededError');

afterEach(() => {
  vi.restoreAllMocks();
  // Back to the real implementations given to vi.fn above.
  for (const mocked of [addRoundImages, pruneRoundImages, deleteRoundImages]) vi.mocked(mocked).mockReset();
});

function photo(id: string): Photo {
  return { id, dataUrl: `data:image/jpeg;base64,${id}`, comment: `comment ${id}`, timestamp: '09:10' };
}

function round(itemPhotos: string[], generalPhotos: string[] = [], id = 'r1'): SavedRound {
  return {
    id,
    title: 't',
    savedAt: '2026-12-09T00:00:00.000Z',
    version: 1,
    checklistId: 'ward',
    roundData: {
      inspectorName: 'Inspector',
      wardName: 'Ward',
      startTime: '2026/12/09 09:00',
      checklistResults: [
        { itemId: 'i1', rating: 'B', photos: itemPhotos.map(photo) },
        { itemId: 'i2', rating: null, photos: [] },
      ],
      generalPhotos: generalPhotos.map(photo),
      overallEvaluation: '',
    },
  };
}

function fresh() {
  return { factory: new IDBFactory() };
}

async function storedIds(id: string, options: DbOptions): Promise<string[]> {
  const read = await readRoundImages(id, options);
  if (!read.ok) throw new Error('could not read the images');
  return (read.value as { id: string }[]).map((image) => image.id).sort();
}

function recordDataUrls(id: string): string[] {
  const record = loadSavedRound(id);
  if (!record) throw new Error(`no record ${id}`);
  const { checklistResults, generalPhotos } = record.roundData;
  return [...checklistResults.flatMap((r) => r.photos), ...generalPhotos].map((p) => p.dataUrl);
}

/** Makes writes of the saved-round list throw; other keys are stored as usual. */
function failRecordWrites() {
  const original = localStorage.setItem.bind(localStorage);
  return vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key === ROUNDS_KEY) throw QUOTA;
    original(key, value);
  });
}

describe('saveSavedRound', () => {
  it('stores the record without images and the images in IndexedDB, and reads back the same round', async () => {
    const options = fresh();
    const saved = round(['p2', 'p1'], ['g1']);
    await saveSavedRound(saved, options);
    expect(recordDataUrls('r1')).toEqual(['', '', '']);
    expect(await storedIds('r1', options)).toEqual(['g1', 'p1', 'p2']);
    const record = loadSavedRound('r1');
    expect(record && (await loadSavedRoundData(record, options))).toEqual(saved.roundData);
  });

  it('saves a round without photos', async () => {
    const options = fresh();
    await saveSavedRound(round([]), options);
    expect(loadSavedRound('r1')).toEqual(round([]));
  });

  it('deletes the images of photos taken out on saving again, leaving other rounds alone', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1', 'p2']), options);
    await saveSavedRound(round(['x1'], [], 'other'), options);
    await saveSavedRound(round(['p2']), options);
    expect(await storedIds('r1', options)).toEqual(['p2']);
    expect(await storedIds('other', options)).toEqual(['x1']);
  });

  it('turns a record of the earlier form (images in it) into one without them', async () => {
    const options = fresh();
    upsertSavedRound(round(['p1']));
    await saveSavedRound(round(['p1']), options);
    expect(recordDataUrls('r1')).toEqual(['']);
    expect(await storedIds('r1', options)).toEqual(['p1']);
  });

  it('resolves when deleting the images no longer used fails', async () => {
    const options = fresh();
    vi.mocked(pruneRoundImages).mockResolvedValueOnce(fail(new Error('busy')));
    await expect(saveSavedRound(round(['p1']), options)).resolves.toBeUndefined();
    expect(recordDataUrls('r1')).toEqual(['']);
  });
});

describe('saveSavedRound where IndexedDB cannot be opened', () => {
  async function expectRecordWithImages(options: DbOptions) {
    const saved = round(['p1'], ['g1']);
    await saveSavedRound(saved, options);
    expect(loadSavedRound('r1')).toEqual(saved);
    const record = loadSavedRound('r1');
    expect(record && (await loadSavedRoundData(record, options))).toEqual(saved.roundData);
  }

  it('keeps the images in the record when there is no IndexedDB', async () => {
    expect(globalThis.indexedDB).toBeUndefined();
    await expectRecordWithImages({});
  });

  it('keeps the images in the record when open throws', async () => {
    const options = fresh();
    vi.spyOn(options.factory, 'open').mockImplementation(() => {
      throw new Error('blocked');
    });
    await expectRecordWithImages(options);
  });

  it('keeps the images in the record when opening does not answer in time', async () => {
    const options = { ...fresh(), openTimeoutMs: 10 };
    vi.spyOn(options.factory, 'open').mockReturnValue({} as IDBOpenDBRequest);
    await expectRecordWithImages(options);
  });
});

describe('saveSavedRound failures', () => {
  it('rejects with the same error when the record cannot be written, leaving no image of a new round', async () => {
    const options = fresh();
    failRecordWrites();
    await expect(saveSavedRound(round(['p1'], ['g1']), options)).rejects.toBe(QUOTA);
    expect(await storedIds('r1', options)).toEqual([]);
    expect(loadImageLeftovers()).toEqual([]);
  });

  it('keeps the previous record and its images, deleting only those added, when the record cannot be written', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1']), options);
    const previous = loadSavedRound('r1');
    failRecordWrites();
    await expect(saveSavedRound(round(['p1', 'p2']), options)).rejects.toBe(QUOTA);
    vi.restoreAllMocks();
    expect(loadSavedRound('r1')).toEqual(previous);
    expect(await storedIds('r1', options)).toEqual(['p1']);
    expect(previous && (await loadSavedRoundData(previous, options))).toEqual(round(['p1']).roundData);
  });

  it('rejects with the error of the image write, leaving the record as it was and not writing it', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1']), options);
    const previous = loadSavedRound('r1');
    vi.mocked(addRoundImages).mockResolvedValueOnce(fail(QUOTA));
    const setItem = vi.spyOn(localStorage, 'setItem');
    await expect(saveSavedRound(round(['p1', 'p2']), options)).rejects.toBe(QUOTA);
    expect(setItem).not.toHaveBeenCalled();
    expect(loadSavedRound('r1')).toEqual(previous);
  });

  it('adds no image when the image transaction aborts partway', async () => {
    const options = fresh();
    const realPut = FakeObjectStore.prototype.put;
    let puts = 0;
    vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (++puts === 2) throw QUOTA;
      return realPut.apply(this, args);
    });
    await expect(saveSavedRound(round(['p1', 'p2']), options)).rejects.toBeDefined();
    vi.restoreAllMocks();
    expect(loadSavedRound('r1')).toBeUndefined();
    expect(await storedIds('r1', options)).toEqual([]);
  });

  it('remembers the id when rolling back also fails and no record is stored under it', async () => {
    const options = fresh();
    failRecordWrites();
    vi.mocked(pruneRoundImages).mockResolvedValueOnce(fail(new Error('busy')));
    await expect(saveSavedRound(round(['p1']), options)).rejects.toBe(QUOTA);
    expect(loadImageLeftovers()).toEqual(['r1']);
  });

  it('does not remember the id when rolling back fails but a record is stored under it', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1']), options);
    failRecordWrites();
    vi.mocked(pruneRoundImages).mockResolvedValueOnce(fail(new Error('busy')));
    await expect(saveSavedRound(round(['p1', 'p2']), options)).rejects.toBe(QUOTA);
    expect(loadImageLeftovers()).toEqual([]);
  });
});

describe('deleteSavedRoundImages', () => {
  it("deletes the round's images, leaving other rounds alone", async () => {
    const options = fresh();
    await saveSavedRound(round(['p1']), options);
    await saveSavedRound(round(['x1'], [], 'other'), options);
    await deleteSavedRoundImages('r1', options);
    expect(await storedIds('r1', options)).toEqual([]);
    expect(await storedIds('other', options)).toEqual(['x1']);
  });

  it('remembers the id at once, before the delete runs, and forgets it once the images are deleted', async () => {
    const options = fresh();
    saveImageLeftovers(['other']);
    await saveSavedRound(round(['p1']), options);
    const deleting = deleteSavedRoundImages('r1', options);
    expect(loadImageLeftovers()).toEqual(['other', 'r1']);
    await deleting;
    expect(loadImageLeftovers()).toEqual(['other']);
    expect(await storedIds('r1', options)).toEqual([]);
  });

  it('keeps the id remembered when the delete fails, leaving other ids alone', async () => {
    saveImageLeftovers(['other']);
    vi.mocked(deleteRoundImages).mockResolvedValueOnce(fail(new Error('busy')));
    const deleting = deleteSavedRoundImages('r1', fresh());
    expect(loadImageLeftovers()).toEqual(['other', 'r1']);
    await deleting;
    expect(loadImageLeftovers()).toEqual(['other', 'r1']);
  });

  it('remembers the id once, without rejecting, when the delete fails', async () => {
    vi.mocked(deleteRoundImages).mockResolvedValue(fail(new Error('busy')));
    await expect(deleteSavedRoundImages('r1', fresh())).resolves.toBeUndefined();
    await deleteSavedRoundImages('r1', fresh());
    expect(loadImageLeftovers()).toEqual(['r1']);
  });
});

describe('retryImageLeftovers', () => {
  it('does not open IndexedDB when nothing is left over', async () => {
    const options = fresh();
    const open = vi.spyOn(options.factory, 'open');
    await retryImageLeftovers(options);
    expect(open).not.toHaveBeenCalled();
  });

  it('deletes the images of an id without a record and drops it from the list', async () => {
    const options = fresh();
    await addRoundImages('gone', [{ id: 'p1', dataUrl: 'data:p1' }], options);
    saveImageLeftovers(['gone']);
    await retryImageLeftovers(options);
    expect(await storedIds('gone', options)).toEqual([]);
    expect(loadImageLeftovers()).toEqual([]);
  });

  it('keeps the images of an id stored again and drops it from the list', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1']), options);
    saveImageLeftovers(['r1']);
    await retryImageLeftovers(options);
    expect(await storedIds('r1', options)).toEqual(['p1']);
    expect(loadImageLeftovers()).toEqual([]);
  });

  it('keeps an id whose delete fails, and one added during the retry', async () => {
    saveImageLeftovers(['a', 'b']);
    vi.mocked(deleteRoundImages).mockImplementation(async (id) => {
      if (id === 'a') return fail(new Error('busy'));
      saveImageLeftovers([...loadImageLeftovers(), 'added']);
      return { ok: true, value: undefined };
    });
    await retryImageLeftovers(fresh());
    expect(loadImageLeftovers()).toEqual(['a', 'added']);
  });
});

describe('one queue for the changes of records and images', () => {
  it('starts a save of an id only after a running retry for it has finished', async () => {
    const options = fresh();
    await addRoundImages('r1', [{ id: 'old', dataUrl: 'data:old' }], options);
    saveImageLeftovers(['r1']);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const actual = vi.mocked(deleteRoundImages).getMockImplementation();
    vi.mocked(deleteRoundImages).mockImplementationOnce(async (id, opts) => {
      await gate;
      if (!actual) throw new Error('no implementation');
      return actual(id, opts);
    });
    const retrying = retryImageLeftovers(options);
    await vi.waitFor(() => expect(deleteRoundImages).toHaveBeenCalledTimes(1));
    const saving = saveSavedRound(round(['p1']), options);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(addRoundImages).toHaveBeenCalledTimes(1); // only the setup above

    release();
    await Promise.all([retrying, saving]);
    expect(recordDataUrls('r1')).toEqual(['']);
    expect(await storedIds('r1', options)).toEqual(['p1']);
  });

  it('keeps remembering a round deleted during a retry that drops its id, when its delete then fails', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1'], [], 'x'), options);
    saveImageLeftovers(['x', 'y']);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(deleteRoundImages).mockImplementation(async (id) => {
      if (id === 'y') await gate;
      // The delete of x, queued behind the retry, fails.
      return id === 'x' ? fail(new Error('busy')) : { ok: true, value: undefined };
    });
    // The retry drops x (its record is stored) and waits on y.
    const retrying = retryImageLeftovers(options);
    await vi.waitFor(() => expect(deleteRoundImages).toHaveBeenCalledWith('y', options));
    deleteSavedRound('x');
    const deleting = deleteSavedRoundImages('x', options);

    release();
    await Promise.all([retrying, deleting]);
    expect(loadImageLeftovers()).toEqual(['x']);
    expect(await storedIds('x', options)).toEqual(['p1']);
  });

  it('runs the next change after one that rejected', async () => {
    const options = fresh();
    await saveSavedRound(round(['p1'], [], 'other'), options);
    failRecordWrites();
    const failing = saveSavedRound(round(['p1']), options);
    const deleting = deleteSavedRoundImages('other', options);
    await expect(failing).rejects.toBe(QUOTA);
    await deleting;
    expect(await storedIds('other', options)).toEqual([]);
  });
});

describe('saved rounds that cannot be read', () => {
  it.each([
    ['getItem throws', () => {
      const original = localStorage.getItem.bind(localStorage);
      vi.spyOn(localStorage, 'getItem').mockImplementation((key) => {
        if (key === ROUNDS_KEY) throw new DOMException('denied', 'SecurityError');
        return original(key);
      });
    }],
    ['the list is not an array', (set: Storage['setItem']) => {
      set(ROUNDS_KEY, '{"id":"r1"}');
    }],
  ])('rolling back deletes no image and remembers the id when %s', async (_label, breakList) => {
    const options = fresh();
    await saveSavedRound(round(['p1']), options);
    const original = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === ROUNDS_KEY) {
        breakList(original);
        throw QUOTA;
      }
      original(key, value);
    });
    await expect(saveSavedRound(round(['p1', 'p2']), options)).rejects.toBe(QUOTA);
    vi.restoreAllMocks();
    expect(await storedIds('r1', options)).toEqual(['p1', 'p2']);
    expect(loadImageLeftovers()).toEqual(['r1']);
  });

  it('a retry deletes no image and keeps the id when the list cannot be read', async () => {
    const options = fresh();
    await addRoundImages('r1', [{ id: 'p1', dataUrl: 'data:p1' }], options);
    saveImageLeftovers(['r1']);
    localStorage.setItem(ROUNDS_KEY, 'not json');
    await retryImageLeftovers(options);
    expect(await storedIds('r1', options)).toEqual(['p1']);
    expect(loadImageLeftovers()).toEqual(['r1']);
  });
});

describe('retryImageLeftovers where IndexedDB cannot be opened', () => {
  it('tries no delete and keeps the list', async () => {
    saveImageLeftovers(['a', 'b']);
    await retryImageLeftovers({});
    expect(deleteRoundImages).not.toHaveBeenCalled();
    expect(loadImageLeftovers()).toEqual(['a', 'b']);
  });
});
