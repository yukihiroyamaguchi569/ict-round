import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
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

async function openEvaluation(user: User) {
  await startRound(user);
  await user.click(tab('総評'));
}

async function leaveWithoutSaving(user: User) {
  await user.click(homeButton());
  await user.click(screen.getByRole('button', { name: '保存せずに戻る' }));
}

// The test clock is 2026-10-06 07:00 in Tokyo; a new round is due 2026-10-13 (7 days).
describe('App due date and days linked', () => {
  it.each([
    ['a few days later', '2026-10-09', '3'],
    ['into the next month', '2026-11-05', '30'],
    ['365 days later', '2027-10-06', '365'],
  ])('a date %s sets the days field and remembers the days', async (_label, date, days) => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(dueDate(), { target: { value: date } });

    expect(daysField()).toHaveValue(days);
    expect(dueDate()).toHaveValue(date);
    expect(stored()).toEqual({ dueDays: Number(days) });
  });

  it('replaces full-width days typed before', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: '１４' } });
    fireEvent.change(dueDate(), { target: { value: '2026-10-10' } });

    expect(daysField()).toHaveValue('4');
    expect(stored()).toEqual({ dueDays: 4 });
  });

  it('replaces text the field did not accept', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: 'あ' } });
    fireEvent.change(dueDate(), { target: { value: '2026-10-09' } });

    expect(daysField()).toHaveValue('3');
    expect(stored()).toEqual({ dueDays: 3 });
  });

  it('a cleared date blanks the field and starts the next round with no due date', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(dueDate(), { target: { value: '' } });

    expect(daysField()).toHaveValue('');
    expect(stored()).toEqual({ dueDays: null });
    await leaveWithoutSaving(user);

    await startRound(user);
    expect((await reportRound(user)).improvementDueDate).toBeUndefined();
  });

  it.each([
    ['the round\'s own day', '2026-10-06'],
    ['a day before the round', '2026-10-01'],
    ['366 days later', '2027-10-07'],
  ])('a date on %s blanks the field, keeps the date and the days remembered before', async (_label, date) => {
    localStorage.setItem(KEY, JSON.stringify({ dueDays: 3 }));
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(dueDate(), { target: { value: date } });

    expect(daysField()).toHaveValue('');
    expect(dueDate()).toHaveValue(date);
    expect(stored()).toEqual({ dueDays: 3 });
  });

  it('starts the next round with the days set through the date', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(dueDate(), { target: { value: '2026-10-20' } });
    await leaveWithoutSaving(user);

    await startRound(user);
    // 14 days after the new round's own date, not the date itself
    expect((await reportRound(user)).improvementDueDate).toBe('2026-10-20');
    await user.click(tab('総評'));
    expect(daysField()).toHaveValue('14');
  });

  it('days typed still set the date as before', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: '10' } });

    expect(dueDate()).toHaveValue('2026-10-16');
    expect(stored()).toEqual({ dueDays: 10 });
  });

  it('counts a saved round\'s days from its own date, not today, and remembers them', async () => {
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));
    await user.click(tab('総評'));
    // savedRound() was held on 2026/10/01
    fireEvent.change(dueDate(), { target: { value: '2026-10-04' } });

    expect(daysField()).toHaveValue('3');
    expect(stored()).toEqual({ dueDays: 3 });
  });

  it('a saved round whose date cannot be read blanks the field, keeps the date and the days remembered', async () => {
    localStorage.setItem(KEY, JSON.stringify({ dueDays: 3 }));
    const unreadable = savedRound();
    unreadable.roundData = { ...unreadable.roundData, startTime: '' };
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([unreadable]));
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));
    await user.click(tab('総評'));
    fireEvent.change(dueDate(), { target: { value: '2026-10-20' } });

    expect(daysField()).toHaveValue('');
    expect(dueDate()).toHaveValue('2026-10-20');
    expect(stored()).toEqual({ dueDays: 3 });
  });

  it('neither remembers the days nor the date on the sample', async () => {
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /サンプルデータで試す/ }));
    await screen.findByText('サンプルです（保存されません）');
    await user.click(tab('総評'));
    fireEvent.change(dueDate(), { target: { value: '2026-10-09' } });
    expect(daysField()).toHaveValue('3');
    fireEvent.change(dueDate(), { target: { value: '' } });

    expect(daysField()).toHaveValue('');
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
