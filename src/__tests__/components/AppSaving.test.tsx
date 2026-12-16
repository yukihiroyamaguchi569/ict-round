import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { trackEvent } from '../../analytics';
import { roundSaveErrorMessage } from '../../roundData';
import {
  ACTIVE_ID_KEY,
  ROUNDS_KEY,
  START_TIME,
  storedRounds,
  savedRound,
  renderApp,
  startRound,
  progress,
  tab,
  homeButton,
  saveButton,
  leaveDialogHeading,
  isStartScreen,
  reportRound,
  rateFirstItem,
  failSavingRounds,
  registerAppTestHooks,
  saveSettled,
} from './appTestHelpers';

// See appStubs.tsx for why these screens are stubbed.
vi.mock('../../components/PhotoForm', () => import('./appStubs').then((m) => ({ default: m.PhotoFormStub })));
vi.mock('../../components/ReportPreview', () => import('./appStubs').then((m) => ({ default: m.ReportPreviewStub })));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));

registerAppTestHooks();
beforeEach(() => vi.mocked(trackEvent).mockClear());

function saveErrorEvents() {
  return vi.mocked(trackEvent).mock.calls.filter(([name]) => name === 'round_save_error');
}

describe('App saving a round', () => {
  it('stores the round with a generated id, a title, the save time and the checklist id', async () => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000001');
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await user.click(saveButton());
    await saveSettled();

    expect(storedRounds()).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000001',
        title: `山田 花子 / 3階東病棟（${START_TIME}）`,
        savedAt: '2026-10-05T22:00:00.000Z',
        version: 1,
        checklistId: 'ward',
        roundData: {
          inspectorName: '山田 花子',
          wardName: '3階東病棟',
          startTime: START_TIME,
          checklistResults: [
            { itemId: 'h1', rating: 'A', photos: [] },
            { itemId: 'h2', rating: null, photos: [] },
          ],
          generalPhotos: [],
          overallEvaluation: '',
          checklistName: '病棟用',
          improvementDueDate: '2026-10-13',
        },
      },
    ]);
    expect(screen.getByText('保存済み')).toBeInTheDocument();
  });

  it('leaves the ward out of the title when it is empty', async () => {
    const { user } = renderApp();
    await startRound(user, '山田 花子', '');
    await user.click(saveButton());
    await saveSettled();

    expect(storedRounds()[0].title).toBe(`山田 花子（${START_TIME}）`);
  });

  it('saving again updates the same entry instead of adding one', async () => {
    const uuid = vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000001');
    const { user } = renderApp();
    await startRound(user);
    await user.click(saveButton());
    await saveSettled();
    vi.setSystemTime(new Date('2026-10-05T22:30:00Z'));
    await rateFirstItem(user);
    await user.click(saveButton());
    await saveSettled();

    expect(uuid).toHaveBeenCalledTimes(1);
    const rounds = storedRounds();
    expect(rounds).toHaveLength(1);
    expect(rounds[0].savedAt).toBe('2026-10-05T22:30:00.000Z');
    expect(rounds[0].roundData.checklistResults[0].rating).toBe('A');
  });

  it('sends no round_save_error when saving succeeds', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(saveButton());
    await saveSettled();

    expect(storedRounds()).toHaveLength(1);
    expect(saveErrorEvents()).toEqual([]);
  });

  it.each([
    ['QuotaExceededError', 'quota'],
    ['NS_ERROR_DOM_QUOTA_REACHED', 'quota'],
    ['SecurityError', 'other'],
  ] as const)('a %s while saving shows the %s guidance, records it and keeps the round on screen', async (name, reason) => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    failSavingRounds(new DOMException('failed', name));
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await user.click(saveButton());
    await saveSettled();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(roundSaveErrorMessage(reason));
    // Only the reason is sent: no round content, photo count or error text.
    expect(saveErrorEvents()).toEqual([['round_save_error', { reason }]]);
    expect(screen.queryByText('保存済み')).not.toBeInTheDocument();
    expect(storedRounds()).toEqual([]);
    // The input stays on the round screen.
    expect(isStartScreen()).toBe(false);
    expect(progress()).toHaveTextContent('1/2');
    // Still unsaved, so leaving asks first.
    await user.click(homeButton());
    expect(leaveDialogHeading()).toBeInTheDocument();
  });

  it('a non-DOMException error while saving shows the other guidance and records other', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    failSavingRounds(new Error('boom'));
    const { user } = renderApp();
    await startRound(user);
    await user.click(saveButton());
    await saveSettled();

    expect(alertSpy).toHaveBeenCalledWith(roundSaveErrorMessage('other'));
    expect(saveErrorEvents()).toEqual([['round_save_error', { reason: 'other' }]]);
  });

  it('an error while the saved round is built is handled like a failed save', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const { user } = renderApp();
    await startRound(user);
    // The save time is taken while the saved round is built.
    vi.spyOn(Date.prototype, 'toISOString').mockImplementation(() => {
      throw new RangeError('Invalid time value');
    });
    await user.click(saveButton());
    await saveSettled();

    expect(alertSpy).toHaveBeenCalledWith(roundSaveErrorMessage('other'));
    expect(saveErrorEvents()).toEqual([['round_save_error', { reason: 'other' }]]);
    expect(storedRounds()).toEqual([]);
  });

  it('saving again succeeds once storage frees up, without another round_save_error', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    failSavingRounds(new DOMException('full', 'QuotaExceededError'));
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await user.click(saveButton());
    await saveSettled();
    expect(storedRounds()).toEqual([]);

    vi.mocked(Storage.prototype.setItem).mockRestore();
    await user.click(saveButton());
    await saveSettled();

    expect(storedRounds()).toHaveLength(1);
    expect(storedRounds()[0].roundData.checklistResults[0].rating).toBe('A');
    expect(screen.getByText('保存済み')).toBeInTheDocument();
    expect(saveErrorEvents()).toHaveLength(1);
  });

  it('a failed save from the leave dialog shows the same guidance, records it and closes the dialog back to the round', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    failSavingRounds(new DOMException('full', 'QuotaExceededError'));
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await user.click(homeButton());
    await user.click(screen.getByRole('button', { name: '保存して戻る' }));
    await saveSettled();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(roundSaveErrorMessage('quota'));
    expect(saveErrorEvents()).toEqual([['round_save_error', { reason: 'quota' }]]);
    // The dialog closes so the report button is not covered and "leave without saving" is not one tap away.
    expect(leaveDialogHeading()).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存せずに戻る' })).not.toBeInTheDocument();
    expect(isStartScreen()).toBe(false);
    expect(progress()).toHaveTextContent('1/2');
    expect(screen.getByRole('button', { name: 'レポート' })).toBeEnabled();
    expect(storedRounds()).toEqual([]);
  });
});

