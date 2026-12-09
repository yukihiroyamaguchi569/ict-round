import { ThemeProvider } from './ThemeContext';
import { IconProvider } from './IconContext';
import StartScreen from './components/StartScreen';
import SavedRoundsList from './components/SavedRoundsList';
import RoundScreens from './components/RoundScreens';
import { useWhatsNew } from './useWhatsNew';
import { useRoundFlow } from './useRoundFlow';
import { CHECKLIST_CATEGORIES } from './checklistData';
import { hasUsedRounds, shouldFeatureSample } from './roundUsage';

function AppContent() {
  const { screen, checklists, saved, round, ...flow } = useRoundFlow();
  const whatsNew = useWhatsNew();

  if (screen === 'start') {
    return (
      <StartScreen
        checklists={checklists}
        whatsNew={whatsNew}
        savedRoundsCount={saved.savedRounds.length}
        // Read on every visit to the start screen so a save or export in the round just left counts
        featureSample={shouldFeatureSample(hasUsedRounds(), saved.savedRounds.length)}
        initialName={round.carriedInspectorName}
        onStart={flow.startRound}
        onStartSample={flow.startSample}
        onViewSaved={flow.viewSaved}
        draft={flow.pendingDraft}
        draftChecked={flow.draftChecked}
        onRestoreDraft={flow.resumeDraft}
        onDiscardDraft={flow.discardDraft}
      />
    );
  }

  if (screen === 'saved-rounds') {
    return (
      <SavedRoundsList
        savedRounds={saved.savedRounds}
        onLoad={flow.loadRound}
        onDelete={flow.deleteSavedRound}
        onBack={flow.goHome}
      />
    );
  }

  return (
    <RoundScreens
      round={round}
      /* The sample always uses the built-in checklist, whichever one is selected */
      categories={round.isSample ? CHECKLIST_CATEGORIES : checklists.activeChecklist.categories}
      onSave={() => round.save(checklists.activeId, saved.save)}
      onExit={flow.goHome}
    />
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <IconProvider>
        <AppContent />
      </IconProvider>
    </ThemeProvider>
  );
}
