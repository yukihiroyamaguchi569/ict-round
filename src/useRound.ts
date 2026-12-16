import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Photo, Rating, RoundData, SavedChecklist, SavedRound } from './types';
import { snapshotRound, hasUnsavedChanges } from './roundDirty';
import {
  EMPTY_ROUND,
  formatStartTime,
  createRound,
  setRating,
  addPhoto,
  deleteItemPhoto,
  deleteGeneralPhoto,
  setEvaluation,
  setInspectorName,
  setImprovementDueDate,
  setImprovementHidden,
  setImprovementRequest,
  buildSavedRound,
  saveErrorReason,
  roundSaveErrorMessage,
} from './roundData';
import { buildSampleRound, type SamplePhotoImages } from './sampleRound';
import { trackEvent } from './analytics';
import { markRoundsUsed } from './roundUsage';
import { readImprovementDefaults, rememberImprovementDefault, withImprovementDefaults } from './improvementDefaults';
import { localDateAfterDays } from './localDate';

/** Days after the round's date that a new round's improvement plan is due */
const DUE_DAYS = 7;
import type { RoundDraft } from './roundDraft';

/** Input updates of the round's checklist ratings, photos, evaluation and improvement due date. */
function roundEdits(setRoundData: Dispatch<SetStateAction<RoundData>>) {
  return {
    changeRating: (itemId: string, rating: Rating) => setRoundData((prev) => setRating(prev, itemId, rating)),
    addPhoto: (photo: Photo, itemId?: string) => setRoundData((prev) => addPhoto(prev, photo, itemId)),
    deleteItemPhoto: (itemId: string, photoId: string) =>
      setRoundData((prev) => deleteItemPhoto(prev, itemId, photoId)),
    deleteGeneralPhoto: (photoId: string) => setRoundData((prev) => deleteGeneralPhoto(prev, photoId)),
    changeEvaluation: (text: string) => setRoundData((prev) => setEvaluation(prev, text)),
    changeImprovementDueDate: (date: string) => setRoundData((prev) => setImprovementDueDate(prev, date)),
  };
}

/** Updates of whether section 4 is left out and of the ICT's request; also remembered for the next round when remember is set. */
function improvementSettingEdits(setRoundData: Dispatch<SetStateAction<RoundData>>, remember: boolean) {
  return {
    changeImprovementHidden: (hidden: boolean) => {
      setRoundData((prev) => setImprovementHidden(prev, hidden));
      if (remember) rememberImprovementDefault({ hidden });
    },
    changeImprovementRequest: (request: string) => {
      setRoundData((prev) => setImprovementRequest(prev, request));
      if (remember) rememberImprovementDefault({ request });
    },
  };
}

/** A new round started now: due DUE_DAYS after today, with the section 4 settings this device remembers. */
function newRound(checklist: SavedChecklist, name: string, wardName: string, now: Date): RoundData {
  const round = createRound(checklist, name, wardName, formatStartTime(now));
  const withDueDate = setImprovementDueDate(round, localDateAfterDays(now, DUE_DAYS));
  return withImprovementDefaults(withDueDate, readImprovementDefaults());
}

/** Builds the round and hands it to persist; on failure of either records round_save_error, alerts and returns false. */
async function persistRound(build: () => SavedRound, persist: (saved: SavedRound) => Promise<void>): Promise<boolean> {
  try {
    await persist(build());
  } catch (err) {
    const reason = saveErrorReason(err);
    trackEvent('round_save_error', { reason });
    alert(roundSaveErrorMessage(reason));
    return false;
  }
  return true;
}

/**
 * The round being recorded: its data, which saved round it came from or was saved as,
 * and a snapshot of what was last saved to detect unsaved changes.
 * A sample round (isSample) is never saved and never changes the name carried to the next start.
 */
export function useRound() {
  const [roundData, setRoundData] = useState<RoundData>(EMPTY_ROUND);
  const [savedRoundId, setSavedRoundId] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(false);
  // The participant name pre-filled on the next start screen
  const [carriedInspectorName, setCarriedInspectorName] = useState('');
  const savedSnapshotRef = useRef('');
  // The round data as opened or last saved; the round updates always return a new object, so a
  // different reference means a change since. null: changed since (a restored draft).
  const [cleanData, setCleanData] = useState<RoundData | null>(EMPTY_ROUND);

  const open = (data: RoundData, id: string | null, sample = false) => {
    setRoundData(data);
    setCleanData(data);
    savedSnapshotRef.current = snapshotRound(data);
    setSavedRoundId(id);
    setIsSample(sample);
  };

  return {
    roundData,
    savedRoundId,
    isSample,
    carriedInspectorName,
    /** Changed since opened or last saved; a cheap check for every render, unlike hasUnsavedChanges. */
    isDirty: roundData !== cleanData,
    start: (checklist: SavedChecklist, name: string, wardName: string) => {
      open(newRound(checklist, name, wardName, new Date()), null);
      setCarriedInspectorName(name);
      trackEvent('round_start', { sample: false });
    },
    /** Opens the sample round with whichever sample photos were loaded. */
    startSample: (photos: SamplePhotoImages) => {
      open(buildSampleRound(new Date(), photos), null, true);
      trackEvent('round_start', { sample: true });
    },
    resume: (saved: SavedRound) => open(saved.roundData, saved.id),
    /** Reopens a draft left unfinished; it counts as unsaved until saved. */
    restore: (draft: RoundDraft) => {
      open(draft.roundData, draft.savedRoundId);
      setCleanData(null);
      savedSnapshotRef.current = '';
      setCarriedInspectorName(draft.roundData.inspectorName);
    },
    /** Saves through persist, reusing the saved round's id; on failure records round_save_error, alerts and returns false. */
    save: async (checklistId: string, persist: (saved: SavedRound) => Promise<void>): Promise<boolean> => {
      const id = savedRoundId ?? crypto.randomUUID();
      // What follows a successful save uses the round as it was when the save started.
      const build = () => buildSavedRound(id, roundData, checklistId, new Date().toISOString());
      if (!(await persistRound(build, persist))) return false;
      setSavedRoundId(id);
      setCleanData(roundData);
      savedSnapshotRef.current = snapshotRound(roundData);
      if (!isSample) markRoundsUsed();
      return true;
    },
    forgetSavedRound: (id: string) => {
      if (savedRoundId === id) setSavedRoundId(null);
    },
    hasUnsavedChanges: () => !isSample && hasUnsavedChanges(roundData, savedSnapshotRef.current),
    ...roundEdits(setRoundData),
    ...improvementSettingEdits(setRoundData, !isSample),
    changeInspector: (name: string) => {
      setRoundData((prev) => setInspectorName(prev, name));
      if (!isSample) setCarriedInspectorName(name);
    },
  };
}
