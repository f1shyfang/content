import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContentApi } from '../../../src/electron-renderer/features/content/session';
import { useExport } from '../../../src/electron-renderer/features/content/useExport';
import { useSession } from '../../../src/electron-renderer/features/content/session';

const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, cleanup: undefined as undefined | (() => void) }));
vi.mock('react', () => ({
  useState(initial: unknown) {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (value: unknown) => { hooks.values[index] = value; }];
  },
  useRef(initial: unknown) {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = { current: initial };
    return hooks.values[index];
  },
  useEffect(effect: () => () => void) {
    if (!hooks.cleanup) hooks.cleanup = effect();
  },
  useCallback(callback: unknown) { return callback; }
}));

afterEach(() => {
  hooks.cleanup?.();
  hooks.cleanup = undefined;
  hooks.values = [];
  vi.unstubAllGlobals();
});

const ok = <T>(value: T) => ({ ok: true as const, value });
const failure = (code: string) => ({ ok: false, error: { code, message: code, requestId: 'id' } });
const piece = { pieceId: 'one', projectId: null };
const project = { projectId: 'project', pieceId: null };

async function fixture() {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const api = {
    onChanged: vi.fn<ContentApi['onChanged']>(() => () => {}),
    readWorkspace: vi.fn().mockResolvedValue(ok({ revision: 3 })),
    getAccount: vi.fn().mockResolvedValue(ok({ epoch: 1, configured: false })),
    copyDelivery: vi.fn()
  };
  const render = () => { hooks.cursor = 0; return useSession(api); };
  await render().refresh();
  const notify = api.onChanged.mock.calls[0]![0];
  return { api, render, notify };
}

