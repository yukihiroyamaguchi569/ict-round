import type { ReactNode } from 'react';

interface Props {
  subtitle: string;
  /** Shows a back button labelled `backLabel` before the title. */
  onBack?: () => void;
  backLabel?: string;
  /** Keeps the back button from being used, e.g. while a save is in flight. */
  backDisabled?: boolean;
  /** Shown at the right end of the title's line; one line high at most, so the header keeps its height. */
  status?: ReactNode;
}

/** Sticky header of the facility page's screens: the page title, a subtitle, an optional back button and an optional status. */
export default function ScreenHeader({ subtitle, onBack, backLabel = 'ホームへ戻る', backDisabled = false, status }: Props) {
  const title = (
    <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-base font-extrabold text-text">施設ラウンド</h1>
        {status}
      </div>
      <p className="text-xs text-text-muted mt-0.5">{subtitle}</p>
    </div>
  );
  return (
    <div className="sticky top-0 z-10 bg-surface/90 backdrop-blur-lg border-b border-line px-5 py-3.5">
      {onBack ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            disabled={backDisabled}
            aria-label={backLabel}
            className="text-text-muted hover:text-text transition-colors p-2 -ml-2 rounded-lg disabled:opacity-30"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          {title}
        </div>
      ) : (
        title
      )}
    </div>
  );
}
