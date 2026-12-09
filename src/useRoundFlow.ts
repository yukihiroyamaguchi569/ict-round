import { useState } from 'react';
import type { SavedRound } from './types';
import { useChecklistLibrary } from './useChecklistLibrary';
import { useSavedRounds } from './useSavedRounds';
import { useRound } from './useRound';
import { useSampleStart } from './useSampleStart';

export type Screen = 'start' | 'saved-rounds' | 'round';

/**
 * Which screen is shown and the ways between them: starting a round or the sample, opening a
 * saved round, deleting one, going home and to the saved round list.
 */
export function useRoundFlow() {
  const [screen, setScreen] = useState<Screen>('start');
  const checklists = useChecklistLibrary();
  const saved = useSavedRounds();
  const round = useRound();
  const sample = useSampleStart(round.startSample, () => setScreen('round'));

  const startRound = (name: string, wardName: string) => {
    sample.abandon();
    round.start(checklists.activeChecklist, name, wardName);
    setScreen('round');
  };

  const loadRound = (savedRound: SavedRound) => {
    const checklistExists = checklists.library.find((c) => c.id === savedRound.checklistId);
    if (!checklistExists) {
      alert('保存時に使用したチェックリストが見つかりません。');
      return;
    }
    checklists.select(savedRound.checklistId);
    round.resume(savedRound);
    setScreen('round');
  };

  const deleteSavedRound = (id: string) => {
    saved.remove(id);
    round.forgetSavedRound(id);
  };

  return {
    screen,
    checklists,
    saved,
    round,
    startRound,
    startSample: sample.start,
    loadRound,
    deleteSavedRound,
    // Leaving the start screen drops a sample still loading
    viewSaved: () => { sample.abandon(); setScreen('saved-rounds'); },
    goHome: () => setScreen('start'),
  };
}
