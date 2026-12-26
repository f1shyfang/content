import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';

const directory = await mkdtemp(path.join(tmpdir(), 'content-session-provider-'));
const fixtureFile = path.join(directory, 'provider.json');
const entry = path.join(directory, 'bootstrap.cjs');
const output = path.resolve(`artifacts/content-session-${randomUUID()}.json`);
const primary = { id: randomUUID(), email: 'content-session-one@example.com' };
const secondary = { id: randomUUID(), email: 'content-session-two@example.com' };
type Fixture = { accounts: typeof primary[]; workspaces: Record<string, Workspace>; refreshes: number; logins: number; revoked: boolean; offline: boolean; sequence: number; readFailures: number };
const fixture: Fixture = { accounts: [primary, secondary], workspaces: {}, refreshes: 0, logins: 0, revoked: false, offline: false, sequence: 0, readFailures: 0 };
await writeFile(fixtureFile, JSON.stringify(fixture), { mode: 0o600 });
await writeFile(entry, `
const { app } = require('electron');
const fs = require('node:fs');
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const fixture = ${JSON.stringify(fixtureFile)};
const load = () => JSON.parse(fs.readFileSync(fixture, 'utf8'));
const save = value => fs.writeFileSync(fixture, JSON.stringify(value));
globalThis.fetch = async (input, init = {}) => {
 const url = new URL(String(input));
 if (url.origin !== 'https://content-session-fixture.supabase.co') throw new Error('Unexpected fixture network request');
 const state = load();
 const body = init.body ? JSON.parse(init.body) : {};
 const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
 if (state.offline) return response({ error: 'fixture_offline' }, 503);
 if (url.pathname === '/auth/v1/token' || url.pathname === '/auth/v1/signup') {
  const refresh = url.searchParams.get('grant_type') === 'refresh_token';
  if (refresh && state.revoked) return response({ error: 'invalid_grant' }, 400);
  const who = refresh ? state.accounts.find(item => body.refresh_token?.includes(item.id)) : state.accounts.find(item => item.email === body.email);
  if (!who) return response({ error: 'invalid_credentials' }, 400);
  if (refresh) state.refreshes++; else state.logins++;
  state.sequence++; save(state);
  if (refresh) await new Promise(resolve => setTimeout(resolve, 50));
  return response({ access_token: 'fixture-access:' + who.id + ':' + state.sequence, refresh_token: 'fixture-refresh:' + who.id + ':' + state.sequence, expires_in: 3600, user: who });
 }
 if (url.pathname === '/auth/v1/logout') return response({});
 const auth = new Headers(init.headers).get('Authorization') || '';
 const who = state.accounts.find(item => auth.includes(item.id));
 if (!who) return response({ error: 'unauthorized' }, 401);
 if (url.pathname === '/rest/v1/content_workspace') {
  if (state.readFailures > 0) { state.readFailures--; save(state); return response({ error: 'fixture_read_unavailable' }, 503); }
  return response(state.workspaces[who.id] ? [{ value: state.workspaces[who.id] }] : []);
 }
 if (url.pathname === '/rest/v1/rpc/content_save_workspace') {
  if ((state.workspaces[who.id]?.revision ?? 0) !== body.p_expected_revision) return response(false);
  state.workspaces[who.id] = body.p_value; save(state); return response(true);
 }
 throw new Error('Unexpected fixture endpoint');
};
require(${JSON.stringify(path.resolve('.vite/build/bootstrap.cjs'))});
`);
const previousOrigin = process.env.CONTENT_SUPABASE_URL;
const previousKey = process.env.CONTENT_SUPABASE_ANON_KEY;
process.env.CONTENT_SUPABASE_URL = 'https://content-session-fixture.supabase.co';
process.env.CONTENT_SUPABASE_ANON_KEY = 'fixture-publishable-key';
const checks: string[] = [];
const passed = (name: string) => { checks.push(name); console.log(`PASS ${name}`); };
const waitFor = async (probe: () => Promise<boolean>, description: string) => {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) { if (await probe()) return; await new Promise(resolve => setTimeout(resolve, 150)); }
  throw new Error(`Expected state did not arrive: ${description}`);
};
const update = async (change: Partial<Fixture>) => { const value = JSON.parse(await readFile(fixtureFile, 'utf8')); await writeFile(fixtureFile, JSON.stringify({ ...value, ...change })); };
try {
  const result = await runElectronSequence('Content remembered session workflow', async sequence => {
    const enter = async () => { await sequence.page.evaluate(() => { location.hash = '#/content'; }); sequence.page.setDefaultTimeout(12000); };
    const account = () => sequence.page.evaluate(() => window.desktop.content.getAccount());
    const read = async () => { const value = await sequence.page.evaluate(() => window.desktop.content.readWorkspace()); assert(value.ok, 'Workspace read must succeed'); return value.value; };
    const signIn = async (who: typeof primary, remember: boolean, action: 'Sign in' | 'Create account' = 'Sign in') => {
      await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
      await sequence.page.getByLabel('Email', { exact: true }).fill(who.email);
      await sequence.page.getByLabel('Password', { exact: true }).fill('synthetic-session-password');
      const rememberOption = sequence.page.getByRole('checkbox', { name: 'Remember this device', exact: true });
      if (remember || await rememberOption.isChecked()) await rememberOption.setChecked(remember);
      await sequence.page.getByRole('button', { name: action, exact: true }).click();
      await sequence.page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    };
    const signOut = async () => {
      await sequence.page.locator('.content-sidebar').getByRole('button', { name: 'Brand & account', exact: true }).click();
      await sequence.page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
      const current = await account(); assert(current.ok && current.value.mode === 'signedOut' && !current.value.remembered);
    };
    const restart = async () => { await sequence.restart(); await enter(); };
    await enter();
    const initial = await account();
    assert(initial.ok && initial.value.configured && initial.value.mode === 'signedOut');
    if (process.env.CONTENT_SESSION_EXPECT_UNAVAILABLE === '1') {
      assert.equal(initial.value.secureStorage, false);
      assert(await sequence.page.getByRole('checkbox', { name: 'Remember this device', exact: true }).isDisabled());
      const refused = await sequence.page.evaluate(input => window.desktop.content.signIn(input), { email: primary.email, password: 'synthetic-session-password', rememberDevice: true });
      assert(!refused.ok, 'Main must reject remembering without secure storage');
      await signIn(primary, false);
      const transient = await account(); assert(transient.ok && transient.value.mode === 'account' && !transient.value.remembered);
      await restart();
      const reopened = await account(); assert(reopened.ok && reopened.value.mode === 'signedOut');
      passed('Unavailable protected storage disables remembering, rejects direct remember requests and permits transient sign-in');
      return checks;
    }
    if (!initial.value.secureStorage) throw new Error('UNAVAILABLE: real protected OS credential storage is required for remembered session acceptance');
    await signIn(primary, true, 'Create account');
    const current = await account(); assert(current.ok && current.value.remembered);
    await sequence.page.getByLabel('Project name', { exact: true }).fill('Remembered synthetic project');
    await sequence.page.getByRole('button', { name: 'New project', exact: true }).click();
    await sequence.page.getByRole('heading', { name: 'Remembered synthetic project', exact: true }).waitFor();
    const ids = await sequence.page.evaluate(async () => {
      const api = window.desktop.content;
      const first = await api.readWorkspace(); if (!first.ok) throw new Error('read');
      const projectId = first.value.projects[0]!.id;
      const piece = await api.createPiece({ expectedRevision: first.value.revision, projectId, name: 'Approved remembered piece', channel: 'linkedin' });
      if (!piece.ok || !piece.value.id) throw new Error('piece');
      const saved = await api.savePiece({ expectedRevision: piece.value.revision, pieceId: piece.value.id, body: { channel: 'linkedin', segments: ['Synthetic approved text survives a full process restart.'] } }); if (!saved.ok) throw new Error('save');
      const review = await api.saveReview({ expectedRevision: saved.value.revision, pieceId: piece.value.id, checks: { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true }, questions: [], notes: 'Private synthetic note' }); if (!review.ok) throw new Error('review');
      const approval = await api.approvePiece({ expectedRevision: review.value.revision, pieceId: piece.value.id }); if (!approval.ok) throw new Error('approval');
      return { projectId, pieceId: piece.value.id };
    });
    await sequence.page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Delivery', exact: true }).click();
    await waitFor(() => sequence.page.evaluate(async projectId => { const r = await window.desktop.content.getResume(); return r.ok && r.value.cursor?.projectId === projectId && r.value.cursor.section === 'Delivery'; }, ids.projectId), 'saved Delivery cursor');
    const before = await read();
    const ready = await sequence.page.evaluate(id => window.desktop.content.getDelivery({ projectId: id, pieceId: null }), ids.projectId);
    assert(ready.ok && ready.value.pieces.length === 1);
    passed('Remembered account creation, project creation, exact approval and section persistence use the production bridge');
    const accountBefore = await account();
    assert(accountBefore.ok);
    assert.equal(ready.value.revision, before.revision);
    assert.equal(ready.value.accountEpoch, accountBefore.value.epoch);
    const userData = await sequence.application.evaluate(({ app }) => app.getPath('userData'));
    assert(userData === sequence.profile || userData.startsWith(sequence.profile + path.sep));
    const resourceDirectory = path.join(userData, 'resources', 'content');
    for (const name of await readdir(resourceDirectory)) {
      const bytes = await readFile(path.join(resourceDirectory, name), 'utf8');
      assert(!bytes.includes('fixture-refresh:') && !bytes.includes('fixture-access:') && !bytes.includes('synthetic-session-password'), 'Durable resources must not contain plaintext credentials');
    }
    passed('Application resources contain no plaintext access token, refresh token or password');
    await restart();
    await sequence.page.getByRole('heading', { name: 'Remembered synthetic project', exact: true }).waitFor();
    assert.match(await sequence.page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Delivery', exact: true }).getAttribute('class') ?? '', /selected/);
    assert.deepEqual(await read(), before);
    const cursor = await sequence.page.evaluate(() => window.desktop.content.getResume());
    assert(cursor.ok && cursor.value.cursor?.projectId === ids.projectId && cursor.value.cursor.section === 'Delivery');
    const reopened = await sequence.page.evaluate(id => window.desktop.content.getDelivery({ projectId: id, pieceId: null }), ids.projectId);
    assert(reopened.ok);
    assert.equal(reopened.value.revision, before.revision);
    assert.equal(reopened.value.accountEpoch, cursor.value.accountEpoch);
    assert.deepEqual(reopened.value.pieces, ready.value.pieces);
    assert.deepEqual(reopened.value.excluded, ready.value.excluded);
    passed('A fresh Electron process restores the same account, project, section and exact approved revision');
    const beforeReadFailure: Fixture = JSON.parse(await readFile(fixtureFile, 'utf8'));
    await update({ readFailures: 1 });
    await restart();
    await account();
    assert.deepEqual(await read(), before);
    await sequence.page.getByRole('heading', { name: 'Remembered synthetic project', exact: true }).waitFor();
    const afterReadFailure: Fixture = JSON.parse(await readFile(fixtureFile, 'utf8'));
    assert.equal(afterReadFailure.readFailures, 0);
    assert.equal(afterReadFailure.logins, beforeReadFailure.logins);
    passed('A cloud read failure after restored authentication recovers on retry without another login');
    const destination = path.join(directory, 'approved-export.json');
    await sequence.application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, destination);
    const exported = await sequence.page.evaluate(async id => {
      const api = window.desktop.content; const exportId = crypto.randomUUID();
      let value = await api.exportDelivery({ exportId, projectId: id, pieceId: null });
      const until = Date.now() + 8000;
      while (value.ok && value.value.status === 'pending' && Date.now() < until) { await new Promise(resolve => setTimeout(resolve, 50)); value = await api.getExportStatus({ exportId }); }
      return value;
    }, ids.projectId);
    assert(exported.ok && exported.value.status === 'completed');
    const exportedData = JSON.parse(await readFile(destination, 'utf8'));
    assert.deepEqual(exportedData.pieces[0].segments, ready.value.pieces[0]!.body.segments);
    assert(!(await readFile(destination, 'utf8')).includes('Private synthetic note'));
    passed('Reopened approval exports exact public text through the real persistence adapter');
    const epochBefore = await account();
    const providerBefore: Fixture = JSON.parse(await readFile(fixtureFile, 'utf8'));
    await sequence.application.evaluate(() => { const realNow = Date.now.bind(Date); Date.now = () => realNow() + 3590000; });
    const refreshed = await sequence.page.evaluate(() => Promise.all([window.desktop.content.readWorkspace(), window.desktop.content.readWorkspace(), window.desktop.content.getAccount()]));
    assert(refreshed.every(item => item.ok));
    const epochAfter = await account();
    assert(epochBefore.ok && epochAfter.ok && epochBefore.value.epoch === epochAfter.value.epoch);
    const providerAfter: Fixture = JSON.parse(await readFile(fixtureFile, 'utf8'));
    assert.equal(providerAfter.refreshes, providerBefore.refreshes + 1);
    passed('Concurrent working requests share refresh and preserve account epoch');
    await signOut();
    assert(!(await sequence.page.locator('body').innerText()).includes('Remembered synthetic project'));
    const denied = await sequence.page.evaluate(() => window.desktop.content.readWorkspace()); assert(!denied.ok && denied.error.code === 'FORBIDDEN');
    await restart();
    const signedOut = await account(); assert(signedOut.ok && signedOut.value.mode === 'signedOut');
    const forgotten = await sequence.page.evaluate(() => window.desktop.content.getResume()); assert(forgotten.ok ? forgotten.value.cursor === null : forgotten.error.code === 'FORBIDDEN');
    passed('Sign-out clears private UI, denies reads and stays signed out after restart');
    await signIn(primary, false);
    await restart();
    const transient = await account(); assert(transient.ok && transient.value.mode === 'signedOut');
    passed('Unchecked remember option requires sign-in in the next full process');
    await signIn(secondary, true);
    assert.equal((await read()).projects.length, 0);
    const otherCursor = await sequence.page.evaluate(() => window.desktop.content.getResume()); assert(otherCursor.ok && otherCursor.value.cursor === null);
    assert(!(await sequence.page.locator('body').innerText()).includes('Remembered synthetic project'));
    passed('A second principal receives neither the first workspace nor its resume cursor');
    await signOut();
    await signIn(primary, true);
    await update({ offline: true });
    await restart();
    const offline = await account(); assert(offline.ok && offline.value.mode === 'signedOut' && offline.value.sessionState === 'offline');
    assert(!(await sequence.page.locator('body').innerText()).includes('Remembered synthetic project'));
    await update({ offline: false });
    await waitFor(async () => { const result = await account(); return result.ok && result.value.mode === 'account'; }, 'recovered account after retry throttle');
    const recovered = await account(); assert(recovered.ok && recovered.value.mode === 'account');
    assert.equal((await read()).projects[0]?.id, ids.projectId);
    passed('Offline restore hides private work and recovers the same principal after connectivity returns');
    await update({ revoked: true });
    await restart();
    const revoked = await account(); assert(revoked.ok && revoked.value.mode === 'signedOut' && !revoked.value.remembered);
    assert(!(await sequence.page.locator('body').innerText()).includes('Remembered synthetic project'));
    await restart();
    const stillRevoked = await account(); assert(stillRevoked.ok && stillRevoked.value.mode === 'signedOut');
    passed('Revoked refresh credentials are forgotten and cannot restore private work');
    return checks;
  }, undefined, { entry, timeoutMs: 240000 });
  await mkdir(path.dirname(output), { recursive: true });
  const unavailableStorage = process.env.CONTENT_SESSION_EXPECT_UNAVAILABLE === '1';
  await writeFile(output, JSON.stringify({ result, checks, providerInterception: true, synthetic: true, crypto: unavailableStorage ? 'Protected OS storage unavailable; refusal and transient sign-in verified' : 'real protected OS backend', exportDialog: unavailableStorage ? 'Not exercised in unavailable-storage scenario' : 'Only the selected destination is substituted; file writes and contents are real.', liveProviderEvidence: false }, null, 2) + '\n');
  console.log(JSON.stringify({ ...result, summary: output }));
  process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
} finally {
  if (previousOrigin === undefined) delete process.env.CONTENT_SUPABASE_URL; else process.env.CONTENT_SUPABASE_URL = previousOrigin;
  if (previousKey === undefined) delete process.env.CONTENT_SUPABASE_ANON_KEY; else process.env.CONTENT_SUPABASE_ANON_KEY = previousKey;
  await rm(directory, { recursive: true, force: true });
}
