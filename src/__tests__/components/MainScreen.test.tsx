import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MainScreen from '../../components/MainScreen';
import { ThemeProvider } from '../../ThemeContext';
import { IconProvider } from '../../IconContext';
import type { ChecklistCategory, Photo, RoundData } from '../../types';
import { trackEvent } from '../../analytics';

vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));

const CATEGORIES: ChecklistCategory[] = [
  {
    category: '手指衛生',
    items: [
      { id: 'h1', category: '手指衛生', description: '手指消毒剤が配置されている' },
      { id: 'h2', category: '手指衛生', description: '5つのタイミングが掲示されている' },
    ],
  },
  { category: '環境', items: [{ id: 'e1', category: '環境', description: '床が清掃されている' }] },
];

function photo(id: string): Photo {
  return { id, dataUrl: 'data:image/jpeg;base64,AA', comment: '', timestamp: '07:05' };
}

function round(overrides: Partial<RoundData> = {}): RoundData {
  return {
    inspectorName: '山田 花子',
    wardName: '3階東病棟',
    startTime: '2026/10/06 07:00',
    checklistResults: [
      { itemId: 'h1', rating: null, photos: [] },
      { itemId: 'h2', rating: null, photos: [] },
      { itemId: 'e1', rating: null, photos: [] },
    ],
    generalPhotos: [],
    overallEvaluation: '',
    ...overrides,
  };
}

type Props = Parameters<typeof MainScreen>[0];

function setup(overrides: Partial<Props> = {}) {
  const props: Props = {
    roundData: round(),
    categories: CATEGORIES,
    activeTab: 'checklist',
    onTabChange: vi.fn(),
    onRatingChange: vi.fn(),
    onAddPhoto: vi.fn(),
    onDeleteItemPhoto: vi.fn(),
    onDeleteGeneralPhoto: vi.fn(),
    onEvaluationChange: vi.fn(),
    improvementEdits: { changeImprovementDueDate: vi.fn(), changeImprovementHidden: vi.fn(), changeImprovementRequest: vi.fn(), changeImprovementConfirm: vi.fn(), dueDaysText: '7', changeImprovementDueDays: vi.fn() },
    onInspectorChange: vi.fn(),
    onReport: vi.fn(),
    onSave: vi.fn(() => Promise.resolve(true)),
    onHome: vi.fn(),
    ...overrides,
  };
  const view = render(
    <ThemeProvider>
      <IconProvider>
        <MainScreen {...props} />
      </IconProvider>
    </ThemeProvider>,
  );
  const rerender = (next: Partial<Props>) =>
    view.rerender(
      <ThemeProvider>
        <IconProvider>
          <MainScreen {...props} {...next} />
        </IconProvider>
      </ThemeProvider>,
    );
  return { props, rerender, unmount: view.unmount, user: userEvent.setup() };
}

function inspectorButton() {
  return screen.getByRole('button', { name: /^参加者:/ });
}

function inspectorInput() {
  return screen.queryByPlaceholderText('参加者名');
}

function saveButton() {
  return screen.getByRole('button', { name: /^保存(中…|済み)?$/ });
}

