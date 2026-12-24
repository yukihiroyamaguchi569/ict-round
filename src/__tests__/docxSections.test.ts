import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { Document, Packer, type Paragraph, type Table } from 'docx';
import {
  buildCoverSection, buildChecklistSection, buildPhotoSection, buildEvaluationSection, buildImprovementSection, buildConfirmSection, reportTitle, RATING_LEGEND,
  type DocxColors,
} from '../docx';
import type { ChecklistCategory, Photo, RoundData } from '../types';

// Distinct colors per role, so each assertion shows which role a run or cell uses
const CLR: DocxColors = {
  primary: '0000A1',
  primaryLt: '0000A2',
  base: '0000A3',
  text: '0000A4',
  textMuted: '0000A5',
  textFaint: '0000A6',
  line: '0000A7',
};

const PIXEL_JPEG = `data:image/jpeg;base64,${readFileSync(
  fileURLToPath(new URL('./fixtures/pixel.jpg', import.meta.url))
).toString('base64')}`;

const CATEGORIES: ChecklistCategory[] = [
  {
    category: '手指衛生',
    items: [
      { id: 'h1', category: '手指衛生', description: '手指消毒剤が配置されている' },
      { id: 'h2', category: '手指衛生', description: '5つのタイミングが掲示されている' },
    ],
  },
  {
    category: '環境',
    items: [
      { id: 'e1', category: '環境', description: 'ゴミ箱に蓋がある' },
      { id: 'e2', category: '環境', description: '結果の無い項目' },
    ],
  },
];

function makeRound(overrides: Partial<RoundData> = {}): RoundData {
  return {
    inspectorName: '山口',
    wardName: '3階東病棟',
    startTime: '2026-09-19 10:00',
    checklistResults: [],
    generalPhotos: [],
    overallEvaluation: '',
    ...overrides,
  };
}

function photo(id: string, comment: string, dataUrl = PIXEL_JPEG): Photo {
  return { id, dataUrl, comment, timestamp: '2026-09-19T01:00:00.000Z', width: 1, height: 1 };
}

async function toZip(children: (Paragraph | Table)[]): Promise<JSZip> {
  const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
  return JSZip.loadAsync(await blob.arrayBuffer());
}

async function toXml(children: (Paragraph | Table)[]): Promise<string> {
  const zip = await toZip(children);
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('word/document.xml がありません');
  const xml = await part.async('string');
  return xml.slice(xml.indexOf('<w:body>'), xml.indexOf('<w:sectPr'));
}

function allTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/g)].map(([, text]) => text);
}

/**
 * 段落の書式と文字列を1行に要約する。
 * 例: `[Heading2 before=200 after=160] | *1(26)#0000A1`（* は太字、括弧は文字サイズ、# は文字色）
 */
function describeParagraph(p: string): string {
  const pPr = p.match(/<w:pPr>(.*?)<\/w:pPr>/)?.[1] ?? '';
  const border = pPr.match(/<w:pBdr><w:(top|bottom) [^>]*w:color="(\w+)"[^>]*w:sz="(\d+)"/);
  const props = [
    pPr.match(/<w:pStyle w:val="(\w+)"/)?.[1],
    pPr.match(/<w:jc w:val="(\w+)"/)?.[1],
    ...['before', 'after'].map((side) => {
      const value = pPr.match(new RegExp(`<w:spacing [^>]*w:${side}="(\\d+)"`))?.[1];
      return value && `${side}=${value}`;
    }),
    border && `border-${border[1]}(${border[3]})#${border[2]}`,
  ].filter(Boolean);
  const runs = [...p.matchAll(/<w:r>(.*?)<\/w:r>/g)].map(([, run]) => {
    if (run.includes('<w:drawing>')) return 'IMAGE';
    const size = run.match(/<w:sz w:val="(\d+)"/)?.[1];
    const color = run.match(/<w:color w:val="(\w+)"/)?.[1];
    const bold = run.includes('<w:b/>') ? '*' : '';
    const sizeSuffix = size ? `(${size})` : '';
    const colorSuffix = color ? `#${color}` : '';
    return `${bold}${allTexts(run).join('')}${sizeSuffix}${colorSuffix}`;
  });
  return [`[${props.join(' ')}]`, ...runs].join(' | ');
}

