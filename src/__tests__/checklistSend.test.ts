import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveAs } from 'file-saver';
import { sendChecklist } from '../checklistSend';
import { checklistToCsv } from '../checklistExport';
import { trackEvent } from '../analytics';
import type { SavedChecklist } from '../types';

vi.mock('file-saver', () => ({ saveAs: vi.fn() }));
vi.mock('../analytics', () => ({ trackEvent: vi.fn() }));

const CHECKLIST: SavedChecklist = {
  id: 'c1',
  name: '外来用',
  createdAt: '2026-12-01T00:00:00.000Z',
  categories: [{ category: '手指衛生', items: [{ id: 'h-1', category: '手指衛生', description: '消毒剤' }] }],
};

interface FakeNavigator {
  share?: ReturnType<typeof vi.fn>;
  canShare?: ReturnType<typeof vi.fn>;
}

function stubNavigator(nav: FakeNavigator) {
  vi.stubGlobal('navigator', nav);
  return nav;
}

/** The file's text with its BOM kept (File.text() drops it). */
async function rawText(file: File): Promise<string> {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer());
}

/** Lets the promise callbacks after share() run. */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 9, 0, 0));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.mocked(saveAs).mockClear();
  vi.mocked(trackEvent).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('sendChecklist: share sheet available', () => {
  it('shares the CSV file at once with the title and text, then records method share', async () => {
    const nav = stubNavigator({ share: vi.fn(() => Promise.resolve()), canShare: vi.fn(() => true) });
    sendChecklist(CHECKLIST);

    // Called synchronously, before any await; recorded only once the share completes
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(trackEvent).not.toHaveBeenCalled();
    const data = nav.share!.mock.calls[0][0] as ShareData;
    expect(data.title).toBe('めぐる君のチェックリスト');
    expect(data.text).toBe(
      'めぐる君のチェックリスト「外来用」です。めぐる君の「新しいチェックリストを追加する」→「ファイルから取り込む」で読み込めます。',
    );
    const file = data.files![0];
    // (0.5).toString(36) is "0.i"; the suffix is padded to 4 characters
    expect(file.name).toBe('meguru_checklist_2026-12-08_i000.csv');
    expect(file.type).toBe('');
    expect(await rawText(file)).toBe(checklistToCsv(CHECKLIST));
    expect(nav.canShare).toHaveBeenCalledWith({ files: [file] });

    await flush();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['checklist_send', { method: 'share' }]]);
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('does nothing more when the share sheet is closed (AbortError)', async () => {
    const nav = stubNavigator({
      share: vi.fn(() => Promise.reject(new DOMException('cancelled', 'AbortError'))),
      canShare: vi.fn(() => true),
    });
    sendChecklist(CHECKLIST);
    await flush();
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(saveAs).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('falls back to a download of the same file when sharing fails otherwise', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const nav = stubNavigator({
      share: vi.fn(() => Promise.reject(new DOMException('busy', 'InvalidStateError'))),
      canShare: vi.fn(() => true),
    });
    sendChecklist(CHECKLIST);
    await flush();
    const sharedFile = (nav.share!.mock.calls[0][0] as ShareData).files![0];
    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveAs).mock.calls[0]).toEqual([sharedFile, 'meguru_checklist_2026-12-08_i000.csv']);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['checklist_send', { method: 'download' }]]);
  });

  it('falls back to a download when share rejects with something other than a DOMException', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubNavigator({ share: vi.fn(() => Promise.reject(new Error('AbortError'))), canShare: vi.fn(() => true) });
    sendChecklist(CHECKLIST);
    await flush();
    expect(saveAs).toHaveBeenCalledTimes(1);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['checklist_send', { method: 'download' }]]);
  });
});

describe('sendChecklist: tapped again while the share sheet is open', () => {
  it('ignores the second tap until the share settles, then sends again', async () => {
    let settle: () => void = () => {};
    const nav = stubNavigator({
      share: vi.fn(() => new Promise<void>((resolve) => (settle = resolve))),
      canShare: vi.fn(() => true),
    });
    sendChecklist(CHECKLIST);
    sendChecklist(CHECKLIST);
    await flush();
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(saveAs).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();

    settle();
    await flush();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['checklist_send', { method: 'share' }]]);
    sendChecklist(CHECKLIST);
    expect(nav.share).toHaveBeenCalledTimes(2);
    // Settle the second share too, so the next test starts with no share open
    settle();
    await flush();
  });

  it('accepts a new send after the share sheet was closed (AbortError)', async () => {
    const nav = stubNavigator({
      share: vi.fn(() => Promise.reject(new DOMException('cancelled', 'AbortError'))),
      canShare: vi.fn(() => true),
    });
    sendChecklist(CHECKLIST);
    await flush();
    sendChecklist(CHECKLIST);
    await flush();
    expect(nav.share).toHaveBeenCalledTimes(2);
    expect(saveAs).not.toHaveBeenCalled();
  });
});

describe('sendChecklist: share sheet not available', () => {
  it.each([
    ['no navigator.share', {}],
    ['share without canShare', { share: vi.fn() }],
    ['canShare says no for files', { share: vi.fn(), canShare: vi.fn(() => false) }],
  ])('downloads the CSV at once with %s', async (_label, nav: FakeNavigator) => {
    stubNavigator(nav);
    sendChecklist(CHECKLIST);

    expect(nav.share ?? vi.fn()).not.toHaveBeenCalled();
    expect(saveAs).toHaveBeenCalledTimes(1);
    const [file, name] = vi.mocked(saveAs).mock.calls[0] as [File, string];
    expect(name).toBe('meguru_checklist_2026-12-08_i000.csv');
    expect(file.name).toBe(name);
    expect(await rawText(file)).toBe(checklistToCsv(CHECKLIST));
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['checklist_send', { method: 'download' }]]);
  });
});

describe('sendChecklist: file name suffix', () => {
  it.each([0.5, 0, 0.123456789])('is always 4 characters (Math.random = %s)', (value) => {
    vi.spyOn(Math, 'random').mockReturnValue(value);
    stubNavigator({});
    sendChecklist(CHECKLIST);
    const [, name] = vi.mocked(saveAs).mock.calls[0] as [File, string];
    expect(name).toMatch(/^meguru_checklist_2026-12-08_[0-9a-z]{4}\.csv$/);
  });
});

describe('sendChecklist: what is recorded', () => {
  it('never puts the checklist name or content in the event', async () => {
    stubNavigator({ share: vi.fn(() => Promise.resolve()), canShare: vi.fn(() => true) });
    sendChecklist(CHECKLIST);
    await flush();
    stubNavigator({});
    sendChecklist(CHECKLIST);
    const recorded = JSON.stringify(vi.mocked(trackEvent).mock.calls);
    expect(recorded).not.toContain('外来用');
    expect(recorded).not.toContain('手指衛生');
    expect(recorded).not.toContain('消毒剤');
  });
});
