import { useRef, useState } from 'react';

/**
 * Whether a save of the round is running, and a save that does not start while one runs
 * (it then returns false without saving), so a round is never saved twice at once.
 */
export function useSaving(onSave: () => Promise<boolean>) {
  const [saving, setSaving] = useState(false);
  // Set at once, so a second press in the same tick is refused before the state renders.
  const runningRef = useRef(false);

  const save = async (): Promise<boolean> => {
    if (runningRef.current) return false;
    runningRef.current = true;
    setSaving(true);
    try {
      return await onSave();
    } finally {
      runningRef.current = false;
      setSaving(false);
    }
  };

  return { saving, save };
}
