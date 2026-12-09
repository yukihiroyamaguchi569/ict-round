import { useRef } from 'react';
import { loadSavedRoundData } from './savedRoundStore';
import type { SavedChecklist, SavedRound } from './types';

/**
 * Opens a saved round once its photo images are put back. An open abandoned while they load
 * (another saved round opened, the start screen, a round started or a draft reopened) is dropped
 * when they arrive, so the later action wins.
 */
export function useSavedRoundOpen(library: SavedChecklist[], onLoaded: (saved: SavedRound) => void) {
  // Bumped by every open and abandon; a load finishing under an older value is stale
  const generationRef = useRef(0);

  return {
    open: async (saved: SavedRound): Promise<void> => {
      generationRef.current += 1;
      const generation = generationRef.current;
      if (!library.some((c) => c.id === saved.checklistId)) {
        alert('保存時に使用したチェックリストが見つかりません。');
        return;
      }
      const roundData = await loadSavedRoundData(saved);
      if (generationRef.current !== generation) return;
      if (!roundData) {
        alert('保存済みラウンドの写真を読み込めませんでした。時間をおいて、もう一度開いてください。');
        return;
      }
      onLoaded({ ...saved, roundData });
    },
    abandon: () => {
      generationRef.current += 1;
    },
  };
}
