import { useEffect, useRef, useState, type RefObject } from 'react';
import { roundProgress, type FacilityRound, type RoundPhotoRef } from './facilityRound';
import type { FacilityMember } from './facilitySettings';
import { useFacilityRound } from './useFacilityRound';
import { formatStartedAt } from './dateTimeLocal';
import ScreenHeader from './ScreenHeader';
import DepartmentList from './DepartmentList';
import SaveCard from './SaveCard';
import DepartmentScreen from './DepartmentScreen';
import OverallCard from './OverallCard';
import OverallScreen from './OverallScreen';
import ReportCard from './ReportCard';
import ReportScreen from './ReportScreen';
import UnsavedLeaveDialog from './UnsavedLeaveDialog';
import AddPhotoScreen from './AddPhotoScreen';
import { imageOf } from './useRoundPhotos';
import type { Photo } from '../types';

interface Props {
  roundId: string;
  /** Members of the settings on this device, offered on the overall screen; null when none are saved. */
  roster: FacilityMember[] | null;
  onBack: () => void;
  /** Called with the round each time it has been saved. */
  onSaved?: (round: FacilityRound) => void;
}

/** What the screen shows: the department list, the overall screen, the report, or one department. */
type View = 'list' | 'overall' | 'report' | { department: string };

/**
 * Entering one round: the list of departments, one department's ○ / × and photos, the overall comment and members,
 * or the report.
 */
export default function RoundInputScreen({ roundId, roster, onBack, onSaved }: Props) {
  const { status, round, saveError, saveNow, ...actions } = useFacilityRound(roundId, { onSaved });
  const [view, setView] = useState<View>('list');
  const { photoFor, openPhoto, editPhoto, closePhoto, photoModal, setPhotoModal } = usePhotoViews();
  const [leaving, setLeaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const listHeading = useRef<HTMLHeadingElement>(null);

  // Entering the round, or coming back to the list, starts at the list (as moving between departments does).
  useEffect(() => {
    if (status === 'ready' && view === 'list') listHeading.current?.focus();
  }, [status, view]);

  // Leaves only once the round on screen is stored; a save that failed (or fails now) is tried again first.
  const leave = async () => {
    setLeaving(true);
    const saved = await saveNow();
    setLeaving(false);
    if (saved) onBack();
    else setConfirmLeave(true);
  };
  const stay = () => {
    setConfirmLeave(false);
    // After the screen behind the dialog is no longer inert.
    setTimeout(() => listHeading.current?.focus());
  };

  if (status !== 'ready' || !round) return <RoundNotReady loading={status === 'loading'} onBack={onBack} />;

  if (photoFor) return <PhotoView photoFor={photoFor} round={round} actions={actions} onDone={closePhoto} />;

  const progress = roundProgress(round);
  const subtitle = `${formatStartedAt(round.startedAt)} ${round.themeName}（記入済み ${progress.marked} / ${progress.total}）`;

  return (
    <div className="min-h-screen bg-base">
      {/* While leaving or asking, keep the screen out of reach, so no input arrives after the last save */}
      <div inert={leaving || confirmLeave || photoModal}>
        <RoundHeader
          subtitle={subtitle}
          inList={view === 'list'}
          onLeave={() => void leave()}
          leaveDisabled={leaving || actions.importing}
          onList={() => setView('list')}
        />

        <div className="animate-page px-4 py-5 pb-16 max-w-3xl mx-auto space-y-5">
          {saveError && (
            <p role="alert" className="card p-4 border border-danger text-sm font-bold text-danger">
              {saveError}
            </p>
          )}
          {view === 'list' ? (
            <ListView round={round} heading={listHeading} onOpen={setView} onSave={saveNow} saveError={saveError} importing={actions.importing} />
          ) : (
            <OpenView view={view} round={round} roster={roster} actions={actions} onAddPhoto={openPhoto} onEditPhoto={editPhoto} onModalChange={setPhotoModal} onOpen={(department) => setView({ department })} />
          )}
        </div>
      </div>

      {confirmLeave && <UnsavedLeaveDialog onStay={stay} onLeave={onBack} />}
    </div>
  );
}

interface RoundHeaderProps {
  subtitle: string;
  /** On the list the back button leaves the round; elsewhere it goes back to the list. */
  inList: boolean;
  onLeave: () => void;
  leaveDisabled: boolean;
  onList: () => void;
}

/**
 * The header of the round. Leaving is disabled while leaving, and while a file is being imported:
 * the import is not in the save queue until the file is read, so the save before leaving could not wait for it.
 */
function RoundHeader({ subtitle, inList, onLeave, leaveDisabled, onList }: RoundHeaderProps) {
  return inList ? (
    <ScreenHeader subtitle={subtitle} onBack={onLeave} backDisabled={leaveDisabled} />
  ) : (
    <ScreenHeader subtitle={subtitle} onBack={onList} backLabel="部署の一覧へ戻る" />
  );
}

interface PhotoFor {
  department: string;
  /** None for a photo of the department itself. */
  itemId?: string;
  /** The photo being corrected; none when adding one. */
  edited?: RoundPhotoRef;
}

/**
 * What the department's photos put over the screen: the add-photo screen (the item it is for, the photo it corrects, and the way back
 * to where the department was scrolled), and whether the photo delete confirmation is open.
 */
function usePhotoViews() {
  const [photoFor, setPhotoFor] = useState<PhotoFor | null>(null);
  const [photoModal, setPhotoModal] = useState(false);
  const scrollBack = useRef<number | null>(null);

  // Runs after the department's own focus on its name, so the item the photo was for is in view again.
  useEffect(() => {
    if (photoFor !== null || scrollBack.current === null) return;
    window.scrollTo(0, scrollBack.current);
    scrollBack.current = null;
  }, [photoFor]);

  const open = (target: PhotoFor) => {
    scrollBack.current = window.scrollY;
    setPhotoFor(target);
  };
  const openPhoto = (department: string, itemId?: string) => open({ department, itemId });
  const editPhoto = (edited: RoundPhotoRef) => open({ department: edited.department, itemId: edited.itemId, edited });
  return { photoFor, openPhoto, editPhoto, closePhoto: () => setPhotoFor(null), photoModal, setPhotoModal };
}

interface ListViewProps {
  round: FacilityRound;
  heading: RefObject<HTMLHeadingElement | null>;
  onOpen: (view: Exclude<View, 'list'>) => void;
  onSave: () => Promise<boolean>;
  saveError: string | null;
  importing: boolean;
}

/** The list: the overall and report cards, then the departments, and the save button at the end. */
function ListView({ round, heading, onOpen, onSave, saveError, importing }: ListViewProps) {
  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="sr-only">
        部署の一覧
      </h2>
      <OverallCard round={round} onOpen={() => onOpen('overall')} />
      <ReportCard onOpen={() => onOpen('report')} />
      <DepartmentList round={round} onOpen={(department) => onOpen({ department })} />
      <SaveCard onSave={onSave} saveError={saveError} importing={importing} />
    </>
  );
}

