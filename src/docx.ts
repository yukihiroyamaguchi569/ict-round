import {
  Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel,
  BorderStyle, AlignmentType, Table, TableRow, TableCell, WidthType, VerticalAlign,
  ShadingType, TableLayoutType, HeightRule,
} from 'docx';
import type { RoundData, Photo, ChecklistCategory, Rating } from './types';
import { findItemById } from './checklistData';
import { formatDueDate } from './localDate';
import { parseStartDate, reportHasConfirm } from './roundData';
import { buildConfirmTable } from './docxConfirm';

export const RATING_HEX: Record<string, string> = {
  A: '059669',
  B: 'D4A017',
  C: 'DC2626',
  unchecked: '6B7280',
};

/** The text of a rating cell: 未 for unchecked, — for no rating */
export function ratingText(rating: Rating | undefined): string {
  if (rating === 'unchecked') return '未';
  return rating ?? '—';
}

/** What A / B / C mean, shown once before the rating table of every report (the user guide's 3.3 wording) */
export const RATING_LEGEND = '評価　A：適切・問題なし　B：概ね良好・改善余地あり　C：要改善　未：未確認（使用中などで見られず）';

/** RATING_LEGEND as a small right-aligned line kept with the table below it */
export function ratingLegendParagraph(clr: DocxColors): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.RIGHT,
    keepNext: true,
    spacing: { after: 80 },
    children: [new TextRun({ text: RATING_LEGEND, size: 18, color: clr.textMuted })],
  });
}

/** Report heading; the sample report is marked so it is never mistaken for a real one. */
export function reportTitle(isSample: boolean): string {
  return `${isSample ? '【サンプル】' : ''}感染対策ラウンド報告書`;
}

export function getCssHex(varName: string): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(varName)
    .trim();
  const hex = raw.replace('#', '');
  return /^[0-9a-fA-F]{6}$/.test(hex) ? hex : 'CCCCCC';
}

export function fitContain(w?: number, h?: number, frame = 150): { width: number; height: number } {
  if (!w || !h) return { width: 148, height: 111 };
  const scale = Math.min(frame / w, frame / h);
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

export function base64ToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1];
  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let j = 0; j < binaryStr.length; j++) {
    bytes[j] = binaryStr.charCodeAt(j);
  }
  return bytes;
}

export interface DocxColors {
  primary: string;
  primaryLt: string;
  base: string;
  text: string;
  textMuted: string;
  textFaint: string;
  line: string;
}

export function getDocxColors(): DocxColors {
  return {
    primary:    getCssHex('--t-primary'),
    primaryLt:  getCssHex('--t-primary-light'),
    base:       getCssHex('--t-base'),
    text:       getCssHex('--t-text'),
    textMuted:  getCssHex('--t-text-muted'),
    textFaint:  getCssHex('--t-text-faint'),
    line:       getCssHex('--t-line'),
  };
}

export interface PhotoEntry {
  photo: Photo;
  label: string;
}

/** 項目に紐づいた写真 → 全体写真 の順に並べる */
export function collectPhotoEntries(roundData: RoundData, categories: ChecklistCategory[]): PhotoEntry[] {
  const entries: PhotoEntry[] = [];
  for (const result of roundData.checklistResults) {
    if (result.photos.length === 0) continue;
    const item = findItemById(categories, result.itemId);
    for (const photo of result.photos) {
      entries.push({ photo, label: `${item?.category ?? ''}: ${item?.description?.slice(0, 20) ?? ''}` });
    }
  }
  for (const photo of roundData.generalPhotos) {
    entries.push({ photo, label: '' });
  }
  return entries;
}

/** 縦向き A4 の本文幅。写真表の既定の幅 */
const PORTRAIT_CONTENT_W = 9026;

/** 写真表の3列の幅。端数は左の列から1ずつ足して合計を tableWidth に揃える */
function photoColumnWidths(tableWidth: number): number[] {
  const base = Math.floor(tableWidth / 3);
  const rest = tableWidth - base * 3;
  return [0, 1, 2].map((i) => base + (i < rest ? 1 : 0));
}

