import { useId } from 'react';
import type { RoundData } from '../types';
import { IMPROVEMENT_REQUESTS } from '../roundData';

/** Edits of section 4 (部署担当者の改善策) of the round in progress */
export interface ImprovementEdits {
  /** YYYY-MM-DD; '' when cleared */
  changeImprovementDueDate: (date: string) => void;
  /** Section 4 left out of the report (true) or included (false) */
  changeImprovementHidden: (hidden: boolean) => void;
  /** '' when none is chosen */
  changeImprovementRequest: (request: string) => void;
}

interface Props {
  roundData: RoundData;
  edits: ImprovementEdits;
}

/** The requests to offer: the fixed ones, plus the round's own when it is not among them (an older wording), so the select shows what the report shows */
function requestChoices(current?: string): string[] {
  const choices: string[] = [...IMPROVEMENT_REQUESTS];
  if (current && !choices.includes(current)) choices.push(current);
  return choices;
}

/** Card on the evaluation tab: whether section 4 goes into the report, and its due date and the ICT's request while it does. */
export default function ImprovementCard({ roundData, edits }: Props) {
  const id = useId();
  const hidden = roundData.improvementHidden === true;

  return (
    <section className="card p-4 mt-4" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-sm font-bold text-text-muted mb-3">4 部署担当者の改善策</h3>
      <label className="flex items-start gap-3 px-3 py-3 rounded-t border-2 border-line has-[:checked]:border-primary has-[:checked]:bg-primary-light cursor-pointer text-base text-text">
        <input
          type="checkbox"
          checked={!hidden}
          onChange={(e) => edits.changeImprovementHidden(!e.target.checked)}
          className="mt-0.5 w-5 h-5 accent-[var(--t-primary)] shrink-0"
        />
        報告書に入れる
      </label>
      {!hidden && (
        <div className="mt-4">
          <label htmlFor={`${id}-due`} className="block text-sm font-bold text-text-muted mb-2">改善策の提出期限</label>
          <input
            id={`${id}-due`}
            type="date"
            value={roundData.improvementDueDate ?? ''}
            onChange={(e) => edits.changeImprovementDueDate(e.target.value)}
            className="w-full px-4 py-3 text-base rounded-t border-2 border-line bg-surface text-text focus:border-primary focus:outline-none"
          />
          <p className="text-xs text-text-faint mt-2 leading-relaxed">
            報告書の「4 部署担当者の改善策」に「○月○日までに ICT へ提出」と出ます。空欄なら日付は空けて出ます。
          </p>
        </div>
      )}
      {!hidden && (
        <div className="mt-4">
          <label htmlFor={`${id}-request`} className="block text-sm font-bold text-text-muted mb-2">ICT からの依頼</label>
          <select
            id={`${id}-request`}
            value={roundData.improvementRequest ?? ''}
            onChange={(e) => edits.changeImprovementRequest(e.target.value)}
            className="w-full px-4 py-3 text-base rounded-t border-2 border-line bg-surface text-text focus:border-primary focus:outline-none"
          >
            <option value="">選ばない</option>
            {requestChoices(roundData.improvementRequest).map((request) => (
              <option key={request} value={request}>{request}</option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}
