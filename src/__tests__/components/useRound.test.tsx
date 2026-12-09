import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRound } from '../../useRound';
import type { RoundDraft } from '../../roundDraft';
import type { SavedChecklist, SavedRound } from '../../types';

vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));

const CHECKLIST: SavedChecklist = {
  id: 'ward',
  name: 'Ward',
  createdAt: '2026-01-01T00:00:00.000Z',
  categories: [{ category: 'Hands', items: [{ id: 'h1', category: 'Hands', description: 'Rub' }] }],
};

function draft(): RoundDraft {
  return {
    checklistId: 'ward',
    savedRoundId: 'saved-1',
    roundData: {
      inspectorName: 'Inspector',
      wardName: 'Ward',
      startTime: '2026/12/09 09:00',
      checklistResults: [{ itemId: 'h1', rating: 'C', photos: [] }],
      generalPhotos: [],
      overallEvaluation: 'Kept',
    },
  };
}

beforeEach(() => {
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

describe('useRound isDirty', () => {
  it('is false before any round and right after starting one', () => {
    const { result } = renderHook(() => useRound());
    expect(result.current.isDirty).toBe(false);
    act(() => result.current.start(CHECKLIST, 'Inspector', 'Ward'));
    expect(result.current.isDirty).toBe(false);
  });

  it('turns true on a change and false again after a successful save', async () => {
    const { result } = renderHook(() => useRound());
    act(() => result.current.start(CHECKLIST, 'Inspector', 'Ward'));
    act(() => result.current.changeRating('h1', 'A'));
    expect(result.current.isDirty).toBe(true);
    await act(async () => {
      expect(await result.current.save('ward', async () => {})).toBe(true);
    });
    expect(result.current.isDirty).toBe(false);
  });

  it('stays true when the save fails', async () => {
    const { result } = renderHook(() => useRound());
    act(() => result.current.start(CHECKLIST, 'Inspector', 'Ward'));
    act(() => result.current.changeEvaluation('text'));
    await act(async () => {
      const failed = await result.current.save('ward', () => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      expect(failed).toBe(false);
    });
    expect(result.current.isDirty).toBe(true);
  });

  it('is false right after opening a saved round', () => {
    const { result } = renderHook(() => useRound());
    const saved: SavedRound = { id: 's', title: 't', savedAt: '', version: 1, checklistId: 'ward', roundData: draft().roundData };
    act(() => result.current.resume(saved));
    expect(result.current.isDirty).toBe(false);
  });
});

describe('useRound restore', () => {
  it('opens the draft as an unsaved real round, keeping its saved round id and the name for the next start', () => {
    const { result } = renderHook(() => useRound());
    act(() => result.current.startSample({}));
    act(() => result.current.restore(draft()));
    expect(result.current.roundData).toEqual(draft().roundData);
    expect(result.current.savedRoundId).toBe('saved-1');
    expect(result.current.isSample).toBe(false);
    expect(result.current.isDirty).toBe(true);
    expect(result.current.hasUnsavedChanges()).toBe(true);
    expect(result.current.carriedInspectorName).toBe('Inspector');
  });

  it('counts as saved once saved, under the same saved round id', async () => {
    const { result } = renderHook(() => useRound());
    act(() => result.current.restore(draft()));
    const persisted: SavedRound[] = [];
    await act(async () => {
      await result.current.save('ward', async (saved) => {
        persisted.push(saved);
      });
    });
    expect(persisted.map((s) => s.id)).toEqual(['saved-1']);
    expect(result.current.isDirty).toBe(false);
    expect(result.current.hasUnsavedChanges()).toBe(false);
  });
});
