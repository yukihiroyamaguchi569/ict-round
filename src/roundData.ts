import type { Photo, Rating, RoundData, SavedChecklist, SavedRound } from './types';
import type { ImageSize } from './photoImage';

// Pure updates of the round being recorded. Each returns a new RoundData and leaves the input untouched.

export const EMPTY_ROUND: RoundData = {
  inspectorName: '',
  wardName: '',
  startTime: '',
  checklistResults: [],
  generalPhotos: [],
  overallEvaluation: '',
};

/** Round start time as shown in the report, e.g. "2026/10/06 07:00" (device time zone). */
export function formatStartTime(date: Date): string {
  return date.toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** The device-local date of a start time made by formatStartTime ("2026/10/06 07:00"); null when it cannot be read. */
export function parseStartDate(startTime: string): Date | null {
  const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(startTime);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** A fresh round with every item of the checklist unrated. */
export function createRound(
  checklist: SavedChecklist,
  inspectorName: string,
  wardName: string,
  startTime: string
): RoundData {
  return {
    inspectorName,
    wardName,
    startTime,
    checklistResults: checklist.categories.flatMap((cat) =>
      cat.items.map((item) => ({ itemId: item.id, rating: null, photos: [] }))
    ),
    generalPhotos: [],
    overallEvaluation: '',
    checklistName: checklist.name,
  };
}

export function setRating(round: RoundData, itemId: string, rating: Rating): RoundData {
  return {
    ...round,
    checklistResults: round.checklistResults.map((r) => (r.itemId === itemId ? { ...r, rating } : r)),
  };
}

/** Adds the photo to the item when itemId is given, otherwise to the general photos. */
export function addPhoto(round: RoundData, photo: Photo, itemId?: string): RoundData {
  if (itemId) {
    return {
      ...round,
      checklistResults: round.checklistResults.map((r) =>
        r.itemId === itemId ? { ...r, photos: [...r.photos, photo] } : r
      ),
    };
  }
  return { ...round, generalPhotos: [...round.generalPhotos, photo] };
}

/** A new photo. The timestamp is the device's local time, e.g. "2026/10/6 9:05:03"; the comment is trimmed. */
export function buildPhoto(
  draft: { dataUrl: string; comment: string; size: ImageSize | null },
  id: string,
  addedAt: Date
): Photo {
  return {
    id,
    dataUrl: draft.dataUrl,
    comment: draft.comment.trim(),
    timestamp: addedAt.toLocaleString('ja-JP'),
    width: draft.size?.width,
    height: draft.size?.height,
  };
}

export function deleteItemPhoto(round: RoundData, itemId: string, photoId: string): RoundData {
  return {
    ...round,
    checklistResults: round.checklistResults.map((r) =>
      r.itemId === itemId ? { ...r, photos: r.photos.filter((p) => p.id !== photoId) } : r
    ),
  };
}

export function deleteGeneralPhoto(round: RoundData, photoId: string): RoundData {
  return { ...round, generalPhotos: round.generalPhotos.filter((p) => p.id !== photoId) };
}

export function setEvaluation(round: RoundData, overallEvaluation: string): RoundData {
  return { ...round, overallEvaluation };
}

/** An empty date removes the field, so clearing it brings the round back to how it was opened. */
export function setImprovementDueDate(round: RoundData, date: string): RoundData {
  // The same date is no change, so the round stays the very object it was.
  if ((round.improvementDueDate ?? '') === date) return round;
  const next: RoundData = { ...round, improvementDueDate: date };
  if (!date) delete next.improvementDueDate;
  return next;
}

/** Including section 4 removes the field, so switching it back brings the round back to how it was opened. */
export function setImprovementHidden(round: RoundData, hidden: boolean): RoundData {
  const next: RoundData = { ...round, improvementHidden: true };
  if (!hidden) delete next.improvementHidden;
  return next;
}

/** Turning the confirmation columns off removes the field, so switching it back brings the round back to how it was opened. */
export function setImprovementConfirm(round: RoundData, confirm: boolean): RoundData {
  const next: RoundData = { ...round, improvementConfirm: true };
  if (!confirm) delete next.improvementConfirm;
  return next;
}

/** Whether the report carries the confirmation columns: only with section 4 included and the setting on. Shared by the .docx and the preview. */
export function reportHasConfirm(round: RoundData): boolean {
  return !round.improvementHidden && round.improvementConfirm === true;
}

/** The requests the ICT can choose to show in section 4, word for word */
export const IMPROVEMENT_REQUESTS = [
  '部署の改善策を記入して下さい',
  '次回ラウンドまでに改善してください',
  '早急に改善が必要です。ICTが介入します。',
] as const;

/** An empty request removes the field, so choosing none brings the round back to how it was opened. */
export function setImprovementRequest(round: RoundData, request: string): RoundData {
  const next: RoundData = { ...round, improvementRequest: request };
  if (!request) delete next.improvementRequest;
  return next;
}

export function setInspectorName(round: RoundData, inspectorName: string): RoundData {
  return { ...round, inspectorName };
}

/** Title shown in the saved round list: "name / ward（start time）", without the ward part when it is empty. */
export function savedRoundTitle(round: RoundData): string {
  return round.inspectorName + (round.wardName ? ` / ${round.wardName}` : '') + `（${round.startTime}）`;
}

export function buildSavedRound(id: string, roundData: RoundData, checklistId: string, savedAt: string): SavedRound {
  return { id, title: savedRoundTitle(roundData), savedAt, version: 1, checklistId, roundData };
}

export type SaveErrorReason = 'quota' | 'other';

/** Whether a failed save ran out of storage ('quota') or failed for another reason. */
export function saveErrorReason(err: unknown): SaveErrorReason {
  const quotaExceeded =
    err instanceof DOMException && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
  return quotaExceeded ? 'quota' : 'other';
}

/** Message for a failed save; running out of storage gets advice on freeing space. */
export function saveErrorMessage(err: unknown): string {
  return saveErrorReason(err) === 'quota'
    ? '保存容量の上限に達したため保存できませんでした。写真の枚数を減らすか、「保存済みラウンド」から不要なデータを削除してください。'
    : '保存に失敗しました。しばらくしてからもう一度お試しください。';
}

/**
 * Message for a failed save of a round in progress: the input is still on screen,
 * so it points to exporting the report before closing the app or leaving the round.
 */
export function roundSaveErrorMessage(reason: SaveErrorReason): string {
  return reason === 'quota'
    ? '保存容量の上限に達したため、この端末に保存できませんでした。\n\n' +
        '入力した内容は、まだ画面に残っています。アプリを閉じたり開始画面に戻ったりする前に、「レポート」ボタンから Word に出力してください。写真もコメントも残ります。\n\n' +
        '空きを増やすには、このラウンドの写真を減らすか、レポートを出力したあとで、開始画面の「保存済みラウンド」から古いラウンドを削除してください。'
    : '保存に失敗しました。しばらくしてからもう一度お試しください。\n\n' +
        '入力した内容は、まだ画面に残っています。アプリを閉じたり開始画面に戻ったりする前に、「レポート」ボタンから Word に出力しておくと、写真もコメントも残ります。';
}