/** 写真表の1セル。写真が無いセルは3列に揃えるための空セル */
function photoCell(entry: PhotoEntry | undefined, width: number, clr: DocxColors): TableCell {
  if (!entry) {
    return new TableCell({
      width: { size: width, type: WidthType.DXA },
      children: [new Paragraph({ children: [] })],
    });
  }
  const cellChildren: Paragraph[] = [
    new Paragraph({ spacing: { after: 40 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: entry.label, size: 16, bold: true, color: clr.primary })] }),
  ];
  try {
    cellChildren.push(new Paragraph({
      spacing: { after: 40 },
      alignment: AlignmentType.CENTER, children: [new ImageRun({ data: base64ToUint8Array(entry.photo.dataUrl), transformation: fitContain(entry.photo.width, entry.photo.height), type: 'jpg' })],
    }));
  } catch { /* skip */ }
  if (entry.photo.comment) {
    cellChildren.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: entry.photo.comment, size: 20 })] }));
  }
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    children: cellChildren, verticalAlign: VerticalAlign.CENTER,
  });
}

/** 写真を3列のテーブルに並べる。tableWidth は表全体の幅（既定は縦向き A4 の本文幅） */
export function buildPhotoTables(entries: PhotoEntry[], clr: DocxColors, tableWidth = PORTRAIT_CONTENT_W): (Paragraph | Table)[] {
  const children: (Paragraph | Table)[] = [];
  const colWidths = photoColumnWidths(tableWidth);

  for (let i = 0; i < entries.length; i += 3) {
    children.push(new Table({
      width: { size: tableWidth, type: WidthType.DXA },
      columnWidths: colWidths,
      layout: TableLayoutType.FIXED,
      rows: [
        new TableRow({
          // Keep a row of photos on one page: its label, photo and comment never split across a page break.
          cantSplit: true,
          children: colWidths.map((width, idx) => photoCell(entries[i + idx], width, clr)),
        }),
      ],
    }));
    children.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
  }

  return children;
}

/** 番号付きの節見出し */
function sectionHeading(num: string, title: string, clr: DocxColors, keepNext = false): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    keepNext,
    spacing: { before: 200, after: 160 },
    children: [new TextRun({ text: num, bold: true, size: 26, color: clr.primary }), new TextRun({ text: `  ${title}`, bold: true, size: 26, color: clr.text })],
  });
}

/** 節の前に引く区切り線 */
function sectionDivider(clr: DocxColors, keepNext = false): Paragraph {
  return new Paragraph({
    keepNext,
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: clr.line } },
    spacing: { before: 300 },
    children: [],
  });
}

/** 表題と、担当者・病棟・実施日時。サンプルは表題に【サンプル】を付ける */
export function buildCoverSection(roundData: RoundData, clr: DocxColors, isSample = false): Paragraph[] {
  return [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      children: [new TextRun({ text: reportTitle(isSample), bold: true, size: 32, color: clr.text })],
    }),
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({ text: '担当者: ', bold: true, color: clr.textMuted }),
        new TextRun({ text: roundData.inspectorName, color: clr.text }),
        new TextRun('　'),
        new TextRun({ text: '病棟: ', bold: true, color: clr.textMuted }),
        new TextRun({ text: roundData.wardName || '—', color: clr.text }),
        new TextRun('　'),
        new TextRun({ text: '実施日時: ', bold: true, color: clr.textMuted }),
        new TextRun({ text: roundData.startTime, color: clr.text }),
      ],
    }),
    new Paragraph({
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: clr.primary } },
      spacing: { after: 300 },
      children: [],
    }),
  ];
}

/** チェックリスト表の列幅（ジャンル・チェック項目・評価） */
const CHECKLIST_COL_WIDTHS = [1300, 7126, 600];
/** With the confirm column (ジャンル・チェック項目・評価・確認); the two rating columns fit "12月17日" in 8 pt */
const CHECKLIST_CONFIRM_COL_WIDTHS = [1300, 5726, 1000, 1000];

/** The round's date as "12月17日" for the rating column's heading; null when its start time cannot be read */
export function roundDateLabel(startTime: string): string | null {
  const date = parseStartDate(startTime);
  return date ? `${date.getMonth() + 1}月${date.getDate()}日` : null;
}

