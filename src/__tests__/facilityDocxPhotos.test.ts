import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import type { PhotoEntry } from '../docx';
import { buildFacilityDocxBlob } from '../facility/facilityDocx';
import { besideColumns, type MarkTableColumns } from '../facility/facilityDocxLayout';
import {
  countPhotosBeside, estimateCommentsHeight, estimateHeaderHeight, estimateLines, estimateMarkTableHeight, estimatePhotosBelowHeight,
  estimatePhotosBesideHeight, fitsPage,
} from '../facility/facilityDocxPhotos';
import type { FacilityRound, RoundPhotoRef } from '../facility/facilityRound';

// getDocxColors reads CSS variables; give the node environment a minimal stub.
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const PIXEL = `data:image/jpeg;base64,${readFileSync(new URL('./fixtures/pixel.jpg', import.meta.url)).toString('base64')}`;
const FULL_W = 15398;
const BESIDE_W = 11500;
/** Eight columns of photos below the mark table. */
const BELOW_W = 15392;

const wards = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `W${i + 1}`, group: '病棟' }));
const itemsOf = (n: number, length = 35) =>
  Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, text: 'あ'.repeat(length), targetGroups: [], excludedDepartments: [] }));
/** Portrait photos commented 写真1, 写真2, ... */
const photosOf = (n: number, department = 'W1', prefix = '写真'): RoundPhotoRef[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, department, comment: `${prefix}${i + 1}`, takenAt: 't', width: 3, height: 4 }));

function round(patch: Partial<FacilityRound> = {}): FacilityRound {
  return {
    version: 1,
    id: 'r1',
    startedAt: new Date(2026, 10, 18, 9, 5).toISOString(),
    themeName: '環境',
    items: itemsOf(9),
    departments: wards(13),
    members: [],
    marks: {},
    departmentComments: {},
    overallComment: '',
    photos: photosOf(4),
    ...patch,
  };
}

async function documentXml(r: FacilityRound, photoDataUrls?: Record<string, string>): Promise<string> {
  const urls = photoDataUrls ?? Object.fromEntries(r.photos.map((p) => [p.id, PIXEL]));
  const zip = await JSZip.loadAsync(await (await buildFacilityDocxBlob(r, urls)).arrayBuffer());
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('word/document.xml がありません');
  return part.async('string');
}

const texts = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/g)].map(([, t]) => t);
const photoTexts = (xml: string) => texts(xml).filter((t) => /^(写真|外来写真)\d+$/.test(t));
const imageCount = (xml: string) => (xml.match(/<w:drawing>/g) ?? []).length;

interface TopTable { width: number; xml: string }

/** Tables of the body itself, each with the tables nested in it. */
function topTables(xml: string): TopTable[] {
  const tables: TopTable[] = [];
  let depth = 0;
  let start = 0;
  for (const m of xml.matchAll(/<w:tbl>|<\/w:tbl>/g)) {
    if (m[0] === '<w:tbl>') {
      if (depth === 0) start = m.index;
      depth += 1;
    } else {
      depth -= 1;
      if (depth === 0) {
        const table = xml.slice(start, m.index);
        tables.push({ width: Number(/<w:tblW [^>]*w:w="(\d+)"/.exec(table)?.[1]), xml: table });
      }
    }
  }
  return tables;
}

const nestedWidths = ({ xml }: TopTable) => [...xml.matchAll(/<w:tblW [^>]*w:w="(\d+)"/g)].slice(1).map(([, w]) => Number(w));
/** Whether the first table of the body is the outer one, with the narrowed mark table in it. */
const isBeside = (xml: string) => nestedWidths(topTables(xml)[0])[0] === BESIDE_W;

const entry = (patch: Partial<PhotoEntry['photo']> = {}): PhotoEntry =>
  ({ label: 'W1', photo: { id: 'p', dataUrl: PIXEL, comment: '', timestamp: 't', width: 3, height: 4, ...patch } });
const entries = (n: number, patch: Partial<PhotoEntry['photo']> = {}) => Array.from({ length: n }, () => entry(patch));

function columns(n: number): MarkTableColumns {
  const c = besideColumns(n);
  if (!c) throw new Error('columns expected');
  return c;
}