describe('App saved rounds', () => {
  it('opens the saved round list from the start screen and goes back', async () => {
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /^保存済みラウンドを開く\s*1$/ }));

    expect(screen.getByRole('heading', { name: '保存済みラウンド' })).toBeInTheDocument();
    expect(screen.getByText('佐藤 / 外来（2026/10/01 09:00）')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '戻る' }));
    expect(isStartScreen()).toBe(true);
  });

  it('opening a saved round restores it, switches the checklist and counts as saved', async () => {
    const uuid = vi.spyOn(crypto, 'randomUUID');
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));

    expect(localStorage.getItem(ACTIVE_ID_KEY)).toBe('clinic');
    expect(screen.getByText('参加者: 佐藤・外来')).toBeInTheDocument();
    expect(progress()).toHaveTextContent('1/3');
    expect(tab('チェック')).toHaveAttribute('aria-current', 'page');
    expect(await reportRound(user)).toEqual(savedRound().roundData);

    // Saving updates the opened entry.
    await rateFirstItem(user, 'A');
    await user.click(saveButton());
    await saveSettled();
    expect(uuid).not.toHaveBeenCalled();
    const rounds = storedRounds();
    expect(rounds).toHaveLength(1);
    expect(rounds[0].id).toBe('saved-1');
    expect(rounds[0].checklistId).toBe('clinic');
  });

  it('opening a saved round whose checklist is gone shows an alert and stays on the list', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound({ checklistId: 'deleted' })]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));

    expect(alertSpy).toHaveBeenCalledWith('保存時に使用したチェックリストが見つかりません。');
    expect(screen.getByRole('heading', { name: '保存済みラウンド' })).toBeInTheDocument();
    expect(localStorage.getItem(ACTIVE_ID_KEY)).toBe('ward');
  });

  it('deleting a saved round removes it from storage and the list', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    localStorage.setItem(
      ROUNDS_KEY,
      JSON.stringify([savedRound(), savedRound({ id: 'saved-2', title: '二件目', savedAt: '2026-09-01T00:00:00.000Z' })]),
    );
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /^保存済みラウンドを開く\s*2$/ }));
    const card = screen.getByText('二件目').closest('.card');
    if (!(card instanceof HTMLElement)) throw new Error('card not found');
    await user.click(within(card).getByRole('button', { name: '削除' }));

    expect(storedRounds().map((r) => r.id)).toEqual(['saved-1']);
    expect(screen.queryByText('二件目')).not.toBeInTheDocument();
    expect(screen.getByText('1件')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '戻る' }));
    expect(screen.getByRole('button', { name: /^保存済みラウンドを開く\s*1$/ })).toBeInTheDocument();
  });
});
