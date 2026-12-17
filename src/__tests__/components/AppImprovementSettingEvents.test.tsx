import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { trackEvent } from '../../analytics';
import { writeDraft } from '../../roundDraftDb';
import {
  ROUNDS_KEY,
  type User,
  homeButton,
  registerAppTestHooks,
  renderApp,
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

const REQUEST = '早急に改善が必要です。ICTが介入します。';

/** The params of every improvement_setting_change sent so far */
function sent() {
  return vi.mocked(trackEvent).mock.calls.filter(([name]) => name === 'improvement_setting_change').map(([, params]) => params);
}

function daysField() {
  return screen.getByLabelText('提出期限をラウンドの何日後にするか');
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
describe('App improvement_setting_change', () => {
  it('records which item was changed, once per item in a round', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    expect(sent()).toEqual([]);

    fireEvent.change(screen.getByLabelText('ICT からの依頼'), { target: { value: REQUEST } });
    fireEvent.change(screen.getByLabelText('ICT からの依頼'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('改善策の提出期限'), { target: { value: '2026-12-26' } });
    fireEvent.change(screen.getByLabelText('改善策の提出期限'), { target: { value: '2026-12-27' } });
    fireEvent.change(daysField(), { target: { value: '3' } });
    fireEvent.change(daysField(), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '報告書に入れる' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '報告書に入れる' }));

    expect(sent()).toEqual([
      { item: 'ict_request', sample: false },
      { item: 'due_date', sample: false },
      { item: 'due_days', sample: false },
      { item: 'include', sample: false },
    ]);
  });

  it('records the items again in the next round', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: '3' } });
    await leaveWithoutSaving(user);

    // The next round starts at the remembered 3 days, so 7 is a change
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: '7' } });

    expect(sent()).toEqual([{ item: 'due_days', sample: false }, { item: 'due_days', sample: false }]);
  });

  it('a change of the days records due_days only, not due_date', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: '' } });

    expect(sent()).toEqual([{ item: 'due_days', sample: false }]);
  });

  it('a change of the date records due_date only, and typing the days it set is no change', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(screen.getByLabelText('改善策の提出期限'), { target: { value: '2026-10-09' } });
    expect(daysField()).toHaveValue('3');
    // The field shows 3 already; "03" is the same days
    fireEvent.change(daysField(), { target: { value: '03' } });

    expect(sent()).toEqual([{ item: 'due_date', sample: false }]);
  });

  it('records due_days for days typed after a date the days cannot express', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    // The round's own day: the field goes blank and the remembered 7 days stay
    fireEvent.change(screen.getByLabelText('改善策の提出期限'), { target: { value: '2026-10-06' } });
    fireEvent.change(daysField(), { target: { value: '7' } });

    expect(sent()).toEqual([{ item: 'due_date', sample: false }, { item: 'due_days', sample: false }]);
  });

  it('does not record typing the same days again after text that is not accepted', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: '366' } });
    fireEvent.change(daysField(), { target: { value: '7' } });

    expect(sent()).toEqual([]);
  });

  it.each(['0', '366', '2.5', 'あ'])('does not record days that are not accepted (%s)', async (text) => {
    const { user } = renderApp();
    await openEvaluation(user);
    fireEvent.change(daysField(), { target: { value: text } });

    expect(sent()).toEqual([]);
  });

  it('does not record typing the days already chosen, or setting the same date or request', async () => {
    const { user } = renderApp();
    await openEvaluation(user);
    // The field shows 7 already; "07" is the same days
    fireEvent.change(daysField(), { target: { value: '07' } });
    fireEvent.change(screen.getByLabelText('改善策の提出期限'), { target: { value: '2026-10-13' } });

    expect(sent()).toEqual([]);
  });

  it('does not record opening a saved round, a draft or the remembered settings', async () => {
    localStorage.setItem('icn-round:improvement-defaults', JSON.stringify({ hidden: true, request: REQUEST, dueDays: 3 }));
    localStorage.setItem(ROUNDS_KEY, JSON.stringify([savedRound()]));
    await writeDraft({ checklistId: 'clinic', savedRoundId: null, roundData: { ...savedRound().roundData, improvementDueDate: '2026-10-04' } });
    const { user } = renderApp();
    const dialog = await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });
    await user.click(within(dialog).getByRole('button', { name: '続きを開く' }));
    await screen.findByRole('button', { name: 'レポート' }, { timeout: 2000 });
    await user.click(tab('総評'));
    await leaveWithoutSaving(user);
    await user.click(screen.getByRole('button', { name: /保存済みラウンドを開く/ }));
    await user.click(screen.getByRole('button', { name: '開く' }));
    await user.click(homeButton());
    await openEvaluation(user);

    expect(sent()).toEqual([]);
  });

  it('marks a change on the sample, and never sends the value chosen', async () => {
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: /サンプルデータで試す/ }));
    await screen.findByText('サンプルです（保存されません）');
    await user.click(tab('総評'));
    fireEvent.change(daysField(), { target: { value: '14' } });
    fireEvent.change(screen.getByLabelText('ICT からの依頼'), { target: { value: REQUEST } });
    fireEvent.change(screen.getByLabelText('改善策の提出期限'), { target: { value: '2026-12-26' } });

    expect(sent()).toEqual([
      { item: 'due_days', sample: true },
      { item: 'ict_request', sample: true },
      { item: 'due_date', sample: true },
    ]);
    const all = JSON.stringify(vi.mocked(trackEvent).mock.calls);
    for (const value of ['14', '2026-12-26', '12-26', REQUEST]) expect(all).not.toContain(value);
  });
});
