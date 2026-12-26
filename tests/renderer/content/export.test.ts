import { afterEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, cleanup: undefined as undefined | (() => void) }));
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (value: unknown) => { hooks.values[index] = value; }];
  },
  useRef: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = { current: initial };
    return hooks.values[index];
  },
  useEffect: (effect: () => () => void) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) { hooks.values[index] = true; hooks.cleanup = effect(); }
  }
}));
import { useExport } from '../../../src/electron-renderer/features/content/useExport';
import type { ContentApi } from '../../../src/electron-renderer/features/content/session';

const failure = (code: 'TIMEOUT' | 'NOT_FOUND') => ({ ok: false as const, error: { code, message: code, requestId: 'request' } });
const render = (api: Pick<ContentApi, 'exportDelivery' | 'getExportStatus'>) => { hooks.cursor = 0; return useExport(api, vi.fn()); };
afterEach(() => { hooks.cleanup?.(); hooks.cleanup = undefined; hooks.values = []; vi.useRealTimers(); });

describe('export status reconciliation', () => {
  it('keeps the same export active through status timeouts until completion', async () => {
    vi.useFakeTimers();
    const exportDelivery = vi.fn().mockResolvedValue(failure('TIMEOUT'));
    const getExportStatus = vi.fn().mockResolvedValueOnce(failure('TIMEOUT')).mockResolvedValueOnce({ ok: true, value: { status: 'pending' } }).mockResolvedValueOnce({ ok: true, value: { status: 'completed', receipt: { cancelled: false, count: 1, excluded: [] } } });
    const api = { exportDelivery, getExportStatus };
    render(api).start({ projectId: 'project', pieceId: null });
    await vi.waitFor(() => expect(getExportStatus).toHaveBeenCalledTimes(1));
    expect(render(api).notice).toBe('Confirming export status...');
    render(api).start({ projectId: null, pieceId: 'other' });
    expect(exportDelivery).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(render(api).notice).toBe('Waiting for export...');
    await vi.advanceTimersByTimeAsync(500);
    expect(render(api).notice).toBe('Exported 1 piece.');
    const exportId = exportDelivery.mock.calls[0]?.[0].exportId;
    expect(getExportStatus.mock.calls.map(call => call[0])).toEqual([{ exportId }, { exportId }, { exportId }]);
  });
  it('stops polling when its view unmounts', async () => {
    vi.useFakeTimers();
    const exportDelivery = vi.fn().mockResolvedValue({ ok: true, value: { status: 'pending' } });
    const getExportStatus = vi.fn();
    const api = { exportDelivery, getExportStatus };
    render(api).start({ projectId: 'project', pieceId: null });
    await Promise.resolve();
    hooks.cleanup?.();
    hooks.cleanup = undefined;
    await vi.advanceTimersByTimeAsync(1000);
    expect(getExportStatus).not.toHaveBeenCalled();
  });
  it('stops on an unknown export without starting it again', async () => {
    const exportDelivery = vi.fn().mockRejectedValue(new Error('transport'));
    const getExportStatus = vi.fn().mockResolvedValue(failure('NOT_FOUND'));
    const api = { exportDelivery, getExportStatus };
    render(api).start({ projectId: 'project', pieceId: null });
    await vi.waitFor(() => expect(getExportStatus).toHaveBeenCalledTimes(1));
    expect(render(api).notice).toContain('outcome is unknown');
    expect(exportDelivery).toHaveBeenCalledTimes(1);
  });
});

describe('guarded project exports', () => {
  const expectation = { projectId: 'project', expectedRevision: 4, expectedAccountEpoch: 7 };
  const selector = { projectId: 'project', pieceId: null, expectation };

  it('retains the expectation, invalidates on a rejected preview, and never retries the start', async () => {
    const exportDelivery = vi.fn().mockResolvedValue({ ok: false, error: { code: 'CONFLICT', message: 'Changed' } });
    const api = { exportDelivery, getExportStatus: vi.fn() };
    const stale = vi.fn();
    render(api).start(selector, stale);
    await Promise.resolve();
    expect(exportDelivery).toHaveBeenCalledExactlyOnceWith({ ...selector, exportId: expect.any(String) });
    expect(api.getExportStatus).not.toHaveBeenCalled();
    expect(stale).toHaveBeenCalledOnce();
  });

  it('expires a preview that changed during a save dialog', async () => {
    vi.useFakeTimers();
    const exportDelivery = vi.fn().mockResolvedValue({ ok: true, value: { status: 'pending' } });
    const getExportStatus = vi.fn().mockResolvedValue({ ok: true, value: { status: 'failed', code: 'CONFLICT', fileSaved: false } });
    const api = { exportDelivery, getExportStatus };
    const stale = vi.fn();
    render(api).start(selector, stale);
    await vi.advanceTimersByTimeAsync(501);
    expect(stale).toHaveBeenCalledOnce();
    expect(exportDelivery).toHaveBeenCalledOnce();
    expect(render(api).notice).not.toMatch(/Exported/);
  });

  it.each([
    [false, 'Nothing eligible to export. No file was saved.'],
    [true, 'Export cancelled.']
  ] as const)('reports empty versus cancelled (%s) with no saved file claim', async (cancelled, message) => {
    const receipt = { count: 0, cancelled, excluded: [] };
    const api = { exportDelivery: vi.fn().mockResolvedValue({ ok: true, value: { status: 'completed', receipt } }), getExportStatus: vi.fn() };
    render(api).start(selector);
    await Promise.resolve();
    expect(render(api).notice).toEqual(message);
  });
});
