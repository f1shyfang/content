import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, chmod, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runElectronSequence } from '../../../scripts/electron-harness';

assert(process.env.CONTENT_SUPABASE_URL && process.env.CONTENT_SUPABASE_ANON_KEY, 'UNAVAILABLE: cloud configuration is required');
const settings = await fetch(`${process.env.CONTENT_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: process.env.CONTENT_SUPABASE_ANON_KEY }, signal: AbortSignal.timeout(7000) });
assert(settings.ok && (await settings.json()).mailer_autoconfirm === true, 'UNAVAILABLE: synthetic sign-up requires automatic confirmation so no email is sent');
await mkdir('artifacts/e01', { recursive: true });
const accountFile = path.resolve('artifacts/e01/private-cloud-fixtures.json');
let fixtures: { email: string; password: string; created: boolean }[];
try {
  const saved: unknown = JSON.parse(await readFile(accountFile, 'utf8'));
  assert(Array.isArray(saved) && saved.length === 2 && saved.every(value => value && typeof value === 'object' && /^content-cloud-e01-[a-z0-9-]+@example\.com$/.test(value.email) && typeof value.password === 'string' && value.password.length >= 8 && typeof value.created === 'boolean'), 'Invalid synthetic fixture');
  fixtures = saved;
} catch (error) {
  if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') throw error;
  fixtures = ['first', 'second'].map(role => ({ email: `content-cloud-e01-${role}-${randomUUID()}@example.com`, password: `${randomUUID()}A9!`, created: false }));
  await writeFile(accountFile, JSON.stringify(fixtures), { mode: 0o600, flag: 'wx' });
}
await chmod(accountFile, 0o600);
assert.equal((await stat(accountFile)).mode & 0o077, 0);
const evidence = await runElectronSequence('E01 real cloud account isolation', async sequence => {
  let page = sequence.page;
  const enter = async () => { await page.evaluate(() => { location.hash = '#/content'; }); page.setDefaultTimeout(15000); };
  const account = async (index: number, create: boolean) => {
    const fixture = fixtures[index]!;
    await sequence.application.context().tracing.stop();
    try {
      const result = await page.evaluate(async ({ email, password, create }) => {
        const api = window.desktop.content;
        return create ? api.signUp({ email, password }) : api.signIn({ email, password });
      }, { email: fixture.email, password: fixture.password, create });
      assert(result.ok && result.value.status === 'signedIn', 'Synthetic account authentication failed; credentials omitted');
      fixture.created = true;
      await writeFile(accountFile, JSON.stringify(fixtures), { mode: 0o600 });
    } finally { await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false }); }
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  };
  await enter();
  await account(0, !fixtures[0]!.created);
  const sourceId = await page.evaluate(async () => {
    const api = window.desktop.content;
    let w = await api.readWorkspace(); if (!w.ok) throw new Error('read');
    const calendar = await api.saveCalendarPreferences({ expectedRevision: w.value.revision, displayTimeZone: 'Australia/Sydney' }); if (!calendar.ok) throw new Error(calendar.error.code);
    w = await api.readWorkspace(); if (!w.ok) throw new Error('read');
    const id = crypto.randomUUID();
    const text = 'The team asked for clearer next actions at the end of planning meetings. We tried writing down one next action. We have no measured results.';
    const bytes = new TextEncoder().encode(text); let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
    const begin = await api.beginImport({ expectedRevision: w.value.revision, importId: id, projectId: null, title: 'Private account import', filename: 'private.txt', format: 'txt', byteLength: bytes.length }); if (!begin.ok) throw new Error(begin.error.code);
    const upload = await api.uploadImportChunk({ expectedRevision: begin.value.revision, importId: id, offset: 0, base64: btoa(binary) }); if (!upload.ok) throw new Error(upload.error.code);
    const process = await api.processImport({ expectedRevision: upload.value.revision, importId: id }); if (!process.ok) throw new Error(process.error.code);
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) { w = await api.readWorkspace(); if (!w.ok) throw new Error(w.error.code); if (w.value.sources.find(source => source.id === id)?.revisionId) return id; await new Promise(resolve => setTimeout(resolve, 100)); }
    throw new Error('Cloud extraction did not finish');
  });
  const original = await page.evaluate(sourceId => window.desktop.content.readOriginalChunk({ sourceId, offset: 0 }), sourceId); assert(original.ok);
  const before = await page.evaluate(() => window.desktop.content.readWorkspace()); assert(before.ok);
  assert.equal(before.value.calendar?.displayTimeZone, 'Australia/Sydney');
  assert((await page.evaluate(() => window.desktop.content.signOut())).ok);
  await account(1, !fixtures[1]!.created);
  const hidden = await page.evaluate(async sourceId => ({ workspace: await window.desktop.content.readWorkspace(), original: await window.desktop.content.readOriginalChunk({ sourceId, offset: 0 }), audio: await window.desktop.content.readImportAudioChunk({ sourceId, offset: 0 }), save: await window.desktop.content.saveOriginal({ sourceId, exportId: crypto.randomUUID() }) }), sourceId);
  assert(hidden.workspace.ok && !hidden.workspace.value.sources.some(source => source.id === sourceId));
  assert(!hidden.original.ok && hidden.original.error.code === 'NOT_FOUND');
  assert(!hidden.audio.ok && hidden.audio.error.code === 'NOT_FOUND');
  assert(!hidden.save.ok && hidden.save.error.code === 'NOT_FOUND');
  assert((await page.evaluate(() => window.desktop.content.signOut())).ok);
  await sequence.restart(); page = sequence.page; await enter(); await account(0, false);
  const restored = await page.evaluate(() => window.desktop.content.readWorkspace()); assert(restored.ok);
  assert.deepEqual(restored.value, before.value);
  assert.deepEqual(await page.evaluate(sourceId => window.desktop.content.readOriginalChunk({ sourceId, offset: 0 }), sourceId), original);
  assert((await page.evaluate(() => window.desktop.content.signOut())).ok);
  return ['Real cloud CAS retains the calendar, original and extracted revision', 'Second account cannot read workspace source, original, audio or save original by UUID', 'A fresh process restores exactly the original account workspace, calendar and bytes'];
});
await writeFile('artifacts/e01/cloud-result.json', JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence));
process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
