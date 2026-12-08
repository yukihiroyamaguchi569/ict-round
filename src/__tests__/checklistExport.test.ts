import { describe, it, expect } from 'vitest';
import { checklistFileName, checklistToCsv } from '../checklistExport';
import { parseCsv } from '../checklistImport';
import type { ChecklistCategory } from '../types';

function category(name: string, descriptions: string[]): ChecklistCategory {
  return {
    category: name,
    items: descriptions.map((description, i) => ({ id: `${name}-${i + 1}`, category: name, description })),
  };
}

/** Category names and item texts in order, which is what an import keeps. */
function outline(categories: ChecklistCategory[]) {
  return categories.map((c) => ({ category: c.category, items: c.items.map((i) => i.description) }));
}

describe('checklistToCsv', () => {
  it('starts with a BOM, then the name row and the header row, rows split by CRLF', () => {
    const csv = checklistToCsv({ name: '外来用', categories: [category('手指衛生', ['消毒剤がある'])] });
    expect(csv).toBe('\uFEFFチェックリスト名,,外来用\r\ncategory,description\r\n手指衛生,消毒剤がある\r\n');
  });

  it('writes one row per item, keeping the order of categories and items', () => {
    const csv = checklistToCsv({
      name: 'x',
      categories: [category('B', ['b1', 'b2']), category('A', ['a1'])],
    });
    expect(csv.split('\r\n').slice(2, -1)).toEqual(['B,b1', 'B,b2', 'A,a1']);
  });

  it('quotes cells with a comma or a quote and doubles the quote', () => {
    const csv = checklistToCsv({ name: '名前,"引用"', categories: [category('a,b', ['say "hi"'])] });
    expect(csv).toContain('チェックリスト名,,"名前,""引用"""\r\n');
    expect(csv).toContain('"a,b","say ""hi"""\r\n');
  });

  it('leaves cells without a comma or quote unquoted, even with spaces', () => {
    const csv = checklistToCsv({ name: ' 名前 ', categories: [category('手指', [' 項目 '])] });
    expect(csv).toContain('チェックリスト名,, 名前 \r\n');
    expect(csv).toContain('手指, 項目 \r\n');
  });

  it('replaces each line break (CRLF, LF, CR) in a cell with one space', () => {
    const csv = checklistToCsv({ name: '一\r\n二', categories: [category('カ\nテ', ['項\r目'])] });
    expect(csv).toContain('チェックリスト名,,一 二\r\n');
    expect(csv).toContain('カ テ,項 目\r\n');
    // Only the row separators remain as line breaks
    expect(csv.split('\r\n')).toHaveLength(4);
  });

  it('writes no row for a category without items', () => {
    const csv = checklistToCsv({ name: 'x', categories: [category('空', []), category('A', ['a1'])] });
    expect(csv).not.toContain('空');
    expect(parseCsv(csv).map((c) => c.category)).toEqual(['A']);
  });

  it('writes the name row with an empty name when the name is empty', () => {
    const csv = checklistToCsv({ name: '', categories: [category('A', ['a1'])] });
    expect(csv.startsWith('\uFEFFチェックリスト名,,\r\n')).toBe(true);
  });
});

describe('checklistToCsv → parseCsv round trip', () => {
  it('reads back the same categories, items and order', () => {
    const categories = [category('手指衛生', ['消毒剤がある', '5つのタイミング']), category('環境', ['清掃'])];
    expect(outline(parseCsv(checklistToCsv({ name: '外来用', categories })))).toEqual(outline(categories));
  });

  it('reads back names with commas, quotes, line breaks and surrounding spaces', () => {
    const categories = [
      category('手指, 衛生', ['"消毒剤"がある', '改行\nあり']),
      category(' 前後の空白 ', [' 項目 ', 'a,"b",c']),
    ];
    const result = outline(parseCsv(checklistToCsv({ name: '名前,"引用"\n改行', categories })));
    // The import trims cells and the export turns line breaks into spaces
    expect(result).toEqual([
      { category: '手指, 衛生', items: ['"消毒剤"がある', '改行 あり'] },
      { category: '前後の空白', items: ['項目', 'a,"b",c'] },
    ]);
  });

  it('reads back a checklist whose first category is named category', () => {
    const only = [category('category', ['c1', 'c2'])];
    expect(outline(parseCsv(checklistToCsv({ name: 'x', categories: only })))).toEqual(outline(only));
    const mixed = [category('category', ['c1']), category('B', ['b1'])];
    expect(outline(parseCsv(checklistToCsv({ name: 'x', categories: mixed })))).toEqual(outline(mixed));
  });

  it('does not read the name row or the header row as items', () => {
    const csv = checklistToCsv({ name: 'category', categories: [category('A', ['a1'])] });
    const result = parseCsv(csv);
    expect(result).toHaveLength(1);
    expect(result[0].items).toHaveLength(1);
  });
});

describe('checklistFileName', () => {
  it('builds an ASCII-only name from the date and the suffix', () => {
    const name = checklistFileName('2026-12-08', 'ab12');
    expect(name).toBe('meguru_checklist_2026-12-08_ab12.csv');
    expect(name).toMatch(/^[\x20-\x7e]+$/);
  });
});
