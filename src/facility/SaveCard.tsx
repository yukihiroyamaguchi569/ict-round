import { useEffect, useState } from 'react';

/** How long "保存しました" stays, as on the main app's save button. */
const SAVED_FEEDBACK_MS = 2000;

interface Props {
  /** Resolves to whether the round on screen is stored. */
  onSave: () => Promise<boolean>;
  /** The current save failure; the screen already announces it at the top, so here it is only shown. */
  saveError: string | null;
  /** A save cannot wait for the file being imported (as leaving cannot), so it is not offered meanwhile. */
  importing: boolean;
}

function buttonLabel(saving: boolean, importing: boolean): string {
  if (saving) return '保存中…';
  return importing ? '取り込み中…' : '保存';
}

/** Save button below the department list, for those unsure of the autosave: says whether the round is saved. */
export default function SaveCard({ onSave, saveError, importing }: Props) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), SAVED_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  const save = async () => {
    setSaved(false);
    setSaving(true);
    const ok = await onSave();
    setSaving(false);
    setSaved(ok);
  };

  return (
    <div className="card p-5 space-y-3">
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving || importing}
        className="btn-primary w-full py-3 text-sm font-bold disabled:opacity-50"
      >
        {buttonLabel(saving, importing)}
      </button>
      <p role="status" className="text-sm font-bold text-primary text-center min-h-5">
        {saved ? '保存しました' : ''}
      </p>
      {saveError && !saving && <p className="text-sm font-bold text-danger">{saveError}</p>}
      <p className="text-sm text-text-muted text-center">入力は自動でも保存されます。</p>
    </div>
  );
}
