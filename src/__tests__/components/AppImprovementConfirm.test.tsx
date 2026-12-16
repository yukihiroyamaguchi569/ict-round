import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { trackEvent } from '../../analytics';
import { writeDraft } from '../../roundDraftDb';
import {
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
beforeEach(() => vi.mocked(trackEvent).mockClear());

const KEY = 'icn-round:improvement-defaults';

function confirmBox() {
  return screen.getByRole('checkbox', { name: '監査用の確認欄を付ける' });
}

/** The params of every improvement_setting_change sent so far */
function sent() {
  return vi.mocked(trackEvent).mock.calls.filter(([name]) => name === 'improvement_setting_change').map(([, params]) => params);
}

async function leaveWithoutSaving(user: User) {
  await user.click(homeButton());
  await user.click(screen.getByRole('button', { name: '保存せずに戻る' }));
}

describe('App audit confirmation columns', () => {
  it('starts off, shows what it adds, and is shown only while section 4 is in the report', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));

    expect(confirmBox()).not.toBeChecked();
    expect(confirmBox()).toHaveAccessibleDescription('チェック表に「確認」の列が、最後に「5 改善策および確認」の表が付きます');
    await user.click(screen.getByRole('checkbox', { name: '報告書に入れる' }));
    expect(screen.queryByRole('checkbox', { name: '監査用の確認欄を付ける' })).not.toBeInTheDocument();

    const data = await reportRound(user);
    expect(data.improvementConfirm).toBeUndefined();
  });

  it('puts the setting into the round, remembers it and starts the next round with it', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.click(confirmBox());
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ confirm: true });
    expect((await reportRound(user)).improvementConfirm).toBe(true);
    await leaveWithoutSaving(user);

    await startRound(user);
    expect((await reportRound(user)).improvementConfirm).toBe(true);
    await user.click(tab('総評'));
    expect(confirmBox()).toBeChecked();
    await user.click(confirmBox());
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('neither uses nor remembers the setting on the sample', async () => {
    localStorage.setItem(KEY, JSON.stringify({ confirm: true }));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /サンプルデータで試す/ }));
    await screen.findByText('サンプルです（保存されません）');
    await user.click(tab('総評'));
    expect(confirmBox()).not.toBeChecked();

    await user.click(confirmBox());
    expect(confirmBox()).toBeChecked();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ confirm: true });
    expect(sent()).toEqual([{ item: 'confirm', sample: true }]);
  });

  it('keeps the setting of a draft when it is restored', async () => {
    await writeDraft({ checklistId: 'clinic', savedRoundId: null, roundData: { ...savedRound().roundData, improvementConfirm: true } });
    const { user } = renderApp();
    const dialog = await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });
    await user.click(within(dialog).getByRole('button', { name: '続きを開く' }));
    await screen.findByRole('button', { name: 'レポート' }, { timeout: 2000 });

    await user.click(tab('総評'));
    expect(confirmBox()).toBeChecked();
    expect(sent()).toEqual([]);
  });

  it('records the item only, once per round, without on or off', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.click(confirmBox());
    await user.click(confirmBox());
    expect(sent()).toEqual([{ item: 'confirm', sample: false }]);
    // On and off again leaves nothing unsaved, so home needs no confirmation.
    await user.click(homeButton());

    await startRound(user);
    await user.click(tab('総評'));
    await user.click(confirmBox());
    expect(sent()).toEqual([{ item: 'confirm', sample: false }, { item: 'confirm', sample: false }]);
  });
});
