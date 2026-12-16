import { describe, it, expect, vi } from 'vitest';
import JSZip from 'jszip';
import { buildDocxBlob } from '../docx';
import type { ChecklistCategory, RoundData } from '../types';

// getDocxColors は CSS 変数を読むため、environment: 'node' では最小限の stub を置く
vi.stubGlobal('document', { documentElement: {} });
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const HYGIENE: ChecklistCategory = {
  category: '手指衛生',
  items: [{ id: 'shushi-1', category: '手指衛生', description: '擦式消毒薬がある' }],
};

function makeRoundData(overallEvaluation: string): RoundData {
  return {
    inspectorName: '山口',
    wardName: '3階東病棟',
    startTime: '2026-09-19 10:00',
    checklistResults: [{ itemId: 'shushi-1', rating: 'A', photos: [] }],
    generalPhotos: [],
    overallEvaluation,
  };
}

async function readDocumentXml(blob: Blob): Promise<string> {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const part = zip.file('word/document.xml');
  if (!part) throw new Error('word/document.xml がありません');
  return part.async('string');
}

/** 本文の文字列をすべて取り出す（w:tcPr などを拾わないよう w:t だけに絞る） */
function allTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>(.*?)<\/w:t>/g)].map(([, text]) => text);
}

/** 段落ごとの文字列（空の段落は空文字になる） */
function paragraphTexts(xml: string): string[] {
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?>(.*?)<\/w:p>/g)].map(([, p]) => allTexts(p).join(''));
}

/** 総評の節見出し（'3' と '  総評' の2つの TextRun からなる段落） */
const EVALUATION_HEADING = '3  総評';

/** Heading of section 4, which follows the evaluation */
const IMPROVEMENT_HEADING = '4  部署担当者の改善策';

/** Paragraphs between the evaluation heading and the divider before section 4 */
function evaluationBody(paragraphs: string[]): string[] {
  return paragraphs.slice(paragraphs.indexOf(EVALUATION_HEADING) + 1, paragraphs.indexOf(IMPROVEMENT_HEADING) - 1);
}

describe('buildDocxBlob（総評の出力）', () => {
  it('総評を行ごとの段落として出力する', async () => {
    const xml = await readDocumentXml(
      await buildDocxBlob(makeRoundData('手指衛生は良好\n手袋の外し方に改善余地'), [HYGIENE])
    );

    const paragraphs = paragraphTexts(xml);
    const headingIndex = paragraphs.indexOf(EVALUATION_HEADING);
    expect(paragraphs[headingIndex + 1]).toBe('手指衛生は良好');
    expect(paragraphs[headingIndex + 2]).toBe('手袋の外し方に改善余地');
  });

  it('総評が空のときは節見出しと書き込み用の空段落だけを出す', async () => {
    const xml = await readDocumentXml(await buildDocxBlob(makeRoundData(''), [HYGIENE]));

    expect(allTexts(xml)).not.toContain('（記載なし）');
    // 見出しの直後に、あとから Word で書き込める空の段落が1つある
    const paragraphs = paragraphTexts(xml);
    const headingIndex = paragraphs.indexOf(EVALUATION_HEADING);
    expect(headingIndex).toBeGreaterThan(-1);
    expect(evaluationBody(paragraphs)).toEqual(['']);
  });

  it('総評が空白のみのときも未記載として扱う', async () => {
    const xml = await readDocumentXml(await buildDocxBlob(makeRoundData(' \n\t '), [HYGIENE]));

    expect(allTexts(xml)).not.toContain('（記載なし）');
    const paragraphs = paragraphTexts(xml);
    const headingIndex = paragraphs.indexOf(EVALUATION_HEADING);
    expect(headingIndex).toBeGreaterThan(-1);
    expect(evaluationBody(paragraphs)).toEqual(['']);
  });
});

