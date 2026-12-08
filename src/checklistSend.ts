import { saveAs } from 'file-saver';
import type { SavedChecklist } from './types';
import { checklistFileName, checklistToCsv } from './checklistExport';
import { localDateString } from './localDate';
import { trackEvent } from './analytics';

// A second share() while the sheet is open fails with InvalidStateError, which would fall back to a download
let sharing = false;

function download(file: File): void {
  saveAs(file, file.name);
  trackEvent('checklist_send', { method: 'download' });
}

/**
 * Sends a checklist to another device as one CSV file: the OS share sheet (AirDrop, mail, ...) where
 * files can be shared, otherwise a download. Only the method is recorded, never the checklist itself.
 */
export function sendChecklist(checklist: SavedChecklist): void {
  if (sharing) return;
  // eslint-disable-next-line sonarjs/pseudo-random -- filename suffix only to avoid collisions, not security-sensitive
  const suffix = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  // No type, same as the report file: the OS infers it from the extension
  const file = new File([checklistToCsv(checklist)], checklistFileName(localDateString(), suffix));

  if (typeof navigator.share !== 'function' || !navigator.canShare?.({ files: [file] })) {
    download(file);
    return;
  }

  // iOS closes the share sheet unless share() runs right after the tap, so no await before it
  sharing = true;
  navigator.share({
    title: 'めぐる君のチェックリスト',
    text: `めぐる君のチェックリスト「${checklist.name}」です。めぐる君の「新しいチェックリストを追加する」→「ファイルから取り込む」で読み込めます。`,
    files: [file],
  }).then(() => {
    trackEvent('checklist_send', { method: 'share' });
  }).catch((err: unknown) => {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    console.error('共有エラー:', err);
    download(file);
  }).finally(() => {
    sharing = false;
  });
}
