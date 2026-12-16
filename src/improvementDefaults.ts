import type { RoundData } from './types';
import { setImprovementHidden, setImprovementRequest } from './roundData';

// Section 4 settings this device starts new rounds with: whether the section is left out of
// the report and the ICT's request. Kept apart from the round data; the due date is never kept.
const IMPROVEMENT_DEFAULTS_KEY = 'icn-round:improvement-defaults';

export interface ImprovementDefaults {
  hidden: boolean;
  /** '' when none is chosen */
  request: string;
}

/** Days after the round's date that a new round (and the sample) is due */
export const DEFAULT_DUE_DAYS = 7;

const NONE: ImprovementDefaults = { hidden: false, request: '' };

/** The remembered settings; anything unreadable counts as not remembered. */
export function readImprovementDefaults(): ImprovementDefaults {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(IMPROVEMENT_DEFAULTS_KEY) ?? 'null');
    if (!isRecord(value)) return NONE;
    const { hidden, request } = value;
    return { hidden: hidden === true, request: typeof request === 'string' ? request : '' };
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
  try {
    if (Object.keys(stored).length === 0) localStorage.removeItem(IMPROVEMENT_DEFAULTS_KEY);
    else localStorage.setItem(IMPROVEMENT_DEFAULTS_KEY, JSON.stringify(stored));
  } catch {
    // Storage is full or unavailable; the next round simply starts from the defaults.
  }
}

/** A new round with the remembered settings applied. */
export function withImprovementDefaults(round: RoundData, defaults: ImprovementDefaults): RoundData {
  return setImprovementRequest(setImprovementHidden(round, defaults.hidden), defaults.request);
}
