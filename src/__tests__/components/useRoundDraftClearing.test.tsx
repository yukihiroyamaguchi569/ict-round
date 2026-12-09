import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fail, ok, type DbResult } from '../../idb';
import { clearDraft, readDraftRecord, writeDraft } from '../../roundDraftDb';
import { advance, deferred, draft, registerDraftHookTestHooks, renderDraft, STORED, written } from './roundDraftHookHelpers';

vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../../roundDraftDb', () => ({
  readDraftRecord: vi.fn(),
  readDraft: vi.fn(),
  writeDraft: vi.fn(),
  clearDraft: vi.fn(),
}));

registerDraftHookTestHooks();

describe('clearing', () => {
  it('deletes the draft written in this launch when nothing is to be kept, dropping a waiting write', async () => {
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: draft(2) });
    rerender({ current: null });
    await advance(1000);
    expect(written()).toEqual(['v1']);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });

  it('clears only after a write in progress has finished', async () => {
    const slow = deferred<DbResult<void>>();
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: null });
    await advance(0);
    expect(clearDraft).not.toHaveBeenCalled();
    slow.resolve(ok(undefined));
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });
});

describe('which draft is deleted', () => {
  it('does not delete when the only write of this launch failed (a draft found at launch stays)', async () => {
    vi.mocked(readDraftRecord).mockResolvedValue(ok(STORED));
    vi.mocked(writeDraft).mockResolvedValueOnce(fail(new Error('broken')));
    const { result, rerender } = renderDraft();
    act(() => result.current.abandon());
    rerender({ current: draft(1) });
    await advance(500);
    expect(writeDraft).toHaveBeenCalledTimes(1);
    rerender({ current: null });
    await advance(1000);
    expect(clearDraft).not.toHaveBeenCalled();
  });

  it('deletes once after the first write succeeds when emptied while it ran', async () => {
    const slow = deferred<DbResult<void>>();
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    rerender({ current: null });
    await advance(0);
    expect(clearDraft).not.toHaveBeenCalled();
    slow.resolve(ok(undefined));
    await advance(1000);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });

  it('deletes once after a running write when an earlier write already made the draft this launch\'s', async () => {
    const slow = deferred<DbResult<void>>();
    const { rerender } = renderDraft();
    await advance(0);
    rerender({ current: draft(1) });
    await advance(500);
    vi.mocked(writeDraft).mockReturnValueOnce(slow.promise);
    rerender({ current: draft(2) });
    await advance(500);
    expect(written()).toEqual(['v1', 'v2']);
    rerender({ current: null });
    await advance(0);
    expect(clearDraft).not.toHaveBeenCalled();
    slow.resolve(fail(new Error('broken')));
    await advance(1000);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });
});

describe('retrying a failed delete', () => {
  async function writtenThenCleared() {
    const view = renderDraft();
    await advance(0);
    view.rerender({ current: draft(1) });
    await advance(500);
    view.rerender({ current: null });
    await advance(0);
    return view;
  }

  function pagehide() {
    window.dispatchEvent(new Event('pagehide'));
  }

  it('tries the delete again on pagehide after it failed, and not once it succeeded', async () => {
    vi.mocked(clearDraft).mockResolvedValueOnce(fail(new Error('broken')));
    await writtenThenCleared();
    expect(clearDraft).toHaveBeenCalledTimes(1);
    pagehide();
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(2);
    pagehide();
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(2);
  });

  it('tries the delete again when the page is hidden after it failed', async () => {
    vi.mocked(clearDraft).mockResolvedValueOnce(fail(new Error('broken')));
    await writtenThenCleared();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(2);
  });

  it('does not delete again on pagehide after the delete succeeded', async () => {
    await writtenThenCleared();
    pagehide();
    await advance(0);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });
});
