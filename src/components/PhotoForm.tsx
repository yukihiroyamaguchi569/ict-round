import { useTheme } from '../ThemeContext';
import type { Photo, ChecklistCategory } from '../types';
import { findItemById } from '../checklistData';
import { usePhotoDraft, type EditedPhoto, type PhotoSource } from '../usePhotoDraft';

interface Props {
  linkedItemId?: string;
  categories: ChecklistCategory[];
  /** Given to correct a photo already added instead of adding one; onAdd then gets the corrected photo. */
  editing?: EditedPhoto;
  onAdd: (photo: Photo) => void;
  onCancel: () => void;
}

export default function PhotoForm({ linkedItemId, categories, editing, onAdd, onCancel }: Props) {
  const { theme } = useTheme();
  const { photoDataUrl, reading, canSubmit, comment, setComment, cameraInputRef, galleryInputRef, pickPhoto, handlePhoto, clearPhoto, handleSubmit } =
    usePhotoDraft(onAdd, editing);

  const linkedItem = linkedItemId ? findItemById(categories, linkedItemId) : undefined;

  return (
    <div className="min-h-screen bg-base">
      <PhotoFormHeader title={editing ? '写真を直す' : '写真を追加'} backLabel={theme.backLabel} onCancel={onCancel} />

      <form onSubmit={handleSubmit} className="animate-page px-5 py-5 space-y-4">
        {linkedItem && <LinkedItemCard description={linkedItem.description} />}

        {/* Photo */}
        <div className="card p-4">
          <label className="block text-sm font-bold text-text-muted mb-2">写真</label>
          {editing && <ReplaceablePhoto dataUrl={photoDataUrl} reading={reading} onPick={pickPhoto} />}
          {!editing && (photoDataUrl ? (
            <div className="relative animate-pop">
              <img src={photoDataUrl} alt="撮影済み" className="w-full rounded-t max-h-60 object-cover" />
              <button
                type="button"
                onClick={clearPhoto}
                className="absolute top-2.5 right-2.5 bg-text/50 backdrop-blur-sm text-white rounded-full w-8 h-8 flex items-center justify-center"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
              <div className="absolute bottom-2.5 left-2.5 bg-ok text-white text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                {theme.photoOkLabel}
              </div>
            </div>
          ) : (
            <PhotoSourceButtons onPick={pickPhoto} />
          ))}
          <PhotoFileInputs cameraRef={cameraInputRef} galleryRef={galleryInputRef} onSelect={handlePhoto} />
        </div>

        <CommentField value={comment} placeholder={theme.commentPlaceholder} onChange={setComment} />

        <button
          type="submit"
          disabled={!canSubmit}
          className="btn-primary w-full py-4 text-base font-bold"
        >
          {editing ? '保存する' : '追加する'}
        </button>
      </form>
    </div>
  );
}

function PhotoFormHeader({ title, backLabel, onCancel }: { title: string; backLabel: string; onCancel: () => void }) {
  return (
    <div className="sticky top-0 z-10 bg-surface/90 backdrop-blur-lg border-b border-line px-5 py-3.5 flex items-center justify-between">
      <button
        type="button"
        onClick={onCancel}
        className="text-text-muted text-sm font-bold hover:text-text transition-colors duration-200 flex items-center gap-1"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
        {backLabel}
      </button>
      <h2 className="text-sm font-bold text-text">{title}</h2>
      <div className="w-14" />
    </div>
  );
}

function LinkedItemCard({ description }: { description: string }) {
  return (
    <div className="card px-4 py-3 flex items-center gap-2.5">
      <div className="w-8 h-8 rounded-lg bg-primary-light flex items-center justify-center flex-shrink-0">
        <svg className="w-4 h-4 text-primary" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-text-faint font-bold uppercase tracking-wider">紐付き項目</p>
        <p className="text-xs text-text font-medium leading-tight mt-0.5 line-clamp-2">{description}</p>
      </div>
    </div>
  );
}

/** The photo being corrected, with the buttons to replace it. */
function ReplaceablePhoto({ dataUrl, reading, onPick }: { dataUrl: string; reading: boolean; onPick: (method: PhotoSource) => void }) {
  return (
    <>
      {dataUrl ? (
        <img src={dataUrl} alt="今の写真" className="w-full rounded-t max-h-60 object-cover" />
      ) : (
        <p className="rounded-t bg-base-deep py-10 text-center text-sm text-text-muted">写真を読めませんでした</p>
      )}
      <p className="text-sm text-text-muted mt-3 mb-2">{reading ? '読み込み中...' : '差し替えるときは、下から選んでください。'}</p>
      {/* One picked file at a time */}
      <div inert={reading}>
        <PhotoSourceButtons onPick={onPick} />
      </div>
    </>
  );
}

function PhotoSourceButtons({ onPick }: { onPick: (method: PhotoSource) => void }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onPick('camera')}
          className="bg-primary-light/50 border-2 border-dashed border-primary/30 rounded-t py-8 text-primary hover:bg-primary-light hover:border-primary/50 transition-all duration-200 flex flex-col items-center gap-2"
        >
          <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          <span className="text-xs font-bold">撮影</span>
        </button>
        <button
          type="button"
          onClick={() => onPick('gallery')}
          className="bg-primary-light/50 border-2 border-dashed border-primary/30 rounded-t py-8 text-primary hover:bg-primary-light hover:border-primary/50 transition-all duration-200 flex flex-col items-center gap-2"
        >
          <svg className="w-8 h-8" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span className="text-xs font-bold">ギャラリーから選択</span>
        </button>
      </div>
      <p className="text-xs text-text-faint mt-3 leading-relaxed">
        ※ 撮影ボタンでカメラが開かない場合は、端末のカメラで撮影してから「ギャラリーから選択」をご利用ください。
      </p>
    </>
  );
}

/** Hidden file inputs opened by the source buttons. */
function PhotoFileInputs({ cameraRef, galleryRef, onSelect }: {
  cameraRef: React.Ref<HTMLInputElement>;
  galleryRef: React.Ref<HTMLInputElement>;
  onSelect: (e: React.ChangeEvent<HTMLInputElement>, method: PhotoSource) => void;
}) {
  return (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => onSelect(e, 'camera')}
        className="hidden"
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        onChange={(e) => onSelect(e, 'gallery')}
        className="hidden"
      />
    </>
  );
}

function CommentField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <div className="card p-4">
      <label htmlFor="photo-comment" className="block text-sm font-bold text-text-muted mb-2">コメント</label>
      <textarea
        id="photo-comment"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={3}
        className="w-full bg-base border-2 border-line rounded-t px-4 py-3 text-base text-text placeholder:text-text-faint transition-all duration-200 resize-none"
      />
    </div>
  );
}
