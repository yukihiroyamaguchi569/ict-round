import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { RoundData } from './types';
import { parseStartDate, setImprovementConfirm, setImprovementDueDate, setImprovementHidden, setImprovementRequest } from './roundData';
import { daysUntilDate, localDateAfterDays } from './localDate';
import { DEFAULT_DUE_DAYS, parseDueDays, rememberImprovementDefault } from './improvementDefaults';
import { trackEvent } from './analytics';

/** Which control of the section 4 card was changed; the value chosen is never sent */
type SettingItem = 'include' | 'due_days' | 'due_date' | 'ict_request' | 'confirm';

/** The days field for an opened round: its due date's days after its own date when 1-365, else blank. */
export function dueDaysTextFor(round: RoundData): string {
  const start = parseStartDate(round.startTime);
  const days = start && daysUntilDate(start, round.improvementDueDate);
  return days && parseDueDays(String(days)) === days ? String(days) : '';
}

/** The round's due date `days` after the round's own date (today when it cannot be read); none when days is null. */
export function dueDateFor(round: RoundData, days: number | null, today: Date): string {
  if (days === null) return '';
  return localDateAfterDays(parseStartDate(round.startTime) ?? today, days);
}

/**
 * The edits of the section 4 card of the round in progress: whether it is left out, the ICT's request, the
 * confirmation columns and the "[ n ] 日後" field (which sets this round's due date) are also remembered for the next round, except on the
 * sample; the due date itself is not. Text the field does not accept changes nothing else. Changing the date
 * refills the field with the new date's days after the round and remembers them like typed days.
 * A change the user makes records improvement_setting_change with the item only, once per item and opened round.
 */
export function useImprovementSettings(roundData: RoundData, setRoundData: Dispatch<SetStateAction<RoundData>>, isSample: boolean) {
  const [text, setText] = useState(String(DEFAULT_DUE_DAYS));
  // Items already recorded for the round opened last
  const recordedRef = useRef(new Set<SettingItem>());
  // The days last accepted or remembered (null: blank), from the field or a changed date; compared instead of the field's text
  const acceptedDaysRef = useRef<number | null>(DEFAULT_DUE_DAYS);
  const remember = !isSample;
  // Called from the event handlers, never inside a state updater, so StrictMode cannot send it twice
  const record = (item: SettingItem, changed: boolean) => {
    if (!changed || recordedRef.current.has(item)) return;
    recordedRef.current.add(item);
    trackEvent('improvement_setting_change', { item, sample: isSample });
  };
  return {
    changeImprovementHidden: (hidden: boolean) => {
      record('include', (roundData.improvementHidden === true) !== hidden);
      setRoundData((prev) => setImprovementHidden(prev, hidden));
      if (remember) rememberImprovementDefault({ hidden });
    },
    changeImprovementRequest: (request: string) => {
      record('ict_request', (roundData.improvementRequest ?? '') !== request);
      setRoundData((prev) => setImprovementRequest(prev, request));
      if (remember) rememberImprovementDefault({ request });
    },
    changeImprovementConfirm: (confirm: boolean) => {
      record('confirm', (roundData.improvementConfirm === true) !== confirm);
      setRoundData((prev) => setImprovementConfirm(prev, confirm));
      if (remember) rememberImprovementDefault({ confirm });
    },
    /**
     * Also refills the days field from the new date and remembers those days, as typing them would; a cleared
     * date counts as a blank field. A date the days cannot express (not 1-365 days after the round) blanks the
     * field and leaves the remembered days alone.
     */
    changeImprovementDueDate: (date: string) => {
      record('due_date', (roundData.improvementDueDate ?? '') !== date);
      const daysText = dueDaysTextFor(setImprovementDueDate(roundData, date));
      setText(daysText);
      setRoundData((prev) => setImprovementDueDate(prev, date));
      if (date && !daysText) return;
      const days = parseDueDays(daysText) ?? null;
      acceptedDaysRef.current = days;
      if (remember) rememberImprovementDefault({ dueDays: days });
    },
    dueDaysText: text,
    /** For a newly opened round: fills the field from its own due date, and lets each item be recorded again. */
    resetDueDays: (round: RoundData) => {
      const opened = dueDaysTextFor(round);
      setText(opened);
      acceptedDaysRef.current = parseDueDays(opened) ?? null;
      recordedRef.current = new Set();
    },
    changeImprovementDueDays: (next: string) => {
      setText(next);
      const days = parseDueDays(next);
      if (days === undefined) return;
      const now = new Date();
      // A change of the date, or of the days remembered even where the date stays the same
      const dateChanged = (roundData.improvementDueDate ?? '') !== dueDateFor(roundData, days, now);
      record('due_days', dateChanged || days !== acceptedDaysRef.current);
      acceptedDaysRef.current = days;
      setRoundData((prev) => setImprovementDueDate(prev, dueDateFor(prev, days, now)));
      if (remember) rememberImprovementDefault({ dueDays: days });
    },
  };
}