function tab(label: string) {
  return screen.getByRole('button', { name: new RegExp(`${label}$`) });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('MainScreen header: participant name', () => {
  it('shows the participant and the ward', () => {
    setup();
    expect(inspectorButton()).toHaveTextContent('参加者: 山田 花子・3階東病棟');
  });

  it('shows a placeholder for an empty name and leaves out an empty ward', () => {
    setup({ roundData: round({ inspectorName: '', wardName: '' }) });
    expect(inspectorButton()).toHaveTextContent(/^参加者: （未入力）$/);
  });

  it('starts editing from the current name with the input focused', async () => {
    const { user } = setup();
    await user.click(inspectorButton());

    expect(inspectorInput()).toHaveValue('山田 花子');
    expect(inspectorInput()).toHaveFocus();
    expect(screen.queryByRole('button', { name: /^参加者:/ })).not.toBeInTheDocument();
  });

  it('Enter commits the trimmed name and ends editing', async () => {
    const { props, user } = setup();
    await user.click(inspectorButton());
    await user.clear(screen.getByPlaceholderText('参加者名'));
    await user.type(screen.getByPlaceholderText('参加者名'), '  鈴木 一郎  {Enter}');

    expect(props.onInspectorChange).toHaveBeenCalledTimes(1);
    expect(props.onInspectorChange).toHaveBeenCalledWith('鈴木 一郎');
    expect(inspectorInput()).not.toBeInTheDocument();
  });

  it('leaving the input commits the name', async () => {
    const { props, user } = setup();
    await user.click(inspectorButton());
    await user.type(screen.getByPlaceholderText('参加者名'), '子');
    await user.click(saveButton());

    expect(props.onInspectorChange).toHaveBeenCalledWith('山田 花子子');
    expect(inspectorInput()).not.toBeInTheDocument();
  });

  it('a blank name is committed as an empty string', async () => {
    const { props, user } = setup();
    await user.click(inspectorButton());
    await user.clear(screen.getByPlaceholderText('参加者名'));
    await user.type(screen.getByPlaceholderText('参加者名'), '   {Enter}');

    expect(props.onInspectorChange).toHaveBeenCalledWith('');
  });

  it('Escape cancels editing without committing', async () => {
    const { props, user } = setup();
    await user.click(inspectorButton());
    await user.type(screen.getByPlaceholderText('参加者名'), '変更{Escape}');

    expect(props.onInspectorChange).not.toHaveBeenCalled();
    expect(inspectorInput()).not.toBeInTheDocument();
    expect(inspectorButton()).toHaveTextContent('参加者: 山田 花子・3階東病棟');
  });

  it('editing again starts from the current name, not the discarded draft', async () => {
    const { user, rerender } = setup();
    await user.click(inspectorButton());
    await user.type(screen.getByPlaceholderText('参加者名'), '変更{Escape}');
    rerender({ roundData: round({ inspectorName: '佐藤' }) });
    await user.click(inspectorButton());

    expect(inspectorInput()).toHaveValue('佐藤');
  });
});

/** Lets the save's promise settle, as the button acts on its result. */
async function saveSettled(): Promise<void> {
  await act(async () => {});
}

describe('MainScreen header: save feedback', () => {
  it('shows 保存済み for 2 seconds after a successful save', async () => {
    vi.useFakeTimers();
    const { props } = setup();
    fireEvent.click(saveButton());
    await saveSettled();

    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(saveButton()).toHaveTextContent('保存済み');
    expect(saveButton()).toHaveStyle({ backgroundColor: '#059669' });
    act(() => vi.advanceTimersByTime(1999));
    expect(saveButton()).toHaveTextContent('保存済み');
    act(() => vi.advanceTimersByTime(1));
    expect(saveButton()).toHaveTextContent(/^保存$/);
    expect(saveButton()).toHaveStyle({ backgroundColor: 'var(--t-primary-light)' });
  });

  it('names the button after its label, so a screen reader hears 保存中…, 保存済み and 保存 again', async () => {
    vi.useFakeTimers();
    const { rerender } = setup({ saving: true });
    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
    rerender({ saving: false });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await saveSettled();
    expect(screen.getByRole('button', { name: '保存済み' })).toBeEnabled();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  });

  it('leaves no timer behind when the header is unmounted during the feedback', async () => {
    vi.useFakeTimers();
    const { unmount } = setup();
    fireEvent.click(saveButton());
    await saveSettled();
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shows no feedback when the save fails', async () => {
    vi.useFakeTimers();
    setup({ onSave: vi.fn(() => Promise.resolve(false)) });
    fireEvent.click(saveButton());
    await saveSettled();

    expect(saveButton()).toHaveTextContent(/^保存$/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a second save does not extend the feedback started by the first', async () => {
    vi.useFakeTimers();
    const { props } = setup();
    fireEvent.click(saveButton());
    await saveSettled();
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(saveButton());
    await saveSettled();

    expect(props.onSave).toHaveBeenCalledTimes(2);
    act(() => vi.advanceTimersByTime(1000));
    expect(saveButton()).toHaveTextContent(/^保存$/);
  });
});

describe('MainScreen header: progress and home', () => {
  it('shows rated / total items', () => {
    setup({
      roundData: round({
        checklistResults: [
          { itemId: 'h1', rating: 'A', photos: [] },
          { itemId: 'h2', rating: null, photos: [] },
          { itemId: 'e1', rating: 'C', photos: [] },
        ],
      }),
    });
    const badge = screen.getByTestId('overall-progress');
    expect(badge).toHaveTextContent(/^2\/3$/);
    expect(badge).toHaveStyle({ backgroundColor: 'var(--t-primary-light)', color: 'var(--t-primary)' });
  });

  it('turns green when every item is rated', () => {
    setup({
      roundData: round({
        checklistResults: [
          { itemId: 'h1', rating: 'A', photos: [] },
          { itemId: 'h2', rating: 'B', photos: [] },
          { itemId: 'e1', rating: 'C', photos: [] },
        ],
      }),
    });
    const badge = screen.getByTestId('overall-progress');
    expect(badge).toHaveTextContent(/^3\/3$/);
    expect(badge).toHaveStyle({ backgroundColor: '#059669', color: '#fff' });
  });

  it('the icon button goes home', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('button', { name: 'トップ画面に戻る' }));
    expect(props.onHome).toHaveBeenCalledTimes(1);
  });
});

