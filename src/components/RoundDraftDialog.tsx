import { useEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  onRestore: () => Promise<void>;
  onDiscard: () => Promise<void>;
}

/**
 * Offers the round left unfinished on this device. Not closed by Escape: one of the two must be chosen.
 * Making the screen behind inert is the caller's job (StartScreen), as with WhatsNewDialog.
 */
export default function RoundDraftDialog({ title, onRestore, onDiscard }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const handle = (action: () => Promise<void>) => async () => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-text/40 backdrop-blur-sm">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="round-draft-title"
        className="bg-surface w-full max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4 focus:outline-none"
      >
        <div>
          <h2 id="round-draft-title" className="text-base font-bold text-text">前回のラウンドが途中です</h2>
          <p className="mt-1 text-sm font-bold text-text break-words">{title}</p>
          <p className="mt-1 text-sm text-text-muted leading-relaxed">保存していない入力が、この端末に残っています。</p>
          <p className="mt-1 text-xs text-text-muted">破棄すると元に戻せません。</p>
        </div>
        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={handle(onRestore)}
            className="w-full py-2.5 rounded-xl text-sm font-bold text-white transition-colors disabled:opacity-50"
            style={{ backgroundColor: 'var(--t-primary)' }}
          >
            続きを開く
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handle(onDiscard)}
            className="w-full py-2.5 rounded-xl text-sm font-bold text-red-600 border-2 border-line hover:border-red-300 transition-colors disabled:opacity-50"
          >
            破棄する
          </button>
        </div>
      </div>
    </div>
  );
}
