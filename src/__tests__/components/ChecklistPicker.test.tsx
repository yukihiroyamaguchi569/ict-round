import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChecklistPicker from '../../components/ChecklistPicker';
import { useChecklistPicker } from '../../useChecklistPicker';
import { sendChecklist } from '../../checklistSend';
import type { SavedChecklist } from '../../types';

vi.mock('../../checklistSend', () => ({ sendChecklist: vi.fn() }));

const LIBRARY: SavedChecklist[] = [
  {
    id: 'default',
    name: '標準チェックリスト',
    createdAt: '2026-01-01T00:00:00.000Z',
    isDefault: true,
    categories: [{ category: '手指衛生', items: [{ id: 'h-1', category: '手指衛生', description: '消毒剤' }] }],
  },
  {
    id: 'custom',
    name: '外来用',
    createdAt: '2026-02-01T00:00:00.000Z',
    categories: [{ category: '環境', items: [{ id: 'e-1', category: '環境', description: '清掃' }] }],
  },
];

function Harness({ onSelectChecklist }: { onSelectChecklist: (id: string) => void }) {
  const picker = useChecklistPicker({ onSelectChecklist, onAddChecklist: vi.fn(), onDeleteChecklist: vi.fn() });
  return <ChecklistPicker library={LIBRARY} activeId="default" onSelectChecklist={onSelectChecklist} picker={picker} />;
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest<HTMLElement>('.cursor-pointer');
  if (!row) throw new Error(`row of ${name} not found`);
  return row;
}

afterEach(() => {
  vi.mocked(sendChecklist).mockClear();
});

describe('ChecklistPicker: ほかの端末に送る', () => {
  it('sends that checklist without selecting it', async () => {
    const onSelectChecklist = vi.fn();
    render(<Harness onSelectChecklist={onSelectChecklist} />);
    await userEvent.setup().click(within(rowOf('外来用')).getByRole('button', { name: 'ほかの端末に送る' }));

    expect(vi.mocked(sendChecklist).mock.calls).toEqual([[LIBRARY[1]]]);
    expect(onSelectChecklist).not.toHaveBeenCalled();
  });

  it('is offered for the built-in checklist too, left of 複製して編集', async () => {
    const onSelectChecklist = vi.fn();
    render(<Harness onSelectChecklist={onSelectChecklist} />);
    const buttons = within(rowOf('標準チェックリスト')).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(buttons.slice(0, 2)).toEqual(['ほかの端末に送る', '複製して編集']);

    await userEvent.setup().click(within(rowOf('標準チェックリスト')).getByRole('button', { name: 'ほかの端末に送る' }));
    expect(vi.mocked(sendChecklist).mock.calls).toEqual([[LIBRARY[0]]]);
    expect(onSelectChecklist).not.toHaveBeenCalled();
  });

  it('still selects the checklist when the row itself is tapped, without sending', async () => {
    const onSelectChecklist = vi.fn();
    render(<Harness onSelectChecklist={onSelectChecklist} />);
    await userEvent.setup().click(screen.getByText('外来用'));
    expect(onSelectChecklist).toHaveBeenCalledWith('custom');
    expect(sendChecklist).not.toHaveBeenCalled();
  });
});
