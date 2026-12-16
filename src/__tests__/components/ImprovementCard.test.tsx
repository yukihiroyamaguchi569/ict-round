import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
  return render(<ImprovementCard roundData={roundData} edits={edits} />);
}

function requestOptions() {
  return [...screen.getByLabelText('ICT からの依頼').querySelectorAll('option')].map((o) => o.textContent);
}

const CHOICES = ['選ばない', '部署の改善策を記入して下さい', '次回ラウンドまでに改善してください', '早急に改善が必要です。ICTが介入します。'];

describe('ImprovementCard ICT request', () => {
  it('shows a stored request that is not among the choices as selected, after the choices', () => {
    renderCard(round({ improvementRequest: '以前の文言の依頼です' }));

    expect(screen.getByLabelText('ICT からの依頼')).toHaveValue('以前の文言の依頼です');
    expect(requestOptions()).toEqual([...CHOICES, '以前の文言の依頼です']);
  });

  it('does not add an option for a request among the choices or for none', () => {
    const { rerender } = renderCard(round({ improvementRequest: '次回ラウンドまでに改善してください' }));
    expect(requestOptions()).toEqual(CHOICES);

    const edits = { changeImprovementDueDate: vi.fn(), changeImprovementHidden: vi.fn(), changeImprovementRequest: vi.fn(), changeImprovementConfirm: vi.fn(), dueDaysText: '7', changeImprovementDueDays: vi.fn() };
    rerender(<ImprovementCard roundData={round()} edits={edits} />);
    expect(requestOptions()).toEqual(CHOICES);
  });
});
