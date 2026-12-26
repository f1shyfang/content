import { describe, expect, it, vi } from 'vitest';
import { createResume } from '../../../src/electron-renderer/features/content/resume';
import type { Cursor } from '../../../src/electron-renderer/features/content/resume';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const first: Cursor = { projectId: '00000000-0000-4000-8000-000000000001', section: 'Brief' };
const second: Cursor = { projectId: '00000000-0000-4000-8000-000000000002', section: 'Write' };
const third: Cursor = { projectId: '00000000-0000-4000-8000-000000000002', section: 'Review' };
const ok = (cursor: Cursor | null, accountEpoch = 3) => ({ ok: true as const, value: { accountEpoch, cursor } });

describe('project resume', () => {
  it('restores the saved cursor for the current account only', async () => {
    const apply = vi.fn();
    await createResume({ getResume: async () => ok(first), saveResume: async input => ok(input.cursor) }, 3, apply).restore();
    expect(apply).toHaveBeenCalledWith(first);
    apply.mockClear();
    await createResume({ getResume: async () => ok(first, 2), saveResume: async input => ok(input.cursor) }, 3, apply).restore();
    expect(apply).not.toHaveBeenCalled();
  });
  it('ignores a late restore after the user navigates', async () => {
    const read = deferred<ReturnType<typeof ok>>();
    const apply = vi.fn();
    const controller = createResume({ getResume: () => read.promise, saveResume: async input => ok(input.cursor) }, 3, apply);
    const restoring = controller.restore();
    controller.navigate(second);
    read.resolve(ok(first));
    await restoring;
    expect(apply).not.toHaveBeenCalled();
  });
  it('serializes writes and saves the latest navigation after a delayed write', async () => {
    const write = deferred<ReturnType<typeof ok>>();
    const save = vi.fn().mockReturnValueOnce(write.promise).mockImplementation(async input => ok(input.cursor));
    const controller = createResume({ getResume: async () => ok(null), saveResume: save }, 3, vi.fn());
    controller.navigate(first); controller.navigate(second); controller.navigate(third);
    expect(save).toHaveBeenCalledTimes(1);
    write.resolve(ok(first));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[0]).toEqual({ accountEpoch: 3, cursor: third });
  });
  it('reconciles an uncertain write before saving a newer location', async () => {
    const read = deferred<ReturnType<typeof ok>>();
    const save = vi.fn().mockResolvedValueOnce({ ok: false, error: { code: 'TIMEOUT', message: 'Timed out', requestId: 'request' } }).mockImplementation(async input => ok(input.cursor));
    const controller = createResume({ getResume: () => read.promise, saveResume: save }, 3, vi.fn());
    controller.navigate(first);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await Promise.resolve(); controller.navigate(second);
    expect(save).toHaveBeenCalledTimes(1);
    read.resolve(ok(first));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[0]).toEqual({ accountEpoch: 3, cursor: second });
  });
  it('does not apply stale epochs or continue queued writes after disposal', async () => {
    const read = deferred<ReturnType<typeof ok>>(); const write = deferred<ReturnType<typeof ok>>();
    const apply = vi.fn(); const save = vi.fn(() => write.promise);
    const controller = createResume({ getResume: () => read.promise, saveResume: save }, 3, apply);
    const restoring = controller.restore(); controller.navigate(first); controller.navigate(second); controller.dispose();
    read.resolve(ok(first, 2)); write.resolve(ok(first));
    await restoring; await Promise.resolve(); await Promise.resolve();
    expect(apply).not.toHaveBeenCalled(); expect(save).toHaveBeenCalledTimes(1);
  });
});

it('an archived suggestion suppresses a delayed restore and persists only a null cursor', async () => {
  const read = deferred<ReturnType<typeof ok>>();
  const apply = vi.fn();
  const save = vi.fn(async () => ok(null));
  const controller = createResume({ getResume: () => read.promise, saveResume:save }, 3, apply);
  const restoring = controller.restore();
  controller.navigate(null);
  read.resolve(ok(first));
  await restoring;
  expect(apply).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledExactlyOnceWith({ accountEpoch:3, cursor:null });
});

it('an epoch change discards an old activation even when both projects still exist', async () => {
  const read = deferred<ReturnType<typeof ok>>();
  const apply = vi.fn();
  const old = createResume({ getResume: () => read.promise, saveResume:async () => ok(null) }, 3, apply);
  const restoring = old.restore();
  old.dispose();
  const current = createResume({ getResume: async () => ok(second,4), saveResume:async () => ok(null,4) }, 4, apply);
  await current.restore();
  read.resolve(ok(first));
  await restoring;
  expect(apply).toHaveBeenCalledExactlyOnceWith(second);
});
