import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useReportFile } from '../../useReportFile';
import { trackEvent } from '../../analytics';
import type { RoundData } from '../../types';

vi.mock('../../docx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../docx')>();
  return { ...actual, buildDocxBlob: vi.fn(() => Promise.resolve(new Blob(['docx']))) };
});
vi.mock('../../roundExportDocx', () => ({ embedRoundExport: vi.fn((blob: Blob) => Promise.resolve(blob)) }));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('file-saver', () => ({ saveAs: vi.fn() }));

const REQUEST = '早急に改善が必要です。ICTが介入します。';

function round(overrides: Partial<RoundData> = {}): RoundData {
  return { inspectorName: '山田', wardName: '3階東病棟', startTime: '2026/10/06 07:00', checklistResults: [], generalPhotos: [], overallEvaluation: '', ...overrides };
}

function exportCalls() {
  return vi.mocked(trackEvent).mock.calls.filter(([name]) => name === 'round_export');
}

async function renderReady(data: RoundData) {
  const hook = renderHook(({ roundData }) => useReportFile(roundData, []), { initialProps: { roundData: data } });
  await waitFor(() => expect(hook.result.current.shareFile).not.toBeNull());
  return hook;
}

beforeEach(() => {
  vi.stubEnv('TZ', 'Asia/Tokyo');
  const share = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'canShare');
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('useReportFile round_export section 4 values', () => {
  it('sends them with a download', async () => {
    const { result } = await renderReady(round({ improvementDueDate: '2026-10-13', improvementRequest: REQUEST }));
    act(() => result.current.handleDownload());

    expect(exportCalls()).toEqual([['round_export', { method: 'download', sample: false, improvement: 'in', due_days: '7', ict_request: 'selected' }]]);
  });

  it('sends them with a completed share', async () => {
    const { result } = await renderReady(round({ improvementDueDate: '2026-10-09' }));
    act(() => result.current.handleShare());

    await waitFor(() => expect(exportCalls()).toEqual([['round_export', { method: 'share', sample: false, improvement: 'in', due_days: '3', ict_request: 'none' }]]));
  });

  it('sends only out when section 4 is left out', async () => {
    const { result } = await renderReady(round({ improvementHidden: true, improvementDueDate: '2026-10-13', improvementRequest: REQUEST }));
    act(() => result.current.handleDownload());

    expect(exportCalls()).toEqual([['round_export', { method: 'download', sample: false, improvement: 'out' }]]);
  });

  it('never sends the due date, another day count or the request text', async () => {
    const { result } = await renderReady(round({ improvementDueDate: '2026-10-20', improvementRequest: REQUEST }));
    act(() => result.current.handleDownload());
    act(() => result.current.handleShare());
    await waitFor(() => expect(exportCalls()).toHaveLength(2));

    const sent = JSON.stringify(vi.mocked(trackEvent).mock.calls);
    expect(sent).toContain('"due_days":"other"');
    for (const secret of ['2026-10-20', '10-20', '14', REQUEST]) expect(sent).not.toContain(secret);
  });

  it('sends the values of the round the file was built from, not a newer one still building', async () => {
    const { result, rerender } = await renderReady(round({ improvementDueDate: '2026-10-13' }));
    // The next build never finishes, so the file on hand is still the first round's
    const { buildDocxBlob } = await import('../../docx');
    vi.mocked(buildDocxBlob).mockImplementationOnce(() => new Promise(() => {}));
    rerender({ roundData: round({ improvementHidden: true }) });
    act(() => result.current.handleDownload());

    expect(exportCalls()).toEqual([['round_export', { method: 'download', sample: false, improvement: 'in', due_days: '7', ict_request: 'none' }]]);
  });
});
