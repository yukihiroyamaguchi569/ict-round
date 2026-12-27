import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import {
  buildFacilityDocxBlob, facilityPhotoEntries, formatReportDateTime, memberLines, splitDepartments,
  FACILITY_TABLE_DEPT_MAX, NOT_APPLICABLE_FILL,
} from '../facility/facilityDocx';
import type { FacilityRound } from '../facility/facilityRound';
import type { FacilityDepartment } from '../facility/facilitySettings';

// getDocxColors reads CSS variables; give the node environment a minimal stub.
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const PIXEL = `data:image/jpeg;base64,${readFileSync(new URL('./fixtures/pixel.jpg', import.meta.url)).toString('base64')}`;

/**
 * Three departments in two groups. i2 targets 病棟 only (外来 C is not applicable),
 * i3 excludes B. C has a stale mark on its not-applicable cell, which must not show or count.
 */
function round(patch: Partial<FacilityRound> = {}): FacilityRound {
  return {
    version: 1,
    id: 'r1',
    startedAt: new Date(2026, 10, 18, 9, 5).toISOString(),
    themeName: '手指衛生',
    items: [
      { id: 'i1', text: '消毒剤がある', targetGroups: [], excludedDepartments: [] },
      { id: 'i2', text: '手袋が補充されている', targetGroups: ['病棟'], excludedDepartments: [] },
      { id: 'i3', text: '掲示がある', targetGroups: [], excludedDepartments: ['B病棟'] },
    ],
    departments: [
      { name: 'A病棟', group: '病棟' },
      { name: 'B病棟', group: '病棟' },
      { name: 'C外来', group: '外来' },
    ],
    members: [
      { name: '山田', role: '看護師' },
      { name: '鈴木', role: '医師' },
      { name: '佐藤', role: '看護師' },
    ],
    marks: { A病棟: { i1: 'ok', i2: 'ok', i3: 'ng' }, B病棟: { i1: 'ng' }, C外来: { i2: 'ok' } },
    departmentComments: { A病棟: '良好\n継続する', B病棟: '  ', C外来: '' },
    overallComment: '',
    photos: [
      { id: 'p1', department: 'A病棟', itemId: 'i3', comment: '剥がれていた', takenAt: '2026-11-18T00:10:00.000Z', width: 1, height: 1 },
      { id: 'p2', department: 'B病棟', itemId: 'i1', comment: '', takenAt: '2026-11-18T00:11:00.000Z' },
    ],
    ...patch,
  };
}

async function readZip(blob: Blob): Promise<JSZip> {
  return JSZip.loadAsync(await blob.arrayBuffer());
}

async function documentXml(blob: Blob): Promise<string> {
  const part = (await readZip(blob)).file('word/document.xml');
  if (!part) throw new Error('word/document.xml がありません');
  return part.async('string');
}

function texts(xml: string): string[] {
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/g)].map(([, t]) => t);
}

/** Text per paragraph; a line break inside a paragraph becomes "\n". */
function paragraphs(xml: string): string[] {
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].map(([, p]) =>
    texts(p.replaceAll('<w:br/>', '<w:t>\\n</w:t>')).join('').replaceAll('\\n', '\n')
  );
}

const count = (list: string[], value: string) => list.filter((t) => t === value).length;
const tableCount = (xml: string) => (xml.match(/<w:tbl>/g) ?? []).length;

