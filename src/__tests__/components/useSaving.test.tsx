import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSaving } from '../../useSaving';

function held() {
  let finish: (ok: boolean) => void = () => {};
  const onSave = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
  return { onSave, finish: (ok: boolean) => finish(ok) };
}

describe('useSaving', () => {
  it('is saving while the save runs, and gives back its result', async () => {
    const { onSave, finish } = held();
    const { result } = renderHook(() => useSaving(onSave));
    let saved: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saved = result.current.save();
    });
    expect(result.current.saving).toBe(true);
    await act(async () => finish(true));
    expect(await saved).toBe(true);
    expect(result.current.saving).toBe(false);
  });

  it('refuses a second save while one runs, even in the same tick', async () => {
    const { onSave, finish } = held();
    const { result } = renderHook(() => useSaving(onSave));
    let second: Promise<boolean> = Promise.resolve(true);
    act(() => {
      void result.current.save();
      second = result.current.save();
    });
    expect(await second).toBe(false);
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
  });

  it('can save again after a save that rejected', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(true);
    const { result } = renderHook(() => useSaving(onSave));
    await act(async () => {
      await expect(result.current.save()).rejects.toThrow('boom');
    });
    expect(result.current.saving).toBe(false);
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
  });
});
