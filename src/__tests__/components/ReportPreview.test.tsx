import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { saveAs } from 'file-saver';
import ReportPreview from '../../components/ReportPreview';
import { buildDocxBlob } from '../../docx';
import { embedRoundExport } from '../../roundExportDocx';
import { trackEvent } from '../../analytics';
import { ThemeProvider } from '../../ThemeContext';
import type { ChecklistCategory, RoundData } from '../../types';

vi.mock('file-saver', () => ({ saveAs: vi.fn() }));
vi.mock('../../analytics', () => ({ trackEvent: vi.fn() }));
// The tests are about the file name and share text, so skip the real Word build
vi.mock('../../docx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../docx')>();
  return { ...actual, buildDocxBlob: vi.fn(() => Promise.resolve(new Blob(['docx']))) };
});
vi.mock('../../roundExportDocx', () => ({ embedRoundExport: vi.fn((blob: Blob) => Promise.resolve(blob)) }));

const categories: ChecklistCategory[] = [
  { category: '手指衛生', items: [{ id: 'h1', category: '手指衛生', description: '手指消毒剤が配置されている' }] },
];

/** round_export's section 4 values for roundData: in the report, no due date, no request */
const IN_NO_SETTINGS = { improvement: 'in', due_days: 'none', ict_request: 'none' };

const roundData: RoundData = {
  inspectorName: '田中',
  wardName: '3階東病棟',
  startTime: '2026/10/06 07:00',
  checklistResults: [{ itemId: 'h1', rating: 'A', photos: [] }],
  generalPhotos: [],
  overallEvaluation: '',
};

const FILE_NAME = /^ICTround_(\d{4}-\d{2}-\d{2})_[a-z0-9]{1,4}\.docx$/;

function renderPreview(isSample?: boolean, data: RoundData = roundData) {
  render(
    <ThemeProvider>
      <ReportPreview roundData={data} categories={categories} isSample={isSample} onBack={() => {}} />
    </ThemeProvider>,
  );
  return userEvent.setup();
}

function stubShare() {
  const share = vi.fn<(data: ShareData) => Promise<void>>(() => Promise.resolve());
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  return share;
}

/** The single ShareData object passed to navigator.share */
function sharedData(share: ReturnType<typeof stubShare>) {
  expect(share).toHaveBeenCalledTimes(1);
  const data = share.mock.calls[0][0];
  const file = data.files?.[0];
  if (!file) throw new Error('no file was shared');
  return { fileName: file.name, text: data.text };
}

beforeEach(() => {
  // 07:00 JST on 2026-10-06 is still 2026-10-05 in UTC
  vi.stubEnv('TZ', 'Asia/Tokyo');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-05T22:00:00Z'));
});

afterEach(() => {
  // Remove the own properties so jsdom's navigator has no share API again
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'canShare');
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('ReportPreview file name and share text', () => {
  it('shares a file named with the local date and the same date in the text', async () => {
    const share = stubShare();
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: '共有' }));

    const { fileName, text } = sharedData(share);
    expect(fileName).toMatch(FILE_NAME);
    expect(fileName.match(FILE_NAME)?.[1]).toBe('2026-10-06');
    expect(text).toBe('田中 - 2026-10-06');
  });

  it('keeps the share text on the file name date when midnight passes after the preview opens', async () => {
    vi.setSystemTime(new Date('2026-10-05T14:59:00Z')); // 23:59 JST on 2026-10-05
    const share = stubShare();
    const user = renderPreview();
    const shareButton = await screen.findByRole('button', { name: '共有' });

    vi.setSystemTime(new Date('2026-10-05T15:01:00Z')); // 00:01 JST on 2026-10-06
    await user.click(shareButton);

    const { fileName, text } = sharedData(share);
    expect(fileName.match(FILE_NAME)?.[1]).toBe('2026-10-05');
    expect(text).toBe('田中 - 2026-10-05');
  });

  it('downloads a file named with the local date when sharing files is not supported', async () => {
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    expect(saveAs).toHaveBeenCalledTimes(1);
    const fileName = vi.mocked(saveAs).mock.calls[0][1];
    expect(fileName).toMatch(FILE_NAME);
    expect(fileName?.match(FILE_NAME)?.[1]).toBe('2026-10-06');
  });

  it('falls back to download with the same local date when canShare rejects files', async () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn(), configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    expect(navigator.share).not.toHaveBeenCalled();
    const fileName = vi.mocked(saveAs).mock.calls[0][1];
    expect(fileName?.match(FILE_NAME)?.[1]).toBe('2026-10-06');
  });
});

