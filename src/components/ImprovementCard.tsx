import { useId } from 'react';
import type { RoundData } from '../types';

/** Edits of section 4 (部署担当者の改善策) of the round in progress */
export interface ImprovementEdits {
  /** YYYY-MM-DD; '' when cleared */
  changeImprovementDueDate: (date: string) => void;
}

interface Props {
  roundData: RoundData;
  edits: ImprovementEdits;
}

/** Card on the evaluation tab for section 4: its due date. */
export default function ImprovementCard({ roundData, edits }: Props) {
  const dueDateId = useId();

  return (
    <div className="card p-4 mt-4">
      <label htmlFor={dueDateId} className="block text-sm font-bold text-text-muted mb-2">改善策の提出期限</label>
      <input
        id={dueDateId}
        type="date"
        value={roundData.improvementDueDate ?? ''}
        onChange={(e) => edits.changeImprovementDueDate(e.target.value)}
        className="w-full px-4 py-3 text-base rounded-t border-2 border-line bg-surface text-text focus:border-primary focus:outline-none"
      />
      <p className="text-xs text-text-faint mt-2 leading-relaxed">
        報告書の「4 部署担当者の改善策」に「○月○日までに ICT へ提出」と出ます。空欄なら日付は空けて出ます。
      </p>
    </div>
  );
}