describe('buildDocxBlob（部署担当者の改善策）', () => {
  it('総評のあとの最後の節として、区切り線・見出し・注記・書き込み用の表を出す', async () => {
    const xml = await readDocumentXml(await buildDocxBlob(makeRoundData('手指衛生は良好'), [HYGIENE]));

    const paragraphs = paragraphTexts(xml);
    const evaluationIndex = paragraphs.indexOf(EVALUATION_HEADING);
    const improvementIndex = paragraphs.indexOf(IMPROVEMENT_HEADING);
    expect(evaluationIndex).toBeGreaterThan(-1);
    expect(paragraphs.slice(evaluationIndex + 1, improvementIndex)).toEqual(['手指衛生は良好', '']);
    expect(paragraphs.slice(improvementIndex + 1, improvementIndex + 2)).toEqual(['（改善策を記載し、　　月　　日までに ICT へ提出）']);
    // The box is the last table of the body, after the note
    const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('<w:sectPr'));
    expect(body.lastIndexOf('<w:tbl>')).toBeGreaterThan(body.indexOf('ICT へ提出'));
  });
});

describe('buildDocxBlob（改善策の提出期限）', () => {
  it('ラウンドの提出期限を注記に入れる', async () => {
    const round = { ...makeRoundData(''), improvementDueDate: '2027-01-05' };
    const paragraphs = paragraphTexts(await readDocumentXml(await buildDocxBlob(round, [HYGIENE])));

    expect(paragraphs).toContain('（改善策を記載し、1月5日までに ICT へ提出）');
  });
});

describe('buildDocxBlob（4 の節を出さない）', () => {
  it('出さないと決めたラウンドでは、4 の節の見出し・注記・表を出さない', async () => {
    const round = { ...makeRoundData('良好'), improvementHidden: true, improvementDueDate: '2026-12-26' };
    const xml = await readDocumentXml(await buildDocxBlob(round, [HYGIENE]));
    const paragraphs = paragraphTexts(xml);

    expect(paragraphs).not.toContain(IMPROVEMENT_HEADING);
    expect(xml).not.toContain('ICT へ提出');
    expect(paragraphs.slice(paragraphs.indexOf(EVALUATION_HEADING) + 1)).toEqual(['良好']);
  });
});

describe('buildDocxBlob（5 改善策および確認）', () => {
  const CONFIRM_HEADING = '5  改善策および確認';

  it('確認欄がオンなら、4 の節のあとの最後の節として 5 の見出しと表を出す', async () => {
    const xml = await readDocumentXml(await buildDocxBlob({ ...makeRoundData('良好'), improvementConfirm: true }, [HYGIENE]));
    const paragraphs = paragraphTexts(xml);

    expect(paragraphs.indexOf(CONFIRM_HEADING)).toBeGreaterThan(paragraphs.indexOf(IMPROVEMENT_HEADING));
    const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('<w:sectPr'));
    expect(body.lastIndexOf('<w:tbl>')).toBeGreaterThan(body.indexOf('改善策および確認'));
    expect(allTexts(body.slice(body.lastIndexOf('<w:tbl>')))).toEqual(['項目番号', '部署改善案', '入力者', '確認者']);
  });

  it.each([
    ['確認欄がオフ', {}],
    ['4 を報告書に入れない', { improvementConfirm: true, improvementHidden: true }],
  ])('%s なら 5 の節を出さない', async (_label, overrides: Partial<RoundData>) => {
    const xml = await readDocumentXml(await buildDocxBlob({ ...makeRoundData('良好'), ...overrides }, [HYGIENE]));

    expect(paragraphTexts(xml)).not.toContain(CONFIRM_HEADING);
    expect(xml).not.toContain('部署改善案');
  });
});

describe('buildDocxBlob（サンプルの表題）', () => {
  it('サンプルの報告書は表題に【サンプル】を付ける', async () => {
    const xml = await readDocumentXml(await buildDocxBlob(makeRoundData(''), [HYGIENE], true));
    expect(paragraphTexts(xml)).toContain('【サンプル】感染対策ラウンド報告書');
  });

  it('通常の報告書の表題は変えない', async () => {
    const xml = await readDocumentXml(await buildDocxBlob(makeRoundData(''), [HYGIENE]));
    expect(paragraphTexts(xml)).toContain('感染対策ラウンド報告書');
    expect(xml).not.toContain('【サンプル】');
  });
});