describe('ReportPreview building the report file', () => {
  it('shows the pending label with the buttons disabled until the file is built', async () => {
    let finish: (blob: Blob) => void = () => {};
    vi.mocked(buildDocxBlob).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    stubShare();
    renderPreview();

    expect(screen.getByRole('button', { name: '準備中…' })).toBeDisabled();

    finish(new Blob(['docx']));
    expect(await screen.findByRole('button', { name: '共有' })).toBeEnabled();
  });

  it('embeds the round data with its checklist into the report built from the same round', async () => {
    renderPreview();
    await screen.findByRole('button', { name: 'Word出力' });

    expect(buildDocxBlob).toHaveBeenCalledWith(roundData, categories, false);
    expect(embedRoundExport).toHaveBeenCalledTimes(1);
    expect(vi.mocked(embedRoundExport).mock.calls[0][1]).toEqual({
      format: 'meguru-round',
      version: 1,
      exportedAt: '2026-10-05T22:00:00.000Z',
      checklistName: '',
      categories,
      roundData,
    });
  });

  it('keeps the checklist name of the round in the embedded data', async () => {
    render(
      <ThemeProvider>
        <ReportPreview roundData={{ ...roundData, checklistName: '標準' }} categories={categories} onBack={() => {}} />
      </ThemeProvider>,
    );
    await screen.findByRole('button', { name: 'Word出力' });

    expect(vi.mocked(embedRoundExport).mock.calls[0][1].checklistName).toBe('標準');
  });

  it('builds the file only once while the preview stays open', async () => {
    const { rerender } = render(
      <ThemeProvider>
        <ReportPreview roundData={roundData} categories={categories} onBack={() => {}} />
      </ThemeProvider>,
    );
    await screen.findByRole('button', { name: 'Word出力' });

    rerender(
      <ThemeProvider>
        <ReportPreview roundData={roundData} categories={categories} onBack={() => {}} />
      </ThemeProvider>,
    );

    expect(buildDocxBlob).toHaveBeenCalledTimes(1);
  });

  it('explains the failure and keeps both actions unavailable when the file cannot be built', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(buildDocxBlob).mockRejectedValueOnce(new Error('画像が大きすぎます'));
    stubShare();
    renderPreview();

    expect(await screen.findByText(/報告書ファイルを作成できませんでした（画像が大きすぎます）/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '作成できません' })).toBeDisabled();
    expect(navigator.share).not.toHaveBeenCalled();
  });

  it('shows a non-Error rejection as text in the failure message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(embedRoundExport).mockRejectedValueOnce('zip broken');
    renderPreview();

    expect(await screen.findByText(/報告書ファイルを作成できませんでした（zip broken）/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '作成できません' })).toBeDisabled();
  });
});

describe('ReportPreview sharing and downloading', () => {
  it('counts a completed share as an export', async () => {
    const share = stubShare();
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: '共有' }));

    expect(share.mock.calls[0][0].title).toBe('感染対策ラウンド報告書');
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'share', sample: false, ...IN_NO_SETTINGS }));
    expect(screen.getByRole('button', { name: '共有' })).toBeEnabled();
  });

  it('disables the share button while the share sheet is open', async () => {
    const share = stubShare();
    share.mockImplementation(() => new Promise(() => {}));
    const user = renderPreview();
    const button = await screen.findByRole('button', { name: '共有' });

    await user.click(button);
    await user.click(button);

    expect(button).toBeDisabled();
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('treats a cancelled share sheet as neither an export nor a failure', async () => {
    const share = stubShare();
    share.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: '共有' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '共有' })).toBeEnabled());
    expect(trackEvent).not.toHaveBeenCalledWith('round_export', expect.anything());
    expect(screen.queryByText(/共有できませんでした/)).not.toBeInTheDocument();
  });

  it('switches to download with an explanation when sharing fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const share = stubShare();
    share.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: '共有' }));

    expect(await screen.findByText(/共有できませんでした。/)).toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalledWith('round_export', expect.anything());
    await user.click(screen.getByRole('button', { name: 'Word出力' }));
    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'download', sample: false, ...IN_NO_SETTINGS });
  });

  it('counts a download as an export', async () => {
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    const [file] = vi.mocked(saveAs).mock.calls[0];
    expect(file).toBeInstanceOf(File);
    expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'download', sample: false, ...IN_NO_SETTINGS });
  });
});

describe('ReportPreview of the sample round', () => {
  it('marks the title of the preview, the Word file and the share as a sample', async () => {
    const share = stubShare();
    const user = renderPreview(true);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('【サンプル】感染対策ラウンド報告書');
    await user.click(await screen.findByRole('button', { name: '共有' }));

    expect(buildDocxBlob).toHaveBeenCalledWith(roundData, categories, true);
    expect(share.mock.calls[0][0].title).toBe('【サンプル】感染対策ラウンド報告書');
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'share', sample: true, ...IN_NO_SETTINGS }));
  });

  it('counts a sample download as a sample export', async () => {
    const user = renderPreview(true);

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'download', sample: true, ...IN_NO_SETTINGS });
  });

  it('leaves a normal report title unmarked', async () => {
    renderPreview();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^感染対策ラウンド報告書$/);
    await waitFor(() => expect(buildDocxBlob).toHaveBeenCalledWith(roundData, categories, false));
  });
});

