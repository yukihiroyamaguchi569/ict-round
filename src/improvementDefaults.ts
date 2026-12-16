import type { RoundData } from './types';
import { setImprovementConfirm, setImprovementHidden, setImprovementRequest } from './roundData';

// Section 4 settings this device starts new rounds with: whether the section is left out of
// the report, the ICT's request, how many days after the round it is due and whether the report carries the
// confirmation columns. Kept apart from the
// round data; the due date itself is never kept.
const IMPROVEMENT_DEFAULTS_KEY = 'icn-round:improvement-defaults';

export interface ImprovementDefaults {
  hidden: boolean;
  /** '' when none is chosen */
  request: string;
  /** Days after the round's date it is due (1-365); null to start with no due date */
  dueDays: number | null;
  /** The report carries the confirmation columns */
  confirm: boolean;
}

/** Days after the round's date that a new round (and the sample) is due */
export const DEFAULT_DUE_DAYS = 7;
const MAX_DUE_DAYS = 365;

const NONE: ImprovementDefaults = { hidden: false, request: '', dueDays: DEFAULT_DUE_DAYS, confirm: false };

/** Days typed in the days field: a whole number 1-365 (full-width digits too), null when blank, undefined when not accepted. */
export function parseDueDays(text: string): number | null | undefined {
  // Full-width digits as typed with Japanese input on; the field keeps the text as typed.
  const digits = text.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (digits === '') return null;
  if (!/^\d+$/.test(digits)) return undefined;
  const days = Number(digits);
  return days >= 1 && days <= MAX_DUE_DAYS ? days : undefined;
}

/** A remembered number of days; out of range or not a whole number counts as not remembered. */
function readDueDays(value: unknown): number | null {
  if (value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_DUE_DAYS ? value : DEFAULT_DUE_DAYS;
}

/** The remembered settings; anything unreadable counts as not remembered. */
export function readImprovementDefaults(): ImprovementDefaults {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(IMPROVEMENT_DEFAULTS_KEY) ?? 'null');
    if (!isRecord(value)) return NONE;
    const { hidden, request, dueDays, confirm } = value;
    return { hidden: hidden === true, request: typeof request === 'string' ? request : '', dueDays: readDueDays(dueDays), confirm: confirm === true };
  } catch {
    // Storage unavailable or broken JSON
    return NONE;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Remembers one setting; back at its default it is forgotten, and the key goes once nothing is left. */
export function rememberImprovementDefault(change: Partial<ImprovementDefaults>): void {
  const next = { ...readImprovementDefaults(), ...change };
  const stored: Partial<ImprovementDefaults> = {};
  if (next.hidden) stored.hidden = true;
  if (next.request) stored.request = next.request;
  if (next.dueDays !== DEFAULT_DUE_DAYS) stored.dueDays = next.dueDays;
  if (next.confirm) stored.confirm = true;
  try {
    if (Object.keys(stored).length === 0) localStorage.removeItem(IMPROVEMENT_DEFAULTS_KEY);
    else localStorage.setItem(IMPROVEMENT_DEFAULTS_KEY, JSON.stringify(stored));
  } catch {
    // Storage is full or unavailable; the next round simply starts from the defaults.
  }
}

/** A new round with the remembered settings applied. */
export function withImprovementDefaults(round: RoundData, defaults: ImprovementDefaults): RoundData {
  return setImprovementConfirm(setImprovementRequest(setImprovementHidden(round, defaults.hidden), defaults.request), defaults.confirm);
}