describe('session mutation evidence', () => {
  it('distinguishes a known rejection, conflict, lost reply, receipt and legacy null', async () => {
    const { render } = await fixture();
    const attempt = render().mutateDetailed;
    expect((await attempt(vi.fn().mockResolvedValue(failure('INVALID_INPUT')))).kind).toBe('rejected');
    expect((await attempt(vi.fn().mockResolvedValue(failure('CONFLICT')))).kind).toBe('conflict');
    expect((await attempt(vi.fn().mockRejectedValue(new Error('lost')))).kind).toBe('unknown');
    expect(await render().mutate(vi.fn().mockResolvedValue(failure('BUSY')))).toBeNull();
    expect(await attempt(async revision => ok({ revision, id: 'receipt' }))).toEqual({ kind: 'acknowledged', receipt: { revision: 3, id: 'receipt' } });
  });

  it('neither an earlier in-flight read, failed recovery nor stale snapshot can unlock a submission', async () => {
    const { api, render } = await fixture();
    const before = render().acceptedRead;
    const old = Promise.withResolvers<unknown>();
    api.readWorkspace.mockReturnValueOnce(old.promise).mockResolvedValueOnce(failure('UNAVAILABLE'));
    const earlier = render().refresh();
    await Promise.resolve();
    const action = vi.fn().mockResolvedValue(failure('TIMEOUT'));
    const attempt = render().mutateDetailed(action);
    await vi.waitFor(() => expect(render().blocked).toBe(true));
    old.resolve(ok({ revision: 3 }));
    await earlier;
    const result = await attempt;
    expect(result.kind).toBe('unknown');
    expect(render().acceptedRead).toBe(before);
    api.readWorkspace.mockResolvedValueOnce(ok({ revision: 2 }));
    await render().refresh();
    expect(render().blocked).toBe(true);
    expect((await render().mutateDetailed(action)).kind).toBe('blocked');
    expect(action).toHaveBeenCalledTimes(1);
    await render().refresh();
    expect(render().blocked).toBe(false);
    if (result.kind === 'unknown') expect(render().acceptedRead).toBeGreaterThan(result.afterRead);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('keeps a single copy locked across targets, even after a failed history read', async () => {
    const { api, render } = await fixture();
    const response = Promise.withResolvers<unknown>();
    api.copyDelivery.mockReturnValueOnce(response.promise);
    api.readWorkspace.mockResolvedValueOnce(failure('TIMEOUT'));
    const first = render().copy.start(piece);
    await render().copy.start(piece);
    await render().copy.start(project);
    expect(api.copyDelivery).toHaveBeenCalledTimes(1);
    response.resolve(ok({ outcome: 'historyUnconfirmed', count: 1, cancelled: false, excluded: [] }));
    await first;
    expect(render().copy.notice?.message).toContain('history could not be confirmed');
    expect(render().blocked).toBe(true);
    await render().copy.start(project);
    expect(api.copyDelivery).toHaveBeenCalledTimes(1);
    await render().refresh();
    expect(api.copyDelivery).toHaveBeenCalledTimes(1);
    api.copyDelivery.mockResolvedValueOnce(ok({ outcome: 'empty', count: 0, excluded: [] }));
    await render().copy.start(project);
    expect(api.copyDelivery).toHaveBeenCalledTimes(2);
  });

  it('clears notices on navigation without unlocking or restoring a late result', async () => {
    const { api, render } = await fixture();
    const response = Promise.withResolvers<unknown>();
    api.copyDelivery.mockReturnValueOnce(response.promise);
    const first = render().copy.start(project);
    render().copy.clearNotice();
    expect(render().copy.pending).toBe(true);
    await render().copy.start(piece);
    response.resolve(failure('TIMEOUT'));
    await first;
    expect(render().copy.notice).toBeNull();
    expect(api.copyDelivery).toHaveBeenCalledTimes(1);
    expect(render().copy.pending).toBe(false);
  });

  it('drops prior-account acknowledgements and queued calls after an epoch change', async () => {
    const { api, render, notify } = await fixture();
    const response = Promise.withResolvers<unknown>();
    api.copyDelivery.mockReturnValueOnce(response.promise);
    const first = render().copy.start(piece);
    const queued = vi.fn();
    const second = render().mutateDetailed(queued);
    await Promise.resolve();
    api.getAccount.mockResolvedValue(ok({ epoch: 2, configured: false }));
    notify({ revision: 3, accountEpoch: 2 });
    await render().refresh();
    response.resolve(ok({ outcome: 'copied', count: 1, cancelled: false, excluded: [] }));
    await first;
    expect((await second).kind).toBe('blocked');
    expect(queued).not.toHaveBeenCalled();
    expect(render().accountEpoch).toBe(2);
    expect(render().copy.notice).toBeNull();
  });
});

describe('normal acknowledged mutation reads', () => {
  it('queues a legacy save behind a successful acknowledgement refresh and uses the accepted revision', async () => {
    const { api, render } = await fixture();
    const reading = Promise.withResolvers<unknown>();
    const entered = Promise.withResolvers<void>();
    api.readWorkspace.mockImplementationOnce(() => {
      entered.resolve();
      return reading.promise;
    });
    const first = render().mutate(async () => ok({ revision: 4, id: 'one' }));
    await entered.promise;
    const next = vi.fn(async (revision: number) => ok({ revision: revision + 1, id: 'two' }));
    const second = render().mutate(next);
    expect(render().blocked).toBe(false);
    expect(next).not.toHaveBeenCalled();
    reading.resolve(ok({ revision: 5 }));
    api.readWorkspace.mockResolvedValue(ok({ revision: 6 }));
    expect(await first).toEqual({ revision: 4, id: 'one' });
    expect(await second).toEqual({ revision: 6, id: 'two' });
    expect(next).toHaveBeenCalledExactlyOnceWith(5);
    expect(render().blocked).toBe(false);
  });

  it('keeps the acknowledgement but refuses queued work if its refresh failed, even after a later recovery', async () => {
    const { api, render } = await fixture();
    const reading = Promise.withResolvers<unknown>();
    const entered = Promise.withResolvers<void>();
    api.readWorkspace.mockImplementationOnce(() => {
      entered.resolve();
      return reading.promise;
    });
    const first = render().mutateDetailed(async () => ok({ revision: 4, id: 'one' }));
    await entered.promise;
    const next = vi.fn();
    const second = render().mutate(next);
    reading.resolve(failure('TIMEOUT'));
    expect(await first).toEqual({ kind: 'acknowledged', receipt: { revision: 4, id: 'one' } });
    expect(await second).toBeNull();
    expect(render().blocked).toBe(true);
    expect(await render().mutate(next)).toBeNull();
    api.readWorkspace.mockResolvedValue(ok({ revision: 4 }));
    await render().refresh();
    expect(render().blocked).toBe(false);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('export conflict recovery', () => {
  it('refreshes Ready after a changed approval and exports again only on explicit request', async () => {
    const { api, render } = await fixture();
    const exportDelivery = vi.fn().mockResolvedValueOnce(failure('CONFLICT')).mockResolvedValueOnce(
      ok({ status: 'completed', receipt: { cancelled: true, count: 0, excluded: [] } }));
    const getExportStatus = vi.fn();
    const ready = () => useExport({ exportDelivery, getExportStatus }, render().reconcileConflict);
    api.readWorkspace.mockClear().mockResolvedValue(ok({ revision: 4, pieces: [{ id: 'one', revisionId: 'changed' }] }));
    ready().start(piece);
    await vi.waitFor(() => expect(render().workspace?.pieces?.[0]?.revisionId).toBe('changed'));
    expect(render().blocked).toBe(false);
    expect(api.readWorkspace).toHaveBeenCalledOnce();
    expect(exportDelivery).toHaveBeenCalledOnce();
    expect(getExportStatus).not.toHaveBeenCalled();
    ready().start(piece);
    await vi.waitFor(() => expect(ready().notice).toBe('Export cancelled.'));
    expect(exportDelivery).toHaveBeenCalledTimes(2);
  });

  it('invalidates the package and stays blocked when the post-dialog read fails', async () => {
    const { api, render } = await fixture();
    const exportDelivery = vi.fn().mockResolvedValue(ok({ status: 'pending' }));
    const getExportStatus = vi.fn().mockResolvedValue(ok({ status: 'failed', code: 'CONFLICT', fileSaved: false }));
    const invalidate = vi.fn();
    const earlier = Promise.withResolvers<unknown>();
    api.readWorkspace.mockClear().mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(failure('UNAVAILABLE'));
    const reading = render().refresh();
    await Promise.resolve();
    useExport({ exportDelivery, getExportStatus }, render().reconcileConflict).start(project, invalidate);
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledOnce());
    earlier.resolve(ok({ revision: 3 }));
    await reading;
    expect(api.readWorkspace).toHaveBeenCalledTimes(2);
    expect(render().blocked).toBe(true);
    expect(render().status).toContain('Unable to load workspace');
    api.readWorkspace.mockResolvedValueOnce(ok({ revision: 4 }));
    await render().refresh();
    expect(render().workspace?.revision).toBe(4);
    expect(render().blocked).toBe(false);
    expect(exportDelivery).toHaveBeenCalledOnce();
    expect(getExportStatus).toHaveBeenCalledOnce();
  });
});
