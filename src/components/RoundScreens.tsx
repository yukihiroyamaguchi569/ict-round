import { useState } from 'react';
import type { ChecklistCategory, Photo } from '../types';
import type { useRound } from '../useRound';
import MainScreen from './MainScreen';
import PhotoForm from './PhotoForm';
import ReportPreview from './ReportPreview';
import LeaveRoundDialog from './LeaveRoundDialog';
import { useSaving } from '../useSaving';

type Screen = 'main' | 'photo-add' | 'report';
type MainTab = 'checklist' | 'photos' | 'evaluation';

interface Props {
  round: ReturnType<typeof useRound>;
  categories: ChecklistCategory[];
  onSave: () => Promise<boolean>;
  onExit: () => void;
}

/**
 * Screens of a round in progress: the main screen with its tabs, the add-photo screen and the report.
 * Mounted fresh for each started or resumed round, so it opens on the main screen's checklist tab.
 */
export default function RoundScreens({ round, categories, onSave, onExit }: Props) {
  const [screen, setScreen] = useState<Screen>('main');
  const [activeMainTab, setActiveMainTab] = useState<MainTab>('checklist');
  const [photoContext, setPhotoContext] = useState<{ itemId?: string } | null>(null);
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const { saving, save } = useSaving(onSave);

  const handleAddPhoto = (photo: Photo) => {
    round.addPhoto(photo, photoContext?.itemId);
    setPhotoContext(null);
    setActiveMainTab('photos');
    setScreen('main');
  };

  const handleOpenPhotoAdd = (itemId?: string) => {
    setPhotoContext(itemId ? { itemId } : null);
    setScreen('photo-add');
  };

  const handleGoHome = () => (round.hasUnsavedChanges() ? setShowLeaveDialog(true) : onExit());

  if (screen === 'photo-add') {
    return (
      <PhotoForm
        linkedItemId={photoContext?.itemId}
        categories={categories}
        onAdd={handleAddPhoto}
        onCancel={() => { setPhotoContext(null); setScreen('main'); }}
      />
    );
  }

  if (screen === 'report') {
    return <ReportPreview roundData={round.roundData} categories={categories} isSample={round.isSample} onBack={() => setScreen('main')} />;
  }

  // The round sits in a plain block (no transform or overflow, so the header stays sticky and the tab
  // bar fixed), out of reach while the leave dialog is open: input made then would be lost on leaving.
  return (
    <>
      <div inert={showLeaveDialog}><MainScreen
        roundData={round.roundData}
        isSample={round.isSample}
        categories={categories}
        activeTab={activeMainTab}
        onTabChange={setActiveMainTab}
        onRatingChange={round.changeRating}
        onAddPhoto={handleOpenPhotoAdd}
        onDeleteItemPhoto={round.deleteItemPhoto}
        onDeleteGeneralPhoto={round.deleteGeneralPhoto}
        onEvaluationChange={round.changeEvaluation}
        onInspectorChange={round.changeInspector}
        onReport={() => setScreen('report')}
        onSave={save}
        saving={saving}
        onHome={handleGoHome}
      /></div>
      {showLeaveDialog && (
        <LeaveRoundDialog
          // On failure, back to the round so its report button is reachable.
          onSaveAndLeave={() => void save().then((saved) => (saved ? onExit() : setShowLeaveDialog(false)))}
          saving={saving}
          onLeave={onExit}
          onCancel={() => setShowLeaveDialog(false)}
        />
      )}
    </>
  );
}
