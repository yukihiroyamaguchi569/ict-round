import { useCallback, useId, useRef, useState } from 'react';
import type { RoundData } from '../types';
import { IMPROVEMENT_REQUESTS } from '../roundData';
import { parseDueDays } from '../improvementDefaults';
import ConfirmSampleDialog from './ConfirmSampleDialog';

/** Edits of section 4 (部署担当者の改善策) of the round in progress */
export interface ImprovementEdits {
  /** YYYY-MM-DD; '' when cleared */
  changeImprovementDueDate: (date: string) => void;
  /** Section 4 left out of the report (true) or included (false) */
  changeImprovementHidden: (hidden: boolean) => void;
  /** '' when none is chosen */
  changeImprovementRequest: (request: string) => void;
  /** The report carries the confirmation columns (true) or not (false) */
  changeImprovementConfirm: (confirm: boolean) => void;
  /** Text of the "[ n ] 日後" field */
  dueDaysText: string;
  /** Sets the due date that many days after the round when accepted (1-365, or blank for none) */
  changeImprovementDueDays: (text: string) => void;
}

const DAY_PRESETS = [3, 7];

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

/** "[ n ] 日後" and the 3 / 7 day buttons below the due date: how many days after the round it is due */
function DueDaysRow({ id, edits }: { id: string; edits: ImprovementEdits }) {
  return (
    <div className="flex items-center gap-2 mt-2">
      <label htmlFor={id} className="sr-only">提出期限をラウンドの何日後にするか</label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={edits.dueDaysText}
        onChange={(e) => edits.changeImprovementDueDays(e.target.value)}
        className="w-16 px-2 py-2 text-base text-center rounded-t border-2 border-line bg-surface text-text focus:border-primary focus:outline-none"
      />
      <span className="text-base text-text">日後</span>
      {DAY_PRESETS.map((days) => (
        <button
          key={days}
          type="button"
          aria-pressed={parseDueDays(edits.dueDaysText) === days}
          onClick={() => edits.changeImprovementDueDays(String(days))}
          className="h-10 px-3 rounded-t border-2 border-line text-sm font-bold text-text-muted aria-pressed:border-primary aria-pressed:bg-primary-light aria-pressed:text-primary"
        >
          {days}日後
        </button>
      ))}
    </div>
  );
}

/** "監査用の確認欄を付ける": whether the report carries the blank columns for the audit's confirmation, with what it adds and a sample of it */
function ConfirmRow({ id, roundData, edits }: { id: string } & Props) {
  const [sampleOpen, setSampleOpen] = useState(false);
  const sampleButtonRef = useRef<HTMLButtonElement>(null);
  const closeSample = useCallback(() => setSampleOpen(false), []);
  return (
    <div className="mt-4">
      <div className="flex items-center gap-2 pr-2 rounded-t border-2 border-line has-[:checked]:border-primary has-[:checked]:bg-primary-light">
        <label className="flex-1 flex items-start gap-3 pl-3 py-3 cursor-pointer text-base text-text">
          <input
            type="checkbox"
            checked={roundData.improvementConfirm === true}
            onChange={(e) => edits.changeImprovementConfirm(e.target.checked)}
            aria-describedby={`${id}-note`}
            className="mt-0.5 w-5 h-5 accent-[var(--t-primary)] shrink-0"
          />
          監査用の確認欄を付ける
        </label>
        {/* Outside the label, so pressing it does not toggle the checkbox */}
        <button
          ref={sampleButtonRef}
          type="button"
          aria-label="監査用の確認欄の見本を見る"
          onClick={() => setSampleOpen(true)}
          className="shrink-0 h-10 px-3 rounded-t border-2 border-line bg-surface text-sm font-bold text-primary"
        >
          見本
        </button>
      </div>
      <p id={`${id}-note`} className="mt-2 text-sm text-text-muted">チェック表に「確認」の列が、最後に「5 改善策および確認」の表が付きます</p>
      {sampleOpen && <ConfirmSampleDialog triggerRef={sampleButtonRef} onClose={closeSample} />}
    </div>
  );
}

/** Card on the evaluation tab: whether section 4 goes into the report, and its due date, the ICT's request and the confirmation columns while it does. */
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
          <DueDaysRow id={`${id}-days`} edits={edits} />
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
      {!hidden && <ConfirmRow id={`${id}-confirm`} roundData={roundData} edits={edits} />}
    </section>
  );
}