/** 本文の段落を上から要約する。表は中身を見ずに TABLE の1行にする */
function bodyLayout(xml: string): string[] {
  const body = xml.replace(/<w:tbl>.*?<\/w:tbl>/g, '<w:p>TABLE</w:p>');
  return [...body.matchAll(/<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].map(([, p]) =>
    p === 'TABLE' ? 'TABLE' : describeParagraph(p)
  );
}

function tables(xml: string): string[] {
  return [...xml.matchAll(/<w:tbl>(.*?)<\/w:tbl>/g)].map(([, table]) => table);
}

/** 表のセルを「幅 塗り色 段落の要約…」に落とす（行ごと → セルごと） */
function tableLayout(table: string): string[][] {
  return [...table.matchAll(/<w:tr>(.*?)<\/w:tr>/g)].map(([, row]) =>
    [...row.matchAll(/<w:tc>(.*?)<\/w:tc>/g)].map(([, cell]) => {
      const width = cell.match(/<w:tcW [^>]*w:w="(\d+)"/)?.[1] ?? '?';
      const fill = cell.match(/<w:shd [^>]*w:fill="(\w+)"/)?.[1] ?? 'none';
      // An empty paragraph is written as <w:p/>
      const paragraphs = [...cell.matchAll(/<w:p\/>|<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].map(([, p]) => describeParagraph(p ?? ''));
      return [`${width} ${fill}`, ...paragraphs].join(' / ');
    })
  );
}

describe('buildCoverSection', () => {
  it('表題、担当者・病棟・実施日時の1行、表題下の線を並べる', async () => {
    const xml = await toXml(buildCoverSection(makeRound(), CLR));

    expect(bodyLayout(xml)).toEqual([
      '[Heading1 center after=160] | *感染対策ラウンド報告書(32)#0000A4',
      '[after=80] | *担当者: #0000A5 | 山口#0000A4 | 　 | *病棟: #0000A5 | 3階東病棟#0000A4 | 　 | *実施日時: #0000A5 | 2026-09-19 10:00#0000A4',
      '[after=300 border-bottom(6)#0000A1]',
    ]);
  });

  it('サンプルは表題に【サンプル】を付ける', async () => {
    const xml = await toXml(buildCoverSection(makeRound(), CLR, true));

    expect(bodyLayout(xml)[0]).toBe('[Heading1 center after=160] | *【サンプル】感染対策ラウンド報告書(32)#0000A4');
  });

  it('病棟名が空なら「—」を出す', async () => {
    const xml = await toXml(buildCoverSection(makeRound({ wardName: '' }), CLR));

    expect(allTexts(xml)).toContain('—');
    expect(allTexts(xml)).not.toContain('3階東病棟');
  });
});

describe('reportTitle', () => {
  it('サンプルの表題にだけ【サンプル】を付ける', () => {
    expect(reportTitle(true)).toBe('【サンプル】感染対策ラウンド報告書');
    expect(reportTitle(false)).toBe('感染対策ラウンド報告書');
  });
});

describe('buildChecklistSection', () => {
  const round = makeRound({
    checklistResults: [
      { itemId: 'h1', rating: 'A', photos: [] },
      { itemId: 'h2', rating: 'B', photos: [] },
      { itemId: 'e1', rating: 'C', photos: [] },
      // 定義に無い項目の結果は表に出さない
      { itemId: 'gone', rating: 'A', photos: [] },
    ],
  });

  it('節見出し、表、表の後の余白を並べる', async () => {
    const xml = await toXml(buildChecklistSection(round, CATEGORIES, CLR));

    expect(bodyLayout(xml)).toEqual([
      '[Heading2 before=200 after=160] | *1(26)#0000A1 | *  チェックリスト(26)#0000A4',
      // What A / B / C mean, before the table so it is read first
      '[right after=80] | 評価　A：適切・問題なし　B：概ね良好・改善余地あり　C：要改善　未：未確認（使用中などで見られず）(18)#0000A5',
      'TABLE',
      '[after=160]',
    ]);
  });

  it('評価の説明を表と同じページに置く（keepNext）', async () => {
    const xml = await toXml(buildChecklistSection(round, CATEGORIES, CLR));
    const legend = xml.split('</w:p>').find((p) => p.includes(RATING_LEGEND)) ?? '';

    expect(legend).toContain('<w:keepNext/>');
  });

  it('監査用の確認欄を付けても、評価の説明を表の前に 1 回だけ出す', async () => {
    const xml = await toXml(buildChecklistSection({ ...round, improvementConfirm: true }, CATEGORIES, CLR));

    expect(bodyLayout(xml)[1]).toBe('[right after=80] | 評価　A：適切・問題なし　B：概ね良好・改善余地あり　C：要改善　未：未確認（使用中などで見られず）(18)#0000A5');
    expect(xml.split(RATING_LEGEND)).toHaveLength(2);
  });

  it('定義の順に全項目を並べ、評価を評価ごとの色で、未評価と結果の無い項目を「—」で出す', async () => {
    const xml = await toXml(buildChecklistSection(round, CATEGORIES, CLR));

    expect(tables(xml)).toHaveLength(1);
    expect(tableLayout(tables(xml)[0])).toEqual([
      ['1300 0000A2 / [] | *ジャンル(18)#0000A1', '7126 0000A2 / [] | *チェック項目(18)#0000A1', '600 0000A2 / [center] | *評価(18)#0000A1'],
      ['1300 FFFFFF / [] | 手指衛生(18)#0000A5', '7126 FFFFFF / [] | 手指消毒剤が配置されている(18)#0000A4', '600 FFFFFF / [center] | *A(22)#059669'],
      ['1300 FFFFFF / [] | 手指衛生(18)#0000A5', '7126 FFFFFF / [] | 5つのタイミングが掲示されている(18)#0000A4', '600 FFFFFF / [center] | *B(22)#D4A017'],
      ['1300 FFFFFF / [] | 環境(18)#0000A5', '7126 FFFFFF / [] | ゴミ箱に蓋がある(18)#0000A4', '600 FFFFFF / [center] | *C(22)#DC2626'],
      ['1300 FFFFFF / [] | 環境(18)#0000A5', '7126 FFFFFF / [] | 結果の無い項目(18)#0000A4', '600 FFFFFF / [center] | *—(22)#0000A6'],
    ]);
    expect(xml).toContain('<w:tblW w:type="pct" w:w="5000"/>');
  });

  it('評価が null の項目も「—」を薄い色で出す', async () => {
    const xml = await toXml(buildChecklistSection(
      makeRound({ checklistResults: [{ itemId: 'h1', rating: null, photos: [] }] }),
      [CATEGORIES[0]],
      CLR,
    ));

    expect(tableLayout(tables(xml)[0])[1][2]).toBe('600 FFFFFF / [center] | *—(22)#0000A6');
  });

  it('未確認の項目は「未」を灰色で出す', async () => {
    const xml = await toXml(buildChecklistSection(
      makeRound({ checklistResults: [{ itemId: 'h1', rating: 'unchecked', photos: [] }] }),
      [CATEGORIES[0]],
      CLR,
    ));

    const rows = tableLayout(tables(xml)[0]);
    expect(rows[1][2]).toBe('600 FFFFFF / [center] | *未(22)#6B7280');
    expect(rows[2][2]).toBe('600 FFFFFF / [center] | *—(22)#0000A6');
  });

  it('項目が無ければ見出し行だけの表にする', async () => {
    const xml = await toXml(buildChecklistSection(makeRound(), [], CLR));

    expect(tableLayout(tables(xml)[0])).toHaveLength(1);
  });
});

describe('buildChecklistSection with the confirmation columns', () => {
  const results: RoundData['checklistResults'] = [{ itemId: 'h1', rating: 'A', photos: [] }];

  it('評価の列の見出しをラウンドの日付と「評価」の 2 段にし、右に「　月　日／確認」の空欄の列を足す', async () => {
    const xml = await toXml(buildChecklistSection(makeRound({ startTime: '2026/12/17 10:00', checklistResults: results, improvementConfirm: true }), [CATEGORIES[0]], CLR));

    expect(tableLayout(tables(xml)[0])).toEqual([
      [
        '1300 0000A2 / [] | *ジャンル(18)#0000A1',
        '5726 0000A2 / [] | *チェック項目(18)#0000A1',
        '1000 0000A2 / [center] | 12月17日(16)#0000A1 / [center] | *評価(18)#0000A1',
        '1000 0000A2 / [center] | 　月　日(16)#0000A1 / [center] | *確認(18)#0000A1',
      ],
      ['1300 FFFFFF / [] | 手指衛生(18)#0000A5', '5726 FFFFFF / [] | 手指消毒剤が配置されている(18)#0000A4', '1000 FFFFFF / [center] | *A(22)#059669', '1000 FFFFFF / []'],
      ['1300 FFFFFF / [] | 手指衛生(18)#0000A5', '5726 FFFFFF / [] | 5つのタイミングが掲示されている(18)#0000A4', '1000 FFFFFF / [center] | *—(22)#0000A6', '1000 FFFFFF / []'],
    ]);
  });

  it('ラウンドの日付が読めなければ評価の列の日付も空欄にする', async () => {
    const xml = await toXml(buildChecklistSection(makeRound({ startTime: '不明', improvementConfirm: true }), [CATEGORIES[0]], CLR));

    expect(tableLayout(tables(xml)[0])[0][2]).toBe('1000 0000A2 / [center] | 　月　日(16)#0000A1 / [center] | *評価(18)#0000A1');
  });

  it.each([
    ['確認欄がオフ', {}],
    ['4 を報告書に入れない', { improvementConfirm: true, improvementHidden: true }],
  ])('%s なら今までと同じ表にする', async (_label, overrides: Partial<RoundData>) => {
    const plain = await toXml(buildChecklistSection(makeRound({ checklistResults: results }), CATEGORIES, CLR));
    const xml = await toXml(buildChecklistSection(makeRound({ checklistResults: results, ...overrides }), CATEGORIES, CLR));

    expect(xml).toBe(plain);
    expect(tableLayout(tables(xml)[0])[0]).toHaveLength(3);
  });
});

describe('buildPhotoSection', () => {
  it('写真が1枚も無ければ節ごと出さない', () => {
    const round = makeRound({ checklistResults: [{ itemId: 'h1', rating: 'A', photos: [] }] });

    expect(buildPhotoSection(round, CATEGORIES, CLR)).toEqual([]);
  });

  it('区切り線と節見出しの後に、項目の写真 → 全体写真の順で3列の表を並べる', async () => {
    const round = makeRound({
      checklistResults: [{ itemId: 'h1', rating: 'A', photos: [photo('p1', '消毒剤の写真')] }],
      generalPhotos: [photo('g1', ''), photo('g2', '全体2'), photo('g3', '全体3')],
    });

    const xml = await toXml(buildPhotoSection(round, CATEGORIES, CLR));

    expect(bodyLayout(xml)).toEqual([
      '[before=300 border-top(2)#0000A7]',
      '[Heading2 before=200 after=160] | *2(26)#0000A1 | *  写真記録とICTコメント(26)#0000A4',
      'TABLE',
      '[after=80]',
      'TABLE',
      '[after=80]',
    ]);
    const [first, second] = tables(xml).map(tableLayout);
    expect(first).toEqual([[
      '3009 none / [center after=40] | *手指衛生: 手指消毒剤が配置されている(16)#0000A1 / [center after=40] | IMAGE / [center] | 消毒剤の写真(20)',
      // コメントの無い写真はコメントの段落を出さない
      '3009 none / [center after=40] | *(16)#0000A1 / [center after=40] | IMAGE',
      '3008 none / [center after=40] | *(16)#0000A1 / [center after=40] | IMAGE / [center] | 全体2(20)',
    ]]);
    // 端数の行は空のセルで3列に揃える
    expect(second).toEqual([[
      '3009 none / [center after=40] | *(16)#0000A1 / [center after=40] | IMAGE / [center] | 全体3(20)',
      '3009 none / []',
      '3008 none / []',
    ]]);
    expect(xml).toContain('<w:tblLayout w:type="fixed"/>');
  });

  it('写真のコメントは 10 ポイント（w:sz 20）、写真の上の項目名は 8 ポイント（w:sz 16）の太字で出す', async () => {
    const round = makeRound({ checklistResults: [{ itemId: 'h1', rating: 'C', photos: [photo('p1', '床に汚れがある')] }] });

    const xml = await toXml(buildPhotoSection(round, CATEGORIES, CLR));
    const [label, , comment] = tableLayout(tables(xml)[0])[0][0].split(' / ').slice(1);

    expect(label).toBe('[center after=40] | *手指衛生: 手指消毒剤が配置されている(16)#0000A1');
    expect(comment).toBe('[center] | 床に汚れがある(20)');
  });

  it('写真の表の行は、ページの境目で途中から分けない（w:cantSplit）', async () => {
    const round = makeRound({ generalPhotos: [photo('g1', 'a'), photo('g2', 'b'), photo('g3', 'c'), photo('g4', 'd')] });

    const xml = await toXml(buildPhotoSection(round, CATEGORIES, CLR));
    const rows = tables(xml).flatMap((table) => [...table.matchAll(/<w:tr>(.*?)<\/w:tr>/g)].map(([, row]) => row));

    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.startsWith('<w:trPr><w:cantSplit/></w:trPr>')).toBe(true);
  });

  it('写真がちょうど3枚なら表は1つだけにする', async () => {
    const round = makeRound({ generalPhotos: [photo('g1', 'a'), photo('g2', 'b'), photo('g3', 'c')] });

    const xml = await toXml(buildPhotoSection(round, CATEGORIES, CLR));

    expect(tables(xml)).toHaveLength(1);
    expect(bodyLayout(xml).slice(2)).toEqual(['TABLE', '[after=80]']);
  });

  it('写真は JPEG として埋め込む', async () => {
    const zip = await toZip(buildPhotoSection(makeRound({ generalPhotos: [photo('g1', 'x')] }), CATEGORIES, CLR));

    const media = Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && !zip.files[name].dir);
    expect(media).toHaveLength(1);
    expect(media[0]).toMatch(/\.jpg$/);
  });

  it('写真の付いた項目が一部だけでも節を出す', async () => {
    const round = makeRound({
      checklistResults: [
        { itemId: 'h1', rating: 'A', photos: [] },
        { itemId: 'h2', rating: 'B', photos: [photo('p1', 'x')] },
      ],
    });

    const xml = await toXml(buildPhotoSection(round, CATEGORIES, CLR));

    expect(bodyLayout(xml)[1]).toBe('[Heading2 before=200 after=160] | *2(26)#0000A1 | *  写真記録とICTコメント(26)#0000A4');
  });

  it('全体写真だけでも節を出す', async () => {
    const xml = await toXml(buildPhotoSection(makeRound({ generalPhotos: [photo('g1', 'x')] }), CATEGORIES, CLR));

    expect(bodyLayout(xml)[1]).toBe('[Heading2 before=200 after=160] | *2(26)#0000A1 | *  写真記録とICTコメント(26)#0000A4');
  });

  it('画像を読めない写真は画像を飛ばし、ラベルとコメントは残す', async () => {
    const round = makeRound({ generalPhotos: [photo('bad', '壊れた写真', 'not-a-data-url')] });

    const xml = await toXml(buildPhotoSection(round, CATEGORIES, CLR));

    expect(xml).not.toContain('<w:drawing>');
    expect(tableLayout(tables(xml)[0])[0][0]).toBe('3009 none / [center after=40] | *(16)#0000A1 / [center] | 壊れた写真(20)');
  });
});