/** Blank month and day the ICT writes the confirmation date in */
export const CONFIRM_DATE_BLANK = '　月　日';

/** center: centred; dateLine: a date line above the heading, for the two rating columns */
function checklistHeaderCell(text: string, width: number, clr: DocxColors, { center = false, dateLine }: { center?: boolean; dateLine?: string } = {}): TableCell {
  const run = new TextRun({ text, bold: true, size: 18, color: clr.primary });
  const align = center ? { alignment: AlignmentType.CENTER } : {};
  const date = dateLine === undefined ? [] : [new Paragraph({ ...align, children: [new TextRun({ text: dateLine, size: 16, color: clr.primary })] })];
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: { type: ShadingType.SOLID, color: clr.primaryLt, fill: clr.primaryLt },
    children: [...date, new Paragraph({ ...align, children: [run] })],
  });
}

function checklistBodyCell(width: number, paragraph: Paragraph): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: { type: ShadingType.SOLID, color: 'FFFFFF', fill: 'FFFFFF' },
    children: [paragraph],
  });
}

interface ChecklistRowContent {
  categoryName: string;
  description: string;
  rating: Rating | undefined;
}

/** チェックリスト表の1行。未評価の項目は「—」を薄い色で出す. widths: CHECKLIST_COL_WIDTHS, or CHECKLIST_CONFIRM_COL_WIDTHS for a row with the blank confirm cell */
function checklistRow({ categoryName, description, rating }: ChecklistRowContent, clr: DocxColors, widths: number[]): TableRow {
  const text = ratingText(rating);
  const ratingColor = rating ? RATING_HEX[rating] : clr.textFaint;
  const [catW, itemW, ratingW, confirmW] = widths;
  return new TableRow({
    children: [
      checklistBodyCell(catW, new Paragraph({ children: [new TextRun({ text: categoryName, size: 18, color: clr.textMuted })] })),
      checklistBodyCell(itemW, new Paragraph({ children: [new TextRun({ text: description, size: 18, color: clr.text })] })),
      checklistBodyCell(ratingW, new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text, bold: true, size: 22, color: ratingColor })],
      })),
      // Left blank for the ICT to write the rating at the confirmation
      ...(confirmW === undefined ? [] : [checklistBodyCell(confirmW, new Paragraph({ children: [] }))]),
    ],
  });
}

/**
 * 1. チェックリスト: 全項目と評価の表. With the confirmation columns (reportHasConfirm), the rating column is headed with
 * the round's date and a blank confirm column follows it, for the ICT to write the rating when it checks the improvement.
 */
export function buildChecklistSection(roundData: RoundData, categories: ChecklistCategory[], clr: DocxColors): (Paragraph | Table)[] {
  const confirm = reportHasConfirm(roundData);
  const widths = confirm ? CHECKLIST_CONFIRM_COL_WIDTHS : CHECKLIST_COL_WIDTHS;
  const [catW, itemW, ratingW, confirmW] = widths;
  const header = new TableRow({
    children: [
      checklistHeaderCell('ジャンル', catW, clr),
      checklistHeaderCell('チェック項目', itemW, clr),
      checklistHeaderCell('評価', ratingW, clr, { center: true, dateLine: confirm ? roundDateLabel(roundData.startTime) ?? CONFIRM_DATE_BLANK : undefined }),
      ...(confirm ? [checklistHeaderCell('確認', confirmW, clr, { center: true, dateLine: CONFIRM_DATE_BLANK })] : []),
    ],
  });
  const rows = categories.flatMap((cat) =>
    cat.items.map((item) => {
      const result = roundData.checklistResults.find((r) => r.itemId === item.id);
      return checklistRow({ categoryName: cat.category, description: item.description, rating: result?.rating }, clr, widths);
    }),
  );
  return [
    sectionHeading('1', 'チェックリスト', clr),
    ratingLegendParagraph(clr),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: widths, rows: [header, ...rows] }),
    new Paragraph({ spacing: { after: 160 }, children: [] }),
  ];
}

