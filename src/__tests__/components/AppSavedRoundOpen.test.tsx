import { describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import { addRoundImages } from '../../savedRoundDb';
import { loadSavedRoundData } from '../../savedRoundStore';
import type { RoundData, SavedRound } from '../../types';
import { ROUNDS_KEY, isStartScreen, registerAppTestHooks, renderApp, reportRound, savedRound, type User } from './appTestHelpers';

// See appStubs.tsx for why these screens are stubbed.
vi.mock('../../components/PhotoForm', () => import('./appStubs').then((m) => ({ default: m.PhotoFormStub })));
vi.mock('../../components/ReportPreview', () => import('./appStubs').then((m) => ({ default: m.ReportPreviewStub })));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
// The real loading, open to holding back.
vi.mock('../../savedRoundStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../savedRoundStore')>();
  return { ...actual, loadSavedRoundData: vi.fn(actual.loadSavedRoundData) };
});

registerAppTestHooks();

const IMAGE = 'data:image/jpeg;base64,BB';

/** The helper's saved round with its one photo's image taken off the record. */
function strippedRound(overrides: Partial<SavedRound> = {}): SavedRound {
  const round = savedRound(overrides);
  const [first, ...rest] = round.roundData.checklistResults;
  const photos = first.photos.map((p) => ({ ...p, dataUrl: '' }));
  return { ...round, roundData: { ...round.roundData, checklistResults: [{ ...first, photos }, ...rest] } };
}

function storeRounds(rounds: SavedRound[]) {
  localStorage.setItem(ROUNDS_KEY, JSON.stringify(rounds));
}

async function storeImage(roundId: string) {
  const result = await addRoundImages(roundId, [{ id: 'ip1', dataUrl: IMAGE }]);
  if (!result.ok) throw new Error('could not store the image');
}

/** Holds back the next load; the returned release lets it go and waits until it has finished. */
function holdLoad() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const actual = vi.mocked(loadSavedRoundData).getMockImplementation();
  let loading: Promise<RoundData | null> = Promise.resolve(null);
  vi.mocked(loadSavedRoundData).mockImplementationOnce((saved) => {
    loading = gate.then(() => (actual ? actual(saved) : null));
    return loading;
  });
  return () =>
    act(async () => {
      release();
      await loading;
    });
}

async function openList(user: User) {
  await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
}

function openButtonOf(title: string) {
  const card = screen.getByText(title).closest('.card');
  if (!(card instanceof HTMLElement)) throw new Error(`no card for ${title}`);
  return within(card).getByRole('button', { name: '開く' });
}

async function roundOnScreen(user: User): Promise<RoundData> {
  await screen.findByRole('button', { name: 'レポート' });
  return reportRound(user);
}

function listHeading() {
  return screen.queryByRole('heading', { name: '保存済みラウンド' });
}

describe('App opening a saved round whose images are in IndexedDB', () => {
  it('puts the image back on the photo', async () => {
    storeRounds([strippedRound()]);
    await storeImage('saved-1');
    const { user } = renderApp();
    await openList(user);
    await user.click(openButtonOf(savedRound().title));

    const data = await roundOnScreen(user);
    expect(data.checklistResults[0].photos.map((p) => p.dataUrl)).toEqual([IMAGE]);
  });

  it('alerts and stays on the list when the images cannot be read', async () => {
    storeRounds([strippedRound()]);
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { user } = renderApp();
    await openList(user);
    await user.click(openButtonOf(savedRound().title));

    await vi.waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
    expect(alertSpy).toHaveBeenCalledWith('保存済みラウンドの写真を読み込めませんでした。時間をおいて、もう一度開いてください。');
    expect(listHeading()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'レポート' })).not.toBeInTheDocument();
  });
});

describe('App dropping a saved round load overtaken by a later action', () => {
  it('opens the round opened second when the first one loads later', async () => {
    const first = strippedRound({ id: 'a', title: 'ラウンド A' });
    const second = savedRound({ id: 'b', title: 'ラウンド B', roundData: { ...savedRound().roundData, inspectorName: '鈴木' } });
    storeRounds([first, second]);
    await storeImage('a');
    const { user } = renderApp();
    await openList(user);
    const release = holdLoad();
    await user.click(openButtonOf('ラウンド A'));
    await user.click(openButtonOf('ラウンド B'));
    expect((await roundOnScreen(user)).inspectorName).toBe('鈴木');

    await release();
    expect((await roundOnScreen(user)).inspectorName).toBe('鈴木');
  });

  it('does not open the round when it was deleted while it loaded', async () => {
    storeRounds([strippedRound()]);
    await storeImage('saved-1');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user } = renderApp();
    await openList(user);
    const release = holdLoad();
    await user.click(openButtonOf(savedRound().title));
    await user.click(screen.getByRole('button', { name: '削除' }));
    expect(screen.getByText('保存済みラウンドはありません')).toBeInTheDocument();

    await release();
    expect(listHeading()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'レポート' })).not.toBeInTheDocument();
  });

  it('does not open the round when the start screen was reached while it loaded', async () => {
    storeRounds([strippedRound()]);
    await storeImage('saved-1');
    const { user } = renderApp();
    await openList(user);
    const release = holdLoad();
    await user.click(openButtonOf(savedRound().title));
    await user.click(screen.getByRole('button', { name: '戻る' }));
    expect(isStartScreen()).toBe(true);

    await release();
    expect(isStartScreen()).toBe(true);
    expect(screen.queryByRole('button', { name: 'レポート' })).not.toBeInTheDocument();
  });
});
