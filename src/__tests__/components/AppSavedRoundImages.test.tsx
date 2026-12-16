import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { trackEvent } from '../../analytics';
import { loadImageLeftovers } from '../../checklistStorage';
import { fail } from '../../idb';
import { roundSaveErrorMessage } from '../../roundData';
import { readDraftRecord } from '../../roundDraftDb';
import { addRoundImages, deleteRoundImages, readRoundImages } from '../../savedRoundDb';
import { saveSavedRound } from '../../savedRoundStore';
import {
  homeButton,
  isStartScreen,
  leaveDialogHeading,
  registerAppTestHooks,
  renderApp,
  reportRound,
  saveButton,
  saveSettled,
  startRound,
  storedRounds,
  tab,
  type User,
} from './appTestHelpers';

// See appStubs.tsx for why these screens are stubbed.
vi.mock('../../components/PhotoForm', () => import('./appStubs').then((m) => ({ default: m.PhotoFormStub })));
vi.mock('../../components/ReportPreview', () => import('./appStubs').then((m) => ({ default: m.ReportPreviewStub })));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
// The real store and database, open to holding back or failing once.
vi.mock('../../savedRoundStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../savedRoundStore')>();
  return { ...actual, saveSavedRound: vi.fn(actual.saveSavedRound) };
});
vi.mock('../../savedRoundDb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../savedRoundDb')>();
  return { ...actual, addRoundImages: vi.fn(actual.addRoundImages), deleteRoundImages: vi.fn(actual.deleteRoundImages) };
});

registerAppTestHooks();
const ID = '00000000-0000-4000-8000-000000000001';
const IMAGE = 'data:image/jpeg;base64,AA';

beforeEach(() => {
  vi.mocked(trackEvent).mockClear();
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(ID);
});
afterEach(() => {
  for (const mocked of [saveSavedRound, addRoundImages, deleteRoundImages]) vi.mocked(mocked).mockReset();
});

async function addGeneralPhoto(user: User) {
  await user.click(tab('写真'));
  await user.click(screen.getByRole('button', { name: '写真を追加' }));
  await user.click(screen.getByRole('button', { name: 'stub-add' }));
}

async function imageIds(roundId: string): Promise<string[]> {
  const read = await readRoundImages(roundId);
  if (!read.ok) throw new Error('could not read the images');
  return (read.value as { id: string }[]).map((image) => image.id);
}

/** Holds back the next save; the returned release lets it go on and waits until it has settled. */
function holdSave() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const actual = vi.mocked(saveSavedRound).getMockImplementation();
  vi.mocked(saveSavedRound).mockImplementationOnce(async (saved) => {
    await gate;
    if (actual) await actual(saved);
  });
  return async () => {
    act(() => release());
    await saveSettled();
  };
}

async function openFromList(user: User) {
  await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
  await user.click(screen.getByRole('button', { name: '開く' }));
  await screen.findByRole('button', { name: 'レポート' });
}

describe('App saving a round with its photo images in IndexedDB', () => {
  it('stores the record without images and the image in IndexedDB, and opens it again with the photo', async () => {
    const { user } = renderApp();
    await startRound(user);
    await addGeneralPhoto(user);
    await user.click(saveButton());
    await saveSettled();

    expect(storedRounds()[0].roundData.generalPhotos.map((p) => p.dataUrl)).toEqual(['']);
    expect(await imageIds(ID)).toEqual(['p-new']);
    await user.click(homeButton());
    await openFromList(user);
    expect((await reportRound(user)).generalPhotos.map((p) => p.dataUrl)).toEqual([IMAGE]);
  });

  it('keeps the earlier form where IndexedDB cannot be opened, and opens it again', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { user } = renderApp();
    await startRound(user);
    await addGeneralPhoto(user);
    await user.click(saveButton());
    await saveSettled();

    expect(storedRounds()[0].roundData.generalPhotos.map((p) => p.dataUrl)).toEqual([IMAGE]);
    await user.click(homeButton());
    await openFromList(user);
    expect((await reportRound(user)).generalPhotos.map((p) => p.dataUrl)).toEqual([IMAGE]);
  });

  it('records a quota of the image write as quota, alerts and adds no record', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.mocked(addRoundImages).mockResolvedValueOnce(fail(new DOMException('full', 'QuotaExceededError')));
    const { user } = renderApp();
    await startRound(user);
    await addGeneralPhoto(user);
    await user.click(saveButton());
    await saveSettled();

    expect(alertSpy).toHaveBeenCalledWith(roundSaveErrorMessage('quota'));
    expect(vi.mocked(trackEvent).mock.calls.filter(([name]) => name === 'round_save_error')).toEqual([
      ['round_save_error', { reason: 'quota' }],
    ]);
    expect(storedRounds()).toEqual([]);
  });
});