/** 2. 写真記録とICTコメント: 写真が1枚も無ければ節ごと出さない */
export function buildPhotoSection(roundData: RoundData, categories: ChecklistCategory[], clr: DocxColors): (Paragraph | Table)[] {
  const itemPhotosExist = roundData.checklistResults.some((r) => r.photos.length > 0);
  const generalPhotosExist = roundData.generalPhotos.length > 0;
  if (!itemPhotosExist && !generalPhotosExist) return [];
  return [
    sectionDivider(clr),
    sectionHeading('2', '写真記録とICTコメント', clr),
    ...buildPhotoTables(collectPhotoEntries(roundData, categories), clr),
  ];
}

/** 3. 総評: 行ごとに段落にする */
export function buildEvaluationSection(overallEvaluation: string, clr: DocxColors): Paragraph[] {
  const body = overallEvaluation.trim()
    ? overallEvaluation.split('\n').map((line) => new Paragraph({
      spacing: { after: 80 },
      children: [new TextRun({ text: line, size: 22, color: clr.text })],
    }))
    // 未記載の総評は、出力後に Word で書き込めるよう空の段落を1つ置く
    : [new Paragraph({ spacing: { after: 80 }, children: [] })];
  return [sectionDivider(clr), sectionHeading('3', '総評', clr), ...body];
}

/** Note under section 4: when to hand the improvement plan to the ICT. Without a valid due date the month and day are left blank. */
export function improvementNote(dueDate?: string): string {
  const due = formatDueDate(dueDate) ?? '　　月　　日';
  return `（改善策を記載し、${due}までに ICT へ提出）`;
}

/** Height of the box the department writes in: at least 3.5 cm (1984 twips); it grows as text is written in Word. */
const IMPROVEMENT_BOX_MIN_H = 1984;

/**
 * 4. 部署担当者の改善策: the note and one empty box the department fills in.
 * The divider, heading and note keep with the box, and the box never splits, so the section stays on one page.
 */
export function buildImprovementSection(clr: DocxColors, dueDate?: string, request?: string): (Paragraph | Table)[] {
  return [
    sectionDivider(clr, true),
    sectionHeading('4', '部署担当者の改善策', clr, true),
    new Paragraph({ keepNext: true, spacing: { after: 80 }, children: [new TextRun({ text: improvementNote(dueDate), size: 22, color: clr.text })] }),
    // The ICT's request, between the note and the box
    ...(request ? [new Paragraph({ keepNext: true, spacing: { after: 80 }, children: [new TextRun({ text: request, bold: true, size: 22, color: clr.text })] })] : []),
    new Table({
      width: { size: PORTRAIT_CONTENT_W, type: WidthType.DXA },
      columnWidths: [PORTRAIT_CONTENT_W],
      layout: TableLayoutType.FIXED,
      rows: [
        new TableRow({
          height: { value: IMPROVEMENT_BOX_MIN_H, rule: HeightRule.ATLEAST },
          cantSplit: true,
          children: [new TableCell({ width: { size: PORTRAIT_CONTENT_W, type: WidthType.DXA }, children: [new Paragraph({ children: [] })] })],
        }),
      ],
    }),
  ];
}

/** 5. 改善策および確認: the table filled in by hand (docxConfirm), with its divider and heading kept with it */
export function buildConfirmSection(clr: DocxColors): (Paragraph | Table)[] {
  return [sectionDivider(clr, true), sectionHeading('5', '改善策および確認', clr, true), buildConfirmTable(clr)];
}

export async function buildDocxBlob(roundData: RoundData, categories: ChecklistCategory[], isSample = false): Promise<Blob> {
  const clr = getDocxColors();
  const children: (Paragraph | Table)[] = [
    ...buildCoverSection(roundData, clr, isSample),
    ...buildChecklistSection(roundData, categories, clr),
    ...buildPhotoSection(roundData, categories, clr),
    ...buildEvaluationSection(roundData.overallEvaluation, clr),
    ...(roundData.improvementHidden ? [] : buildImprovementSection(clr, roundData.improvementDueDate, roundData.improvementRequest)),
    ...(reportHasConfirm(roundData) ? buildConfirmSection(clr) : []),
  ];
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}
