import type { RoundPhotoRef } from './facilityRound';
import { formatStartedAt } from './dateTimeLocal';
import { imageOf } from './useRoundPhotos';

interface Props {
  /** What the photos are of (an item's text, or the department), for the list's accessible name. */
  itemText: string;
  photos: RoundPhotoRef[];
  /** Photo id -> image; null while the images are being read. */
  photoData: Record<string, string> | null;
  /** Shows the "add photo" button; given for a cell marked ×, and for the department's own photos. */
  onAdd?: () => void;
  addLabel?: string;
  /** Opens the screen to correct the photo. */
  onEdit: (photo: RoundPhotoRef) => void;
  onDelete: (photo: RoundPhotoRef) => void;
}

/** The "add photo" button of an × cell (or of the department) and the photos already there, each pressed to correct it, with a delete button. */
export default function ItemPhotos({ itemText, photos, photoData, onAdd, addLabel = '写真を追加', onEdit, onDelete }: Props) {
  return (
    <div className="mt-3 space-y-3">
      {photos.length > 0 && (
        <ul aria-label={`${itemText} の写真`} className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {photos.map((photo, index) => (
            <li key={photo.id} className="rounded-xl border border-line overflow-hidden bg-base">
              <button
                type="button"
                onClick={() => onEdit(photo)}
                // The image being replaced has to be known first.
                disabled={photoData === null}
                aria-label={editLabel(index + 1, photo.comment)}
                className="relative block w-full text-left hover:opacity-80 transition-opacity"
              >
                <PhotoImage dataUrl={imageOf(photoData, photo.id)} />
                <span className="absolute top-2 right-2 rounded-full bg-surface border border-line px-2.5 py-1 text-xs font-bold text-primary">直す</span>
                {photo.comment && <span className="block px-3 pt-2 text-sm text-text leading-relaxed break-words">{photo.comment}</span>}
              </button>
              <div className="px-3 py-2 space-y-1">
                <p className="text-[11px] text-text-faint">{formatStartedAt(photo.takenAt)}</p>
                <button
                  type="button"
                  onClick={() => onDelete(photo)}
                  aria-label={`写真 ${index + 1} を削除`}
                  className="w-full py-2 rounded-lg text-xs font-bold text-danger border border-line hover:border-danger transition-colors"
                >
                  削除
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {onAdd && (
        <button type="button" onClick={onAdd} className="btn-primary w-full py-3 text-sm font-bold">
          {addLabel}
        </button>
      )}
    </div>
  );
}

/** The accessible name replaces the button's content, so it carries the comment too. */
function editLabel(number: number, comment: string): string {
  const label = `写真 ${number} を直す`;
  return comment ? `${label}（${comment}）` : label;
}

/** The image; a frame saying so when it could not be read (undefined), or while it is being read (null). */
function PhotoImage({ dataUrl }: { dataUrl: string | null | undefined }) {
  if (dataUrl) return <img src={dataUrl} alt="" className="w-full h-28 object-cover" />;
  return (
    <span className="w-full h-28 flex items-center justify-center bg-base-deep px-2 text-center text-xs text-text-muted">
      {dataUrl === null ? '読み込み中...' : '写真を読めませんでした'}
    </span>
  );
}

interface DeleteDialogProps {
  onConfirm: () => void;
  onCancel: () => void;
}

/** On-screen confirmation before deleting one photo. */
export function PhotoDeleteDialog({ onConfirm, onCancel }: DeleteDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-text/40 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-photo-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
        }}
        className="bg-surface w-full max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4"
      >
        <div>
          <h2 id="delete-photo-title" className="text-base font-bold text-text">
            この写真を削除しますか？
          </h2>
          <p className="mt-1 text-sm text-text-muted leading-relaxed">写真とそのコメントが消え、元に戻せません。</p>
        </div>
        <div className="space-y-2">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full py-3 rounded-xl text-sm font-bold text-white bg-danger transition-colors"
          >
            削除する
          </button>
          <button
            type="button"
            onClick={onCancel}
            // Focus starts on the safe choice.
            autoFocus
            className="w-full py-3 rounded-xl text-sm font-bold text-text-muted border-2 border-line hover:border-primary hover:text-primary transition-colors"
          >
            キャンセル
          </button>
        </div>
      </div>
    </div>
  );
}
