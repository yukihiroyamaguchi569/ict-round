import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fail, ok, type DbResult } from '../../idb';
import type { RoundDraft, StoredDraft } from '../../roundDraft';
import { clearDraft, readDraft, readDraftRecord, writeDraft } from '../../roundDraftDb';
import { advance, deferred, draft, draftEvents, registerDraftHookTestHooks, renderDraft, STORED, written } from './roundDraftHookHelpers';

vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../../roundDraftDb', () => ({
  readDraftRecord: vi.fn(),
  readDraft: vi.fn(),
  writeDraft: vi.fn(),
  clearDraft: vi.fn(),
}));

registerDraftHookTestHooks();

describe('launch read', () => {
  it.each([
    ['a draft found', ok(STORED)],
    ['none', ok(null)],
    ['a failed read', fail<StoredDraft | null>(new Error('broken'))],
  ])('is checked only once the read settles, with %s', async (_name, outcome) => {
    const read = deferred<DbResult<StoredDraft | null>>();
    vi.mocked(readDraftRecord).mockReturnValue(read.promise);
    const { result } = renderDraft();
    await advance(1000);
    expect(result.current.checked).toBe(false);
    read.resolve(outcome);
    await advance(0);
    expect(result.current.checked).toBe(true);
  });

  it('is checked at once on abandon, before the read settles', async () => {
    vi.mocked(readDraftRecord).mockReturnValue(new Promise(() => {}));
    const { result } = renderDraft();
    expect(result.current.checked).toBe(false);
    act(() => result.current.abandon());
    expect(result.current.checked).toBe(true);
  });

  it('offers a draft found at launch as pending', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    const { result } = renderDraft();
    await advance(0);
    expect(result.current.pending).toEqual(STORED);
  });

  it('does not delete a draft found at launch while nothing is to be kept', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    const { rerender } = renderDraft();
    await advance(1000);
    rerender({ current: null });
    await advance(1000);
    expect(clearDraft).not.toHaveBeenCalled();
  });

  it('writes a change made before the read finished only after it', async () => {
    const read = deferred<DbResult<StoredDraft | null>>();
    vi.mocked(readDraftRecord).mockReturnValue(read.promise);
    const { rerender } = renderDraft();
    rerender({ current: draft(1) });
    await advance(2000);
    expect(writeDraft).not.toHaveBeenCalled();
    read.resolve(ok(null));
    await advance(500);
    expect(written()).toEqual(['v1']);
  });

  it('drops a read result arriving after abandon, and writes from then on', async () => {
    const read = deferred<DbResult<StoredDraft | null>>();
    vi.mocked(readDraftRecord).mockReturnValue(read.promise);
    const { result, rerender } = renderDraft();
    act(() => result.current.abandon());
    rerender({ current: draft(1) });
    await advance(500);
    // The write waits in the queue behind the read, which ends at the latest with the open timeout.
    read.resolve(ok(STORED));
    await advance(0);
    expect(written()).toEqual(['v1']);
    expect(result.current.pending).toBeNull();
    expect(clearDraft).not.toHaveBeenCalled();
  });
});

