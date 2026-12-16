import { useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  /** The button that opened the dialog; focus goes back to it on close */
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

const SAMPLES = [
  {
    src: 'sample/confirm-columns.png',
    caption: 'チェック表に「確認」の列',
    alt: '「1 チェックリスト」の表の見本。列はジャンル・チェック項目・評価・確認の 4 つ。評価の列の見出しにはラウンドの日付が入り、右端の「確認」の列は見出しが「月 日」と「確認」で、中は空欄',
  },
  {
    src: 'sample/confirm-table.png',
    caption: '最後に「5 改善策および確認」の表',
    alt: '「5 改善策および確認」の表の見本。見出しは項目番号・部署改善案・入力者・確認者で、その下は書き込むための空の行',
  },
];

/**
 * What "監査用の確認欄を付ける" adds to the report, as pictures cut from the report preview at phone width. Rendered into document.body
 * and the rest of the page made inert while it is open; Escape or the close button closes it.
 */
export default function ConfirmSampleDialog({ triggerRef, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trigger = triggerRef.current;
    const background = [...document.body.children].filter((el) => el !== overlayRef.current && !el.hasAttribute('inert'));
    for (const el of background) el.setAttribute('inert', '');
    panelRef.current?.focus();
    return () => {
      for (const el of background) el.removeAttribute('inert');
      // After inert is lifted, so the button can take focus again
      trigger?.focus();
    };
  }, [triggerRef]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-text/40 backdrop-blur-sm">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-sample-title"
        className="bg-surface w-full max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4 flex flex-col max-h-[90dvh] focus:outline-none"
      >
        <h2 id="confirm-sample-title" className="text-base font-bold text-text">監査用の確認欄の見本</h2>
        <div tabIndex={0} className="flex-1 min-h-0 overflow-y-auto space-y-5">
          {SAMPLES.map(({ src, caption, alt }) => (
            <figure key={src} className="space-y-2">
              <figcaption className="text-sm font-bold text-text">{caption}</figcaption>
              {/* The whole width of the dialog, so both tables show to their right edge */}
              <img src={`${import.meta.env.BASE_URL}${src}`} alt={alt} className="w-full h-auto border border-line" />
            </figure>
          ))}
        </div>
        <button type="button" onClick={onClose} className="btn-primary w-full py-2.5 text-sm font-bold">
          閉じる
        </button>
      </div>
    </div>,
    document.body,
  );
}