describe('besideColumns', () => {
  it('幅は 11500 で、13 部署まで 600 以上の列が取れる。14 部署からは null', () => {
    expect(besideColumns(5)).toEqual({ tableW: BESIDE_W, itemW: 6750, deptW: 850, cellMargin: 50 });
    expect(besideColumns(13)).toEqual({ tableW: BESIDE_W, itemW: 3200, deptW: 600, cellMargin: 50 });
    expect(besideColumns(14)).toBeNull();
  });
});

describe('高さの見積もり', () => {
  it('行数: 幅ちょうどは 1 行、超えたら 1 行に 1 字少なく数える。空でも 1 行', () => {
    expect(estimateLines('', 18, 1800)).toBe(1);
    expect(estimateLines('あ'.repeat(10), 18, 1800)).toBe(1);
    expect(estimateLines('あ'.repeat(11), 18, 1800)).toBe(2);
    expect(estimateLines('あ'.repeat(19), 18, 1800)).toBe(3);
  });

  it('行数: 英数字は全角より短く数える', () => {
    expect(estimateLines('a'.repeat(16), 18, 1800)).toBe(1);
    expect(estimateLines('a'.repeat(17), 18, 1800)).toBe(2);
  });

  it('見出し: 参加者の行が増えるほど、題が 2 行になるほど高い', () => {
    const height = (title: string, members: string[]) => estimateHeaderHeight(title, members);
    expect(height('題', [])).toBe(1752);
    expect(height('題', ['看護師：山田'])).toBe(1752 + 360);
    expect(height('題', ['あ'.repeat(100)])).toBe(1752 + 660);
    expect(height('あ'.repeat(60), [])).toBe(1752 + 680);
  });

  it('表: 項目の折り返しで高くなり、どの部署にも当てはまらない項目は数えない', () => {
    const height = (items: FacilityRound['items']) => estimateMarkTableHeight(round({ items }), columns(13));
    // Group, name and rate rows, then one row as high as a mark.
    expect(height(itemsOf(1, 5))).toBe(3 * 252 + 45 + 392 + 15);
    expect(height(itemsOf(1, 45))).toBe(3 * 252 + 45 + 3 * 252 + 15);
    expect(height([...itemsOf(1, 5), { id: 'x', text: 'あ', targetGroups: ['外来'], excludedDepartments: [] }])).toBe(height(itemsOf(1, 5)));
  });

  it('表: 折り返す部署名と、狭い列に入らないグループ名も数える', () => {
    const height = (name: string, group: string) =>
      estimateMarkTableHeight(round({ items: [], departments: [{ name, group }] }), columns(1));
    expect(height('あさつゆ処置', '外来') - height('外来', '外来')).toBe(252);
    expect(height('外来', '外来と検査部門') - height('外来', '外来')).toBeGreaterThanOrEqual(252);
  });
});

