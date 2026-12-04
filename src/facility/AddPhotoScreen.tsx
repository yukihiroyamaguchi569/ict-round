import { useEffect, useRef, useState } from 'react';
import PhotoForm from '../components/PhotoForm';
import type { ChecklistCategory, Photo } from '../types';
import type { FacilityRound } from './facilityRound';

interface Props {
  round: FacilityRound;
  department: string;
  /** The × item the photo is for; none for a photo of the department itself. */
  itemId?: string;
  /** Stores the photo; resolves to null when it was added, or to the message to show when it was not. */
  onAdd: (photo: Photo) => Promise<string | null>;
  /** Back to the department, after adding or cancelling. */
  onDone: () => void;
}

/** Id of the linked-item card when the photo is of the department itself. */
const DEPARTMENT_CARD_ID = 'department';

/**
 * The item as PhotoForm's linked-item card shows it. The card shows only the description,
 * so the department name leads it; without an item it is the department alone.
 */
function linkedItemCategories(round: FacilityRound, department: string, itemId: string | undefined): ChecklistCategory[] {
  const item = round.items.find((i) => i.id === itemId);
  const description = item ? `${department}：${item.text}` : department;
  return [{ category: department, items: [{ id: itemId ?? DEPARTMENT_CARD_ID, category: department, description }] }];
}

/**
 * Adding a photo to an × item, or to the department itself, with the add-photo screen of the main app;
 * its linked-item card names the department and item.
 * When the photo cannot be stored, the screen stays with the photo and comment, so 追加する can be pressed again.
 */
export default function AddPhotoScreen({ round, department, itemId, onAdd, onDone }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // A ref as well, so a second press before the re-render does not add the photo twice.
  const busy = useRef(false);
  const screen = useRef<HTMLDivElement>(null);

  // The pressed button is gone with the department, so the new screen starts at its title.
  // PhotoForm is shared with the main app and left as it is, so the title is made focusable here.
  useEffect(() => {
    const title = screen.current?.querySelector('h2');
    title?.setAttribute('tabindex', '-1');
    title?.focus();
  }, []);

  const add = async (photo: Photo) => {
    if (busy.current) return;
    busy.current = true;
    setAdding(true);
    const failure = await onAdd(photo);
    busy.current = false;
    setAdding(false);
    if (!failure) return onDone();
    setError(failure);
    // Back on 追加する to try again, once the screen is no longer inert.
    setTimeout(() => screen.current?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus());
  };

  return (
    <div ref={screen} inert={adding}>
      {error && (
        <p role="alert" className="px-5 py-3 bg-surface border-b border-danger text-sm font-bold text-danger">
          {error}
        </p>
      )}
      <PhotoForm
        linkedItemId={itemId ?? DEPARTMENT_CARD_ID}
        categories={linkedItemCategories(round, department, itemId)}
        onAdd={(photo) => void add(photo)}
        onCancel={onDone}
      />
    </div>
  );
}
