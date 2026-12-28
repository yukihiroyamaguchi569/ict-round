import { useEffect, useState } from 'react';
import type { SaveState } from './useFacilityRound';

/** A write takes only milliseconds; "保存中…" stays this long after it, so it does not just flash. */
export const SAVING_HOLD_MS = 400;

const LABELS: Record<SaveState, { text: string; className: string }> = {
  unchanged: { text: '保存済み', className: 'text-primary' },
  saved: { text: '保存しました', className: 'text-primary' },
  saving: { text: '保存中…', className: 'text-text-muted' },
  failed: { text: '保存できていません', className: 'text-danger' },
};

/**
 * Whether the round on screen is stored, in the header. "保存しました" may come late but never early.
 * Not a live region: it changes with every mark, and a failure is announced by the screen's alert.
 */
export default function SaveStatus({ state }: { state: SaveState }) {
  const [shown, setShown] = useState(state);
  const holding = state === 'saved' && shown === 'saving';
  // Set while rendering, so a change is never painted with the label of the save before it.
  if (!holding && shown !== state) setShown(state);

  useEffect(() => {
    if (!holding) return;
    const timer = setTimeout(() => setShown('saved'), SAVING_HOLD_MS);
    return () => clearTimeout(timer);
  }, [holding]);

  const { text, className } = LABELS[shown];
  return <span className={`text-xs font-bold whitespace-nowrap ${className}`}>{text}</span>;
}
