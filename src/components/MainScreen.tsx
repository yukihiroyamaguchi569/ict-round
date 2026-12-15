import type { Rating, RoundData, ChecklistCategory } from '../types';
import MainHeader from './MainHeader';
import ChecklistTab from './ChecklistTab';
import PhotoTab from './PhotoTab';
import EvaluationTab from './EvaluationTab';
import BottomTabBar from './BottomTabBar';

type MainTab = 'checklist' | 'photos' | 'evaluation';

interface Props {
  roundData: RoundData;
  /** A sample round: no save button, and a banner saying it is not saved */
  isSample?: boolean;
  categories: ChecklistCategory[];
  activeTab: MainTab;
  onTabChange: (tab: MainTab) => void;
  onRatingChange: (itemId: string, rating: Rating) => void;
  onAddPhoto: (itemId?: string) => void;
  onDeleteItemPhoto: (itemId: string, photoId: string) => void;
  onDeleteGeneralPhoto: (photoId: string) => void;
  onEvaluationChange: (text: string) => void;
  /** Due date of the improvement plan as YYYY-MM-DD; '' when cleared */
  onImprovementDueDateChange: (date: string) => void;
  onInspectorChange: (name: string) => void;
  onReport: () => void;
  onSave: () => Promise<boolean>;
  /** A save is running: the save and home buttons are disabled. */
  saving?: boolean;
  onHome: () => void;
}

export default function MainScreen({
  roundData,
  isSample = false,
  categories,
  activeTab,
  onTabChange,
  onRatingChange,
  onAddPhoto,
  onDeleteItemPhoto,
  onDeleteGeneralPhoto,
  onEvaluationChange,
  onImprovementDueDateChange,
  onInspectorChange,
  onReport,
  onSave,
  saving = false,
  onHome,
}: Props) {
  const totalPhotoCount =
    roundData.checklistResults.reduce((sum, r) => sum + r.photos.length, 0) +
    roundData.generalPhotos.length;

  return (
    <div className="min-h-screen bg-base">
      {/* Sticky header */}
      <MainHeader
        roundData={roundData}
        categories={categories}
        isSample={isSample}
        onInspectorChange={onInspectorChange}
        onSave={onSave}
        saving={saving}
        onHome={onHome}
      />

      {/* Tab content */}
      <TabContent
        activeTab={activeTab}
        roundData={roundData}
        categories={categories}
        onRatingChange={onRatingChange}
        onAddPhoto={onAddPhoto}
        onDeleteItemPhoto={onDeleteItemPhoto}
        onDeleteGeneralPhoto={onDeleteGeneralPhoto}
        onEvaluationChange={onEvaluationChange}
        onImprovementDueDateChange={onImprovementDueDateChange}
      />

      {/* Bottom tab bar */}
      <BottomTabBar
        activeTab={activeTab}
        onTabChange={onTabChange}
        onReport={onReport}
        photoCount={totalPhotoCount}
        hasEvaluation={roundData.overallEvaluation.trim().length > 0}
      />
    </div>
  );
}

type TabContentProps = Pick<
  Props,
  | 'activeTab'
  | 'roundData'
  | 'categories'
  | 'onRatingChange'
  | 'onAddPhoto'
  | 'onDeleteItemPhoto'
  | 'onDeleteGeneralPhoto'
  | 'onEvaluationChange'
  | 'onImprovementDueDateChange'
>;

/** Body of the active tab. */
function TabContent({
  activeTab,
  roundData,
  categories,
  onRatingChange,
  onAddPhoto,
  onDeleteItemPhoto,
  onDeleteGeneralPhoto,
  onEvaluationChange,
  onImprovementDueDateChange,
}: TabContentProps) {
  return (
    <div className="pb-20">
      {activeTab === 'checklist' && (
        <ChecklistTab
          categories={categories}
          checklistResults={roundData.checklistResults}
          onRatingChange={onRatingChange}
        />
      )}
      {activeTab === 'photos' && (
        <PhotoTab
          categories={categories}
          checklistResults={roundData.checklistResults}
          generalPhotos={roundData.generalPhotos}
          onAddPhoto={onAddPhoto}
          onDeleteItemPhoto={onDeleteItemPhoto}
          onDeleteGeneralPhoto={onDeleteGeneralPhoto}
        />
      )}
      {activeTab === 'evaluation' && (
        <EvaluationTab
          value={roundData.overallEvaluation}
          onChange={onEvaluationChange}
          dueDate={roundData.improvementDueDate ?? ''}
          onDueDateChange={onImprovementDueDateChange}
        />
      )}
    </div>
  );
}
