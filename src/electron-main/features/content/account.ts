import { z } from 'zod';
import { credentialProtection } from '../../security/credentials';
import type { ResourceHandle } from '../../persistence/public';
import type { Account, AccountProvider, Cursor, Protection, Session } from './account-types';

const cursorSchema = z.strictObject({ projectId: z.string().uuid(), section: z.enum(['Brief', 'Sources', 'Write', 'Review', 'Delivery']) });
const payloadSchema = z.strictObject({ version: z.literal(1), origin: z.string().max(2048), userId: z.string().uuid(), email: z.string().email().max(320), refreshToken: z.string().min(1).max(8192), cursor: cursorSchema.nullable() });
const fileSchema = z.strictObject({ version: z.literal(1), ciphertext: z.string().max(32768).nullable() });
type Payload = z.infer<typeof payloadSchema>;
type State = 'active' | 'signedOut' | 'restoring' | 'offline' | 'reauthRequired' | 'forgetFailed' | 'device';

const claimed = new WeakSet<ResourceHandle<'content.account'>>();
export function createAccount(handle: ResourceHandle<'content.account'>, protection: Protection = credentialProtection): Account {
  if (claimed.has(handle)) throw new Error('Duplicate account owner');
  claimed.add(handle);
  let session: Session | null = null;
  let cursor: Cursor | null = null;
  let payload: Payload | null = null;
  let state: State = 'signedOut';
  let epoch = 0;
  let origin = '';
  let provider: AccountProvider | undefined;
  let flight: Promise<boolean> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearTimer = () => { if (timer) clearTimeout(timer); timer = undefined; };
  const schedule = () => { clearTimer(); if (!session) return; timer = setTimeout(() => { void refresh(); }, Math.max(1000, session.expiresAt - Date.now() - 30000)); timer.unref(); };
  let writes = Promise.resolve();
  let onChange = () => {};
  const notify = () => { try { onChange(); } catch {} };
  let generation = 0;
  let retryAfter = 0;
  const secure = () => protection.available();
  const write = (value: Payload | null) => {
    const operation = writes.then(async () => {
      const ciphertext = value ? protection.encrypt(JSON.stringify(value)) : null;
      await handle.replace(JSON.stringify({ version: 1, ciphertext }));
    });
    writes = operation.catch(() => {});
    return operation;
  };
  const updatePayload = (ticket: number, update: (current: Payload) => Payload): Promise<boolean> => {
    const operation = writes.then(async () => {
      if (ticket !== generation || !payload) return false;
      try {
        const next = update(payload);
        const ciphertext = protection.encrypt(JSON.stringify(next));
        await handle.replace(JSON.stringify({ version: 1, ciphertext }));
        if (ticket !== generation) return false;
        payload = next;
        cursor = next.cursor;
        return true;
      } catch (error) {
        // Revoke queued updates before releasing the write queue after uncertainty.
        if (ticket === generation) { clearTimer(); ++generation; session = null; ++epoch; state = 'forgetFailed'; notify(); }
        throw error;
      }
    });
    writes = operation.then(() => {}, () => {});
    return operation;
  };
  async function refresh(): Promise<boolean> {
    if (flight) return flight;
    if (state === 'forgetFailed' || state === 'reauthRequired') return false;
    if (state === 'offline' && Date.now() < retryAfter) return false;
    if ((!payload && !session) || !provider) return false;
    const capturedToken = payload?.refreshToken ?? session!.refreshToken;
    const capturedUser = payload?.userId ?? session!.userId;
    const ticket = generation;
    flight = (async () => {
      if (!session) state = 'restoring';
      const result = await provider!.refresh(capturedToken);
      if (ticket !== generation) return false;
      if (result.kind === 'offline') { state = 'offline'; retryAfter = Date.now() + 1000; return false; }
      if (result.kind === 'invalid' || result.session.userId !== capturedUser) {
        session = null; payload = null; ++epoch; ++generation; state = 'reauthRequired'; notify();
        try { await write(null); } catch { state = 'forgetFailed'; }
        return false;
      }
      if (payload) {
        try {
          if (!await updatePayload(ticket, current => ({ ...current, email: result.session.email, refreshToken: result.session.refreshToken }))) return false;
        } catch { return false; }
      }
      if (ticket !== generation) return false;
      session = result.session; state = 'active'; schedule();
      return true;
    })().finally(() => { flight = undefined; });
    return flight;
  }
  return {
    onChange(listener) { onChange = listener; },
    async initialize(configuredOrigin: string | null, accountProvider: AccountProvider) {
      origin = configuredOrigin ?? ''; provider = accountProvider;
      if (!origin) { state = 'device'; return; }
      if (!secure()) return;
      try {
        const raw = await handle.read();
        if (raw === null) return;
        if (Buffer.byteLength(raw, 'utf8') > 65536) throw new Error('Invalid account record');
        const file = fileSchema.parse(JSON.parse(raw));
        if (file.ciphertext === null) return;
        const plaintext = protection.decrypt(file.ciphertext);
        if (Buffer.byteLength(plaintext, 'utf8') > 32768) throw new Error('Invalid account record');
        const loaded = payloadSchema.parse(JSON.parse(plaintext));
        if (loaded.origin !== origin) { state = 'reauthRequired'; return; }
        payload = loaded;
        await refresh();
      } catch { state = 'reauthRequired'; }
    },
    snapshot(configured: boolean, aiAvailable: boolean) {
      return { epoch, configured, mode: (!configured ? 'device' : session && (state === 'active' || state === 'offline' || state === 'restoring') ? 'account' : 'signedOut') as 'device' | 'account' | 'signedOut', email: session?.email ?? '', aiAvailable, secureStorage: secure(), remembered: !!payload, sessionState: state };
    },
    async beginAuth(): Promise<number | null> {
      clearTimer(); ++generation; ++epoch; session = null; payload = null; cursor = null; state = 'signedOut';
      const ticket = generation;
      try { await write(null); } catch { if (ticket === generation) state = 'forgetFailed'; return null; }
      return ticket === generation ? ticket : null;
    },
    async accept(next: Session, remember: boolean, ticket: number): Promise<boolean> {
      if (ticket !== generation) return false;
      try {
        if (remember) {
          if (!secure()) return false;
          const value: Payload = { version: 1, origin, userId: next.userId, email: next.email, refreshToken: next.refreshToken, cursor: null };
          await write(value); if (ticket !== generation) return false; payload = value;
        }
      } catch { state = 'forgetFailed'; return false; }
      if (ticket !== generation) return false;
      session = next; state = 'active'; schedule(); return true;
    },
    async token(): Promise<string | null> {
      const ticket = generation;
      if (session && state === 'active' && session.expiresAt > Date.now() + 30000) return session.accessToken;
      if ((payload || session) && await refresh()) return session?.accessToken ?? null;
      if (ticket === generation && session && session.expiresAt <= Date.now() && state !== 'offline') { session = null; ++epoch; state = 'reauthRequired'; }
      return null;
    },
    async retry() { if (state === 'offline' && (payload || session)) await refresh(); },
    async invalidate() {
      clearTimer(); ++generation; ++epoch; session = null; payload = null; state = 'reauthRequired';
      try { await write(null); } catch { state = 'forgetFailed'; }
    },
    async signOut() {
      const old = session?.accessToken ?? null;
      clearTimer(); ++generation; ++epoch; session = null; payload = null; cursor = null; state = 'signedOut';
      try { await write(null); return { ok: true, token: old }; }
      catch { state = 'forgetFailed'; return { ok: false, token: old }; }
    },
    getCursor(): Cursor | null { return cursor; },
    async setCursor(value: Cursor | null): Promise<boolean> {
      if (!session || state !== 'active') return false;
      if (!payload) { cursor = value; return true; }
      const ticket = generation;
      try { return await updatePayload(ticket, current => ({ ...current, cursor: value })); }
      catch { return false; }
    },
    async dispose() { clearTimer(); ++generation; session = null; onChange = () => {}; await writes; },
  };
}
