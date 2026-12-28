import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { buildFacilityDocxBlob } from '../facility/facilityDocx';
import { reportBlocks, type FacilityRound } from '../facility/facilityRound';
import type { FacilityGroup } from '../facility/facilitySettings';

// getDocxColors reads CSS variables; give the node environment a minimal stub.
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const PIXEL = `data:image/jpeg;base64,${readFileSync(new URL('./fixtures/pixel.jpg', import.meta.url)).toString('base64')}`;
const PHOTOS = { ward: PIXEL, clinic: PIXEL };

const WARD: FacilityGroup = { name: '病棟', visit: 'always' };
const CLINIC: FacilityGroup = { name: '外来', visit: 'select' };
const LAB: FacilityGroup = { name: '検査', visit: 'select' };

/** Departments of the two visit modes are interleaved; the clinic's photo comes first in the record. */
function round(patch: Partial<FacilityRound> = {}): FacilityRound {
  return {
    version: 1,
    id: 'r1',
    startedAt: new Date(2026, 10, 18, 9, 5).toISOString(),
    themeName: '環境',
    items: [{ id: 'i1', text: '消毒剤がある', targetGroups: [], excludedDepartments: [] }],
    groups: [WARD, CLINIC],
    departments: [
      { name: 'C外来', group: '外来' },
      { name: 'A病棟', group: '病棟' },
      { name: 'D外来', group: '外来' },
      { name: 'B病棟', group: '病棟' },
    ],
    members: [],
    marks: {},
    departmentComments: { A病棟: '良好' },
    overallComment: '',
    photos: [
      { id: 'clinic', department: 'D外来', comment: '外来の写真', takenAt: 't' },
      { id: 'ward', department: 'B病棟', comment: '病棟の写真', takenAt: 't' },
    ],
    ...patch,
  };
}

const onlyGroup = (group: string) => round().departments.filter((d) => d.group === group);
const names = (r: FacilityRound) => reportBlocks(r).map((block) => block.map((d) => d.name));

async function documentXml(r: FacilityRound, photoDataUrls: Record<string, string> = PHOTOS): Promise<string> {
  const zip = await JSZip.loadAsync(await (await buildFacilityDocxBlob(r, photoDataUrls)).arrayBuffer());
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('word/document.xml がありません');
  return part.async('string');
}

const texts = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/g)].map(([, t]) => t);
const sectionProps = (xml: string) => xml.match(/<w:sectPr.*?<\/w:sectPr>/gs) ?? [];
/** Texts of each section; a section ends at its properties. */
const sectionTexts = (xml: string) => xml.split(/<w:sectPr.*?<\/w:sectPr>/s).slice(0, -1).map(texts);