describe('写真の高さの見積もり', () => {
  // Label line, image and the cell's bottom margin; the gap comes once after all rows.
  const portraitRow = 224 + 124 * 15 + 100;
  const GAP = 160;

  it('下の写真: 8 枚で 1 段。段はいちばん高い写真に合わせ、別の表との間の段落を足す', () => {
    expect(estimatePhotosBelowHeight([])).toBe(0);
    expect(estimatePhotosBelowHeight(entries(1))).toBe(portraitRow + GAP);
    expect(estimatePhotosBelowHeight(entries(8))).toBe(portraitRow + GAP);
    expect(estimatePhotosBelowHeight(entries(9))).toBe(portraitRow * 2 + GAP);
    expect(estimatePhotosBelowHeight([entry({ width: 4, height: 3 }), entry()])).toBe(portraitRow + GAP);
    // 121 x 91
    expect(estimatePhotosBelowHeight(entries(3, { width: 4, height: 3 }))).toBe(portraitRow - (124 - 91) * 15 + GAP);
  });

  it('下の写真: コメントの行数だけ高くなる', () => {
    expect(estimatePhotosBelowHeight(entries(1, { comment: '短い' }))).toBe(portraitRow + 224 + GAP);
    expect(estimatePhotosBelowHeight(entries(1, { comment: 'あ'.repeat(12) }))).toBe(portraitRow + 448 + GAP);
  });

  it('コメントと総評: 見出しと行数で数え、部署のコメントが無ければその見出しも数えない', () => {
    const heading = 240 + 336 + 120;
    expect(estimateCommentsHeight([], '')).toBe(heading + 380);
    expect(estimateCommentsHeight([], '1\n2\n3')).toBe(heading + 980);
    expect(estimateCommentsHeight([], 'あ'.repeat(100))).toBe(heading + 680);
    expect(estimateCommentsHeight(['・A:良好', '・B:良好'], '')).toBe(heading * 2 + 380 * 3);
  });

  it('右の写真: 2 枚で 1 段', () => {
    const row = estimatePhotosBesideHeight(entries(1));
    expect(estimatePhotosBesideHeight([])).toBe(0);
    expect(estimatePhotosBesideHeight(entries(2))).toBe(row);
    expect(estimatePhotosBesideHeight(entries(3))).toBe(row * 2);
  });

  it('ページに収まるのは、余裕（既定は 600）を残した高さまで', () => {
    expect(fitsPage(10466 - 600 - 1000, { usedH: 1000 })).toBe(true);
    expect(fitsPage(10466 - 600 - 1000 + 1, { usedH: 1000 })).toBe(false);
    expect(fitsPage(10466 - 300, { usedH: 0, reserveH: 300 })).toBe(true);
    expect(fitsPage(10466 - 300 + 1, { usedH: 0, reserveH: 300 })).toBe(false);
  });

  it('余白を決めていない表は、Word の既定の余白を引いた幅で折り返しを数える', () => {
    const r = round({ items: [], departments: [{ name: 'ああああ', group: '外来' }] });
    const height = (cellMargin?: number) => estimateMarkTableHeight(r, { tableW: 0, itemW: 5000, deptW: 850, cellMargin });
    expect(height()).toBe(height(108));
    expect(height()).toBeGreaterThan(height(50));
  });
});

describe('グループが交互に並ぶ表の高さ', () => {
  it('同じグループでも、続いていない部署は別の見出しのマスとして数える', () => {
    const group = '外来と検査部門';
    const other = { name: 'W1', group: '病棟' };
    const height = (departments: FacilityRound['departments']) => estimateMarkTableHeight(round({ items: [], departments }), columns(3));
    const together = height([{ name: 'C1', group }, { name: 'C2', group }, other]);
    expect(height([{ name: 'C1', group }, other, { name: 'C2', group }])).toBeGreaterThan(together);
  });
});

describe('countPhotosBeside', () => {
  it('縦長の写真は 2 枚ずつ、ページの残りの高さまで', () => {
    expect(countPhotosBeside(entries(9), 0, { usedH: 2112 })).toBe(4);
    expect(countPhotosBeside(entries(9), 0, { usedH: 0 })).toBe(6);
    expect(countPhotosBeside(entries(3), 0, { usedH: 2112 })).toBe(3);
    expect(countPhotosBeside([], 0, { usedH: 0 })).toBe(0);
  });

  it('見出しが高い・コメントが長いほど減り、横長の写真は多く入る。寸法が無ければ 4:3 とみなす', () => {
    expect(countPhotosBeside(entries(9), 0, { usedH: 5000 })).toBe(2);
    expect(countPhotosBeside(entries(9, { comment: 'あ'.repeat(100) }), 0, { usedH: 2112 })).toBe(2);
    const landscape = countPhotosBeside(entries(20, { width: 4, height: 3 }), 0, { usedH: 2112 });
    expect(landscape).toBeGreaterThan(4);
    expect(countPhotosBeside(entries(20, { width: undefined, height: undefined }), 0, { usedH: 2112 })).toBe(landscape);
  });

  it('表がページに収まらない見込みなら 0（余裕の 600 を残す）', () => {
    const limit = 10466 - 2112 - 600;
    expect(countPhotosBeside(entries(4), limit, { usedH: 2112 })).toBe(4);
    expect(countPhotosBeside(entries(4), limit + 1, { usedH: 2112 })).toBe(0);
  });

  it('段の 2 枚目だけが高くて入らないなら、1 枚目までを右に置く', () => {
    const tall = entry({ comment: 'あ'.repeat(200) });
    expect(countPhotosBeside([...entries(3), tall], 0, { usedH: 2112 })).toBe(3);
    expect(countPhotosBeside([entry(), tall], 0, { usedH: 5000 })).toBe(1);
  });

  it('1 段も入らないほど長いコメントなら 0', () => {
    expect(countPhotosBeside(entries(2, { comment: 'あ'.repeat(1000) }), 0, { usedH: 2112 })).toBe(0);
  });
});

