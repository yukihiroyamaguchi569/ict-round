import { IDBFactory, IDBObjectStore as FakeObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RoundInputScreen from '../../facility/RoundInputScreen';
import SaveCard from '../../facility/SaveCard';
import { AUTOSAVE_ERROR_MESSAGE } from '../../facility/useFacilityRound';
import { openFacilityDb } from '../../facility/roundDb';
import { loadFacilityRoundFile } from '../../facility/facilityReportFile';
import type { FacilityRound } from '../../facility/facilityRound';

vi.mock('../../facility/facilityDocx', () => ({ buildFacilityDocxBlob: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../facility/facilityReportFile', () => ({ embedFacilityRoundExport: vi.fn(), loadFacilityRoundFile: vi.fn() }));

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

async function withDb<T>(work: (db: Extract<Awaited<ReturnType<typeof openFacilityDb>>, { ok: true }>['value']) => Promise<T>) {
  const open = await openFacilityDb(factory);
  if (!open.ok) throw new Error('open failed');
  const result = await work(open.value);
  open.value.close();
  return result;
}

async function storedRounds() {
  const read = await withDb((db) => db.listRounds());
  if (!read.ok) throw new Error('list failed');
  return read.value;
}

async function renderInput() {
  await withDb((db) => db.putRound(ROUND));
  render(<RoundInputScreen roster={null} roundId="r1" onBack={vi.fn()} />);
  await screen.findByRole('region', { name: '病棟' });
  return userEvent.setup();
}

const saveButton = () => screen.getByRole('button', { name: '保存' });

describe('RoundInputScreen save button', () => {
  it('comes after the departments, with the note on the autosave', async () => {
    await renderInput();
    expect(screen.getByRole('region', { name: '病棟' }).compareDocumentPosition(saveButton())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText('入力は自動でも保存されます。')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('saves text the autosave has not written yet, over the same record', async () => {
    const user = await renderInput();
    await user.click(screen.getByRole('button', { name: '総評・参加者変更' }));
    fireEvent.change(screen.getByLabelText('総評'), { target: { value: '良好' } });
    fireEvent.click(screen.getByRole('button', { name: '部署の一覧へ戻る' }));
    fireEvent.click(saveButton());

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('保存しました'));
    expect(await storedRounds()).toEqual([{ ...ROUND, overallComment: '良好' }]);

    // Pressed again: still the one record.
    await user.click(saveButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('保存しました'));
    expect(await storedRounds()).toHaveLength(1);
  });

  it('shows no old "保存しました" after opening another screen and coming back', async () => {
    const user = await renderInput();
    await user.click(saveButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('保存しました'));
    fireEvent.click(screen.getByRole('button', { name: /^3東/ }));
    fireEvent.click(screen.getByRole('button', { name: '部署の一覧へ戻る' }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows a failure next to the button too, announced once, until a save works', async () => {
    const user = await renderInput();
    const put = vi.spyOn(FakeObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('boom');
    });
    await user.click(screen.getByRole('button', { name: /^3東/ }));
    await user.click(screen.getByRole('button', { name: '○' }));
    await user.click(screen.getByRole('button', { name: '部署の一覧へ戻る' }));
    await user.click(saveButton());

    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    const card = saveButton().parentElement;
    if (!card) throw new Error('no card');
    expect(within(card).getByText(AUTOSAVE_ERROR_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    put.mockRestore();
    await user.click(saveButton());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('保存しました'));
    expect(screen.queryByText(AUTOSAVE_ERROR_MESSAGE)).not.toBeInTheDocument();
    expect(await storedRounds()).toEqual([{ ...ROUND, marks: { '3東': { a: 'ok' } } }]);
  });

  it('cannot be pressed while a file is being imported', async () => {
    let finish: (result: Awaited<ReturnType<typeof loadFacilityRoundFile>>) => void = () => {};
    vi.mocked(loadFacilityRoundFile).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const user = await renderInput();
    await user.click(screen.getByRole('button', { name: '出力（遵守率と Word 出力）' }));
    await user.upload(screen.getByLabelText('Word のファイルを選ぶ'), new File(['x'], 'b.docx'));
    await user.click(screen.getByRole('button', { name: '部署の一覧へ戻る' }));
    expect(screen.getByRole('button', { name: '取り込み中…' })).toBeDisabled();

    finish({ ok: false, reason: 'not-docx' });
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });
});

describe('SaveCard', () => {
  it('is disabled while saving, then says so for 2 seconds', async () => {
    vi.useFakeTimers();
    let finish: (ok: boolean) => void = () => {};
    const onSave = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    render(<SaveCard onSave={onSave} saveError={null} importing={false} />);
    fireEvent.click(saveButton());
    expect(screen.getByRole('button', { name: '保存中…' })).toBeDisabled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await act(async () => finish(true));
    expect(saveButton()).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('保存しました');
    act(() => vi.advanceTimersByTime(1999));
    expect(screen.getByRole('status')).toHaveTextContent('保存しました');
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
