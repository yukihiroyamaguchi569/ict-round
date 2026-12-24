import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import ReportDocument from '../../components/ReportDocument';
import { RATING_LEGEND } from '../../docx';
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
  it.each([false, true])('評価 A / B / C の説明を、チェックリストの見出しと表のあいだに 1 回だけ出す（確認欄 %s）', (confirm) => {
    render(<ReportDocument roundData={{ ...roundData, improvementConfirm: confirm }} categories={categories} />);

    const legends = screen.getAllByText(RATING_LEGEND, { normalizer: (t) => t });
    expect(legends).toHaveLength(1);
    const heading = screen.getByRole('heading', { name: /^1\s*チェックリスト$/ });
    const table = screen.getAllByRole('table')[0];
    expect(heading.compareDocumentPosition(legends[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(legends[0].compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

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

describe('ReportDocument section 5', () => {
  it('確認欄がオンなら 4 のあとに、見出し行と空の 5 行の「5 改善策および確認」の表を出す', () => {
    render(<ReportDocument roundData={{ ...roundData, improvementConfirm: true }} categories={categories} />);

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.slice(-2)).toEqual(['4部署担当者の改善策', '5改善策および確認']);
    const table = screen.getAllByRole('table').at(-1);
    if (!table) throw new Error('no table');
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((th) => th.textContent)).toEqual(['項目番号', '部署改善案', '入力者', '確認者']);
    // 項目番号 gets more room than in the .docx so it stays on one line at phone widths
    expect(headers.map((th) => th.className.match(/w-\[(\d+)%\]/)?.[1])).toEqual(['20', '48', '16', '16']);
    for (const th of headers) expect(th).toHaveClass('whitespace-nowrap');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(within(row).getAllByRole('cell').every((cell) => cell.textContent === '')).toBe(true);
  });

  it.each([
    ['確認欄がオフ', {}],
    ['4 を報告書に入れない', { improvementConfirm: true, improvementHidden: true }],
  ])('%s なら 5 の節を出さない', (_label, overrides: Partial<RoundData>) => {
    render(<ReportDocument roundData={{ ...roundData, ...overrides }} categories={categories} />);

    expect(screen.queryByRole('heading', { name: /改善策および確認/ })).not.toBeInTheDocument();
  });
});

describe('ReportDocument rating cells', () => {
  it('未確認の項目は「未」、未記入の項目は「—」を出す', () => {
    render(<ReportDocument roundData={{ ...roundData, checklistResults: [{ itemId: 'h1', rating: 'unchecked', photos: [] }] }} categories={categories} />);

    const table = screen.getAllByRole('table')[0];
    const ratingCells = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[2].textContent);
    expect(ratingCells).toEqual(['未', '—']);
  });
});
