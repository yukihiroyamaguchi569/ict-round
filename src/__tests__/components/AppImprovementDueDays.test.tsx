import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { readDraftRecord, writeDraft } from '../../roundDraftDb';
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

function daysField() {
  return screen.getByLabelText('提出期限をラウンドの何日後にするか');
}

function dueDate() {
  return screen.getByLabelText('改善策の提出期限');
}

function stored(): unknown {
  return JSON.parse(localStorage.getItem(KEY) ?? 'null');
}

async function leaveWithoutSaving(user: User) {
  await user.click(homeButton());
  await user.click(screen.getByRole('button', { name: '保存せずに戻る' }));
}

// The test clock is 2026-10-06 07:00 in Tokyo.
describe('App improvement due days', () => {
  it('sets this round due that many days after it and starts the next round with them', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    expect(daysField()).toHaveValue('7');
    expect(screen.getByRole('button', { name: '7日後' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(daysField(), { target: { value: '10' } });
    expect(dueDate()).toHaveValue('2026-10-16');
    expect(screen.getByRole('button', { name: '7日後' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: '3日後' }));
    expect(dueDate()).toHaveValue('2026-10-09');
    expect(daysField()).toHaveValue('3');
    expect(screen.getByRole('button', { name: '3日後' })).toHaveAttribute('aria-pressed', 'true');
    expect(stored()).toEqual({ dueDays: 3 });
    await leaveWithoutSaving(user);

    await startRound(user);
    expect((await reportRound(user)).improvementDueDate).toBe('2026-10-09');
    await user.click(tab('総評'));
    expect(daysField()).toHaveValue('3');
  });

  it('a blank field clears this round\'s due date and starts the next round with none', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    fireEvent.change(daysField(), { target: { value: '' } });
    expect(dueDate()).toHaveValue('');
    expect(stored()).toEqual({ dueDays: null });
    await leaveWithoutSaving(user);

    await startRound(user);
    expect((await reportRound(user)).improvementDueDate).toBeUndefined();
    await user.click(tab('総評'));
    expect(daysField()).toHaveValue('');
  });

  it.each(['0', '366', '2.5', '-3', 'あ'])('ignores %s: the due date stays and nothing is remembered', async (text) => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    fireEvent.change(daysField(), { target: { value: text } });

    expect(daysField()).toHaveValue(text);
    expect(dueDate()).toHaveValue('2026-10-13');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('accepts full-width digits, keeping the text as typed', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    fireEvent.change(daysField(), { target: { value: '１４' } });

    expect(daysField()).toHaveValue('１４');
    expect(dueDate()).toHaveValue('2026-10-20');
    expect(stored()).toEqual({ dueDays: 14 });
    fireEvent.change(daysField(), { target: { value: '３' } });
    expect(screen.getByRole('button', { name: '3日後' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('changing the date itself leaves the days alone', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    fireEvent.change(dueDate(), { target: { value: '2026-12-26' } });

    expect(daysField()).toHaveValue('7');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('counts from a saved round\'s own date, not today', async () => {
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));
    await user.click(tab('総評'));
    await user.click(screen.getByRole('button', { name: '3日後' }));

    // savedRound() was held on 2026/10/01
    expect(dueDate()).toHaveValue('2026-10-04');
  });

  it('pressing the button already pressed is no change: no draft is kept', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    await user.click(screen.getByRole('button', { name: '7日後' }));
    // Longer than the draft's write interval
    await new Promise((resolve) => setTimeout(resolve, 800));

    const draft = await readDraftRecord();
    expect(draft.ok && draft.value).toBeNull();
  });

  it('fills the field from a saved round\'s own due date, not the remembered days', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dueDays: null }));
    // savedRound() was held on 2026/10/01
    const withDue = savedRound({ id: 'due' });
    withDue.roundData = { ...withDue.roundData, improvementDueDate: '2026-10-15' };
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([withDue]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));
    await user.click(tab('総評'));

    expect(daysField()).toHaveValue('14');
  });

  it('leaves the field empty for a saved round without a due date, whatever is remembered', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dueDays: 3 }));
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));
    await user.click(tab('総評'));

    expect(daysField()).toHaveValue('');
  });

  it('fills the field from a restored draft\'s own due date', async () => {
    const roundData = { ...savedRound().roundData, improvementDueDate: '2026-10-04' };
    await writeDraft({ checklistId: 'clinic', savedRoundId: null, roundData });
    const { user } = renderApp();
    const dialog = await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });
    await user.click(within(dialog).getByRole('button', { name: '続きを開く' }));
    await screen.findByRole('button', { name: 'レポート' }, { timeout: 2000 });
    await user.click(tab('総評'));

    expect(daysField()).toHaveValue('3');
    expect(screen.getByRole('button', { name: '3日後' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('neither uses nor remembers the days on the sample', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dueDays: 3 }));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /サンプルデータで試す/ }));
    await screen.findByText('サンプルです（保存されません）');
    await user.click(tab('総評'));
    // The default 7 days, not the remembered 3; the field and the date agree.
    expect(dueDate()).toHaveValue('2026-10-13');
    expect(daysField()).toHaveValue('7');

    await user.click(screen.getByRole('button', { name: '3日後' }));
    fireEvent.change(daysField(), { target: { value: '' } });
    expect(stored()).toEqual({ dueDays: 3 });
  });

  it('hides the days row while section 4 is left out of the report', async () => {
    const { user } = renderApp();
    await startRound(user);
    await user.click(tab('総評'));
    fireEvent.click(screen.getByRole('checkbox', { name: '報告書に入れる' }));

    expect(screen.queryByLabelText('提出期限をラウンドの何日後にするか')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '3日後' })).not.toBeInTheDocument();
  });
});
