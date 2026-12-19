import { useState, useEffect } from 'react';
import type { SavedChecklist, ChecklistCategory } from './types';
import {
  ChecklistImportError,
  buildImportedChecklist,
  checklistFileType,
  checklistImportFailureReason,
  checklistNameFromCsv,
  readChecklistFile,
  type ChecklistFileType,
} from './checklistImport';
import { newLocalId } from './localId';
import { trackEvent } from './analytics';

/** Shown for any failure other than a ChecklistImportError (the file itself unreadable, the reader not loaded), so no browser or library message reaches the screen */
const READ_FAILED_MESSAGE = 'ファイルを読み込めませんでした。もう一度選んでください。';

/** Reading a chosen CSV / .xlsx file into a preview, and saving it as a new checklist. */
export function useChecklistImport(onSave: (checklist: SavedChecklist) => void) {
  // autoFilled: the name came from the chosen file and has not been edited since
  const [nameField, setNameField] = useState({ value: '', autoFilled: false });
  const [preview, setPreview] = useState<ChecklistCategory[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileType, setFileType] = useState<ChecklistFileType>('csv');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    trackEvent('checklist_import_open');
  }, []);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setPreview(null);
    setLoading(true);
    setFileName(file.name);
    const type = checklistFileType(file.name);
    setFileType(type);

    try {
      const categories = await readChecklistFile(file, type);
      // A CSV sent from another device carries its name; offer it unless the user typed a name
      const sentName = type === 'csv' ? checklistNameFromCsv(await file.text()) : '';
      setPreview(categories);
      setNameField((current) =>
        current.autoFilled || !current.value.trim() ? { value: sentName, autoFilled: sentName !== '' } : current
      );
    } catch (err) {
      trackEvent('checklist_import_error', { file_type: type, reason: checklistImportFailureReason(err) });
      setError(err instanceof ChecklistImportError ? err.message : READ_FAILED_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = () => {
    if (!preview) return;
    onSave(buildImportedChecklist({ typedName: nameField.value, fileName, categories: preview }, newLocalId(), new Date().toISOString()));
    trackEvent('checklist_import_success', { file_type: fileType });
  };

  const setName = (value: string) => setNameField({ value, autoFilled: false });

  return { name: nameField.value, setName, preview, fileName, error, loading, handleFile, handleSave };
}
