import { useEffect, useState } from 'react';
import { trackEvent } from './analytics';
import { fail, type DbResult } from './idb';
import type { RoundDraft, StoredDraft } from './roundDraft';
import { saveErrorReason } from './roundData';
import { clearDraft, readDraft, readDraftRecord, writeDraft, type DraftDbOptions } from './roundDraftDb';

const WRITE_INTERVAL_MS = 500;

export interface RoundDraftOptions {
  /** Longest wait from a change to its write; further changes do not push it back. */
  intervalMs?: number;
  db?: DraftDbOptions;
}

type Run = <T>(op: () => Promise<DbResult<T>>) => Promise<DbResult<T>>;

/**
 * One queue for every database operation, so reads, writes and clears reach the database in the
 * order they were asked for. An operation that throws or rejects counts as a failure, so the queue
 * always moves on. The first failure is recorded with its reason only.
 */
function createQueue(): Run {
  let queue: Promise<unknown> = Promise.resolve();
  let reported = false;
  return <T>(op: () => Promise<DbResult<T>>) => {
    const result = queue.then(op).catch((error: unknown) => fail<T>(error)).then((r) => {
      if (!r.ok && !reported) {
        reported = true;
        trackEvent('round_draft_error', { reason: saveErrorReason(r.error) });
      }
      return r;
    });
    queue = result;
    return result;
  };
}

/**
 * Writes the latest draft by an interval after the first change not written yet, never pushing
 * that deadline back; a write still running when it passes is followed at once by the next.
 */
function createWriter(run: Run, intervalMs: number, db: DraftDbOptions | undefined) {
  let latest: RoundDraft | null = null;
  let dirty = false; // latest is not written yet
  let dueAt = 0; // when the first change not written yet must be written (performance.now())
  let ready = false; // the launch read is done (or abandoned), so writes may start
  let writing = false;
  let owns = false; // the stored draft was written or restored in this launch
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => { clearTimeout(timer); timer = undefined; };
  const schedule = () => {
    if (!ready || !dirty || writing || timer !== undefined) return;
    timer = setTimeout(flush, Math.max(0, dueAt - performance.now()));
  };
  // owns turns false only once the delete is known to have succeeded with nothing new to keep.
  const clear = () => {
    void run(() => clearDraft(db)).then((r) => { if (r.ok && latest === null) owns = false; });
  };
  const flush = () => {
    cancel();
    const draft = latest;
    // Nothing to keep but a draft of this launch still stored (its delete failed): try again.
    // While a write runs, its end decides instead.
    if (!draft) {
      if (owns && !writing) clear();
      return;
    }
    if (!ready || !dirty) return;
    // Asked to write now (hidden / pagehide) while a write runs: write as soon as it ends.
    if (writing) {
      dueAt = 0;
      return;
    }
    dirty = false;
    writing = true;
    void run(() => writeDraft(draft, db)).then((r) => {
      writing = false;
      // Only a draft written here is this launch's; a failed write leaves a draft found at launch alone.
      if (r.ok) owns = true;
      if (latest === null) {
        if (owns) clear(); // emptied while writing
        return;
      }
      schedule();
    });
  };

  return {
    flush,
    // Stopped (unmounted) until started again: a write still running ends without booking the next.
    stop: () => { ready = false; cancel(); },
    start: () => { ready = true; schedule(); },
    own: () => { owns = true; },
    setCurrent(draft: RoundDraft | null) {
      latest = draft;
      if (draft) {
        if (!dirty) dueAt = performance.now() + intervalMs;
        dirty = true;
        schedule();
        return;
      }
      cancel();
      dirty = false;
      if (owns && !writing) clear();
    },
  };
}

/** The draft store's state outside React: the writer and the launch read. */
function createKeeper({ intervalMs = WRITE_INTERVAL_MS, db }: RoundDraftOptions) {
  const run = createQueue();
  const writer = createWriter(run, intervalMs, db);
  let generation = 0; // bumped to drop a launch read still on its way

  return {
    flush: writer.flush,
    setCurrent: writer.setCurrent,
    /** onSettled gets the draft found, or null when there is none or it could not be read. */
    load(onSettled: (draft: StoredDraft | null) => void) {
      const current = ++generation;
      void run(() => readDraftRecord(db)).then((r) => {
        if (current !== generation) return;
        onSettled(r.ok ? r.value : null);
        writer.start();
      });
    },
    stop: () => { generation += 1; writer.stop(); },
    abandon: () => { generation += 1; writer.start(); },
    async restore(): Promise<RoundDraft | null> {
      const r = await run(() => readDraft(db));
      if (!r.ok || !r.value) return null;
      writer.own();
      return r.value;
    },
    discard: () => run(() => clearDraft(db)),
  };
}

/**
 * Keeps a copy of the round in progress in IndexedDB, so it can be reopened after the app closes.
 * `current` is what to keep, or null when nothing should be kept; null deletes the copy written or
 * restored in this launch, never one found at launch. A copy found at launch is offered as `pending`.
 * Failures are only recorded (round_draft_error with the reason, once per mount); nothing is shown.
 */
export function useRoundDraft(current: RoundDraft | null, options: RoundDraftOptions = {}) {
  const [keeper] = useState(() => createKeeper(options));
  const [pending, setPending] = useState<StoredDraft | null>(null);
  // The launch read has settled (found, none or failed) or was abandoned.
  const [checked, setChecked] = useState(false);
  // `current` is a new object on every render; its parts tell whether it changed.
  const roundData = current?.roundData;
  const checklistId = current?.checklistId;
  const savedRoundId = current?.savedRoundId;

  useEffect(() => {
    keeper.load((found) => {
      if (found) setPending(found);
      setChecked(true);
    });
    const flushIfHidden = () => {
      if (document.visibilityState === 'hidden') keeper.flush();
    };
    document.addEventListener('visibilitychange', flushIfHidden);
    window.addEventListener('pagehide', keeper.flush);
    return () => {
      keeper.stop();
      document.removeEventListener('visibilitychange', flushIfHidden);
      window.removeEventListener('pagehide', keeper.flush);
    };
  }, [keeper]);

  useEffect(() => {
    const ok = roundData !== undefined && checklistId !== undefined && savedRoundId !== undefined;
    keeper.setCurrent(ok ? { roundData, checklistId, savedRoundId } : null);
  }, [keeper, roundData, checklistId, savedRoundId]);

  return {
    pending,
    checked,
    /** Reads the draft with its images; null (pending kept) when it cannot be read. */
    restore: async (): Promise<RoundDraft | null> => {
      const draft = await keeper.restore();
      if (draft) {
        setPending(null);
        trackEvent('round_draft_restore');
      }
      return draft;
    },
    // Closes the dialog even when deleting fails (recorded as round_draft_error): the dialog cannot be
    // dismissed otherwise, so a lasting failure would lock the app; at worst it is offered again next launch.
    discard: async (): Promise<void> => {
      await keeper.discard();
      setPending(null);
      trackEvent('round_draft_discard');
    },
    /** A round was started or opened before the launch read finished: drop its result. */
    abandon: () => {
      keeper.abandon();
      setPending(null);
      setChecked(true);
    },
  };
}
