import type { RoundData } from './types';
import { parseStartDate } from './roundData';
import { daysUntilDate, formatDueDate } from './localDate';

/** The section 4 settings of an exported report, as sent with round_export: only these coarse values, never the due date, other day counts or the request text. */
export type ImprovementExportParams =
  | { improvement: 'out' }
  | { improvement: 'in'; due_days: 'none' | '3' | '7' | 'other'; ict_request: 'selected' | 'none' };

/**
 * How the report's section 4 was set: left out, or in with the due date's days after the round
 * (none when the report shows no date; other for any other count or an unreadable round date) and whether a request was chosen.
 */
export function improvementExportParams(round: RoundData): ImprovementExportParams {
  if (round.improvementHidden) return { improvement: 'out' };
  return { improvement: 'in', due_days: dueDaysBucket(round), ict_request: round.improvementRequest ? 'selected' : 'none' };
}

function dueDaysBucket(round: RoundData): 'none' | '3' | '7' | 'other' {
  // The report leaves the month and day blank for a value formatDueDate cannot read.
  if (formatDueDate(round.improvementDueDate) === null) return 'none';
  const start = parseStartDate(round.startTime);
  const days = start ? daysUntilDate(start, round.improvementDueDate) : null;
  if (days === 3) return '3';
  if (days === 7) return '7';
  return 'other';
}
