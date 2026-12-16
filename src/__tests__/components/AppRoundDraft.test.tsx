import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { trackEvent } from '../../analytics';
import { readDraftRecord, writeDraft } from '../../roundDraftDb';
import type { StoredDraft } from '../../roundDraft';
import {
  ACTIVE_ID_KEY,
  LAST_SEEN_KEY,
  LIBRARY_KEY,
  ROUNDS_KEY,
  START_TIME,
  type User,
  failSavingRounds,
  homeButton,
  isStartScreen,
  leaveDialogHeading,
  rateFirstItem,
  registerAppTestHooks,
  releasesResponse,
  renderApp,
  reportRound,
  saveButton,
  savedRound,
  startRound,
  storedRounds,
  stubFetch,
  tab,
  saveSettled,
} from './appTestHelpers';

// See appStubs.tsx for why these screens are stubbed.
vi.mock('../../components/PhotoForm', () => import('./appStubs').then((m) => ({ default: m.PhotoFormStub })));
vi.mock('../../components/ReportPreview', () => import('./appStubs').then((m) => ({ default: m.ReportPreviewStub })));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));

registerAppTestHooks();
beforeEach(() => vi.mocked(trackEvent).mockClear());

const DRAFT_TITLE = `山田 花子 / 3階東病棟（${START_TIME}）`;

/** The draft record in this test's IndexedDB, or null. */
async function storedDraft(): Promise<StoredDraft | null> {
  const result = await readDraftRecord();
  if (!result.ok) throw new Error('draft store failed');
  return result.value;
}

async function waitForDraft(present: boolean) {
  await waitFor(async () => expect((await storedDraft()) !== null).toBe(present), { timeout: 2000 });
}

/** Waits longer than the write interval, for checks that nothing was written. */
function pastWriteInterval() {
  return new Promise((resolve) => setTimeout(resolve, 800));
}

function draftDialog() {
  return screen.queryByRole('dialog', { name: '前回のラウンドが途中です' });
}

function draftEvents() {
  return vi.mocked(trackEvent).mock.calls.filter(([name]) => name.startsWith('round_draft'));
}

/** Rates, writes the evaluation and adds a general photo, then waits for the draft to be stored. */
async function editRound(user: User) {
  await rateFirstItem(user, 'B');
  await user.click(tab('総評'));
  await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), '途中の総評');
  await user.click(tab('写真'));
  await user.click(screen.getByRole('button', { name: '写真を追加' }));
  await user.click(screen.getByRole('button', { name: 'stub-add' }));
  await waitFor(async () => expect((await storedDraft())?.roundData.generalPhotos).toHaveLength(1), { timeout: 2000 });
}

/** Closes the app and opens it again on the same IndexedDB, as a reload would. */
async function reopen(unmount: () => void) {
  unmount();
  const view = renderApp();
  await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });
  return view;
}

/** Opening and discarding wait for the database; this waits for the round screen they lead to. */
function roundScreenOpened() {
  return screen.findByRole('button', { name: 'レポート' }, { timeout: 2000 });
}

async function clickInDialog(user: User, name: string) {
  const dialog = draftDialog();
  if (!dialog) throw new Error('no draft dialog');
  await user.click(within(dialog).getByRole('button', { name }));
}

