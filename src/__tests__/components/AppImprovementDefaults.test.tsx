import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { writeDraft } from '../../roundDraftDb';
import {
  ROUNDS_KEY,
  type User,
  homeButton,
  registerAppTestHooks,
  renderApp,
  reportRound,
  savedRound,
  startRound,
  tab,
} from './appTestHelpers';

// See appStubs.tsx for why these screens are stubbed.
vi.mock('../../components/PhotoForm', () => import('./appStubs').then((m) => ({ default: m.PhotoFormStub })));
vi.mock('../../components/ReportPreview', () => import('./appStubs').then((m) => ({ default: m.ReportPreviewStub })));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));

registerAppTestHooks();

const KEY = 'icn-round:improvement-defaults';
const REQUEST = '次回ラウンドまでに改善してください';

function includeBox() {
  return screen.getByRole('checkbox', { name: '報告書に入れる' });
}

/** Leaves the section 4 card set to "left out" with REQUEST chosen (the request first, while its select shows). */
async function changeSettings(user: User) {
  await user.click(tab('総評'));
  fireEvent.change(screen.getByLabelText('ICT からの依頼'), { target: { value: REQUEST } });
  fireEvent.click(includeBox());
}

async function leaveWithoutSaving(user: User) {
  await user.click(homeButton());
  await user.click(screen.getByRole('button', { name: '保存せずに戻る' }));
}

describe('App section 4 settings remembered on this device', () => {
  it('starts the next round with the settings changed in the last one', async () => {
    const { user } = renderApp();
    await startRound(user);
    await changeSettings(user);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ hidden: true, request: REQUEST });
    await leaveWithoutSaving(user);

    await startRound(user);
    const data = await reportRound(user);
    expect(data.improvementHidden).toBe(true);
    expect(data.improvementRequest).toBe(REQUEST);
    // The due date is not carried over; the new round is due 7 days after its own date.
    expect(data.improvementDueDate).toBe('2026-10-13');
    await user.click(tab('総評'));
    expect(includeBox()).not.toBeChecked();
    // A round started from the remembered settings has nothing unsaved yet.
    await user.click(homeButton());
    expect(screen.queryByRole('heading', { name: 'トップ画面に戻りますか？' })).not.toBeInTheDocument();
  });

  it('neither uses nor remembers the settings on the sample', async () => {
    localStorage.setItem(KEY, JSON.stringify({ hidden: true, request: REQUEST }));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /サンプルデータで試す/ }));
    await screen.findByText('サンプルです（保存されません）');
    await user.click(tab('総評'));
    expect(includeBox()).toBeChecked();
    expect(screen.getByLabelText('ICT からの依頼')).toHaveValue('');
    // Due 7 days after the sample's date, like a new round.
    expect(screen.getByLabelText('改善策の提出期限')).toHaveValue('2026-10-13');

    fireEvent.change(screen.getByLabelText('ICT からの依頼'), { target: { value: '部署の改善策を記入して下さい' } });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ hidden: true, request: REQUEST });
  });

  it('opens a saved round with its own settings, not the remembered ones', async () => {
    localStorage.setItem(KEY, JSON.stringify({ hidden: true, request: REQUEST }));
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));

    const data = await reportRound(user);
    expect(data.improvementHidden).toBeUndefined();
    expect(data.improvementRequest).toBeUndefined();
    expect(data.improvementDueDate).toBeUndefined();
  });

  it('restores a draft with its own settings, not the remembered ones', async () => {
    localStorage.setItem(KEY, JSON.stringify({ hidden: true, request: REQUEST }));
    await writeDraft({ checklistId: 'clinic', savedRoundId: null, roundData: savedRound().roundData });
    const { user } = renderApp();
    const dialog = await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });
    await user.click(within(dialog).getByRole('button', { name: '続きを開く' }));
    await screen.findByRole('button', { name: 'レポート' }, { timeout: 2000 });

    const data = await reportRound(user);
    expect(data.improvementHidden).toBeUndefined();
    expect(data.improvementRequest).toBeUndefined();
    expect(data.improvementDueDate).toBeUndefined();
  });
});