describe('MainScreen tabs', () => {
  it('shows the checklist tab', () => {
    setup({ activeTab: 'checklist' });
    expect(screen.getByText('入力進捗')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '写真を追加' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('shows the photo tab', () => {
    setup({ activeTab: 'photos' });
    expect(screen.getByRole('button', { name: '写真を追加' })).toBeInTheDocument();
    expect(screen.queryByText('入力進捗')).not.toBeInTheDocument();
  });

  it('shows the evaluation tab with the current text', () => {
    setup({ activeTab: 'evaluation', roundData: round({ overallEvaluation: '良好' }) });
    expect(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/)).toHaveValue('良好');
    expect(screen.queryByText('入力進捗')).not.toBeInTheDocument();
  });

  it('passes rating, photo and evaluation changes up', async () => {
    const { props, user, rerender } = setup();
    await user.click(screen.getAllByRole('button', { name: 'A' })[0]);
    expect(props.onRatingChange).toHaveBeenCalledWith('h1', 'A');

    rerender({ activeTab: 'photos' });
    await user.click(screen.getByRole('button', { name: '写真を追加' }));
    expect(props.onAddPhoto).toHaveBeenCalledWith(undefined);

    rerender({ activeTab: 'evaluation' });
    await user.type(screen.getByPlaceholderText(/全体的な感染対策の遵守状況/), 'x');
    expect(props.onEvaluationChange).toHaveBeenCalledWith('x');
  });

  it('shows the improvement due date on the evaluation tab, empty when not entered', () => {
    const { rerender } = setup({ activeTab: 'evaluation' });
    expect(screen.getByLabelText('改善策の提出期限')).toHaveValue('');

    rerender({ roundData: round({ improvementDueDate: '2026-12-26' }) });
    expect(screen.getByLabelText('改善策の提出期限')).toHaveValue('2026-12-26');
  });

  it('passes an entered and a cleared improvement due date up', () => {
    const { props } = setup({ activeTab: 'evaluation', roundData: round({ improvementDueDate: '2026-12-26' }) });
    const input = screen.getByLabelText('改善策の提出期限');

    fireEvent.change(input, { target: { value: '2027-01-05' } });
    expect(props.improvementEdits.changeImprovementDueDate).toHaveBeenLastCalledWith('2027-01-05');
    fireEvent.change(input, { target: { value: '' } });
    expect(props.improvementEdits.changeImprovementDueDate).toHaveBeenLastCalledWith('');
    expect(props.onEvaluationChange).not.toHaveBeenCalled();
  });

  it('includes section 4 by default and hides the due date when it is left out', () => {
    const { props, rerender } = setup({ activeTab: 'evaluation' });
    const include = screen.getByRole('checkbox', { name: '報告書に入れる' });
    expect(include).toBeChecked();

    fireEvent.click(include);
    expect(props.improvementEdits.changeImprovementHidden).toHaveBeenLastCalledWith(true);

    rerender({ roundData: round({ improvementHidden: true }) });
    expect(screen.getByRole('checkbox', { name: '報告書に入れる' })).not.toBeChecked();
    expect(screen.queryByLabelText('改善策の提出期限')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('ICT からの依頼')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: '報告書に入れる' }));
    expect(props.improvementEdits.changeImprovementHidden).toHaveBeenLastCalledWith(false);
  });

  it('offers the three requests after "選ばない" and passes the choice up', () => {
    const { props } = setup({ activeTab: 'evaluation' });
    const select = screen.getByLabelText('ICT からの依頼');
    expect(select).toHaveValue('');
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      '選ばない',
      '部署の改善策を記入して下さい',
      '次回ラウンドまでに改善してください',
      '早急に改善が必要です。ICTが介入します。',
    ]);

    fireEvent.change(select, { target: { value: '次回ラウンドまでに改善してください' } });
    expect(props.improvementEdits.changeImprovementRequest).toHaveBeenLastCalledWith('次回ラウンドまでに改善してください');
    fireEvent.change(select, { target: { value: '' } });
    expect(props.improvementEdits.changeImprovementRequest).toHaveBeenLastCalledWith('');
  });

  it('passes photo deletions up', async () => {
    const { props, user } = setup({
      activeTab: 'photos',
      roundData: round({
        checklistResults: [
          { itemId: 'h1', rating: null, photos: [photo('ip1')] },
          { itemId: 'h2', rating: null, photos: [] },
          { itemId: 'e1', rating: null, photos: [] },
        ],
        generalPhotos: [photo('gp1')],
      }),
    });
    const [itemDelete, generalDelete] = screen.getAllByRole('button', { name: '削除' });
    await user.click(itemDelete);
    await user.click(generalDelete);

    expect(props.onDeleteItemPhoto).toHaveBeenCalledWith('h1', 'ip1');
    expect(props.onDeleteGeneralPhoto).toHaveBeenCalledWith('gp1');
  });

  it('switches tabs and opens the report through the bottom bar', async () => {
    const { props, user } = setup();
    await user.click(tab('写真'));
    expect(props.onTabChange).toHaveBeenCalledWith('photos');
    await user.click(screen.getByRole('button', { name: 'レポート' }));
    expect(props.onReport).toHaveBeenCalledTimes(1);
  });

  it('marks the active tab', () => {
    setup({ activeTab: 'evaluation' });
    expect(tab('総評')).toHaveAttribute('aria-current', 'page');
    expect(tab('チェック')).not.toHaveAttribute('aria-current');
  });

  it('counts item-linked and general photos on the photo tab', () => {
    setup({
      roundData: round({
        checklistResults: [
          { itemId: 'h1', rating: null, photos: [photo('a'), photo('b')] },
          { itemId: 'h2', rating: null, photos: [] },
          { itemId: 'e1', rating: null, photos: [photo('c')] },
        ],
        generalPhotos: [photo('d')],
      }),
    });
    expect(within(tab('写真')).getByText('4')).toBeInTheDocument();
  });

  it('marks the evaluation tab only when the evaluation has non-blank text', () => {
    const { rerender } = setup({ roundData: round({ overallEvaluation: '   ' }) });
    expect(screen.queryByRole('img', { name: '記入済み' })).not.toBeInTheDocument();
    rerender({ roundData: round({ overallEvaluation: ' 良好 ' }) });
    expect(screen.getByRole('img', { name: '記入済み' })).toBeInTheDocument();
  });
});

describe('MainScreen help link', () => {
  // The round lives only in React state until saved, so the guide must never replace this tab
  it('opens the user guide in a new tab so the unsaved round is kept', () => {
    setup();
    const link = screen.getByRole('link', { name: '使い方' });
    expect(link).toHaveAttribute('href', './docs/user-guide/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener');
  });

  it('records the open from the round and leaves the round untouched', async () => {
    vi.mocked(trackEvent).mockClear();
    const { props, user } = setup();
    await user.click(screen.getByRole('link', { name: '使い方' }));
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('help_open', { from: 'round' });
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onHome).not.toHaveBeenCalled();
  });

  it('sits in the header to the left of the save button', () => {
    setup();
    const link = screen.getByRole('link', { name: '使い方' });
    expect(link.compareDocumentPosition(saveButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.parentElement).toBe(saveButton().parentElement);
  });
});