describe('表の右の写真', () => {
  it('枠線の無い外側の表の左に狭めた表、右に写真を置く', async () => {
    const [outer, ...rest] = topTables(await documentXml(round()));
    expect(rest).toEqual([]);
    expect(outer.width).toBe(FULL_W);
    expect(nestedWidths(outer)).toEqual([BESIDE_W, 3728]);
    expect(outer.xml.slice(0, outer.xml.indexOf('<w:tr>'))).toContain('<w:top w:val="none"');
    expect(photoTexts(outer.xml)).toEqual(['写真1', '写真2', '写真3', '写真4']);
    expect(imageCount(outer.xml)).toBe(4);
  });

  it('入りきらない写真は、続きの順で下の 8 列の表へ。抜けも重複も無い', async () => {
    const xml = await documentXml(round({ photos: photosOf(9) }));
    const [outer, ...below] = topTables(xml);
    expect(photoTexts(outer.xml)).toEqual(['写真1', '写真2', '写真3', '写真4']);
    expect(below.map((t) => photoTexts(t.xml))).toEqual([['写真5', '写真6', '写真7', '写真8', '写真9']]);
    expect(below.map((t) => t.width)).toEqual([BELOW_W]);
    expect(imageCount(xml)).toBe(9);
  });

  it.each([
    ['写真が無い', { photos: [] }, 1],
    ['部署が 14 以上', { departments: wards(14) }, 1],
    ['表が 2 つに分かれる', { departments: wards(17) }, 2],
    ['表が 1 ページに収まらない', { items: itemsOf(20) }, 1],
  ])('%sときは、表は全幅のまま写真を下に出す', async (_, patch, markTables) => {
    const r = round(patch);
    const xml = await documentXml(r);
    const tables = topTables(xml);
    expect(tables.map((t) => t.width)).toEqual([...Array.from({ length: markTables }, () => FULL_W), ...(r.photos.length > 0 ? [BELOW_W] : [])]);
    expect(tables.flatMap(nestedWidths)).toEqual([]);
    expect(tables.slice(0, markTables).flatMap((t) => photoTexts(t.xml))).toEqual([]);
    expect(photoTexts(xml)).toEqual(r.photos.map((p) => p.comment));
  });

  it('参加者が多くて表が収まらなくなるときも、写真を下に出す', async () => {
    const members = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `参加者${i}`, role: '看護師' }));
    expect(isBeside(await documentXml(round({ members: members(10) })))).toBe(true);
    expect(isBeside(await documentXml(round({ members: members(100) })))).toBe(false);
  });

  it('2 つ目のまとまりにも効き、写真の無いまとまりは全幅のまま', async () => {
    const clinic = { name: 'C1', group: '外来' };
    const base = round({
      groups: [{ name: '病棟', visit: 'always' }, { name: '外来', visit: 'select' }],
      departments: [...wards(13), clinic],
    });
    const both = topTables(await documentXml({ ...base, photos: [...photosOf(2), ...photosOf(2, 'C1', '外来写真')] }));
    expect(both.map(nestedWidths)).toEqual([[BESIDE_W, 3728], [BESIDE_W, 3728]]);
    expect(both.map((t) => photoTexts(t.xml))).toEqual([['写真1', '写真2'], ['外来写真1', '外来写真2']]);
    const second = topTables(await documentXml({ ...base, photos: photosOf(2, 'C1', '外来写真') }));
    expect(second.map(nestedWidths)).toEqual([[], [BESIDE_W, 3728]]);
  });

  it('写真は縦横の比を保って 3.1×4.1 cm の枠に収め、寸法が無ければ 4:3 にする', async () => {
    const sizes = [{ width: 640, height: 853 }, { width: 853, height: 640 }, { width: undefined, height: undefined }];
    const xml = await documentXml(round({ photos: photosOf(3).map((p, i) => ({ ...p, ...sizes[i] })) }));
    const extents = [...xml.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)].map(([, cx, cy]) => [Number(cx) / 9525, Number(cy) / 9525]);
    expect(extents).toEqual([[116, 155], [117, 88], [117, 88]]);
  });

  it('まとまりが 1 つでも、右を減らせば総評まで 1 ページに収まるなら、右を減らして残りを下に置く', async () => {
    const photos = photosOf(9).map((p) => ({ ...p, comment: '' }));
    const xml = await documentXml(round({ items: itemsOf(4), departments: wards(4), photos }));
    // Four beside would fit too, but not with the overall comment below them.
    expect(topTables(xml).map((t) => imageCount(t.xml))).toEqual([2, 7]);
  });

  it('下の写真の段は、ページをまたがない', async () => {
    const below = topTables(await documentXml(round({ photos: photosOf(20) })))[1];
    expect(below.xml.match(/<w:tr>/g)).toHaveLength(2);
    expect(below.xml.match(/<w:cantSplit\/>/g)).toHaveLength(2);
  });

  it('画像を読めない写真は、部署名とコメントだけを出す', async () => {
    const xml = await documentXml(round({ photos: photosOf(2) }), { 写真1: 'data:image/jpeg;base64,***', 写真2: PIXEL });
    expect(isBeside(xml)).toBe(true);
    expect(imageCount(xml)).toBe(1);
    expect(photoTexts(xml)).toEqual(['写真1', '写真2']);
  });

  it('どのセルも段落で終わる（表で終わるセルを Word は壊れたファイルとみなす）', async () => {
    expect(await documentXml(round({ photos: photosOf(3) }))).not.toMatch(/<\/w:tbl><\/w:tc>|<\/w:tcPr><\/w:tc>/);
  });
});

