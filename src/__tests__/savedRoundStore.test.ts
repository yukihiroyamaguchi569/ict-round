import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addRoundImages } from '../savedRoundDb';
import { loadSavedRoundData } from '../savedRoundStore';
import type { Photo, SavedRound } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
});

function photo(id: string, dataUrl = `data:image/jpeg;base64,${id}`): Photo {
  return { id, dataUrl, comment: `comment ${id}`, timestamp: '09:10' };
}

function saved(itemPhotos: Photo[], generalPhotos: Photo[] = [], id = 'r1'): SavedRound {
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
      checklistResults: [{ itemId: 'i1', rating: 'B', photos: itemPhotos }],
      generalPhotos,
      overallEvaluation: '',
    },
  };
}

/** The round with its images taken off: every dataUrl ''. */
function stripped(round: SavedRound): SavedRound {
  const strip = (photos: Photo[]) => photos.map((p) => ({ ...p, dataUrl: '' }));
  const { roundData } = round;
  return {
    ...round,
    roundData: {
      ...roundData,
      checklistResults: roundData.checklistResults.map((r) => ({ ...r, photos: strip(r.photos) })),
      generalPhotos: strip(roundData.generalPhotos),
    },
  };
}

async function store(factory: IDBFactory, roundId: string, ids: string[]): Promise<void> {
  const result = await addRoundImages(roundId, ids.map((id) => ({ id, dataUrl: photo(id).dataUrl })), { factory });
  if (!result.ok) throw new Error('could not store the images');
}

describe('loadSavedRoundData', () => {
  it('returns a record with its images in it as it is, without opening IndexedDB', async () => {
    const factory = new IDBFactory();
    const open = vi.spyOn(factory, 'open');
    const round = saved([photo('p1')], [photo('g1')]);
    expect(await loadSavedRoundData(round, { factory })).toBe(round.roundData);
    expect(await loadSavedRoundData(saved([]), { factory })).toEqual(saved([]).roundData);
    expect(open).not.toHaveBeenCalled();
  });

  it('puts the images in IndexedDB back on a record without them', async () => {
    const factory = new IDBFactory();
    await store(factory, 'r1', ['p1', 'g1']);
    const full = saved([photo('p1')], [photo('g1')]);
    expect(await loadSavedRoundData(stripped(full), { factory })).toEqual(full.roundData);
  });

  it('puts both back when photos with their image and without it are mixed in one round', async () => {
    const factory = new IDBFactory();
    await store(factory, 'r1', ['p2']);
    const record = saved([photo('p1'), photo('p2', '')]);
    expect(await loadSavedRoundData(record, { factory })).toEqual(saved([photo('p1'), photo('p2')]).roundData);
  });

  it('keeps the image in the record over one in IndexedDB, and fills in only the missing ones', async () => {
    const factory = new IDBFactory();
    const result = await addRoundImages(
      'r1',
      [
        { id: 'p1', dataUrl: 'data:other' },
        { id: 'p2', dataUrl: photo('p2').dataUrl },
      ],
      { factory },
    );
    if (!result.ok) throw new Error('could not store the images');
    const record = saved([photo('p1'), photo('p2', '')]);
    expect(await loadSavedRoundData(record, { factory })).toEqual(saved([photo('p1'), photo('p2')]).roundData);
  });

  it('leaves out a photo whose image is in neither, and takes no image of another round', async () => {
    const factory = new IDBFactory();
    await store(factory, 'other', ['p2']);
    await store(factory, 'r1', ['g1']);
    const record = saved([photo('p1'), photo('p2', '')], [photo('g1', '')]);
    expect(await loadSavedRoundData(record, { factory })).toEqual(saved([photo('p1')], [photo('g1')]).roundData);
  });

  it('returns null without throwing when IndexedDB cannot be read', async () => {
    const record = stripped(saved([photo('p1')]));
    expect(globalThis.indexedDB).toBeUndefined();
    expect(await loadSavedRoundData(record)).toBeNull();
    const factory = new IDBFactory();
    vi.spyOn(factory, 'open').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(await loadSavedRoundData(record, { factory })).toBeNull();
  });

  it('returns null without throwing for a record that does not match its type', async () => {
    const record = saved([]);
    Reflect.deleteProperty(record.roundData, 'checklistResults');
    expect(await loadSavedRoundData(record, { factory: new IDBFactory() })).toBeNull();
  });
});
