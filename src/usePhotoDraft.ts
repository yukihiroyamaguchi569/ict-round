import { useState, useRef, useEffect } from 'react';
import type { Photo } from './types';
import { buildPhoto } from './roundData';
import { compressImage, isPhotoFileTooLarge, type ImageSize } from './photoImage';
import { newLocalId } from './localId';
import { trackEvent } from './analytics';
import { photoAgeBucket } from './photoAge';

export type PhotoSource = 'camera' | 'gallery';
type PendingAttempt = React.RefObject<PhotoSource | null>;
type TrackOutcome = (name: 'photo_add_success' | 'photo_add_failure', params: Record<string, string>) => void;

const skipOutcome: TrackOutcome = () => {};

/**
 * Takes the open photo_add_attempt of this input, so each attempt ends in at most one photo_add_success
 * or photo_add_failure. Returns the event sender to use for the outcome, or a no-op when no attempt of
 * this input is open (already settled, or the input was used without pressing its button).
 */
function takeAttempt(pending: PendingAttempt, method: PhotoSource): TrackOutcome {
  if (pending.current !== method) return skipOutcome;
  pending.current = null;
  return trackEvent;
}

/** Opens an attempt of this input and records it. */
function openAttempt(pending: PendingAttempt, method: PhotoSource) {
  trackEvent('photo_add_attempt', { method });
  pending.current = method;
}

/** Shrinks a picked file; `reading` is true meanwhile. */
function useImageReader() {
  const [reading, setReading] = useState(false);
  const readImage = async (file: File) => {
    setReading(true);
    try {
      return await compressImage(file);
    } finally {
      setReading(false);
    }
  };
  return { reading, readImage };
}

const REJECT_MESSAGES = {
  too_large: 'ファイルサイズは10MB以下にしてください',
  compress_error: 'ファイルの読み込みに失敗しました',
} as const;

/** Drops a picked file that cannot be used, records why and tells the user. */
function rejectFile(
  input: HTMLInputElement,
  trackOutcome: TrackOutcome,
  failure: { method: PhotoSource; reason: keyof typeof REJECT_MESSAGES },
) {
  // Clear the rejected file so picking the same file again fires change, not cancel
  // (which would also count the retry as cancelled).
  input.value = '';
  trackOutcome('photo_add_failure', failure);
  alert(REJECT_MESSAGES[failure.reason]);
}

/**
 * Records closing the picker / camera without a file. Uses the input's native cancel event because React
 * does not dispatch onCancel for <input>. Browsers without that event send nothing, which is accepted.
 */
function useCancelTracking(ref: React.RefObject<HTMLInputElement | null>, method: PhotoSource, pending: PendingAttempt) {
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const onCancel = () => takeAttempt(pending, method)('photo_add_failure', { method, reason: 'cancelled' });
    input.addEventListener('cancel', onCancel);
    return () => input.removeEventListener('cancel', onCancel);
  }, [ref, method, pending]);
}

/** A photo already added, being corrected. */
export interface EditedPhoto {
  /** Empty when the image could not be read. */
  dataUrl: string;
  comment: string;
}

/**
 * The photo being added: picking and shrinking the image, the comment, and handing the finished Photo to onAdd.
 * With `editing` it starts from that photo, can be submitted without picking another, and sends no photo_add events.
 */
export function usePhotoDraft(onAdd: (photo: Photo) => void, editing?: EditedPhoto) {
  const [photoDataUrl, setPhotoDataUrl] = useState(editing?.dataUrl ?? '');
  const [photoSize, setPhotoSize] = useState<ImageSize | null>(null);
  const [comment, setComment] = useState(editing?.comment ?? '');
  const { reading, readImage } = useImageReader();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const pendingAttempt = useRef<PhotoSource | null>(null);
  useCancelTracking(cameraInputRef, 'camera', pendingAttempt);
  useCancelTracking(galleryInputRef, 'gallery', pendingAttempt);

  const pickPhoto = (method: PhotoSource) => {
    // Without an open attempt, no outcome is sent either.
    if (!editing) openAttempt(pendingAttempt, method);
    (method === 'camera' ? cameraInputRef : galleryInputRef).current?.click();
  };

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>, method: PhotoSource) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const pickedAt = Date.now();
    const trackOutcome = takeAttempt(pendingAttempt, method);
    if (isPhotoFileTooLarge(file.size)) {
      rejectFile(input, trackOutcome, { method, reason: 'too_large' });
      return;
    }
    let image: Awaited<ReturnType<typeof compressImage>>;
    try {
      image = await readImage(file);
    } catch {
      rejectFile(input, trackOutcome, { method, reason: 'compress_error' });
      return;
    }
    // Only the coarse age bucket is sent: never the time, name, size or contents of the file.
    trackOutcome('photo_add_success', { method, photo_age: photoAgeBucket(file.lastModified, pickedAt) });
    setPhotoDataUrl(image.dataUrl);
    setPhotoSize({ width: image.width, height: image.height });
  };

  const clearPhoto = () => {
    setPhotoDataUrl('');
    if (cameraInputRef.current) { cameraInputRef.current.value = ''; }
    if (galleryInputRef.current) { galleryInputRef.current.value = ''; }
  };

  // While a picked file is being shrunk, submitting an edited photo would leave it out.
  const canSubmit = editing ? !reading : photoDataUrl !== '';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onAdd(buildPhoto({ dataUrl: photoDataUrl, comment, size: photoSize }, newLocalId(), new Date()));
  };

  return {
    photoDataUrl,
    reading,
    canSubmit,
    comment,
    setComment,
    cameraInputRef,
    galleryInputRef,
    pickPhoto,
    handlePhoto,
    clearPhoto,
    handleSubmit,
  };
}
