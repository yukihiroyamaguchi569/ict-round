import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import ReportDocument from '../../components/ReportDocument';
import type { ChecklistCategory, RoundData } from '../../types';

const categories: ChecklistCategory[] = [
  {
    category: '手指衛生',
    items: [
      { id: 'h1', category: '手指衛生', description: '手指消毒剤が配置されている' },
      { id: 'h2', category: '手指衛生', description: '5つのタイミングが掲示されている' },
    ],
  },
];

const roundData: RoundData = {
  inspectorName: '田中',
  wardName: '3階東病棟',
  startTime: '2026/12/17 10:00',
  checklistResults: [{ itemId: 'h1', rating: 'A', photos: [] }],
  generalPhotos: [],
  overallEvaluation: '',
};

/** The checklist table: its column headings (whitespace kept) and the cell count of each body row */
function checklistTable() {
  const table = screen.getAllByRole('table')[0];
  const headings = within(table).getAllByRole('columnheader').map((th) => th.textContent);
  const rows = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').length);
  return { headings, rows };
}

describe('ReportDocument confirmation columns', () => {
  it('はじめ（確認欄オフ）は今までと同じ 3 列の表にする', () => {
    render(<ReportDocument roundData={roundData} categories={categories} />);

    expect(checklistTable()).toEqual({ headings: ['ジャンル', 'チェック項目', '評価'], rows: [3, 3] });
  });

  it('確認欄がオンなら、評価の見出しにラウンドの日付を載せ、空欄の「確認」の列を足す', () => {
    render(<ReportDocument roundData={{ ...roundData, improvementConfirm: true }} categories={categories} />);

    expect(checklistTable()).toEqual({ headings: ['ジャンル', 'チェック項目', '12月17日評価', '　月　日確認'], rows: [4, 4] });
    const confirmHeading = screen.getAllByRole('columnheader')[3];
    // The date line stays on one line at phone widths
    expect(confirmHeading).toHaveClass('whitespace-nowrap');
    const firstRowCells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(firstRowCells[3]).toBeEmptyDOMElement();
  });

  it('4 を報告書に入れないなら、確認欄がオンでも列を足さない', () => {
    render(<ReportDocument roundData={{ ...roundData, improvementConfirm: true, improvementHidden: true }} categories={categories} />);

    expect(checklistTable().headings).toEqual(['ジャンル', 'チェック項目', '評価']);
  });
});
