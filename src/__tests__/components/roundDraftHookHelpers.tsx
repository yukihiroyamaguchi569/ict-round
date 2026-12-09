import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { trackEvent } from '../../analytics';
import { ok } from '../../idb';
import type { RoundDraft, StoredDraft } from '../../roundDraft';
import { clearDraft, readDraft, readDraftRecord, writeDraft } from '../../roundDraftDb';
import { useRoundDraft } from '../../useRoundDraft';

// Shared by the useRoundDraft*.test.tsx files, which mock '../../analytics' and '../../roundDraftDb'.

/** A new draft (a new roundData object) each call, numbered by its evaluation. */
export function draft(n: number): RoundDraft {
  return {
    checklistId: 'ward',
    savedRoundId: null,
    roundData: {
      inspectorName: 'Inspector',
      wardName: '',
      startTime: '2026/12/09 09:00',
      checklistResults: [],
      generalPhotos: [],
      overallEvaluation: `v${n}`,
    },
  };
}

export const STORED: StoredDraft = { version: 1, ...draft(0) };

export function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

export function written(): string[] {
  return vi.mocked(writeDraft).mock.calls.map(([d]) => d.roundData.overallEvaluation);
}

export function draftEvents() {
  return vi.mocked(trackEvent).mock.calls.filter(([name]) => name.startsWith('round_draft'));
}

export function renderDraft(options: { strict?: boolean } = {}) {
  const initialProps: { current: RoundDraft | null } = { current: null };
  return renderHook(({ current }) => useRoundDraft(current, { intervalMs: 500 }), {
    initialProps,
    wrapper: options.strict ? StrictMode : undefined,
  });
}

/** Advances fake time, letting the promises of the mocked database settle in between. */
export async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

/** Fake timers and a database that succeeds unless a test says otherwise. The test file mocks analytics and roundDraftDb. */
export function registerDraftHookTestHooks() {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(trackEvent).mockClear();
    vi.mocked(readDraftRecord).mockReset().mockResolvedValue(ok(null));
    vi.mocked(readDraft).mockReset().mockResolvedValue(ok(null));
    vi.mocked(writeDraft).mockReset().mockResolvedValue(ok(undefined));
    vi.mocked(clearDraft).mockReset().mockResolvedValue(ok(undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
  });
}
