import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { runElectronSequence } from '../../../scripts/electron-harness';
import type { Workspace } from '../../../src/shared/schemas/content';

type SyntheticAccount = { id: string; email: string; password: string; token: string };
const origin = process.env.CONTENT_SUPABASE_URL;
const key = process.env.CONTENT_SUPABASE_ANON_KEY;
assert.equal(origin, 'https://tnlaeeyenowarngrzops.supabase.co');
assert(key && key.startsWith('sb_publishable_'));
assert(process.env.OPENAI_API_KEY, 'Existing live assistance configuration is required.');
const output = path.resolve('artifacts/e03');
await mkdir(output, { recursive: true });
const accounts: SyntheticAccount[] = [];
const privateFile = path.join(output, 'private-cloud-accounts.json');
async function request(endpoint: string, token: string | null, method = 'GET', body?: unknown) {
  const response = await fetch(`${origin}${endpoint}`, { method, headers: { apikey: key!, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(20000) });
  const raw = await response.text();
  return { status: response.status, value: raw ? JSON.parse(raw) : null };
}
async function createAccount() {
  const email = `content-e03-${randomUUID()}@example.com`;
  const password = randomBytes(30).toString('base64url');
  const result = await request('/auth/v1/signup', null, 'POST', { email, password });
  if (result.status !== 200 || typeof result.value?.user?.id !== 'string' || typeof result.value?.access_token !== 'string') throw new Error(`Synthetic account setup unavailable, HTTP ${result.status}.`);
  const account = { id: result.value.user.id, email, password, token: result.value.access_token };
  accounts.push(account);
  await writeFile(privateFile, JSON.stringify(accounts), { mode: 0o600 });
  return account;
}

let evidence;
try {
  const primary = await createAccount();
  const secondary = await createAccount();
  evidence = await runElectronSequence('E03 real cloud account continuity and isolation', async sequence => {
    let page = sequence.page;
    page.setDefaultTimeout(15000);
    const read = () => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    const login = async (account: SyntheticAccount) => {
      await sequence.application.context().tracing.stop();
      try {
        const result = await page.evaluate(async credentials => window.desktop.content.signIn({ email: credentials.email, password: credentials.password, rememberDevice: false }), { email: account.email, password: account.password });
        assert(result.ok, 'Synthetic account sign-in must succeed.');
      } finally {
        await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false });
      }
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    };
    const logout = async () => {
      const result = await page.evaluate(async () => window.desktop.content.signOut());
      assert(result.ok);
      await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
      const denied = await page.evaluate(async () => window.desktop.content.readWorkspace());
      assert(!denied.ok && denied.error.code === 'FORBIDDEN');
    };
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
    await login(primary);
    const created = await page.evaluate(async () => {
      const api = window.desktop.content;
      const initial = await api.readWorkspace(), account = await api.getAccount();
      if (!initial.ok || !account.ok) throw new Error('Initial account state failed.');
      const captured = await api.captureIdea({ expectedRevision: initial.value.revision, expectedAccountEpoch: account.value.epoch, captureId: crypto.randomUUID(), text: 'Synthetic private owner A idea. Could a question help select a useful metric?', title: 'Private metric question' });
      if (!captured.ok || !captured.value.id) throw new Error('Cloud capture failed.');
      const source = await api.saveSource({ expectedRevision: captured.value.revision, sourceId: null, title: 'Synthetic private interview', kind: 'notes', text: 'A synthetic participant asked which decision a metric informs. No measured outcome is reported.', reference: '', tags: [] });
      if (!source.ok || !source.value.id) throw new Error('Cloud source failed.');
      let read = await api.readWorkspace();
      if (!read.ok) throw new Error('Cloud read failed.');
      const sourceRevisionId = read.value.sources.find(item => item.id === source.value.id)!.revisionId;
      const link = await api.linkIdeaSource({ expectedRevision: read.value.revision, expectedAccountEpoch: account.value.epoch, ideaId: captured.value.id, expectedIdeaVersion: 0, sourceId: source.value.id, sourceRevisionId, excerpt: 'A synthetic participant asked which decision a metric informs.' });
      if (!link.ok || !link.value.id) throw new Error('Cloud reference failed.');
      read = await api.readWorkspace();
      if (!read.ok) throw new Error('Cloud idea read failed.');
      const idea = read.value.ideas!.find(item => item.id === captured.value.id)!;
      const saved = await api.saveIdea({ expectedRevision: read.value.revision, expectedAccountEpoch: account.value.epoch, ideaId: idea.id, expectedIdeaVersion: idea.version, value: { ...idea.value, notes: 'Private notes remain outside the brief.', starred: true, triage: 'exploring', development: { audience: 'Creators', angle: 'Choose a question before a metric', benefit: 'A possible experiment', takeaway: 'Identify the decision to investigate', preferredFormat: 'linkedin' } } });
      if (!saved.ok) throw new Error('Cloud idea development failed.');
      const assistance = await api.startIdeaAssistance({ expectedRevision: saved.value.revision, expectedAccountEpoch: account.value.epoch, ideaId: idea.id, expectedIdeaVersion: 2, sourceReferenceIds: [link.value.id], includeHistory: false, purpose: 'chat', prompt: 'Propose one brief note containing only questions to investigate. Use a note proposal. Do not assert outcomes or facts beyond the selected excerpt. Keep all saved content unchanged until explicit Apply.' });
      if (!assistance.ok || !assistance.value.id) throw new Error('Cloud idea assistance failed to start.');
      return { ideaId: idea.id, referenceId: link.value.id, sourceRevisionId, requestId: assistance.value.id, epoch: account.value.epoch };
    });
    const deadline = Date.now() + 85000;
    let completed = false;
    while (Date.now() < deadline) {
      const workspace = await read();
      const request = workspace.ideaRequests?.find(item => item.id === created.requestId);
      if (request?.status === 'failed') throw new Error(request.error);
      if (request?.status === 'completed') { completed = true; break; }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert(completed, 'Live cloud assistance must complete.');
    const conversion = await page.evaluate(async ids => {
      const api = window.desktop.content;
      let read = await api.readWorkspace();
      if (!read.ok) throw new Error('Cloud proposal read failed.');
      const proposal = read.value.ideaProposals!.find(item => item.requestId === ids.requestId)!;
      if (proposal.change.kind !== 'note') throw new Error('Expected a note proposal.');
      const applied = await api.applyIdeaProposal({ expectedRevision: read.value.revision, expectedAccountEpoch: ids.epoch, proposalId: proposal.id, editedChange: null });
      if (!applied.ok) throw new Error('Cloud proposal application failed.');
      read = await api.readWorkspace();
      if (!read.ok) throw new Error('Cloud conversion preview failed.');
      const idea = read.value.ideas!.find(item => item.id === ids.ideaId)!;
      const input = { expectedRevision: read.value.revision, expectedAccountEpoch: ids.epoch, ideaId: idea.id, expectedIdeaVersion: idea.version, name: 'Synthetic cloud idea project', sourceSelections: [{ referenceId: ids.referenceId, observedHeadRevisionId: ids.sourceRevisionId }], fields: ['angle', 'takeaway'] as const };
      const results = await Promise.all([api.convertIdea({ ...input, fields: [...input.fields] }), api.convertIdea({ ...input, fields: [...input.fields] })]);
      if (!results[0]?.ok || !results[1]?.ok || results[0].value.id !== results[1].value.id) throw new Error('Cloud conversion did not converge.');
      return { projectId: results[0].value.id!, proposalId: proposal.id };
    }, created);
    const committed = await read();
    assert.equal(committed.projects.length, 1);
    assert.equal(committed.ideas![0]!.projectId, conversion.projectId);
    assert.equal(committed.ideaMessages?.length, 2);
    const brief = committed.briefs.find(item => item.id === committed.projects[0]!.briefRevisionId)!;
    assert.equal(brief.value.audience, '');
    assert.equal(brief.value.supportingMaterial, '');
    assert.equal(brief.value.angle, 'Choose a question before a metric');
    const latest: Workspace = { ...committed, revision: committed.revision + 1, brand: { ...committed.brand, name: 'Synthetic independent-session edit' } };
    const raced = await Promise.all([request('/rest/v1/rpc/content_save_workspace', primary.token, 'POST', { p_value: latest, p_expected_revision: committed.revision }), request('/rest/v1/rpc/content_save_workspace', primary.token, 'POST', { p_value: latest, p_expected_revision: committed.revision })]);
    assert(raced.every(result => result.status === 200));
    assert.deepEqual(raced.map(result => result.value).sort(), [false, true]);
    await logout();
    assert(!(await page.locator('body').innerText()).includes('Private metric question'));
    await login(secondary);
    const other = await read();
    assert.equal(other.ideas?.length ?? 0, 0);
    assert.equal(other.ideaMessages?.length ?? 0, 0);
    const rows = await request('/rest/v1/content_workspace?select=value', secondary.token);
    assert.equal(rows.status, 200);
    assert.deepEqual(rows.value, []);
    const denied = await page.evaluate(async input => {
      const api = window.desktop.content, account = await api.getAccount(), read = await api.readWorkspace();
      if (!account.ok || !read.ok) throw new Error('Second account failed.');
      const proposal = await api.applyIdeaProposal({ expectedRevision: read.value.revision, expectedAccountEpoch: account.value.epoch, proposalId: input.proposalId, editedChange: null });
      const conversion = await api.convertIdea({ expectedRevision: read.value.revision, expectedAccountEpoch: account.value.epoch, ideaId: input.ideaId, expectedIdeaVersion: 0, name: 'Forbidden cross-account project', sourceSelections: [], fields: [] });
      return { proposal: proposal.ok ? 'OK' : proposal.error.code, conversion: conversion.ok ? 'OK' : conversion.error.code };
    }, { proposalId: conversion.proposalId, ideaId: created.ideaId });
    assert.deepEqual(denied, { proposal: 'NOT_FOUND', conversion: 'NOT_FOUND' });
    await logout();
    await sequence.restart();
    page = sequence.page;
    page.setDefaultTimeout(15000);
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
    await login(primary);
    const restored = await read();
    assert.equal(restored.ideas![0]!.projectId, conversion.projectId);
    assert.deepEqual(restored.ideaMessages, committed.ideaMessages);
    assert.deepEqual(restored.ideaProposals, committed.ideaProposals);
    assert.equal(restored.brand.name, 'Synthetic independent-session edit');
    assert.equal(restored.projects.length, 1);
    await assert.rejects(access(path.join(sequence.profile, 'resources/content/workspace.json')), { code: 'ENOENT' });
    await logout();
    return ['Real cloud idea capture, source excerpt, and saved development.', 'Real OpenAI assistance and explicit proposal Apply in the account workspace.', 'Concurrent conversion converges to one linked project and only selected editorial context.', 'Independent authenticated sessions racing a workspace revision have one winner.', 'Owner B cannot read owner A ideas/conversations or apply/convert guessed owner A IDs.', 'Sign-out and account switching clear private Renderer state.', 'A full process restart and fresh sign-in restore exact idea conversation and project linkage.', 'Account operations create no device workspace fallback file.'];
  }, undefined, { timeoutMs: 240000 });
} catch (error) {
  evidence = { status: 'FAIL', detail: error instanceof Error ? error.message : String(error) };
} finally {
  for (const account of accounts) await request('/auth/v1/logout?scope=global', account.token, 'POST').catch(() => {});
  await writeFile(path.join(output, 'cloud-cleanup-required.json'), JSON.stringify({ syntheticAccountIds: accounts.map(account => ({ id: account.id, email: account.email })), note: 'Delete only these exact synthetic users after verifying global sign-out.' }, null, 2) + '\n');
}
await writeFile(path.join(output, 'cloud.json'), JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence));
process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
