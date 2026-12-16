import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ImprovementCard from '../../components/ImprovementCard';
import type { RoundData } from '../../types';

function round(overrides: Partial<RoundData> = {}): RoundData {
  return {
    inspectorName: '山田 花子',
    wardName: '3階東病棟',
    startTime: '2026/10/06 07:00',
    checklistResults: [],
    generalPhotos: [],
    overallEvaluation: '',
    ...overrides,
  };
}

function renderCard(roundData: RoundData) {
  const edits = { changeImprovementDueDate: vi.fn(), changeImprovementHidden: vi.fn(), changeImprovementRequest: vi.fn(), changeImprovementConfirm: vi.fn(), dueDaysText: '7', changeImprovementDueDays: vi.fn() };
  const user = userEvent.setup();
  const view = render(<ImprovementCard roundData={roundData} edits={edits} />);
  return { edits, user, ...view };
}

function sampleButton() {
  return screen.getByRole('button', { name: '監査用の確認欄の見本を見る' });
}

describe('ImprovementCard sample of the confirmation columns', () => {
  it('opens the sample with both pictures, captions and alt text, without toggling the checkbox', async () => {
    const { edits, user } = renderCard(round());
    expect(sampleButton()).toHaveTextContent('見本');
    await user.click(sampleButton());

    const dialog = screen.getByRole('dialog', { name: '監査用の確認欄の見本' });
    expect(dialog).toHaveFocus();
    expect(edits.changeImprovementConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: '監査用の確認欄を付ける' })).not.toBeChecked();
    expect(screen.getByText('チェック表に「確認」の列')).toBeInTheDocument();
    expect(screen.getByText('最後に「5 改善策および確認」の表')).toBeInTheDocument();
    const images = screen.getAllByRole('img');
    expect(images.map((img) => img.getAttribute('src'))).toEqual(['/sample/confirm-columns.png', '/sample/confirm-table.png']);
    expect(images.map((img) => img.getAttribute('alt'))).toEqual([expect.stringContaining('確認'), expect.stringContaining('確認者')]);
  });

  it('keeps the rest of the page out of reach while open, and returns focus to the button on close', async () => {
    const { user, container } = renderCard(round());
    await user.click(sampleButton());
    expect(container).toHaveAttribute('inert');

    await user.click(screen.getByRole('button', { name: '閉じる' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(container).not.toHaveAttribute('inert');
    expect(sampleButton()).toHaveFocus();
  });

  it('closes with Escape and returns focus to the button', async () => {
    const { user } = renderCard(round({ improvementConfirm: true }));
    await user.click(sampleButton());
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sampleButton()).toHaveFocus();
    expect(screen.getByRole('checkbox', { name: '監査用の確認欄を付ける' })).toBeChecked();
  });

  it('does not show the button while section 4 is left out of the report', () => {
    renderCard(round({ improvementHidden: true }));

    expect(screen.queryByRole('button', { name: '監査用の確認欄の見本を見る' })).not.toBeInTheDocument();
  });
});
