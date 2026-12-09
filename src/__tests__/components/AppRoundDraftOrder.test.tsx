import { describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ok, type DbResult } from '../../idb';
import type { StoredDraft } from '../../roundDraft';
import { readDraftRecord, writeDraft } from '../../roundDraftDb';
import {
  LAST_SEEN_KEY,
  START_TIME,
  registerAppTestHooks,
  releasesResponse,
  renderApp,
  stubFetch,
} from './appTestHelpers';

// See appStubs.tsx for why these screens are stubbed.
vi.mock('../../components/PhotoForm', () => import('./appStubs').then((m) => ({ default: m.PhotoFormStub })));
vi.mock('../../components/ReportPreview', () => import('./appStubs').then((m) => ({ default: m.ReportPreviewStub })));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
// The real store, with the launch read open to holding back.
vi.mock('../../roundDraftDb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../roundDraftDb')>();
  return { ...actual, readDraftRecord: vi.fn(actual.readDraftRecord) };
});

registerAppTestHooks();

/** Holds back the app's launch read until released with the stored draft (or a given result). */
function holdLaunchRead() {
  let release: (result: DbResult<StoredDraft | null>) => void = () => {};
  const held = new Promise<DbResult<StoredDraft | null>>((resolve) => {
    release = resolve;
  });
  vi.mocked(readDraftRecord).mockImplementationOnce(() => held);
  return (result: DbResult<StoredDraft | null>) => act(async () => release(result));
}

/** Shows the release notes and returns the fetch, so a test can wait until they have arrived. */
function newRelease() {
  localStorage.removeItem(LAST_SEEN_KEY);
  return stubFetch(releasesResponse([{ version: __APP_VERSION__, date: '2026-10-05', changes: ['最新の変更'] }]));
}

async function storeDraft() {
  const result = await writeDraft({
    checklistId: 'ward',
    savedRoundId: null,
    roundData: {
      inspectorName: '山田 花子',
      wardName: '3階東病棟',
      startTime: START_TIME,
      checklistResults: [{ itemId: 'h1', rating: 'B', photos: [] }],
      generalPhotos: [],
      overallEvaluation: '',
    },
  });
  if (!result.ok) throw new Error('could not store the draft');
}

/** Lets the fetched release notes reach the screen, had nothing held them back. */
async function releasesArrived(fetchMock: ReturnType<typeof stubFetch>) {
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}

function whatsNewDialog() {
  return screen.queryByRole('dialog', { name: '新機能のお知らせ' });
}

describe("App round draft and the what's new", () => {
  it("holds the what's new until the draft is checked, shows the draft first, then the what's new after discarding", async () => {
    await storeDraft();
    const stored = await readDraftRecord();
    const release = holdLaunchRead();
    const fetchMock = newRelease();
    const { user, container } = renderApp();

    await releasesArrived(fetchMock);
    expect(whatsNewDialog()).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(container.querySelector('[inert]')).toBeNull();

    await release(stored);
    const draftDialog = await screen.findByRole('dialog', { name: '前回のラウンドが途中です' });
    expect(whatsNewDialog()).not.toBeInTheDocument();

    await user.click(within(draftDialog).getByRole('button', { name: '破棄する' }));
    expect(await screen.findByRole('dialog', { name: '新機能のお知らせ' })).toBeInTheDocument();
  });

  it("shows the what's new once the check finds no draft", async () => {
    const release = holdLaunchRead();
    const fetchMock = newRelease();
    renderApp();

    await releasesArrived(fetchMock);
    expect(whatsNewDialog()).not.toBeInTheDocument();

    await release(ok(null));
    expect(await screen.findByRole('dialog', { name: '新機能のお知らせ' })).toBeInTheDocument();
  });
});