describe('App round draft: keeping and reopening', () => {
  it('reopens the unfinished round with its ratings, evaluation and photos, before the what\'s new', async () => {
    const first = renderApp();
    await startRound(first.user);
    await editRound(first.user);

    localStorage.removeItem(LAST_SEEN_KEY);
    stubFetch(releasesResponse([{ version: __APP_VERSION__, date: '2026-10-05', changes: ['最新の変更'] }]));
    const { user, container } = await reopen(first.unmount);
    const dialog = draftDialog();
    expect(dialog).toHaveTextContent(DRAFT_TITLE);
    expect(dialog).toHaveTextContent('保存していない入力が、この端末に残っています。');
    expect(dialog).toHaveTextContent('破棄すると元に戻せません。');
    expect(screen.queryByRole('dialog', { name: '新機能のお知らせ' })).not.toBeInTheDocument();
    expect(container.querySelector('[inert]')).toContainElement(screen.getByRole('button', { name: 'ラウンド開始', hidden: true }));

    await clickInDialog(user, '続きを開く');
    await roundScreenOpened();
    const data = await reportRound(user);
    expect(data.checklistResults[0]).toEqual({ itemId: 'h1', rating: 'B', photos: [] });
    expect(data.overallEvaluation).toBe('途中の総評');
    expect(data.generalPhotos).toEqual([{ id: 'p-new', dataUrl: 'data:image/jpeg;base64,AA', comment: '汚れあり', timestamp: '07:05' }]);
    expect(draftEvents()).toEqual([['round_draft_restore']]);

    // A restored round counts as unsaved.
    await user.click(homeButton());
    expect(leaveDialogHeading()).toBeInTheDocument();
  });

  it('discarding deletes the draft, shows the what\'s new next, and nothing is offered on the next launch', async () => {
    const first = renderApp();
    await startRound(first.user);
    await editRound(first.user);

    localStorage.removeItem(LAST_SEEN_KEY);
    stubFetch(releasesResponse([{ version: __APP_VERSION__, date: '2026-10-05', changes: ['最新の変更'] }]));
    const second = await reopen(first.unmount);
    await clickInDialog(second.user, '破棄する');
    await waitFor(() => expect(draftDialog()).not.toBeInTheDocument());
    expect(await screen.findByRole('dialog', { name: '新機能のお知らせ' })).toBeInTheDocument();
    expect(await storedDraft()).toBeNull();
    expect(draftEvents()).toEqual([['round_draft_discard']]);

    second.unmount();
    renderApp();
    await pastWriteInterval();
    expect(draftDialog()).not.toBeInTheDocument();
  });

  it('keeps the dialog and the draft when the checklist used is gone', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const first = renderApp();
    await startRound(first.user);
    await editRound(first.user);

    const library = JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? '[]') as { id: string }[];
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(library.filter((c) => c.id !== 'ward')));
    localStorage.setItem(ACTIVE_ID_KEY, 'clinic');
    const { user } = await reopen(first.unmount);
    await clickInDialog(user, '続きを開く');

    expect(alertSpy).toHaveBeenCalledWith('前回のラウンドで使っていたチェックリストが見つからないため、続きを開けません。');
    expect(draftDialog()).toBeInTheDocument();
    expect(await storedDraft()).not.toBeNull();
    expect(draftEvents()).toEqual([]);
  });

  it('keeps the link to the saved round it was opened from', async () => {
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const first = renderApp();
    await first.user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await first.user.click(screen.getByRole('button', { name: '開く' }));
    await rateFirstItem(first.user, 'C');
    await waitForDraft(true);

    const { user } = await reopen(first.unmount);
    await clickInDialog(user, '続きを開く');
    await roundScreenOpened();
    expect(localStorage.getItem(ACTIVE_ID_KEY)).toBe('clinic');
    await user.click(saveButton());
    await saveSettled();
    const rounds = storedRounds();
    expect(rounds.map((r) => r.id)).toEqual(['saved-1']);
    expect(rounds[0].roundData.checklistResults[0].rating).toBe('C');
  });
});

describe('App round draft: section 4 request', () => {
  it('shows a restored request that is not among the choices as selected on the evaluation tab', async () => {
    const { roundData } = savedRound();
    await writeDraft({ checklistId: 'clinic', savedRoundId: null, roundData: { ...roundData, improvementRequest: '以前の文言の依頼です' } });
    const view = renderApp();
    await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });

    await clickInDialog(view.user, '続きを開く');
    await roundScreenOpened();
    await view.user.click(tab('総評'));
    expect(screen.getByLabelText('ICT からの依頼')).toHaveValue('以前の文言の依頼です');
    expect((await reportRound(view.user)).improvementRequest).toBe('以前の文言の依頼です');
  });
});

describe('App round draft: when it is written and deleted', () => {
  it('deletes the draft on a successful save', async () => {
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await waitForDraft(true);
    await user.click(saveButton());
    await saveSettled();
    await waitForDraft(false);
  });

  it('keeps the draft when the save fails for lack of space', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await waitForDraft(true);
    failSavingRounds(new DOMException('full', 'QuotaExceededError'));
    await user.click(saveButton());
    await saveSettled();
    await pastWriteInterval();
    expect(await storedDraft()).not.toBeNull();
  });

  it('deletes the draft when leaving without saving', async () => {
    const { user } = renderApp();
    await startRound(user);
    await rateFirstItem(user);
    await waitForDraft(true);
    await user.click(homeButton());
    await user.click(screen.getByRole('button', { name: '保存せずに戻る' }));
    expect(isStartScreen()).toBe(true);
    await waitForDraft(false);
  });

  it('does not keep a round that was not changed', async () => {
    const { user } = renderApp();
    await startRound(user);
    await pastWriteInterval();
    expect(await storedDraft()).toBeNull();
  });

  it('does not keep the sample, even when changed', async () => {
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /サンプルデータで試す/ }));
    await screen.findByText('サンプルです（保存されません）');
    await rateFirstItem(user, 'C');
    await pastWriteInterval();
    expect(await storedDraft()).toBeNull();
  });
});
