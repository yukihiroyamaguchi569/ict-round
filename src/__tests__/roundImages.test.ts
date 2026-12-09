import { describe, expect, it } from 'vitest';
import { attachRoundImages, stripImages } from '../roundImages';
import type { Photo, RoundData } from '../types';

function photo(id: string, extra: Partial<Photo> = {}): Photo {
  return { id, dataUrl: `data:image/jpeg;base64,${id}`, comment: `comment ${id}`, timestamp: '2026-12-09T10:00:00Z', ...extra };
}

function round(): RoundData {
  return {
    inspectorName: 'Inspector',
    wardName: 'Ward',
    startTime: '2026-12-09T09:00:00Z',
    checklistName: 'Checklist',
    checklistResults: [
      { itemId: 'i1', rating: 'A', photos: [photo('p1', { width: 800, height: 600 }), photo('p2')] },
      { itemId: 'i2', rating: null, photos: [] },
    ],
    generalPhotos: [photo('g1')],
    overallEvaluation: 'Good',
  };
}

describe('stripImages', () => {
  it('empties every dataUrl and returns the images in photo order', () => {
    const { roundData, images } = stripImages(round());
    const photos = [...roundData.checklistResults.flatMap((r) => r.photos), ...roundData.generalPhotos];
    expect(photos.map((p) => p.dataUrl)).toEqual(['', '', '']);
    expect(photos[0]).toMatchObject({ id: 'p1', comment: 'comment p1', width: 800, height: 600 });
    expect(images).toEqual(['p1', 'p2', 'g1'].map((id) => ({ id, dataUrl: `data:image/jpeg;base64,${id}` })));
  });

  it('leaves the round passed in as it is', () => {
    const original = round();
    stripImages(original);
    expect(original).toEqual(round());
  });
});

describe('attachRoundImages', () => {
  it('gives back the round it was stripped from', () => {
    const { roundData, images } = stripImages(round());
    expect(attachRoundImages(roundData, images)).toEqual(round());
  });

  it('leaves out a photo without an image', () => {
    const { roundData, images } = stripImages(round());
    const back = attachRoundImages(roundData, images.filter((image) => image.id !== 'p2'));
    expect(back.checklistResults[0].photos.map((p) => p.id)).toEqual(['p1']);
    expect(back.generalPhotos.map((p) => p.id)).toEqual(['g1']);
  });

  it('treats an empty dataUrl as no image', () => {
    const { roundData, images } = stripImages(round());
    const back = attachRoundImages(roundData, images.map((image) => (image.id === 'g1' ? { ...image, dataUrl: '' } : image)));
    expect(back.generalPhotos).toEqual([]);
  });

  it('ignores images of photos not in the round and values of the wrong shape', () => {
    const { roundData, images } = stripImages(round());
    const extra = [{ id: 'other', dataUrl: 'data:x' }, null, 'p1', ['p1'], { id: 1, dataUrl: 'data:x' }, { id: 'p1', dataUrl: 2 }];
    expect(attachRoundImages(roundData, [...images, ...extra])).toEqual(round());
  });
});
