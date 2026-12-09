import { useEffect, useState } from 'react';
import type { SavedRound } from './types';
import { loadSavedRounds, deleteSavedRound } from './checklistStorage';
import { deleteSavedRoundImages, retryImageLeftovers, saveSavedRound } from './savedRoundStore';

/** Saved rounds: the records in localStorage, read back as a list, and their photo images in IndexedDB. */
export function useSavedRounds() {
  const [savedRounds, setSavedRounds] = useState<SavedRound[]>(() => loadSavedRounds());

  // Images a delete could not remove last time; nothing is opened when there are none.
  useEffect(() => {
    void retryImageLeftovers();
  }, []);

  /** Adds or replaces the round. Rejects when storage fails (e.g. quota), leaving the list as it was. */
  const save = async (round: SavedRound): Promise<void> => {
    await saveSavedRound(round);
    setSavedRounds(loadSavedRounds());
  };

  /** Deletes the record at once; its images follow without being waited for. */
  const remove = (id: string) => {
    deleteSavedRound(id);
    setSavedRounds(loadSavedRounds());
    void deleteSavedRoundImages(id);
  };

  return { savedRounds, save, remove };
}