function departments(n: number, group = '病棟', prefix = 'D'): FacilityDepartment[] {
  return Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i + 1}`, group }));
}

describe('buildFacilityDocxBlob', () => {
  it('A4 横で、見出し・日時・職種ごとの参加者・凡例を出す', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round(), {}));
    const ps = paragraphs(xml);
    expect(xml).toContain('w:orient="landscape"');
    expect(ps).toContain('感染対策ラウンド　手指衛生');
    expect(ps).toContain('2026/11/18 9:05');
    expect(ps).toContain('看護師：山田、佐藤　　医師：鈴木');
    expect(ps).toContain('○ できている　× できていない　／ 確認なし　　　 対象外');
  });

  it('参加者がいなければ参加者の行を出さない', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round({ members: [] }), {}));
    expect(paragraphs(xml).some((p) => p.includes('：') && !p.includes('感染対策'))).toBe(false);
  });

  it('表にグループ行・部署の列見出し・項目の番号と文を出す。見出しの 2 行はページごとに繰り返す', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round(), {}));
    const t = texts(xml);
    for (const name of ['病棟', '外来', 'A病棟', 'B病棟', 'C外来', 'No', '項目', '1', '2', '3', '消毒剤がある', '遵守率']) {
      expect(t).toContain(name);
    }
    // 病棟 spans its two departments; the blank corner spans No and 項目.
    expect(xml.match(/<w:gridSpan w:val="2"\/>/g)?.length).toBeGreaterThanOrEqual(3);
    expect(xml.match(/<w:tblHeader\/>/g)).toHaveLength(2);
  });

  it('マスは ○ / × / ／ / 灰色の塗りで出す（凡例の 1 つずつを含む）。対象外のマスに残った印は出さない', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round(), {}));
    const t = texts(xml);
    expect(count(t, '○')).toBe(2 + 1);
    expect(count(t, '×')).toBe(2 + 1);
    // B i2, C i1, C i3.
    expect(count(t, '／')).toBe(3);
    // B i3 and C i2, plus the legend swatch.
    expect(xml.split(`w:fill="${NOT_APPLICABLE_FILL}"`).length - 1).toBe(2 + 1);
  });

  it('確認なし（skip）のマスは、印の無いマスと同じ色の ／ で出し、遵守率に数えない', async () => {
    // B i2 and C i1 are skip; C i3 has no mark.
    const r = round({ marks: { A病棟: { i1: 'ok', i2: 'ok', i3: 'ng' }, B病棟: { i1: 'ng', i2: 'skip' }, C外来: { i1: 'skip' } }, photos: [] });
    const xml = await documentXml(await buildFacilityDocxBlob(r, {}));
    const t = texts(xml);
    expect(count(t, '／')).toBe(3);
    expect(t).not.toContain('skip');
    const slashRuns = [...xml.matchAll(/<w:r>(?:(?!<\/w:r>).)*?<\/w:r>/g)].map(([run]) => run).filter((run) => run.includes('>／</w:t>'));
    expect(slashRuns).toHaveLength(3);
    for (const run of slashRuns) expect(run).toContain('w:val="808080"');
    // B: × only → 0%; C: skip only → －.
    expect(t).toContain('0%');
    expect(t).toContain('－');
  });

  it('表のどの部署にも対象外の項目は行ごと省き、残る項目の番号はテーマの通し番号のままにする', async () => {
    // Only the 外来 department: i2 (病棟 only) has no department to be checked on.
    const xml = await documentXml(await buildFacilityDocxBlob(round({ departments: [{ name: 'C外来', group: '外来' }], photos: [] }), {}));
    const t = texts(xml);
    expect(t).toContain('消毒剤がある');
    expect(t).not.toContain('手袋が補充されている');
    expect(t).toContain('掲示がある');
    expect(t).toContain('1');
    expect(t).not.toContain('2');
    expect(t).toContain('3');
    // No grey cell is left in the table; the one in the legend stays.
    expect(xml.match(new RegExp(`w:fill="${NOT_APPLICABLE_FILL}"`, 'g')) ?? []).toHaveLength(1);
  });

  it('一部の部署だけが対象外の項目は、灰色のマスのまま行を残す', async () => {
    const t = texts(await documentXml(await buildFacilityDocxBlob(round(), {})));
    expect(t).toContain('手袋が補充されている');
    expect(t).toContain('掲示がある');
  });

  it('表を分けたときは、表ごとに対象外の行を省く', async () => {
    const wards = departments(FACILITY_TABLE_DEPT_MAX, '病棟', 'W');
    const xml = await documentXml(await buildFacilityDocxBlob(round({
      departments: [...wards, { name: 'C外来', group: '外来' }], marks: {}, departmentComments: {}, photos: [],
    }), {}));
    const [wardTable = '', outpatientTable = ''] = xml.match(/<w:tbl>.*?<\/w:tbl>/gs) ?? [];
    expect(texts(wardTable)).toContain('手袋が補充されている');
    expect(texts(outpatientTable)).not.toContain('手袋が補充されている');
    expect(texts(outpatientTable)).toContain('消毒剤がある');
  });

  it('全項目が対象外の表も省かず、見出しと遵守率の行だけを出す', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round({
      items: [{ id: 'i2', text: '手袋が補充されている', targetGroups: ['病棟'], excludedDepartments: [] }],
      departments: [{ name: 'C外来', group: '外来' }], photos: [],
    }), {}));
    expect(tableCount(xml)).toBe(1);
    const t = texts(xml);
    expect(t).toContain('C外来');
    expect(t).not.toContain('手袋が補充されている');
    expect(t).toContain('遵守率');
    expect(t).toContain('－');
  });

  it('最後の行に部署ごとの遵守率を出す（印が無ければ「－」）', async () => {
    const t = texts(await documentXml(await buildFacilityDocxBlob(round(), {})));
    const rateIndex = t.indexOf('遵守率');
    expect(t.slice(rateIndex + 1, rateIndex + 4)).toEqual(['67%', '0%', '－']);
  });

  it('部署ごとのコメントは空の部署を出さず、総評が空なら「（未記入）」', async () => {
    const ps = paragraphs(await documentXml(await buildFacilityDocxBlob(round(), {})));
    const heading = ps.indexOf('部署ごとのコメント');
    // The second line stays in the department's paragraph as a line break.
    expect(ps.slice(heading + 1, heading + 3)).toEqual(['・A病棟　良好\n継続する', '総評']);
    expect(ps[heading + 3]).toBe('（未記入）');
  });

  it.each([
    ['1 つも無い', {}],
    ['空白だけ', { A病棟: ' \n', C外来: '' }],
  ])('部署ごとのコメントが%sなら見出しも「（なし）」も出さず、総評は 1 つの段落の中で改行する', async (_, departmentComments) => {
    const ps = paragraphs(await documentXml(await buildFacilityDocxBlob(
      round({ departmentComments, overallComment: '良好\n改善あり' }), {}
    )));
    expect(ps).not.toContain('部署ごとのコメント');
    expect(ps).not.toContain('（なし）');
    expect(ps[ps.indexOf('総評') + 1]).toBe('良好\n改善あり');
  });

  it('日時と参加者の行は同じ間隔で並べる', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round(), {}));
    const lines = ['2026/11/18 9:05', '看護師：山田、佐藤　　医師：鈴木'].map((line) =>
      [...xml.matchAll(/<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].find(([, p]) => texts(p).join('') === line)?.[1]
    );
    const spacing = lines.map((p) => p?.match(/<w:spacing [^>]*\/>/)?.[0]);
    expect(spacing[0]).toBeDefined();
    expect(new Set(spacing).size).toBe(1);
  });

  it('マスの ○ と × は大きく太く、濃い緑と濃い赤で出す', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round(), {}));
    const runOf = (mark: string) =>
      [...xml.matchAll(/<w:r>(.*?)<\/w:r>/g)].map(([, r]) => r).filter((r) => r.endsWith(`>${mark}</w:t>`));
    for (const [mark, color] of [['○', '006B3C'], ['×', 'B00020']]) {
      const cells = runOf(mark).filter((r) => r.includes('<w:sz w:val="28"/>'));
      expect(cells).toHaveLength(2);
      for (const r of cells) {
        expect(r).toContain('<w:b/>');
        expect(r).toContain(`<w:color w:val="${color}"/>`);
      }
    }
  });

  it('表の下の写真の表は、横向きの本文幅いっぱいに 3 列で広げる', async () => {
    // 14 departments: too many to narrow the mark table and put the photo beside it.
    const wide = round({ departments: [...round().departments, ...departments(11)] });
    const xml = await documentXml(await buildFacilityDocxBlob(wide, { p1: PIXEL }));
    const photoTable = [...xml.matchAll(/<w:tbl>(.*?)<\/w:tbl>/g)].map(([, t]) => t).at(-1) ?? '';
    expect(photoTable).toContain('<w:tblW w:type="dxa" w:w="15398"/>');
    expect([...photoTable.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(([, w]) => Number(w))).toEqual([5133, 5133, 5132]);
  });

  it('写真は本体のあるものだけ、部署名だけのラベル（項目の文なし）とコメントを付けて表のあとに出す', async () => {
    const blob = await buildFacilityDocxBlob(round(), { p1: PIXEL });
    const zip = await readZip(blob);
    expect(Object.keys(zip.files).filter((p) => p.startsWith('word/media/') && !zip.files[p].dir)).toHaveLength(1);
    const ps = paragraphs(await documentXml(blob));
    // Between the compliance row (67%, 0%, －) and the comments.
    const photoSection = ps.slice(ps.indexOf('遵守率') + 4, ps.indexOf('部署ごとのコメント'));
    expect(photoSection).toContain('A病棟');
    expect(photoSection).toContain('剥がれていた');
    expect(photoSection).not.toContain('B病棟');
    expect(photoSection.some((text) => text.includes('掲示がある') || text.includes('消毒剤がある'))).toBe(false);
  });

  it('節の見出しは次の段落と同じページに置く（総評の見出しだけがページの末尾に残らない）', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round(), { p1: PIXEL }));
    const headings = [...xml.matchAll(/<w:p>(?:(?!<\/w:p>).)*?<\/w:p>/g)]
      .map(([p]) => p)
      .filter((p) => ['部署ごとのコメント', '総評'].some((t) => p.includes(`<w:t xml:space="preserve">${t}</w:t>`) || p.includes(`<w:t>${t}</w:t>`)));
    expect(headings).toHaveLength(2);
    for (const p of headings) expect(p).toContain('<w:keepNext/>');
  });

  it('写真があってもなくても「写真」の見出しは出さない', async () => {
    const cases: Record<string, string>[] = [{}, { p1: PIXEL }];
    for (const urls of cases) {
      expect(paragraphs(await documentXml(await buildFacilityDocxBlob(round(), urls)))).not.toContain('写真');
    }
  });

  it('ひな形の 11 部署は 1 つの表に収まる', async () => {
    const xml = await documentXml(await buildFacilityDocxBlob(round({ departments: departments(11), marks: {}, photos: [] }), {}));
    expect(tableCount(xml)).toBe(1);
  });

  it('部署が上限を超えるとグループの切れ目で表を分ける', async () => {
    const many = [...departments(10, '病棟', 'W'), ...departments(10, '外来', 'O')];
    const xml = await documentXml(await buildFacilityDocxBlob(round({ departments: many, marks: {}, photos: [] }), {}));
    expect(tableCount(xml)).toBe(2);
  });
});

describe('splitDepartments', () => {
  it('上限以内なら 1 つにまとめる', () => {
    const ds = departments(FACILITY_TABLE_DEPT_MAX);
    expect(splitDepartments(ds)).toEqual([ds]);
  });

  it('グループの途中では切らない', () => {
    const a = departments(3, '病棟', 'W');
    const b = departments(3, '外来', 'O');
    expect(splitDepartments([...a, ...b], 4)).toEqual([a, b]);
  });

  it('上限ちょうどまでは同じ表に入れる', () => {
    const a = departments(2, '病棟', 'W');
    const b = departments(2, '外来', 'O');
    expect(splitDepartments([...a, ...b], 4)).toEqual([[...a, ...b]]);
  });

  it('1 つのグループが上限を超えるときはそのグループの中で分ける', () => {
    const a = departments(5, '病棟', 'W');
    const b = departments(1, '外来', 'O');
    expect(splitDepartments([...a, ...b], 2)).toEqual([a.slice(0, 2), a.slice(2, 4), [a[4], b[0]]]);
  });

  it('部署が無ければ空', () => {
    expect(splitDepartments([])).toEqual([]);
  });

  it('上限は 11 部署以上', () => {
    expect(FACILITY_TABLE_DEPT_MAX).toBeGreaterThanOrEqual(11);
  });
});

describe('formatReportDateTime', () => {
  it('端末の時刻で yyyy/m/d H:mm にする（分は 2 桁）', () => {
    expect(formatReportDateTime(new Date(2026, 0, 5, 14, 30).toISOString())).toBe('2026/1/5 14:30');
    expect(formatReportDateTime(new Date(2026, 11, 31, 0, 0).toISOString())).toBe('2026/12/31 0:00');
  });

  it('日時として読めなければそのまま返す', () => {
    expect(formatReportDateTime('不明')).toBe('不明');
  });
});

describe('memberLines', () => {
  it('職種は最初に出た順で、名前を「、」でつなぐ', () => {
    expect(memberLines(round())).toEqual(['看護師：山田、佐藤', '医師：鈴木']);
  });
});

describe('帳票の参加者の段落', () => {
  const LEGEND = '○ できている　× できていない　／ 確認なし　　　 対象外';

  async function headerParagraphs(members: FacilityRound['members']): Promise<string[]> {
    const ps = paragraphs(await documentXml(await buildFacilityDocxBlob(round({ members }), {})));
    const date = ps.indexOf('2026/11/18 9:05');
    return ps.slice(date, ps.indexOf(LEGEND, date) + 1);
  }

  it('職種ごとに改行せず 1 つの段落にまとめ、職種どうしを全角の空白 2 つで区切る', async () => {
    const ps = await headerParagraphs([
      { name: '検査一', role: '臨床検査技師' },
      { name: '医師一', role: '医師' },
      { name: '検査二', role: '臨床検査技師' },
      { name: '看護一', role: '看護師' },
    ]);
    expect(ps).toEqual(['2026/11/18 9:05', '臨床検査技師：検査一、検査二　　医師：医師一　　看護師：看護一', LEGEND]);
  });

  it('職種が 1 つだけなら区切りを付けない', async () => {
    const ps = await headerParagraphs([{ name: '山田', role: '看護師' }, { name: '佐藤', role: '看護師' }]);
    expect(ps).toEqual(['2026/11/18 9:05', '看護師：山田、佐藤', LEGEND]);
  });

  it('参加者がいなければ、日時の次が凡例で、空の段落を挟まない', async () => {
    expect(await headerParagraphs([])).toEqual(['2026/11/18 9:05', LEGEND]);
  });
});

describe('facilityPhotoEntries', () => {
  it('部署の順、項目の順に並べ、写真の寸法とコメントを渡す', () => {
    const r = round({
      photos: [
        { id: 'b', department: 'B病棟', itemId: 'i1', comment: 'b', takenAt: 't' },
        { id: 'a3', department: 'A病棟', itemId: 'i3', comment: 'a3', takenAt: 't', width: 4, height: 3 },
        { id: 'a1', department: 'A病棟', itemId: 'i1', comment: 'a1', takenAt: 't' },
      ],
    });
    const entries = facilityPhotoEntries(r, { a1: PIXEL, a3: PIXEL, b: PIXEL });
    expect(entries.map((e) => e.label)).toEqual(['A病棟', 'A病棟', 'B病棟']);
    expect(entries[1].photo).toEqual({ id: 'a3', dataUrl: PIXEL, comment: 'a3', timestamp: 't', width: 4, height: 3 });
  });

  it('部署の写真（項目なし）は、その部署の項目の写真より前に出す', () => {
    const r = round({
      photos: [
        { id: 'a3', department: 'A病棟', itemId: 'i3', comment: '', takenAt: 't' },
        { id: 'bd', department: 'B病棟', comment: '', takenAt: 't' },
        { id: 'ad2', department: 'A病棟', comment: '廊下', takenAt: 't' },
        { id: 'ad1', department: 'A病棟', comment: '', takenAt: 't' },
      ],
    });
    const entries = facilityPhotoEntries(r, { a3: PIXEL, bd: PIXEL, ad1: PIXEL, ad2: PIXEL });
    expect(entries.map((e) => e.photo.id)).toEqual(['ad2', 'ad1', 'a3', 'bd']);
    expect(entries.map((e) => e.label)).toEqual(['A病棟', 'A病棟', 'A病棟', 'B病棟']);
  });

  it('× が無くても、部署の写真があれば写真を出す', async () => {
    const r = round({ marks: {}, photos: [{ id: 'd1', department: 'C外来', comment: '待合の掲示', takenAt: 't' }] });
    const ps = paragraphs(await documentXml(await buildFacilityDocxBlob(r, { d1: PIXEL })));
    const photoSection = ps.slice(ps.indexOf('遵守率') + 4);
    expect(photoSection).toContain('C外来');
    expect(photoSection).toContain('待合の掲示');
  });

  it('"__proto__" のような ID でも Object.prototype を本体と見なさない', () => {
    const r = round({ photos: [{ id: 'toString', department: 'A病棟', itemId: 'i1', comment: '', takenAt: 't' }] });
    expect(facilityPhotoEntries(r, {})).toEqual([]);
  });
});