describe('buildEvaluationSection', () => {
  it('区切り線と節見出しの後に、総評を行ごとの段落で出す（空行も空の文字列の段落にする）', async () => {
    const xml = await toXml(buildEvaluationSection('良好\n\n改善あり', CLR));

    expect(bodyLayout(xml)).toEqual([
      '[before=300 border-top(2)#0000A7]',
      '[Heading2 before=200 after=160] | *3(26)#0000A1 | *  総評(26)#0000A4',
      '[after=80] | 良好(22)#0000A4',
      '[after=80] | (22)#0000A4',
      '[after=80] | 改善あり(22)#0000A4',
    ]);
  });

  it('総評が空白だけなら書き込み用の空段落を1つ置く', async () => {
    const xml = await toXml(buildEvaluationSection(' \n ', CLR));

    expect(bodyLayout(xml).slice(2)).toEqual(['[after=80]']);
  });
});

describe('buildImprovementSection', () => {
  it('区切り線と節見出しの後に、提出期限の注記と、書き込み用の 1 行 1 列の表を並べる', async () => {
    const xml = await toXml(buildImprovementSection(CLR));

    expect(bodyLayout(xml)).toEqual([
      '[before=300 border-top(2)#0000A7]',
      '[Heading2 before=200 after=160] | *4(26)#0000A1 | *  部署担当者の改善策(26)#0000A4',
      '[after=80] | （改善策を記載し、　　月　　日までに ICT へ提出）(22)#0000A4',
      'TABLE',
    ]);
    const [table] = tables(xml);
    expect(tableLayout(table)).toEqual([['9026 none / []']]);
    expect(table).toContain('<w:tblLayout w:type="fixed"/>');
    expect(table).toContain('<w:gridCol w:w="9026"/>');
  });

  it('枠は高さ 3.5 cm 以上（atLeast 1984）で、ページの境目で割れない', async () => {
    const [table] = tables(await toXml(buildImprovementSection(CLR)));
    const trPr = table.match(/<w:trPr>(.*?)<\/w:trPr>/)?.[1] ?? '';

    expect(trPr).toContain('<w:cantSplit/>');
    expect(trPr).toMatch(/<w:trHeight w:val="1984" w:hRule="atLeast"\/>/);
  });

  it('枠の四辺に実線の罫線を出す（罫線が無いと書き込む欄に見えない）', async () => {
    const [table] = tables(await toXml(buildImprovementSection(CLR)));
    const borders = table.match(/<w:tblBorders>(.*?)<\/w:tblBorders>/)?.[1] ?? '';

    for (const side of ['top', 'left', 'bottom', 'right']) {
      expect(borders).toMatch(new RegExp(`<w:${side} [^>]*w:val="single"`));
    }
  });

  it('区切り線・見出し・注記は次の段落と同じページに置き、節が枠から離れない', async () => {
    const body = (await toXml(buildImprovementSection(CLR))).replace(/<w:tbl>.*?<\/w:tbl>/g, '');
    const paragraphs = [...body.matchAll(/<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].map(([, p]) => p);

    expect(paragraphs).toHaveLength(3);
    for (const p of paragraphs) expect(p).toContain('<w:keepNext/>');
  });

  it('提出期限を渡すと注記に月日が入る', async () => {
    const xml = await toXml(buildImprovementSection(CLR, '2026-12-26'));

    expect(bodyLayout(xml)[2]).toBe('[after=80] | （改善策を記載し、12月26日までに ICT へ提出）(22)#0000A4');
  });

  it.each([undefined, '', '2026-02-30'])('提出期限が %j のときは月日を空欄にする', async (dueDate) => {
    const xml = await toXml(buildImprovementSection(CLR, dueDate));

    expect(allTexts(xml)).toContain('（改善策を記載し、　　月　　日までに ICT へ提出）');
  });

  it('ICT からの依頼を、注記の下・枠の上に太字の段落で、枠から離さずに出す', async () => {
    const xml = await toXml(buildImprovementSection(CLR, undefined, '次回ラウンドまでに改善してください'));

    expect(bodyLayout(xml).slice(2)).toEqual([
      '[after=80] | （改善策を記載し、　　月　　日までに ICT へ提出）(22)#0000A4',
      '[after=80] | *次回ラウンドまでに改善してください(22)#0000A4',
      'TABLE',
    ]);
    const requestParagraph = [...xml.matchAll(/<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].map(([, p]) => p).find((p) => p.includes('次回ラウンド'));
    expect(requestParagraph).toContain('<w:keepNext/>');
  });

  it('1〜3 の節の区切り線と見出しには keepNext を付けない', async () => {
    const xml = await toXml(buildEvaluationSection('良好', CLR));

    expect(xml).not.toContain('<w:keepNext/>');
  });
});

describe('buildConfirmSection', () => {
  it('区切り線と見出しを表と同じページに置き、項目番号・部署改善案・入力者・確認者の見出し行と空の 5 行の表を出す', async () => {
    const xml = await toXml(buildConfirmSection(CLR));

    expect(bodyLayout(xml)).toEqual([
      '[before=300 border-top(2)#0000A7]',
      '[Heading2 before=200 after=160] | *5(26)#0000A1 | *  改善策および確認(26)#0000A4',
      'TABLE',
    ]);
    expect(xml.match(/<w:keepNext\/>/g)?.length).toBe(6);
    const layout = tableLayout(tables(xml)[0]);
    expect(layout[0]).toEqual([
      '1354 0000A2 / [center] | *項目番号(18)#0000A1',
      '4964 0000A2 / [center] | *部署改善案(18)#0000A1',
      '1354 0000A2 / [center] | *入力者(18)#0000A1',
      '1354 0000A2 / [center] | *確認者(18)#0000A1',
    ]);
    expect(layout.slice(1)).toEqual(Array.from({ length: 5 }, () => ['1354 FFFFFF / []', '4964 FFFFFF / []', '1354 FFFFFF / []', '1354 FFFFFF / []']));
    // The heading row repeats on each page; no row splits; each empty row is at least 1.5 cm high
    expect(xml).toContain('<w:tblHeader/>');
    expect(xml.match(/<w:cantSplit\/>/g)?.length).toBe(6);
    expect(xml.match(/<w:trHeight w:val="850" w:hRule="atLeast"\/>/g)?.length).toBe(5);
    expect(xml).toContain('<w:tblW w:type="dxa" w:w="9026"/>');
  });
});