describe('writing', () => {
  it('writes within the interval and keeps writing every interval while changes go on', async () => {
    const { rerender } = renderDraft();
    await advance(0);
    for (let n = 1; n <= 12; n++) {
      rerender({ current: draft(n) });
      await advance(100);
    }
    // Changes at 0..1100 ms: writes at 500 and 1000 ms with the latest change by then.
    expect(written()).toEqual(['v5', 'v10']);
    await advance(500);
    expect(written()).toEqual(['v5', 'v10', 'v12']);
  });

  it('writes only the latest change after a write in progress', async () => {
    const slow = deferred<DbResult<void>>();
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    rerender({ current: draft(3) });
    await advance(2000);
    expect(written()).toEqual(['v1']);
    slow.resolve(ok(undefined));
    await advance(500);
    expect(written()).toEqual(['v1', 'v3']);
  });

  it.each([
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    [
      'visibilitychange to hidden',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ])('writes the waiting change at once on %s', async (_name, hide) => {
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    hide();
    await advance(0);
    expect(written()).toEqual(['v1']);
    await advance(1000);
    expect(written()).toEqual(['v1']);
  });

  it('writes a change made during a write longer than the interval as soon as that write ends', async () => {
    const slow = deferred<DbResult<void>>();
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    await advance(1000);
    expect(written()).toEqual(['v1']);
    slow.resolve(ok(undefined));
    await advance(0);
    expect(written()).toEqual(['v1', 'v2']);
  });

  it('writes at once after the running write when pagehide comes during it', async () => {
    const slow = deferred<DbResult<void>>();
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    window.dispatchEvent(new Event('pagehide'));
    await advance(100);
    slow.resolve(ok(undefined));
    await advance(0);
    expect(written()).toEqual(['v1', 'v2']);
  });

  it('does not write after unmount a change made during a write still running', async () => {
    const slow = deferred<DbResult<void>>();
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    const { rerender, unmount } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    unmount();
    slow.resolve(ok(undefined));
    await advance(2000);
    expect(written()).toEqual(['v1']);
  });

  it('stops the timer on unmount', async () => {
    const { rerender, unmount } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    unmount();
    await advance(1000);
    expect(writeDraft).not.toHaveBeenCalled();
  });
});

describe('restore and discard', () => {
  it('restore returns the draft with its images, clears pending and records the event without parameters', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    vi.mocked(readDraft).mockResolvedValue(ok(draft(7)));
    const { result, rerender } = renderDraft();
    await advance(0);
    let restored: RoundDraft | null = null;
    await act(async () => {
      restored = await result.current.restore();
    });
    expect(restored).toEqual(draft(7));
    expect(result.current.pending).toBeNull();
    expect(draftEvents()).toEqual([['round_draft_restore']]);
    // The restored draft belongs to this launch: nothing to keep deletes it.
    rerender({ current: draft(7) });
    rerender({ current: null });
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nothing stored', ok<RoundDraft | null>(null)],
    ['a failed read', fail<RoundDraft | null>(new Error('broken'))],
  ])('restore returns null and keeps pending on %s', async (_name, outcome) => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    vi.mocked(readDraft).mockResolvedValue(outcome);
    const { result } = renderDraft();
    await advance(0);
    let restored: RoundDraft | null = draft(1);
    await act(async () => {
      restored = await result.current.restore();
    });
    expect(restored).toBeNull();
    expect(result.current.pending).toEqual(STORED);
    expect(draftEvents().filter(([name]) => name === 'round_draft_restore')).toEqual([]);
  });

  it('discard clears the stored draft and pending, and records the event without parameters', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    const { result } = renderDraft();
    await advance(0);
    await act(() => result.current.discard());
    expect(clearDraft).toHaveBeenCalledTimes(1);
    expect(result.current.pending).toBeNull();
    expect(draftEvents()).toEqual([['round_draft_discard']]);
  });
});

describe('failures', () => {
  it('keeps going after an operation rejects, and records the failure once', async () => {
    vi.mocked(writeDraft).mockRejectedValueOnce(new Error('thrown'));
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    await advance(500);
    expect(written()).toEqual(['v1', 'v2']);
    expect(draftEvents()).toEqual([['round_draft_error', { reason: 'other' }]]);
  });

  it('discard closes pending even when deleting fails, recording the discard and the error once each', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    vi.mocked(clearDraft).mockResolvedValue(fail(new Error('broken')));
    const { result } = renderDraft();
    await advance(0);
    await act(() => result.current.discard());
    expect(result.current.pending).toBeNull();
    expect(draftEvents()).toEqual([['round_draft_error', { reason: 'other' }], ['round_draft_discard']]);
  });


  it('records round_draft_error once per mount, with the reason only', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(fail(new DOMException('full', 'QuotaExceededError')));
    // The first write succeeds so that the draft is this launch's and the delete is tried too.
    vi.mocked(writeDraft).mockResolvedValue(fail(new Error('broken'))).mockResolvedValueOnce(ok(undefined));
    vi.mocked(clearDraft).mockResolvedValue(fail(new Error('broken')));
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    await advance(500);
    rerender({ current: null });
    await advance(0);
    expect(writeDraft).toHaveBeenCalledTimes(2);
    expect(clearDraft).toHaveBeenCalledTimes(1);
    expect(draftEvents()).toEqual([['round_draft_error', { reason: 'quota' }]]);
  });

  it('records reason other for a failure that is not about storage space', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(fail(new Error('blocked')));
    renderDraft();
    await advance(0);
    expect(draftEvents()).toEqual([['round_draft_error', { reason: 'other' }]]);
  });
});

describe('StrictMode', () => {
  it('offers the pending draft, writes once per interval and keeps the launch draft as without it', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    const { result, rerender } = renderDraft({ strict: true });
    await advance(0);
    expect(result.current.pending).toEqual(STORED);
    expect(result.current.checked).toBe(true);
    expect(clearDraft).not.toHaveBeenCalled();
    rerender({ current: draft(1) });
    await advance(500);
    expect(written()).toEqual(['v1']);
    rerender({ current: null });
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(1);
    expect(draftEvents()).toEqual([]);
  });
});
