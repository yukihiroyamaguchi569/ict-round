import { useId } from 'react';
import type { Mark } from './facilityRound';

// Colors follow RatingButtons: ○ like A (green), × like C (red); "not checked" in grey.
const MARKS: { value: Mark; label: string; color: string; className: string }[] = [
  { value: 'ok', label: '○', color: '#059669', className: 'flex-1 text-2xl font-extrabold' },
  { value: 'ng', label: '×', color: '#DC2626', className: 'flex-1 text-2xl font-extrabold' },
  { value: 'skip', label: '確認なし', color: '#6B7280', className: 'w-20 shrink-0 text-sm font-bold' },
];

interface Props {
  /** Item text; names the button group for screen readers. */
  itemText: string;
  value: Mark | undefined;
  /** Called with the pressed mark; the caller clears it when it is pressed again. */
  onPress: (mark: Mark) => void;
  /** The cell has photos, so its mark cannot change; the buttons are disabled with a note saying why. */
  locked?: boolean;
}

/** ○ / × / 確認なし buttons of one cell, large enough to press with one hand while walking. */
export default function MarkButtons({ itemText, value, onPress, locked = false }: Props) {
  const noteId = useId();
  return (
    <>
      <div role="group" aria-label={itemText} aria-describedby={locked ? noteId : undefined} className="flex items-center gap-2 mt-3">
        {MARKS.map(({ value: mark, label, color, className }) => {
          const pressed = value === mark;
          return (
            <button
              key={mark}
              type="button"
              aria-pressed={pressed}
              disabled={locked}
              onClick={() => onPress(mark)}
              className={`${className} h-14 rounded-t transition-all duration-150 active:scale-95 disabled:opacity-50 disabled:active:scale-100`}
              style={
                pressed
                  ? { backgroundColor: color, border: `2px solid ${color}`, color: '#fff', boxShadow: `0 2px 8px ${color}60` }
                  : { backgroundColor: 'transparent', border: `2px solid ${color}40`, color }
              }
            >
              {label}
            </button>
          );
        })}
      </div>
      {locked && (
        <p id={noteId} className="mt-2 text-xs text-text-muted">
          写真を消すと変えられます
        </p>
      )}
    </>
  );
}
