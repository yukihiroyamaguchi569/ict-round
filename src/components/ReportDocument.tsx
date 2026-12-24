import { useRef } from 'react';
import type { RoundData, ChecklistCategory } from '../types';
import { findItemById } from '../checklistData';
import { RATING_HEX, RATING_LEGEND, ratingText, reportTitle, improvementNote, roundDateLabel, CONFIRM_DATE_BLANK } from '../docx';
import { reportHasConfirm } from '../roundData';
import { CONFIRM_TABLE_HEADINGS, CONFIRM_ROWS } from '../docxConfirm';

interface Props {
  roundData: RoundData;
  categories: ChecklistCategory[];
}

/** Heading of a rating column: the date line over the label, as in the .docx; kept on one line at phone widths */
function RatingHeading({ date, label }: { date: string; label: string }) {
  return (
    <th className="text-center px-1 py-1.5 font-bold text-text-muted border border-line w-[12%] leading-tight whitespace-nowrap">
      <span className="block text-[10px] font-normal">{date}</span>
      {label}
    </th>
  );
}

/** 1. チェックリスト: 全項目と評価の表; with the confirmation columns (reportHasConfirm), the rating column carries the date and a blank confirm column follows */
function ReportChecklist({ roundData, categories }: Props) {
  const confirm = reportHasConfirm(roundData);
  return (
    <div>
      <h2 className="text-sm font-extrabold text-text mb-3 flex items-center gap-2">
        <span className="w-6 h-6 rounded-lg bg-primary text-white text-xs font-extrabold flex items-center justify-center" style={{ boxShadow: 'var(--t-btn-glow)' }}>1</span>
        チェックリスト
      </h2>
      <p className="text-[11px] text-text-muted text-right mb-1.5">{RATING_LEGEND}</p>
      <table className="w-full text-xs border-collapse rounded-t overflow-hidden">
        <thead>
          <tr className="bg-white">
            <th className="text-left px-2 py-1.5 font-bold text-text-muted border border-line w-[14%]">ジャンル</th>
            <th className="text-left px-2 py-1.5 font-bold text-text-muted border border-line">チェック項目</th>
            {confirm ? (
              <>
                <RatingHeading date={roundDateLabel(roundData.startTime) ?? CONFIRM_DATE_BLANK} label="評価" />
                <RatingHeading date={CONFIRM_DATE_BLANK} label="確認" />
              </>
            ) : (
              <th className="text-center px-2 py-1.5 font-bold text-text-muted border border-line w-[7%]">評価</th>
            )}
          </tr>
        </thead>
        <tbody>
          {categories.flatMap((cat) =>
            cat.items.map((item) => {
              const result = roundData.checklistResults.find((r) => r.itemId === item.id);
              const rating = result?.rating;
              return (
                <tr key={item.id} className="border-t border-line">
                  <td className="px-2 py-1.5 border border-line bg-white text-text-muted align-top leading-relaxed">{cat.category}</td>
                  <td className="px-2 py-1.5 border border-line text-text leading-relaxed">{item.description}</td>
                  <td className="px-2 py-1.5 border border-line text-center align-middle">
                    <span
                      className="inline-flex items-center justify-center w-7 h-7 rounded font-extrabold"
                      style={
                        rating
                          ? { backgroundColor: RATING_HEX[rating] + '22', color: RATING_HEX[rating], border: `1.5px solid ${RATING_HEX[rating]}` }
                          : { backgroundColor: 'transparent', color: 'var(--t-text-faint)' }
                      }
                    >
                      {ratingText(rating)}
                    </span>
                  </td>
                  {confirm && <td className="border border-line" />}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

/** 2. 写真記録とICTコメント: 項目の写真 → 全体写真の順 */
function ReportPhotos({ roundData, categories, totalPhotos }: Props & { totalPhotos: number }) {
  return (
    <div>
      <h2 className="text-sm font-extrabold text-text mb-3 flex items-center gap-2">
        <span className="w-6 h-6 rounded-lg bg-primary text-white text-xs font-extrabold flex items-center justify-center" style={{ boxShadow: 'var(--t-btn-glow)' }}>2</span>
        写真記録とICTコメント
        <span className="text-xs font-normal text-text-muted">（{totalPhotos}枚）</span>
      </h2>
      <div className="grid grid-cols-3 gap-2">
        {roundData.checklistResults.filter((r) => r.photos.length > 0).flatMap((result) => {
          const item = findItemById(categories, result.itemId);
          return result.photos.map((photo) => (
            <div key={photo.id} className="rounded overflow-hidden bg-base border border-line">
              <p className="px-1.5 py-1 text-[9px] font-bold text-primary truncate bg-base-deep">{item?.category}：{item?.description.slice(0, 20)}{item && item.description.length > 20 ? '…' : ''}</p>
              <img src={photo.dataUrl} alt="" className="w-full aspect-square object-contain bg-base" />
              {photo.comment && <p className="px-1.5 py-1 text-[9px] text-text-muted break-words">{photo.comment}</p>}
            </div>
          ));
        })}
        {roundData.generalPhotos.map((photo) => (
          <div key={photo.id} className="rounded overflow-hidden bg-base border border-line">
            <img src={photo.dataUrl} alt="" className="w-full aspect-square object-contain bg-base" />
            {photo.comment && <p className="px-1.5 py-1 text-[9px] text-text-muted break-words">{photo.comment}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 4. 部署担当者の改善策: the note, the ICT's request when chosen, and the empty box the department writes in */
function ReportImprovement({ roundData }: Pick<Props, 'roundData'>) {
  return (
    <div>
      <h2 className="text-sm font-extrabold text-text mb-3 flex items-center gap-2">
        <span className="w-6 h-6 rounded-lg bg-primary text-white text-xs font-extrabold flex items-center justify-center" style={{ boxShadow: 'var(--t-btn-glow)' }}>4</span>
        部署担当者の改善策
      </h2>
      <p className="text-sm text-text px-1 mb-2">{improvementNote(roundData.improvementDueDate)}</p>
      {roundData.improvementRequest && <p className="text-sm font-bold text-text px-1 mb-2">{roundData.improvementRequest}</p>}
      <div className="h-24 border border-line rounded-t" aria-hidden="true" />
    </div>
  );
}

/** Column widths of the section 5 table on screen; wider than the .docx's 15 % for 項目番号 so each heading stays on one line at phone widths */
const CONFIRM_PREVIEW_WIDTHS = ['w-[20%]', 'w-[48%]', 'w-[16%]', 'w-[16%]'];

/** 5. 改善策および確認: the heading row and the empty rows written in by hand, as in the .docx */
function ReportConfirm() {
  return (
    <div>
      <h2 className="text-sm font-extrabold text-text mb-3 flex items-center gap-2">
        <span className="w-6 h-6 rounded-lg bg-primary text-white text-xs font-extrabold flex items-center justify-center" style={{ boxShadow: 'var(--t-btn-glow)' }}>5</span>
        改善策および確認
      </h2>
      <table className="w-full text-xs border-collapse table-fixed">
        <thead>
          <tr className="bg-white">
            {CONFIRM_TABLE_HEADINGS.map((heading, i) => (
              <th key={heading} className={`px-1 py-1.5 font-bold text-text-muted border border-line whitespace-nowrap ${CONFIRM_PREVIEW_WIDTHS[i]}`}>{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: CONFIRM_ROWS }, (_, row) => (
            <tr key={row} className="h-10">
              {CONFIRM_TABLE_HEADINGS.map((heading) => <td key={heading} className="border border-line" />)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 画面上の報告書プレビュー。並びは出力する .docx と同じ */
export default function ReportDocument({ roundData, categories, isSample = false }: Props & { isSample?: boolean }) {
  const reportRef = useRef<HTMLDivElement>(null);
  const ratedCount = roundData.checklistResults.filter((r) => r.rating !== null).length;
  const totalItems = roundData.checklistResults.length;
  const totalPhotos =
    roundData.checklistResults.reduce((s, r) => s + r.photos.length, 0) +
    roundData.generalPhotos.length;

  return (
    <div ref={reportRef} className="card p-5 max-w-2xl mx-auto space-y-6">
      {/* Title */}
      <div className="text-center pb-4">
        <h1 className="text-lg font-extrabold text-text">{reportTitle(isSample)}</h1>
        <div className="w-12 h-1 bg-primary rounded-full mx-auto mt-3" />
      </div>

      {/* Meta */}
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: '担当者', value: roundData.inspectorName },
          { label: '病棟', value: roundData.wardName || '—' },
          { label: '実施日時', value: roundData.startTime },
          { label: 'チェック', value: `${ratedCount}/${totalItems}項目` },
        ].map(({ label, value }) => (
          <div key={label} className="bg-base rounded-t px-3 py-2.5">
            <p className="text-[10px] text-text-faint font-bold uppercase tracking-wider">{label}</p>
            <p className="text-sm font-bold text-text mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      {/* Section 1: Checklist */}
      <ReportChecklist roundData={roundData} categories={categories} />

      {/* Section 2: Photos */}
      {totalPhotos > 0 && <ReportPhotos roundData={roundData} categories={categories} totalPhotos={totalPhotos} />}

      {/* Section 3: Evaluation */}
      <div>
        <h2 className="text-sm font-extrabold text-text mb-3 flex items-center gap-2">
          <span className="w-6 h-6 rounded-lg bg-primary text-white text-xs font-extrabold flex items-center justify-center" style={{ boxShadow: 'var(--t-btn-glow)' }}>3</span>
          総評
        </h2>
        {roundData.overallEvaluation.trim() ? (
          <div className="bg-base rounded-t px-4 py-3">
            <p className="text-sm text-text whitespace-pre-wrap leading-relaxed">{roundData.overallEvaluation}</p>
          </div>
        ) : (
          <p className="text-sm text-text-faint italic px-1">（総評は未入力です）</p>
        )}
      </div>

      {/* Section 4: Improvement plan the department writes in after export; left out when hidden */}
      {!roundData.improvementHidden && <ReportImprovement roundData={roundData} />}

      {/* Section 5: Improvement and its confirmation, written in by hand; only with the confirmation columns */}
      {reportHasConfirm(roundData) && <ReportConfirm />}

    </div>
  );
}
