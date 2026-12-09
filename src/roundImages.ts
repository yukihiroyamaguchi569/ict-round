import type { Photo, RoundData } from './types';

/**
 * Pure conversions that split a round's photo images off its data and put them back, so the data
 * and the images can be stored apart.
 */

/** One photo's image, keyed by the photo id. */
export interface RoundImage {
  id: string;
  dataUrl: string;
}

/** The round with every photo's dataUrl set to '', and the images taken off. The round passed in is left as it is. */
export function stripImages(roundData: RoundData): { roundData: RoundData; images: RoundImage[] } {
  const images: RoundImage[] = [];
  const strip = (photos: Photo[]): Photo[] =>
    photos.map((photo) => {
      images.push({ id: photo.id, dataUrl: photo.dataUrl });
      return { ...photo, dataUrl: '' };
    });
  return {
    roundData: {
      ...roundData,
      checklistResults: roundData.checklistResults.map((result) => ({ ...result, photos: strip(result.photos) })),
      generalPhotos: strip(roundData.generalPhotos),
    },
    images,
  };
}

/** Puts the images back on the photos. A photo without an image is left out; other images are ignored. */
export function attachRoundImages(roundData: RoundData, images: unknown[]): RoundData {
  const dataUrls = new Map<string, string>();
  for (const image of images) {
    // An empty dataUrl is no image: the photo would show and export as a broken image.
    if (isRecord(image) && typeof image.id === 'string' && typeof image.dataUrl === 'string' && image.dataUrl !== '') {
      dataUrls.set(image.id, image.dataUrl);
    }
  }
  const attach = (photos: Photo[]): Photo[] =>
    photos.flatMap((photo) => {
      const dataUrl = dataUrls.get(photo.id);
      return dataUrl === undefined ? [] : [{ ...photo, dataUrl }];
    });
  return {
    ...roundData,
    checklistResults: roundData.checklistResults.map((result) => ({ ...result, photos: attach(result.photos) })),
    generalPhotos: attach(roundData.generalPhotos),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
