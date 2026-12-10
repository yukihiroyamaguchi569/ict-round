import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MarkButtons from '../../facility/MarkButtons';
import type { Mark } from '../../facility/facilityRound';

function setup(value: Mark | undefined, locked?: boolean) {
  const onPress = vi.fn();
  render(<MarkButtons itemText="消毒剤がある" value={value} onPress={onPress} locked={locked} />);
  return { onPress, user: userEvent.setup() };
}

const pressedStates = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-pressed'));

describe('MarkButtons', () => {
  it('renders ○ / × / 確認なし buttons in one group named by the item', () => {
    setup(undefined);
    const group = screen.getByRole('group', { name: '消毒剤がある' });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['○', '×', '確認なし']);
  });

  it('presses no button and shows no "確認なし" text apart from the button when unmarked', () => {
    setup(undefined);
    expect(pressedStates()).toEqual(['false', 'false', 'false']);
    expect(screen.getAllByText('確認なし')).toEqual([screen.getByRole('button', { name: '確認なし' })]);
  });

  it.each([
    ['ok', ['true', 'false', 'false']],
    ['ng', ['false', 'true', 'false']],
    ['skip', ['false', 'false', 'true']],
  ] as const)('marks only the %s button as pressed', (value, expected) => {
    setup(value);
    expect(pressedStates()).toEqual(expected);
  });

  it.each([
    ['○', 'ok'],
    ['×', 'ng'],
    ['確認なし', 'skip'],
  ] as const)('calls onPress with the mark of %s', async (label, mark) => {
    const { onPress, user } = setup(undefined);
    await user.click(screen.getByRole('button', { name: label }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(mark);
  });

  it('calls onPress with skip again when 確認なし is already pressed (the caller clears it)', async () => {
    const { onPress, user } = setup('skip');
    await user.click(screen.getByRole('button', { name: '確認なし' }));
    expect(onPress).toHaveBeenCalledWith('skip');
  });

  it('disables all three buttons when locked, with the note, and never calls onPress', async () => {
    const { onPress, user } = setup('ng', true);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      await user.click(button);
    }
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole('group')).toHaveAccessibleDescription('写真を消すと変えられます');
  });

  it('enables the buttons without a note when not locked', () => {
    setup('ng');
    for (const button of screen.getAllByRole('button')) expect(button).toBeEnabled();
    expect(screen.queryByText('写真を消すと変えられます')).not.toBeInTheDocument();
  });
});
