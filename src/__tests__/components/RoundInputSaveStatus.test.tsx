import { IDBFactory, IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RoundInputScreen from '../../facility/RoundInputScreen';
import ScreenHeader from '../../facility/ScreenHeader';
import SaveStatus, { SAVING_HOLD_MS } from '../../facility/SaveStatus';
import { AUTOSAVE_ERROR_MESSAGE } from '../../facility/useFacilityRound';
import { openFacilityDb } from '../../facility/roundDb';
import type { FacilityRound } from '../../facility/facilityRound';

vi.mock('../../facility/facilityDocx', () => ({ buildFacilityDocxBlob: vi.fn(() => new Promise(() => {})) }));

let factory: IDBFactory;

beforeEach(() => {
  vi.stubEnv('TZ', 'Asia/Tokyo');
  factory = new IDBFactory();
  vi.stubGlobal('indexedDB', factory);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ROUND: FacilityRound = {
  version: 1,
  id: 'r1',
  startedAt: '2026-11-20T05:30:00.000Z',
  themeName: '環境整備',
  items: [{ id: 'a', text: '高頻度接触面が清拭されている', targetGroups: [], excludedDepartments: [] }],
  departments: [{ name: '3東', group: '病棟' }],
  members: [],
  marks: {},
  departmentComments: {},
  overallComment: '',
  photos: [],
};

async function openDb() {
  const open = await openFacilityDb(factory);
  if (!open.ok) throw new Error('open failed');
  return open.value;
}

async function stored(): Promise<unknown> {
  const db = await openDb();
  const read = await db.getRound('r1');
  db.close();
  if (!read.ok) throw new Error('get failed');
  return read.value;
}

async function renderInput() {
  const db = await openDb();
  await db.putRound(ROUND);
  db.close();
  render(<RoundInputScreen roster={null} roundId="r1" onBack={vi.fn()} />);
  await screen.findByRole('region', { name: '病棟' });
}

const LABEL = /^(保存済み|保存しました|保存中…|保存できていません)$/;
const label = () => screen.getByText(LABEL).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('RoundInputScreen save status', () => {
  it('says 保存済み on opening, on every screen of the round', async () => {
    await renderInput();
    expect(label()).toBe('保存済み');
    for (const name of [/^3東/, '総評・参加者変更', '出力（遵守率と Word 出力）']) {
      press(name);
      expect(label()).toBe('保存済み');
      press('部署の一覧へ戻る');
    }
  });

  it('turns to 保存中… with a mark, and to 保存しました once it is stored, kept on the other screens', async () => {
    await renderInput();
    press(/^3東/);
    press('○');
    expect(label()).toBe('保存中…');
    await waitFor(() => expect(label()).toBe('保存しました'));
    expect(await stored()).toMatchObject({ marks: { '3東': { a: 'ok' } } });

    press('部署の一覧へ戻る');
    expect(label()).toBe('保存しました');
  });

  it('says 保存中… while the comment is typed, until it is stored', async () => {
    await renderInput();
    press('総評・参加者変更');
    fireEvent.change(screen.getByLabelText('総評'), { target: { value: '良' } });
    expect(label()).toBe('保存中…');
    // Within the wait for typing to pause: nothing is stored, and the label says so.
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(label()).toBe('保存中…');
    expect(await stored()).toMatchObject({ overallComment: '' });
    fireEvent.change(screen.getByLabelText('総評'), { target: { value: '良好' } });

    await waitFor(() => expect(label()).toBe('保存しました'), { timeout: 3000 });
    expect(await stored()).toMatchObject({ overallComment: '良好' });
  });

  it('says 保存できていません after a failed save, on every screen, until a save works', async () => {
    await renderInput();
    const put = vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('boom');
    });
    press(/^3東/);
    press('○');
    await waitFor(() => expect(label()).toBe('保存できていません'));
    expect(screen.getByRole('alert')).toHaveTextContent(AUTOSAVE_ERROR_MESSAGE);
    press('部署の一覧へ戻る');
    expect(label()).toBe('保存できていません');

    put.mockRestore();
    press(/^3東/);
    press('×');
    await waitFor(() => expect(label()).toBe('保存しました'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('SaveStatus', () => {
  it('holds 保存中… after a quick save, and through quick changes one after another', () => {
    vi.useFakeTimers();
    const { rerender } = render(<SaveStatus state="saving" />);
    rerender(<SaveStatus state="saved" />);
    expect(label()).toBe('保存中…');
    act(() => vi.advanceTimersByTime(SAVING_HOLD_MS - 1));
    rerender(<SaveStatus state="saving" />);
    rerender(<SaveStatus state="saved" />);
    act(() => vi.advanceTimersByTime(SAVING_HOLD_MS - 1));
    expect(label()).toBe('保存中…');
    act(() => vi.advanceTimersByTime(1));
    expect(label()).toBe('保存しました');
  });

  it('drops 保存しました at once with the next change, and is not a live region', () => {
    const { rerender } = render(<SaveStatus state="saved" />);
    rerender(<SaveStatus state="saving" />);
    expect(label()).toBe('保存中…');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('ScreenHeader', () => {
  it('shows no save status unless one is given', () => {
    render(<ScreenHeader subtitle="ホーム" />);
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
  });
});
