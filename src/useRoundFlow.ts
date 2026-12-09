import { useState } from 'react';
import type { SavedChecklist, SavedRound } from './types';
import type { RoundDraft } from './roundDraft';
import { useChecklistLibrary } from './useChecklistLibrary';
import { useSavedRounds } from './useSavedRounds';
import { useRound } from './useRound';
import { useSampleStart } from './useSampleStart';
import { useRoundDraft } from './useRoundDraft';

type Screen = 'start' | 'saved-rounds' | 'round';

/** Reads the pending draft to reopen it; alerts and returns null when its checklist is gone or it cannot be read. */
async function readDraftToResume(
  draft: ReturnType<typeof useRoundDraft>,
  library: SavedChecklist[],
): Promise<RoundDraft | null> {
  if (!library.some((c) => c.id === draft.pending?.checklistId)) {
    alert('前回のラウンドで使っていたチェックリストが見つからないため、続きを開けません。');
    return null;
  }
  const restored = await draft.restore();
  if (!restored) alert('前回のラウンドを読み込めませんでした。');
  return restored;
}

/**
 * Which screen is shown and the ways between them: starting a round or the sample, opening a
 * saved round, deleting one, going home and to the saved round list, and reopening or discarding
 * the round left unfinished (kept by useRoundDraft).
 */
export function useRoundFlow() {
  const [screen, setScreen] = useState<Screen>('start');
  const checklists = useChecklistLibrary();
  const saved = useSavedRounds();
  const round = useRound();
  const sample = useSampleStart(round.startSample, () => setScreen('round'));
  // Only a real round changed since it was opened or saved is kept; anything else deletes the kept copy.
  const draft = useRoundDraft(
    screen === 'round' && !round.isSample && round.isDirty
      ? { checklistId: checklists.activeId, savedRoundId: round.savedRoundId, roundData: round.roundData }
      : null,
  );

  const startRound = (name: string, wardName: string) => {
    sample.abandon();
    draft.abandon();
    round.start(checklists.activeChecklist, name, wardName);
    setScreen('round');
  };

  const loadRound = (savedRound: SavedRound) => {
    const checklistExists = checklists.library.find((c) => c.id === savedRound.checklistId);
    if (!checklistExists) {
      alert('保存時に使用したチェックリストが見つかりません。');
      return;
    }
    draft.abandon();
    checklists.select(savedRound.checklistId);
    round.resume(savedRound);
    setScreen('round');
  };

  const resumeDraft = async () => {
    const restored = await readDraftToResume(draft, checklists.library);
    if (!restored) return;
    sample.abandon();
    checklists.select(restored.checklistId);
    round.restore(restored);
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
    startSample: () => { draft.abandon(); return sample.start(); },
    loadRound,
    deleteSavedRound,
    // Leaving the start screen drops a sample still loading
    viewSaved: () => { sample.abandon(); setScreen('saved-rounds'); },
    goHome: () => setScreen('start'),
    pendingDraft: draft.pending,
    draftChecked: draft.checked,
    resumeDraft,
    discardDraft: draft.discard,
  };
}