describe('reportBlocks', () => {
  it('「毎回」の部署、「選ぶ」の部署の順に分け、中の順番はラウンドのまま', () => {
    expect(names(round())).toEqual([['A病棟', 'B病棟'], ['C外来', 'D外来']]);
  });

  it('「選ぶ」のグループがいくつあっても 1 つのまとまりにする', () => {
    const departments = [{ name: '検査室', group: '検査' }, ...round().departments];
    expect(names(round({ groups: [WARD, CLINIC, LAB], departments }))).toEqual([['A病棟', 'B病棟'], ['検査室', 'C外来', 'D外来']]);
  });

  it.each([['病棟', ['A病棟', 'B病棟']], ['外来', ['C外来', 'D外来']]])(
    '%s の部署だけなら 1 つ（部署の無いグループが groups にあっても空のまとまりを作らない）', (group, expected) => {
      expect(names(round({ departments: onlyGroup(group) }))).toEqual([expected]);
    });

  describe('「毎回」の部署が無いとき', () => {
    const PICKED_WARD: FacilityGroup = { name: '病棟', visit: 'select' };
    const CLINICS: FacilityGroup = { name: '内科系外来', visit: 'select' };

    it('グループ名に「外来」を含む部署を 2 つ目にし、中の順番はラウンドのまま', () => {
      const departments = [
        { name: '内科', group: '内科系外来' }, { name: '検査室', group: '検査' }, ...round().departments,
      ];
      expect(names(round({ groups: [CLINICS, LAB, CLINIC, PICKED_WARD], departments })))
        .toEqual([['検査室', 'A病棟', 'B病棟'], ['内科', 'C外来', 'D外来']]);
    });

    it('部署名の「外来」では分けない', () => {
      const departments = [{ name: '外来検査室', group: '検査' }, { name: 'A病棟', group: '病棟' }];
      expect(names(round({ groups: [LAB, PICKED_WARD], departments }))).toEqual([['外来検査室', 'A病棟']]);
    });

    it('「外来」のグループだけなら 1 つ', () => {
      const departments = [{ name: '内科', group: '内科系外来' }, { name: 'C外来', group: '外来' }];
      expect(names(round({ groups: [CLINICS, CLINIC], departments }))).toEqual([['内科', 'C外来']]);
    });

    it('回り方が分からない部署があれば、全部署で 1 つ', () => {
      expect(names(round({ groups: [CLINIC] }))).toEqual([['C外来', 'A病棟', 'D外来', 'B病棟']]);
    });
  });

  it('「毎回」の部署があれば、グループ名の「外来」では分けない', () => {
    const groups: FacilityGroup[] = [{ name: '病棟', visit: 'select' }, { name: '外来', visit: 'always' }];
    expect(names(round({ groups }))).toEqual([['C外来', 'D外来'], ['A病棟', 'B病棟']]);
  });

  it.each([['無い', undefined], ['空', []], ['一部だけ', [WARD]]])('groups が%sなら、推測せず全部署で 1 つ', (_, groups) => {
    expect(names(round({ groups }))).toEqual([['C外来', 'A病棟', 'D外来', 'B病棟']]);
  });
});

describe('帳票のまとまり', () => {
  it('まとまりごとに 表 → その部署の写真 を出し、最後にコメントと総評を出す', async () => {
    const [first, second, ...rest] = sectionTexts(await documentXml(round()));
    expect(rest).toEqual([]);
    expect(first.slice(first.indexOf('病棟'))).toEqual(
      ['病棟', 'No', '項目', 'A病棟', 'B病棟', '1', '消毒剤がある', '／', '／', '遵守率', '－', '－', 'B病棟', '病棟の写真']
    );
    expect(second.slice(second.indexOf('外来'))).toEqual(
      ['外来', 'No', '項目', 'C外来', 'D外来', '1', '消毒剤がある', '／', '／', '遵守率', '－', '－', 'D外来', '外来の写真',
        '部署ごとのコメント', '・A病棟　良好', '総評', '（未記入）']
    );
  });

  it('2 つ目のまとまりは新しいページから、同じ向きと余白で始める', async () => {
    const props = sectionProps(await documentXml(round()));
    expect(props).toHaveLength(2);
    expect(props[1]).toContain('<w:type w:val="nextPage"/>');
    for (const p of props) {
      expect(p).toContain('w:orient="landscape"');
      for (const side of ['top', 'right', 'bottom', 'left']) expect(p).toContain(`w:${side}="720"`);
    }
  });

  it.each([
    ['groups が無い', { groups: undefined }],
    ['groups に載っていないグループがある', { groups: [WARD] }],
    ['片方のまとまりだけ', { departments: onlyGroup('外来') }],
  ])('%sときはページを分けず、見出しは 1 回だけ出す', async (_, patch) => {
    const xml = await documentXml(round(patch));
    expect(sectionProps(xml)).toHaveLength(1);
    expect(texts(xml).filter((t) => t.startsWith('感染対策ラウンド'))).toHaveLength(1);
  });

  it('部署が 1 つも無いラウンドでも、見出しと総評を出す', async () => {
    const t = texts(await documentXml(round({ departments: [], photos: [] })));
    expect(t).toContain('感染対策ラウンド　環境');
    expect(t).toContain('総評');
  });

  it('写真の無いまとまりは表だけを出す', async () => {
    const [first, second] = sectionTexts(await documentXml(round(), { clinic: PIXEL }));
    expect(first.at(-1)).toBe('－');
    expect(second).toContain('外来の写真');
  });

  it('区切りの前に空の段落を重ねない（空のページを作らない）', async () => {
    for (const urls of [PHOTOS, {}]) {
      expect(await documentXml(round(), urls)).toMatch(/<\/w:tbl><w:p><w:pPr><w:sectPr/);
    }
  });
});
