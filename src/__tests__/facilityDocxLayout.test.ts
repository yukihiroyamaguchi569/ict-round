import { describe, it, expect, vi } from 'vitest';
import JSZip from 'jszip';
import { buildFacilityDocxBlob, FACILITY_TABLE_DEPT_MAX } from '../facility/facilityDocx';
import type { FacilityRound } from '../facility/facilityRound';

// getDocxColors reads CSS variables; give the node environment a minimal stub.
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

/** A4 landscape (16838 twips) without the 720 margins. */
const TEXT_WIDTH = 15398;

/** document.xml of a round with `n` departments, one item, and ○ in the first department. */
async function documentXml(n: number): Promise<string> {
  const round: FacilityRound = {
    version: 1,
    id: 'r1',
    startedAt: new Date(2026, 10, 18, 9, 5).toISOString(),
    themeName: '手指衛生',
    items: [{ id: 'i1', text: '消毒剤がある', targetGroups: [], excludedDepartments: [] }],
    departments: Array.from({ length: n }, (_, i) => ({ name: `D${i + 1}`, group: '病棟' })),
    members: [],
    marks: { D1: { i1: 'ok' } },
    departmentComments: {},
    overallComment: '',
    photos: [],
  };
  const zip = await JSZip.loadAsync(await (await buildFacilityDocxBlob(round, {})).arrayBuffer());
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('word/document.xml がありません');
  return part.async('string');
}

const columnWidths = (xml: string) => [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(([, w]) => Number(w));

/** The mark table's paragraph whose only text is `text`. */
function cellParagraph(xml: string, text: string): string {
  const table = xml.match(/<w:tbl>.*?<\/w:tbl>/s)?.[0] ?? '';
  return [...table.matchAll(/<w:p>.*?<\/w:p>/gs)].map(([p]) => p).find((p) => p.includes(`>${text}</w:t>`)) ?? '';
}

describe('帳票の寸法', () => {
  it('ページの余白は上下左右とも 1.27 cm', async () => {
    const margin = (await documentXml(1)).match(/<w:pgMar [^>]*>/)?.[0] ?? '';
    for (const side of ['top', 'right', 'bottom', 'left']) expect(margin).toContain(`w:${side}="720"`);
  });

  it('13 部署でも部署の列は 850 で、残りを項目の列に回して本文幅いっぱいにする', async () => {
    const widths = columnWidths(await documentXml(13));
    expect(widths).toEqual([500, TEXT_WIDTH - 500 - 850 * 13, ...Array.from({ length: 13 }, () => 850)]);
  });

  it('1 つの表に載る上限の部署数でも、部署の列は 700 以上、項目の列は 3000 以上', async () => {
    expect(FACILITY_TABLE_DEPT_MAX).toBe(16);
    const [, itemW, ...deptWs] = columnWidths(await documentXml(FACILITY_TABLE_DEPT_MAX));
    expect(deptWs).toHaveLength(16);
    expect(Math.min(...deptWs)).toBeGreaterThanOrEqual(700);
    expect(itemW).toBeGreaterThanOrEqual(3000);
  });

  it('マスの行の高さは文字の大きさで決まり、フォントに左右されない', async () => {
    const xml = await documentXml(1);
    expect(cellParagraph(xml, '消毒剤がある')).toContain('<w:spacing w:line="252" w:lineRule="exact"/>');
    expect(cellParagraph(xml, '○')).toContain('<w:spacing w:line="392" w:lineRule="exact"/>');
  });
});
