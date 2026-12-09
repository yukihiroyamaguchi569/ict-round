import type { useChecklistLibrary } from '../useChecklistLibrary';
import type { useWhatsNew } from '../useWhatsNew';
import RoundStart from './RoundStart';
import WhatsNewDialog from './WhatsNewDialog';
import RoundDraftDialog from './RoundDraftDialog';
import type { StoredDraft } from '../roundDraft';
import { savedRoundTitle } from '../roundData';

interface Props {
  checklists: ReturnType<typeof useChecklistLibrary>;
  whatsNew: ReturnType<typeof useWhatsNew>;
  savedRoundsCount: number;
  featureSample: boolean;
  initialName: string;
  onStart: (name: string, wardName: string) => void;
  onStartSample: () => Promise<void>;
  onViewSaved: () => void;
  draft: StoredDraft | null;
  /** Whether the launch check for an unfinished round is done; the "what's new" waits for it. */
  draftChecked: boolean;
  onRestoreDraft: () => Promise<void>;
  onDiscardDraft: () => Promise<void>;
}

/** The start screen, with the unfinished round's dialog over it, then the "what's new" announcement after an update. */
export default function StartScreen({ checklists, whatsNew, savedRoundsCount, featureSample, initialName, onStart, onStartSample, onViewSaved, draft, draftChecked, onRestoreDraft, onDiscardDraft }: Props) {
  const { unseenReleases, closeWhatsNew } = whatsNew;
  // The "what's new" waits until the unfinished round is checked, so it never turns into that dialog under a finger.
  const showWhatsNew = draftChecked && draft === null && unseenReleases.length > 0;

  return (
    <>
      {/* While a dialog is open, keep the start screen out of reach of typing, Enter and Tab */}
      <div inert={draft !== null || showWhatsNew}>
        <RoundStart
          library={checklists.library}
          activeId={checklists.activeId}
          savedRoundsCount={savedRoundsCount}
          featureSample={featureSample}
          initialName={initialName}
          onStart={onStart}
          onStartSample={onStartSample}
          onSelectChecklist={checklists.select}
          onAddChecklist={checklists.add}
          onDeleteChecklist={checklists.remove}
          onViewSaved={onViewSaved}
        />
      </div>
      {draft && (
        <RoundDraftDialog title={savedRoundTitle(draft.roundData)} onRestore={onRestoreDraft} onDiscard={onDiscardDraft} />
      )}
      {showWhatsNew && <WhatsNewDialog releases={unseenReleases} onClose={closeWhatsNew} />}
    </>
  );
}
