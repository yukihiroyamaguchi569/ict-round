import { useState, type Dispatch, type SetStateAction } from 'react';
import type { RoundData } from './types';
import { parseStartDate, setImprovementDueDate, setImprovementHidden, setImprovementRequest } from './roundData';
import { daysUntilDate, localDateAfterDays } from './localDate';
import { DEFAULT_DUE_DAYS, parseDueDays, rememberImprovementDefault } from './improvementDefaults';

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
 * Section 4 settings of the round in progress that this device also remembers for the next round, except on
 * the sample: whether it is left out, the ICT's request, and the "[ n ] 日後" field, whose change sets this
 * round's due date. Text the field does not accept changes nothing else.
 */
export function useImprovementSettings(setRoundData: Dispatch<SetStateAction<RoundData>>, isSample: boolean) {
  const [text, setText] = useState(String(DEFAULT_DUE_DAYS));
  const remember = !isSample;
  return {
    changeImprovementHidden: (hidden: boolean) => {
      setRoundData((prev) => setImprovementHidden(prev, hidden));
      if (remember) rememberImprovementDefault({ hidden });
    },
    changeImprovementRequest: (request: string) => {
      setRoundData((prev) => setImprovementRequest(prev, request));
      if (remember) rememberImprovementDefault({ request });
    },
    dueDaysText: text,
    /** Fills the field from the opened round's own due date. */
    resetDueDays: (round: RoundData) => setText(dueDaysTextFor(round)),
    changeImprovementDueDays: (next: string) => {
      setText(next);
      const days = parseDueDays(next);
      if (days === undefined) return;
      setRoundData((prev) => setImprovementDueDate(prev, dueDateFor(prev, days, new Date())));
      if (remember) rememberImprovementDefault({ dueDays: days });
    },
  };
}