type RoundInputActions = Omit<ReturnType<typeof useFacilityRound>, 'status' | 'round' | 'saveError' | 'saveNow'>;

interface PhotoViewProps {
  photoFor: PhotoFor;
  round: FacilityRound;
  actions: RoundInputActions;
  onDone: () => void;
}

/** The add-photo screen, adding a photo or correcting one. */
function PhotoView({ photoFor: { department, itemId, edited }, round, actions, onDone }: PhotoViewProps) {
  const editing = edited && { dataUrl: imageOf(actions.photoData, edited.id) ?? '', comment: edited.comment };
  const store = (photo: Photo) => (edited ? actions.updatePhoto(edited.id, photo) : actions.addPhoto(department, itemId, photo));
  return <AddPhotoScreen round={round} department={department} itemId={itemId} editing={editing} onAdd={store} onDone={onDone} />;
}

interface OpenViewProps {
  view: Exclude<View, 'list'>;
  round: FacilityRound;
  roster: FacilityMember[] | null;
  actions: RoundInputActions;
  onAddPhoto: (department: string, itemId?: string) => void;
  onEditPhoto: (photo: RoundPhotoRef) => void;
  onModalChange: (open: boolean) => void;
  onOpen: (department: string) => void;
}

/** The overall screen, the report or one department, opened from the list. */
function OpenView({ view, round, roster, actions, onAddPhoto, onEditPhoto, onModalChange, onOpen }: OpenViewProps) {
  if (view === 'report') {
    return (
      <ReportScreen
        round={round}
        photoData={actions.photoData}
        importing={actions.importing}
        importOutcome={actions.importOutcome}
        onImport={(file) => void actions.importFile(file)}
      />
    );
  }
  if (view === 'overall') {
    return (
      <OverallScreen round={round} roster={roster} onOverallComment={actions.writeOverallComment} onMembers={actions.chooseMembers} />
    );
  }
  return (
    <DepartmentScreen
      round={round}
      department={view.department}
      onMark={(itemId, value) => actions.mark(view.department, itemId, value)}
      onOpen={onOpen}
      photoData={actions.photoData}
      onAddPhoto={(itemId) => onAddPhoto(view.department, itemId)}
      onEditPhoto={onEditPhoto}
      onModalChange={onModalChange}
      onDeletePhoto={(photoId) => void actions.removePhoto(photoId)}
    />
  );
}

/** While the round loads, or when it cannot be read, with the way home. */
function RoundNotReady({ loading, onBack }: { loading: boolean; onBack: () => void }) {
  return (
    <div className="min-h-screen bg-base">
      <ScreenHeader subtitle="ラウンドの入力" onBack={onBack} />
      <div className="px-4 py-5 max-w-3xl mx-auto">
        {loading ? (
          <p className="text-sm text-text-muted">読み込み中...</p>
        ) : (
          <div role="alert" className="card p-5 space-y-3">
            <p className="text-sm font-bold text-danger">このラウンドを読み込めませんでした。削除されたか、データが壊れています。</p>
            <button type="button" onClick={onBack} className="btn-primary w-full py-3 text-sm font-bold">
              ホームへ戻る
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
