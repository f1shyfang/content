import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runElectronSequence } from '../../../scripts/electron-harness';

const credentialFile = process.env.CONTENT_LIVE_ACCOUNT_FILE;
if (!credentialFile || !process.env.CONTENT_SUPABASE_URL || !process.env.CONTENT_SUPABASE_ANON_KEY) throw new Error('UNAVAILABLE: synthetic account and cloud configuration are required');
assert.equal((await stat(credentialFile)).mode & 0o077, 0, 'Synthetic account file must be private');
const raw: unknown = JSON.parse(await readFile(credentialFile, 'utf8'));
assert(raw && typeof raw === 'object');
const value: unknown = Reflect.get(raw, 'secondAccount');
assert(value && typeof value === 'object', 'This scenario uses only the secondary synthetic account');
const email: unknown = Reflect.get(value, 'email');
const password: unknown = Reflect.get(value, 'password');
assert(typeof email === 'string' && /^content-(?:cloud|combined)-[a-zA-Z0-9-]+@example\.com$/.test(email));
assert(typeof password === 'string' && password.length >= 8);
const output = path.resolve(`artifacts/content-session-live-${randomUUID()}.json`);
const temporary = await mkdtemp(path.join(tmpdir(), 'content-session-live-export-'));
const checks: string[] = [];
const projectName = `Synthetic remembered session ${randomUUID().slice(0, 8)}`;
const passed = (name: string) => { checks.push(name); console.log(`PASS ${name}`); };
const waitFor = async (probe: () => Promise<boolean>, description: string) => {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) { if (await probe()) return; await new Promise(resolve => setTimeout(resolve, 150)); }
  throw new Error(`Expected state did not arrive: ${description}`);
};
try {
  const result = await runElectronSequence('Content real cloud remembered session', async sequence => {
    const enter = async () => { await sequence.page.evaluate(() => { location.hash = '#/content'; }); sequence.page.setDefaultTimeout(20000); };
    const getAccount = () => sequence.page.evaluate(() => window.desktop.content.getAccount());
    const read = async () => { const result = await sequence.page.evaluate(() => window.desktop.content.readWorkspace()); assert(result.ok); return result.value; };
    const login = async (remember: boolean) => {
      await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
      await sequence.application.context().tracing.stop();
      try {
        await sequence.page.getByLabel('Email', { exact: true }).fill(email);
        await sequence.page.getByLabel('Password', { exact: true }).fill(password);
        await sequence.page.getByRole('checkbox', { name: 'Remember this device', exact: true }).setChecked(remember);
        await sequence.page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await sequence.page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      } catch { throw new Error('Synthetic account sign-in failed; credentials omitted'); }
      finally {
        for (const name of ['Email', 'Password']) { const field = sequence.page.getByLabel(name, { exact: true }); if (await field.count()) await field.fill('').catch(() => {}); }
        await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false });
      }
    };
    await enter();
    const initial = await getAccount(); assert(initial.ok);
    if (!initial.value.secureStorage) throw new Error('UNAVAILABLE: protected OS credential storage is required');
    await login(true);
    const signedIn = await getAccount(); assert(signedIn.ok && signedIn.value.mode === 'account' && signedIn.value.remembered);
    await sequence.page.getByLabel('Project name', { exact: true }).fill(projectName);
    await sequence.page.getByRole('button', { name: 'New project', exact: true }).click();
    await sequence.page.getByRole('heading', { name: projectName, exact: true }).waitFor();
    const ids = await sequence.page.evaluate(async name => {
      const api = window.desktop.content;
      const first = await api.readWorkspace(); if (!first.ok) throw new Error('read');
      const projectId = first.value.projects.find(item => item.name === name)?.id; if (!projectId) throw new Error('project');
      const piece = await api.createPiece({ expectedRevision: first.value.revision, projectId, name: 'Remembered approved piece', channel: 'linkedin' }); if (!piece.ok || !piece.value.id) throw new Error('piece');
      const saved = await api.savePiece({ expectedRevision: piece.value.revision, pieceId: piece.value.id, body: { channel: 'linkedin', segments: ['Synthetic live verification. This approved text must survive restart unchanged.'] } }); if (!saved.ok) throw new Error('save');
      const review = await api.saveReview({ expectedRevision: saved.value.revision, pieceId: piece.value.id, checks: { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true }, questions: [], notes: 'Private verification note' }); if (!review.ok) throw new Error('review');
      const approved = await api.approvePiece({ expectedRevision: review.value.revision, pieceId: piece.value.id }); if (!approved.ok) throw new Error('approve');
      return { projectId, pieceId: piece.value.id };
    }, projectName);
    await sequence.page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Delivery', exact: true }).click();
    await waitFor(() => sequence.page.evaluate(async projectId => { const r = await window.desktop.content.getResume(); return r.ok && r.value.cursor?.projectId === projectId && r.value.cursor.section === 'Delivery'; }, ids.projectId), 'saved Delivery cursor');
    const before = await read();
    const delivery = await sequence.page.evaluate(id => window.desktop.content.getDelivery({ projectId: id, pieceId: null }), ids.projectId); assert(delivery.ok && delivery.value.pieces.length === 1);
    passed('Real cloud sign-in remembers the synthetic account and saves an approved project with its selected section');
    await sequence.restart(); await enter();
    await sequence.page.getByRole('heading', { name: projectName, exact: true }).waitFor();
    assert.match(await sequence.page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Delivery', exact: true }).getAttribute('class') ?? '', /selected/);
    const restored = await getAccount(); assert(restored.ok && restored.value.mode === 'account' && restored.value.remembered);
    assert.deepEqual(await read(), before);
    const reopened = await sequence.page.evaluate(id => window.desktop.content.getDelivery({ projectId: id, pieceId: null }), ids.projectId);
    assert(reopened.ok);
    assert.equal(delivery.value.revision, before.revision);
    assert.equal(delivery.value.accountEpoch, signedIn.value.epoch);
    assert.equal(reopened.value.revision, before.revision);
    assert.equal(reopened.value.accountEpoch, restored.value.epoch);
    assert.deepEqual(reopened.value.pieces, delivery.value.pieces);
    assert.deepEqual(reopened.value.excluded, delivery.value.excluded);
    passed('A fresh process refreshes real saved credentials and visibly reopens the same project and Delivery section');
    const destination = path.join(temporary, 'approved.json');
    await sequence.application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, destination);
    const exported = await sequence.page.evaluate(async id => {
      const api = window.desktop.content; const exportId = crypto.randomUUID();
      let result = await api.exportDelivery({ exportId, projectId: id, pieceId: null }); const until = Date.now() + 15000;
      while (result.ok && result.value.status === 'pending' && Date.now() < until) { await new Promise(resolve => setTimeout(resolve, 100)); result = await api.getExportStatus({ exportId }); }
      return result;
    }, ids.projectId);
    assert(exported.ok && exported.value.status === 'completed');
    const bytes = await readFile(destination, 'utf8');
    assert.deepEqual(JSON.parse(bytes).pieces[0].segments, delivery.value.pieces[0]!.body.segments);
    assert(!bytes.includes('Private verification note'));
    passed('The reopened approval exports exactly the approved text and excludes private notes');
    await sequence.page.locator('.content-sidebar').getByRole('button', { name: 'Brand & account', exact: true }).click();
    await sequence.page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
    assert(!(await sequence.page.locator('body').innerText()).includes(projectName));
    const denied = await sequence.page.evaluate(() => window.desktop.content.readWorkspace()); assert(!denied.ok && denied.error.code === 'FORBIDDEN');
    await sequence.restart(); await enter();
    const loggedOut = await getAccount(); assert(loggedOut.ok && loggedOut.value.mode === 'signedOut' && !loggedOut.value.remembered);
    const cursor = await sequence.page.evaluate(() => window.desktop.content.getResume()); assert(cursor.ok ? cursor.value.cursor === null : cursor.error.code === 'FORBIDDEN');
    passed('Real sign-out removes private UI and saved authority through a complete restart');
    await login(false);
    await sequence.restart(); await enter();
    const transient = await getAccount(); assert(transient.ok && transient.value.mode === 'signedOut');
    passed('A real account signed in without remembering is not restored on the next launch');
    return checks;
  }, undefined, { timeoutMs: 240000 });
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ result, checks, synthetic: true, accountSlot: 'secondAccount', providerInterception: false, crypto: 'real protected OS backend', emailDelivery: 'DEFERRED; no recovery or signup request sent', cleanup: 'Coordinator owns synthetic account removal' }, null, 2) + '\n');
  console.log(JSON.stringify({ ...result, summary: output }));
  process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
} finally { await rm(temporary, { recursive: true, force: true }); }
