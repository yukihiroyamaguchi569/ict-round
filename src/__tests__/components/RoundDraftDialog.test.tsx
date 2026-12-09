import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RoundDraftDialog from '../../components/RoundDraftDialog';

const TITLE = '山田 花子 / 3階東病棟（2026/12/09 09:00）';

function renderDialog(onRestore = vi.fn(() => Promise.resolve()), onDiscard = vi.fn(() => Promise.resolve())) {
  render(<RoundDraftDialog title={TITLE} onRestore={onRestore} onDiscard={onDiscard} />);
  return { user: userEvent.setup(), onRestore, onDiscard };
}

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('RoundDraftDialog', () => {
  it('shows the round name and the wording as a labelled modal dialog with focus inside', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: '前回のラウンドが途中です' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent(TITLE);
    expect(dialog).toHaveTextContent('保存していない入力が、この端末に残っています。');
    expect(dialog).toHaveTextContent('破棄すると元に戻せません。');
    expect(dialog).toHaveFocus();
  });

  it.each([
    ['続きを開く', 'onRestore'],
    ['破棄する', 'onDiscard'],
  ] as const)('%s calls %s only', async (label, handler) => {
    const view = renderDialog();
    await view.user.click(screen.getByRole('button', { name: label }));
    const other = handler === 'onRestore' ? 'onDiscard' : 'onRestore';
    expect(view[handler]).toHaveBeenCalledTimes(1);
    expect(view[other]).not.toHaveBeenCalled();
  });

  it('disables both buttons while working, and enables them again when done', async () => {
    const work = deferred();
    const { user, onDiscard } = renderDialog(vi.fn(() => work.promise));
    await user.click(screen.getByRole('button', { name: '続きを開く' }));
    expect(screen.getByRole('button', { name: '続きを開く' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '破棄する' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '破棄する' }));
    expect(onDiscard).not.toHaveBeenCalled();
    work.resolve();
    expect(await screen.findByRole('button', { name: '続きを開く' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '破棄する' })).toBeEnabled();
  });

  it('is not closed by Escape', async () => {
    const { user, onRestore, onDiscard } = renderDialog();
    await user.keyboard('{Escape}');
    expect(onRestore).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '前回のラウンドが途中です' })).toBeInTheDocument();
  });
});