describe('App while a save runs', () => {
  it('shows 保存中… with the save and home buttons disabled, then 保存済み', async () => {
    const { user } = renderApp();
    await startRound(user);
    const release = holdSave();
    await user.click(saveButton());

    expect(saveButton()).toBeDisabled();
    expect(saveButton()).toHaveTextContent('保存中…');
    expect(homeButton()).toBeDisabled();
    await release();
    expect(saveButton()).toHaveTextContent('保存済み');
    expect(homeButton()).toBeEnabled();
  });

  it('runs one save however often it is pressed, storing one record of a new round', async () => {
    const { user } = renderApp();
    await startRound(user);
    const release = holdSave();
    await user.click(saveButton());
    await user.click(saveButton());
    await release();

    expect(saveSavedRound).toHaveBeenCalledTimes(1);
    expect(storedRounds()).toHaveLength(1);
  });

  it('keeps input made during the save as unsaved, with its draft', async () => {
    const { user } = renderApp();
    await startRound(user);
    const release = holdSave();
    await user.click(saveButton());
    await user.click(tab('総評'));
    await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), '保存中の入力');
    await release();

    expect(storedRounds()[0].roundData.overallEvaluation).toBe('');
    await waitFor(async () => {
      const draft = await readDraftRecord();
      expect(draft.ok && draft.value?.roundData.overallEvaluation).toBe('保存中の入力');
    }, { timeout: 2000 });
    await user.click(homeButton());
    expect(leaveDialogHeading()).toBeInTheDocument();
  });

  it('disables the leave dialog buttons while saving, then goes to the start screen', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), '総評');
    await user.click(homeButton());
    const release = holdSave();
    await user.click(screen.getByRole('button', { name: '保存して戻る' }));

    // The dialog's 保存して戻る and the header's save button both read 保存中….
    const saving = screen.getAllByRole('button', { name: '保存中…' });
    expect(saving).toHaveLength(2);
    for (const button of saving) expect(button).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存せずに戻る' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'キャンセル' })).toBeDisabled();
    await release();
    expect(isStartScreen()).toBe(true);
  });

  it('keeps the round behind the leave dialog out of reach while it is open, saving or not', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), '総評');
    const evaluation = screen.getByPlaceholderText(/全体的な感染対策の遵守状況/);
    await user.click(homeButton());

    expect(evaluation.closest('[inert]')).not.toBeNull();
    expect(tab('写真').closest('[inert]')).not.toBeNull();
    expect(screen.getByRole('button', { name: '保存して戻る' }).closest('[inert]')).toBeNull();
    const release = holdSave();
    await user.click(screen.getByRole('button', { name: '保存して戻る' }));
    expect(evaluation.closest('[inert]')).not.toBeNull();
    await release();
    expect(isStartScreen()).toBe(true);
  });

  it('lets the round be reached again once the leave dialog is cancelled', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), '総評');
    await user.click(homeButton());
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));

    expect(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/).closest('[inert]')).toBeNull();
    expect(tab('写真').closest('[inert]')).toBeNull();
  });

  it('closes the leave dialog back to the round with the guidance when that save fails', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.mocked(saveSavedRound).mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), '総評');
    await user.click(homeButton());
    await user.click(screen.getByRole('button', { name: '保存して戻る' }));
    await saveSettled();

    expect(alertSpy).toHaveBeenCalledWith(roundSaveErrorMessage('quota'));
    expect(leaveDialogHeading()).not.toBeInTheDocument();
    expect(isStartScreen()).toBe(false);
  });
});

describe('App deleting a saved round', () => {
  async function savedWithPhoto() {
    const view = renderApp();
    await startRound(view.user);
    await addGeneralPhoto(view.user);
    await view.user.click(saveButton());
    await saveSettled();
    await view.user.click(homeButton());
    await view.user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await view.user.click(screen.getByRole('button', { name: '削除' }));
    return view;
  }

  it('deletes the record and its images', async () => {
    await savedWithPhoto();
    expect(storedRounds()).toEqual([]);
    await waitFor(async () => expect(await imageIds(ID)).toEqual([]));
  });

  it('remembers the round before its images are deleted, and forgets it once they are', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const actual = vi.mocked(deleteRoundImages).getMockImplementation();
    vi.mocked(deleteRoundImages).mockImplementationOnce(async (id) => {
      await gate;
      if (!actual) throw new Error('no implementation');
      return actual(id);
    });
    await savedWithPhoto();
    expect(storedRounds()).toEqual([]);
    expect(loadImageLeftovers()).toEqual([ID]);

    release();
    await waitFor(() => expect(loadImageLeftovers()).toEqual([]));
    expect(await imageIds(ID)).toEqual([]);
  });

  it('remembers images it could not delete and deletes them at the next launch', async () => {
    vi.mocked(deleteRoundImages).mockResolvedValueOnce(fail(new Error('busy')));
    const { unmount } = await savedWithPhoto();
    await waitFor(() => expect(loadImageLeftovers()).toEqual([ID]));
    expect(await imageIds(ID)).toEqual(['p-new']);

    unmount();
    renderApp();
    await waitFor(() => expect(loadImageLeftovers()).toEqual([]));
    expect(await imageIds(ID)).toEqual([]);
  });
});
