import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFixedHandle } from '../../../src/electron-main/persistence/executor';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import { createAccount } from '../../../src/electron-main/features/content/account';
import type { AccountProvider, Session } from '../../../src/electron-main/features/content/account-types';
import { createStore } from '../../../src/electron-main/features/content/store';
import type { ContentServices } from '../../../src/electron-main/features/content/services';

const dirs: string[] = [];
afterEach(async () => { vi.useRealTimers(); vi.restoreAllMocks(); await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
const protection = { available: () => true, encrypt: (value: string) => Buffer.from(value).toString('base64'), decrypt: (value: string) => Buffer.from(value, 'base64').toString() };
const origin = 'https://project.supabase.co';
const session = (refreshToken = 'refresh-one'): Session => ({ accessToken: 'access', refreshToken, expiresAt: Date.now() + 3600000, userId: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' });
async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'content-account-')); dirs.push(dir);
  const handle: ResourceHandle<'content.account'> = { [resourceHandleBrand]: { resource: 'content.account', invariant: v => v }, ...createFixedHandle(path.join(dir, 'resources/content'), 'account.json') };
  return { dir, handle };
}
const provider = (fn: AccountProvider['refresh']): AccountProvider => ({ refresh: fn });

describe('remembered account owner', () => {
  it('restores a rotated token and account cursor after reopening', async () => {
    const { dir, handle } = await setup();
    const account = createAccount({ ...handle }, protection);
    await account.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await account.beginAuth(); expect(ticket).not.toBeNull();
    expect(await account.accept(session(), true, ticket!)).toBe(true);
    const cursor = { projectId: '00000000-0000-4000-8000-000000000002', section: 'Write' as const };
    expect(await account.setCursor(cursor)).toBe(true);
    const disk = await readFile(path.join(dir, 'resources/content/account.json'), 'utf8');
    expect(disk).not.toContain('refresh-one'); expect(disk).not.toContain('test@example.com');
    await account.dispose();
    const refresh = vi.fn(async () => ({ kind: 'ok' as const, session: session('refresh-two') }));
    const restored = createAccount({ ...handle }, protection);
    await restored.initialize(origin, provider(refresh));
    expect(refresh).toHaveBeenCalledWith('refresh-one');
    expect(restored.snapshot(true, false)).toMatchObject({ mode: 'account', remembered: true, sessionState: 'active' });
    expect(restored.getCursor()).toEqual(cursor);
    await restored.dispose();
    const next = createAccount({ ...handle }, protection);
    const again = vi.fn(async () => ({ kind: 'offline' as const }));
    await next.initialize(origin, provider(again));
    expect(again).toHaveBeenCalledWith('refresh-two');
    expect(next.snapshot(true, false)).toMatchObject({ mode: 'signedOut', remembered: true, sessionState: 'offline' });
  });
  it('does not resurrect an account when sign-out wins a refresh race', async () => {
    const { handle } = await setup();
    const initial = createAccount({ ...handle }, protection);
    await initial.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await initial.beginAuth(); await initial.accept(session(), true, ticket!); await initial.dispose();
    let finish!: (value: { kind: 'ok'; session: Session }) => void;
    const pending = new Promise<{ kind: 'ok'; session: Session }>(resolve => { finish = resolve; });
    const account = createAccount({ ...handle }, protection);
    const loading = account.initialize(origin, provider(() => pending));
    await vi.waitFor(() => expect(account.snapshot(true, false).sessionState).toBe('restoring'));
    expect((await account.signOut()).ok).toBe(true);
    finish({ kind: 'ok', session: session('late') }); await loading;
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'signedOut', remembered: false });
    await account.dispose();
    const restarted = createAccount({ ...handle }, protection); const refresh = vi.fn(async () => ({ kind: 'offline' as const }));
    await restarted.initialize(origin, provider(refresh)); expect(refresh).not.toHaveBeenCalled();
  });
  it('clears revoked credentials and rejects a mismatched user', async () => {
    const { handle } = await setup();
    const initial = createAccount({ ...handle }, protection); await initial.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await initial.beginAuth(); await initial.accept(session(), true, ticket!); await initial.dispose();
    const account = createAccount({ ...handle }, protection);
    await account.initialize(origin, provider(async () => ({ kind: 'ok', session: { ...session(), userId: '00000000-0000-4000-8000-000000000003' } })));
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'signedOut', remembered: false, sessionState: 'reauthRequired' });
  });
  it('keeps the saved token offline and recovers without creating concurrent refreshes', async () => {
    const { handle } = await setup();
    const initial = createAccount({ ...handle }, protection); await initial.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await initial.beginAuth(); await initial.accept(session(), true, ticket!); await initial.dispose();
    let complete!: (value: { kind: 'ok'; session: Session }) => void;
    const pending = new Promise<{ kind: 'ok'; session: Session }>(resolve => { complete = resolve; });
    const refresh = vi.fn().mockResolvedValueOnce({ kind: 'offline' }).mockReturnValueOnce(pending);
    let time = Date.now(); vi.spyOn(Date, 'now').mockImplementation(() => time);
    const account = createAccount({ ...handle }, protection); await account.initialize(origin, provider(refresh));
    time += 1001; const first = account.retry(); const second = account.retry();
    expect(refresh).toHaveBeenCalledTimes(2);
    complete({ kind: 'ok', session: session('new-token') }); await Promise.all([first, second]);
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'account', remembered: true, sessionState: 'active' });
  });
  it('reports a failed durable sign-out and allows a later clear', async () => {
    const { handle } = await setup(); let fail = false;
    const faultHandle = { ...handle, replace: async (value: string) => { if (fail) throw new Error('fault'); await handle.replace(value); } };
    const account = createAccount(faultHandle, protection); await account.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await account.beginAuth(); await account.accept(session(), true, ticket!);
    fail = true; expect((await account.signOut()).ok).toBe(false);
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'signedOut', sessionState: 'forgetFailed' });
    fail = false; expect((await account.signOut()).ok).toBe(true);
    const restored = createAccount({ ...handle }, protection); const refresh = vi.fn(async () => ({ kind: 'offline' as const }));
    await restored.initialize(origin, provider(refresh)); expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes concurrent requests once while retaining the account epoch', async () => {
    const { handle } = await setup(); let complete!: (value: { kind: 'ok'; session: Session }) => void;
    const pending = new Promise<{ kind: 'ok'; session: Session }>(resolve => { complete = resolve; });
    const refresh = vi.fn(() => pending);
    const account = createAccount({ ...handle }, protection); await account.initialize(origin, provider(refresh));
    const ticket = await account.beginAuth(); await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, true, ticket!);
    const epoch = account.snapshot(true, false).epoch;
    const first = account.token(); const second = account.token();
    expect(refresh).toHaveBeenCalledTimes(1);
    complete({ kind: 'ok', session: session('rotated') });
    expect(await first).toBe('access'); expect(await second).toBe('access');
    expect(account.snapshot(true, false)).toMatchObject({ epoch, mode: 'account' });
  });
  it('does not persist credentials without secure storage', async () => {
    const { handle } = await setup(); const account = createAccount(handle, { ...protection, available: () => false });
    await account.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await account.beginAuth(); expect(await account.accept(session(), true, ticket!)).toBe(false);
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'signedOut', secureStorage: false, remembered: false });
    expect(await handle.read()).toBe(JSON.stringify({ version: 1, ciphertext: null }));
  });
  it('serializes a pending cursor write before sign-out clears the account', async () => {
    const { handle } = await setup();
    let release!: () => void; let pause = false;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const slow = { ...handle, replace: async (value: string) => { if (pause) { pause = false; await wait; } await handle.replace(value); } };
    const account = createAccount(slow, protection); await account.initialize(origin, provider(async () => ({ kind: 'offline' })));
    const ticket = await account.beginAuth(); await account.accept(session(), true, ticket!);
    pause = true; const saving = account.setCursor({ projectId: '00000000-0000-4000-8000-000000000002', section: 'Write' });
    await Promise.resolve(); const logout = account.signOut(); release();
    expect(await saving).toBe(false); expect((await logout).ok).toBe(true);
    const restored = createAccount({ ...handle }, protection); const refresh = vi.fn(async () => ({ kind: 'offline' as const }));
    await restored.initialize(origin, provider(refresh)); expect(refresh).not.toHaveBeenCalled();
  });
  it('prevents a late refresh from replacing a different signed-in account', async () => {
    const { handle } = await setup(); let complete!: (value: { kind: 'ok'; session: Session }) => void;
    const pending = new Promise<{ kind: 'ok'; session: Session }>(resolve => { complete = resolve; });
    const account = createAccount({ ...handle }, protection); await account.initialize(origin, provider(() => pending));
    let ticket = await account.beginAuth(); await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, true, ticket!);
    const refreshing = account.token();
    ticket = await account.beginAuth();
    const other = { ...session('other-refresh'), userId: '00000000-0000-4000-8000-000000000003', email: 'other@example.com' };
    expect(await account.accept(other, true, ticket!)).toBe(true);
    complete({ kind: 'ok', session: session('late-refresh') }); await refreshing;
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'account', email: 'other@example.com' });
    await account.dispose();
    const restored = createAccount({ ...handle }, protection); const refresh = vi.fn(async () => ({ kind: 'offline' as const }));
    await restored.initialize(origin, provider(refresh)); expect(refresh).toHaveBeenCalledWith('other-refresh');
  });

  it.each(['refresh-first', 'cursor-first'] as const)('serializes token rotation and cursor changes in %s order', async order => {
    const { handle } = await setup();
    let release!: () => void; let started!: () => void; let pause = false;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    const slow = { ...handle, replace: async (value: string) => { if (pause) { pause = false; started(); await wait; } await handle.replace(value); } };
    const account = createAccount(slow, protection);
    await account.initialize(origin, provider(async () => ({ kind: 'ok', session: session('rotated') })));
    const ticket = await account.beginAuth();
    await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, true, ticket!);
    const cursor = { projectId: '00000000-0000-4000-8000-000000000002', section: 'Review' as const };
    pause = true;
    const first = order === 'refresh-first' ? account.token() : account.setCursor(cursor);
    await entered;
    const second = order === 'refresh-first' ? account.setCursor(cursor) : account.token();
    release(); await Promise.all([first, second]);
    expect(account.getCursor()).toEqual(cursor);
    await account.dispose();
    const refresh = vi.fn(async () => ({ kind: 'offline' as const }));
    const restored = createAccount({ ...handle }, protection);
    await restored.initialize(origin, provider(refresh));
    expect(refresh).toHaveBeenCalledWith('rotated');
  });

  it('publishes a confirmed revocation from a timer without an account command', async () => {
    vi.useFakeTimers();
    const { handle } = await setup();
    const account = createAccount({ ...handle }, protection);
    await account.initialize(origin, provider(async () => ({ kind: 'invalid' })));
    const ticket = await account.beginAuth();
    await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, false, ticket!);
    const changed = vi.fn(); account.onChange(changed);
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'signedOut', sessionState: 'reauthRequired' });
    await account.dispose();
  });

  it('publishes account invalidation to the store when a timer confirms revocation', async () => {
    vi.useFakeTimers();
    const { handle } = await setup();
    const account = createAccount({ ...handle }, protection);
    await account.initialize(origin, provider(async () => ({ kind: 'invalid' })));
    const ticket = await account.beginAuth();
    await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, false, ticket!);
    const workspace: ResourceHandle<'content.workspace'> = { [resourceHandleBrand]: { resource: 'content.workspace', invariant: v => v }, read: async () => null, replace: async () => {} };
    const services: ContentServices = {
      getAccount: () => account.snapshot(true, false),
      signIn: async () => ({ ok: false, error: { code: 'UNAVAILABLE', message: '', requestId: '' } }),
      signUp: async () => ({ ok: false, error: { code: 'UNAVAILABLE', message: '', requestId: '' } }),
      signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
      recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      loadWorkspace: async () => ({ ok: true, value: null }),
      saveWorkspace: async () => ({ ok: true, value: null }),
      generate: async () => { throw new Error('unavailable'); },
      dispose: () => account.dispose(),
    };
    const publish = vi.fn();
    const store = await createStore(workspace, publish, services, undefined, account);
    await vi.advanceTimersByTimeAsync(1000);
    expect(publish).toHaveBeenCalledWith('changed', { revision: 0, accountEpoch: 2 });
    await store.dispose();
  });

  it.each(['before', 'after'] as const)('does not retry a rotation after a %s replacement fault', async fault => {
    const { handle } = await setup(); let fail = false;
    const faulty = { ...handle, replace: async (value: string) => { if (fail && fault === 'before') throw new Error('before'); await handle.replace(value); if (fail) throw new Error('after'); } };
    const refresh = vi.fn(async () => ({ kind: 'ok' as const, session: session('rotated') }));
    const account = createAccount(faulty, protection); await account.initialize(origin, provider(refresh));
    const ticket = await account.beginAuth(); await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, true, ticket!);
    fail = true; expect(await account.token()).toBeNull();
    expect(account.snapshot(true, false)).toMatchObject({ mode: 'signedOut', sessionState: 'forgetFailed' });
    await account.token(); await account.retry(); expect(refresh).toHaveBeenCalledTimes(1);
    fail = false; expect((await account.signOut()).ok).toBe(true);
    await account.dispose();
  });

  it.each(['before', 'after'] as const)('rejects queued cursor writes after a %s rotation replacement fault', async fault => {
    const { handle } = await setup();
    let failNext = false;
    let release!: () => void;
    let started!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    const replace = vi.fn(async (value: string) => {
      if (failNext) {
        failNext = false; started(); await wait;
        if (fault === 'after') await handle.replace(value);
        throw new Error(`Synthetic ${fault}-replacement fault`);
      }
      await handle.replace(value);
    });
    const refresh = vi.fn(async () => ({ kind: 'ok' as const, session: session('rotated') }));
    const account = createAccount({ ...handle, replace }, protection);
    try {
      await account.initialize(origin, provider(refresh));
      const ticket = await account.beginAuth();
      await account.accept({ ...session(), expiresAt: Date.now() + 1000 }, true, ticket!);
      const epoch = account.snapshot(true, false).epoch;
      failNext = true;
      const rotating = account.token();
      await entered;
      const saving = account.setCursor({ projectId: '00000000-0000-4000-8000-000000000002', section: 'Review' });
      const writesAtFault = replace.mock.calls.length;
      release();
      expect(await rotating).toBeNull();
      expect(await saving).toBe(false);
      expect(replace).toHaveBeenCalledTimes(writesAtFault);
      expect(account.snapshot(true, false)).toMatchObject({ epoch: epoch + 1, mode: 'signedOut', sessionState: 'forgetFailed' });
      const file = JSON.parse((await handle.read())!) as { ciphertext: string };
      expect(JSON.parse(protection.decrypt(file.ciphertext))).toMatchObject({ refreshToken: fault === 'after' ? 'rotated' : 'refresh-one', cursor: null });
      expect(await account.token()).toBeNull();
      await account.retry();
      expect(refresh).toHaveBeenCalledTimes(1);
      expect((await account.signOut()).ok).toBe(true);
      expect(JSON.parse((await handle.read())!)).toEqual({ version: 1, ciphertext: null });
    } finally { release(); await account.dispose(); }
  });

});