describe('ReportPreview sections', () => {
  it('shows the improvement plan section after the evaluation, with the note and an empty box', async () => {
    renderPreview();

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.slice(-2)).toEqual(['3総評', '4部署担当者の改善策']);
    // Keep the full-width spaces of the blank month and day as they are
    expect(screen.getByText('（改善策を記載し、　　月　　日までに ICT へ提出）', { normalizer: (text) => text })).toBeInTheDocument();
    await waitFor(() => expect(buildDocxBlob).toHaveBeenCalled());
  });
});

describe('ReportPreview improvement due date', () => {
  it('shows the entered due date in the note', async () => {
    renderPreview(false, { ...roundData, improvementDueDate: '2026-12-26' });

    expect(screen.getByText('（改善策を記載し、12月26日までに ICT へ提出）')).toBeInTheDocument();
    await waitFor(() => expect(buildDocxBlob).toHaveBeenCalled());
  });
});

describe('ReportPreview photo comments', () => {
  it('shows long comments of item and general photos in full, without clamping', async () => {
    const itemComment = '手指消毒剤の開封日は書かれているが年度の記載がない。'.repeat(6);
    const generalComment = `ナースステーション全体。${'ABCDEFGHIJ'.repeat(12)}`;
    const photo = (id: string, comment: string) => ({ id, dataUrl: 'data:image/jpeg;base64,AA', comment, timestamp: '07:05' });
    renderPreview(false, {
      ...roundData,
      checklistResults: [{ itemId: 'h1', rating: 'A', photos: [photo('p1', itemComment)] }],
      generalPhotos: [photo('g1', generalComment)],
    });

    for (const comment of [itemComment, generalComment]) {
      const paragraph = screen.getByText(comment);
      expect(paragraph.className).not.toMatch(/line-clamp/);
      expect(paragraph).toHaveClass('break-words');
    }
    await waitFor(() => expect(buildDocxBlob).toHaveBeenCalled());
  });
});

describe('ReportPreview without section 4', () => {
  it('leaves section 4 out when the round hides it', async () => {
    renderPreview(false, { ...roundData, improvementHidden: true });

    expect(screen.queryByRole('heading', { name: /部署担当者の改善策/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/ICT へ提出/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /総評/ })).toBeInTheDocument();
    await waitFor(() => expect(buildDocxBlob).toHaveBeenCalled());
  });
});

describe('ReportPreview ICT request', () => {
  it('shows the chosen request between the note and the box', async () => {
    renderPreview(false, { ...roundData, improvementRequest: '早急に改善が必要です。ICTが介入します。' });

    const request = screen.getByText('早急に改善が必要です。ICTが介入します。');
    const note = screen.getByText(/ICT へ提出/);
    expect(note.compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(request).toHaveClass('font-bold');
    await waitFor(() => expect(buildDocxBlob).toHaveBeenCalled());
  });
});

describe('ReportPreview marking this device as having used rounds', () => {
  const ROUND_USED_KEY = 'icn-round:round-used';

  it('marks it after a completed share of a normal report', async () => {
    stubShare();
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: '共有' }));

    await waitFor(() => expect(localStorage.getItem(ROUND_USED_KEY)).toBe('1'));
  });

  it('marks it after downloading a normal report', async () => {
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    expect(localStorage.getItem(ROUND_USED_KEY)).toBe('1');
  });

  it('does not mark it for a cancelled or failed share', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const share = stubShare();
    share.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
    share.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: '共有' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '共有' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText(/共有できませんでした。/)).toBeInTheDocument();

    expect(localStorage.getItem(ROUND_USED_KEY)).toBeNull();
  });

  it('does not mark it when the sample is shared', async () => {
    stubShare();
    const user = renderPreview(true);

    await user.click(await screen.findByRole('button', { name: '共有' }));
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'share', sample: true, ...IN_NO_SETTINGS }));

    expect(localStorage.getItem(ROUND_USED_KEY)).toBeNull();
  });

  it('does not mark it when the sample is downloaded', async () => {
    const user = renderPreview(true);

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(ROUND_USED_KEY)).toBeNull();
  });

  it('still exports when the mark cannot be written', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const user = renderPreview();

    await user.click(await screen.findByRole('button', { name: 'Word出力' }));

    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('round_export', { method: 'download', sample: false, ...IN_NO_SETTINGS });
  });
});