describe('はみ出した写真の下に 2 つ目の表を続ける', () => {
  const clinics = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, group: '外来' }));
  const ITEMS = itemsOf(9).map((item) => ({ ...item, targetGroups: ['病棟'] }));
  const clinicItems = (n: number) => itemsOf(n).map((item) => ({ ...item, id: `c${item.id}`, targetGroups: ['外来'] }));
  /** Photos named by their id, without a comment. */
  const plain = (n: number, department?: string, prefix?: string) => photosOf(n, department, prefix).map((p) => ({ ...p, comment: '' }));
  const twoBlocks = (patch: Partial<FacilityRound> = {}) => round({
    groups: [{ name: '病棟', visit: 'always' }, { name: '外来', visit: 'select' }],
    items: [...ITEMS, ...clinicItems(6)],
    departments: [...wards(13), ...clinics(4)],
    members: [{ name: '山田', role: '看護師' }],
    photos: [...plain(9), ...plain(5, 'C1', '外来写真')],
    ...patch,
  });
  const sectionCount = (xml: string) => (xml.match(/<w:sectPr/g) ?? []).length;
  const pageBreaks = (xml: string) => (xml.match(/<w:pageBreakBefore\/>/g) ?? []).length;

  it('はみ出した写真を次のページの頭から置き、同じページに 2 つ目の表と、残りの高さに入る写真を続ける', async () => {
    const xml = await documentXml(twoBlocks());
    expect(sectionCount(xml)).toBe(1);
    expect(topTables(xml).map((t) => imageCount(t.xml))).toEqual([4, 5, 2, 3]);
    expect(topTables(xml).map(nestedWidths)).toEqual([[BESIDE_W, 3728], [], [BESIDE_W, 3728], []]);
    expect(pageBreaks(xml)).toBe(1);
    // The break comes right after the first block's outer table, and tables are never adjacent (Word would join them).
    expect(xml.indexOf('<w:pageBreakBefore/>')).toBeGreaterThan(topTables(xml)[0].xml.length);
    expect(topTables(xml.slice(xml.indexOf('<w:pageBreakBefore/>'))).map((t) => imageCount(t.xml))).toEqual([5, 2, 3]);
    expect(xml).not.toMatch(/<\/w:tbl><w:tbl>/);
    expect(texts(xml)).toContain('総評');
  });

  it('はみ出した写真の 1 段に短いコメントがあっても続ける', async () => {
    const photos = plain(9).map((p, i) => (i === 6 ? { ...p, comment: '短いコメント' } : p));
    expect(sectionCount(await documentXml(twoBlocks({ photos })))).toBe(1);
  });

  it('2 つ目に写真が無ければ、全幅の表を続ける', async () => {
    const xml = await documentXml(twoBlocks({ photos: plain(9) }));
    expect(sectionCount(xml)).toBe(1);
    expect(nestedWidths(topTables(xml).at(-1)!)).toEqual([]);
  });

  it('表は入るが写真の段が入らなければ、全幅の表を続けて写真を下に出す', async () => {
    const photos = [...plain(9), ...photosOf(1, 'C1', '外来写真').map((p) => ({ ...p, comment: 'あ'.repeat(300) }))];
    const xml = await documentXml(twoBlocks({ photos }));
    expect(sectionCount(xml)).toBe(1);
    expect(topTables(xml).slice(-2).map(nestedWidths)).toEqual([[], []]);
  });

  it.each([
    ['1 つ目の写真がすべて表の右に入る', { photos: [...plain(4), ...plain(5, 'C1', '外来写真')] }],
    ['写真が無い', { photos: [] }],
    ['残りの高さに 2 つ目の表が入らない', { items: [...ITEMS, ...clinicItems(20)] }],
    ['はみ出した写真が 1 ページを超える', { photos: plain(45) }],
    ['1 つ目の表が 1 ページを超える', { items: [...itemsOf(20).map((i) => ({ ...i, targetGroups: ['病棟'] })), ...clinicItems(2)] }],
    ['1 つ目の表が 2 つに分かれる', { departments: [...wards(17), ...clinics(4)] }],
    ['2 つ目の表が 2 つに分かれる', { departments: [...wards(13), ...clinics(17)], items: [...ITEMS, ...clinicItems(1)] }],
  ])('%sときは、2 つ目は新しいページから', async (_, patch) => {
    const xml = await documentXml(twoBlocks(patch));
    expect(sectionCount(xml)).toBe(2);
    expect(pageBreaks(xml)).toBe(0);
  });

  it('1 つ目の写真が、右と下に分ければ 1 ページ目に収まる見込みなら、2 つ目は新しいページから', async () => {
    const xml = await documentXml(twoBlocks({ items: [ITEMS[0], ...clinicItems(6)] }));
    expect(topTables(xml).slice(0, 2).map((t) => imageCount(t.xml))).toEqual([4, 5]);
    expect([sectionCount(xml), pageBreaks(xml)]).toEqual([2, 0]);
  });

  it('1 つ目の表の右の枚数は、最後に出す総評の長さに左右されない', async () => {
    const overallComment = Array.from({ length: 20 }, () => '行').join('\n');
    const xml = await documentXml(twoBlocks({ items: [ITEMS[0], ...clinicItems(6)], overallComment }));
    expect(topTables(xml).slice(0, 2).map((t) => imageCount(t.xml))).toEqual([4, 5]);
  });

  it.each([
    ['4 行の総評まで収まるなら、右を減らして残りを下に', 4, [4, 5, 2, 3]],
    ['どう分けても総評が収まらないなら、右に入るだけ', 12, [4, 5, 4, 1]],
  ])('2 つ目は、%s置く', async (_, lines, expected) => {
    const overallComment = Array.from({ length: lines }, () => '行').join('\n');
    const xml = await documentXml(twoBlocks({ overallComment }));
    expect(topTables(xml).map((t) => imageCount(t.xml))).toEqual(expected);
  });

  it('部署のコメントも、最後のまとまりの高さに数える', async () => {
    const departmentComments = Object.fromEntries(wards(13).map(({ name }) => [name, '良好']));
    const xml = await documentXml(twoBlocks({ departmentComments }));
    expect(topTables(xml).map((t) => imageCount(t.xml))).toEqual([4, 5, 4, 1]);
  });

  it('まとまりが 1 つなら、写真がはみ出しても改ページを足さない', async () => {
    const xml = await documentXml(round({ photos: photosOf(9) }));
    expect([sectionCount(xml), pageBreaks(xml)]).toEqual([1, 0]);
  });
});
