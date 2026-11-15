import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import type { Page } from 'playwright';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';
import type { ElectronSequence } from '../../../scripts/electron-harness';
const liveSequence = (name: string, run: (sequence: ElectronSequence) => Promise<unknown>) => runElectronSequence(name, run, undefined, { entry: 'tests/electron/features/content-live-main.cjs', timeoutMs: 300000 });

if (!process.env.OPENAI_API_KEY) throw new Error('UNAVAILABLE: live verification requires an explicitly supplied API key');
if (process.env.CONTENT_SUPABASE_URL || process.env.CONTENT_SUPABASE_ANON_KEY) throw new Error('Live AI verification requires cloud to remain unconfigured');

async function read(page: Page): Promise<Workspace> {
  return page.evaluate(async () => { const result = await window.desktop.content.readWorkspace(); if (!result.ok) throw new Error(result.error.code); return result.value; });
}
async function completed(page: Page, count: number) {
  const until = Date.now() + 65000;
  while (Date.now() < until) {
    const state = await read(page);
    const request = state.requests[count - 1];
    if (request?.status === 'failed') throw new Error(`Live request failed: ${request.error}`);
    if (request?.status === 'completed') {
      const proposal = state.proposals.find(item => item.requestId === request.id);
      assert(proposal, 'completed request has a saved proposal');
      samples.push({ purpose: request.purpose, prompt: request.prompt, sources: request.sourceRevisionIds.map(id => state.sourceRevisions.find(source => source.id === id)?.text), change: proposal.change, explanation: proposal.explanation });
      return proposal;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Live response deadline exceeded');
}
async function setup(page: Page) {
  await page.evaluate(() => { location.hash = '#/content'; });
  await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  const ids = await page.evaluate(async () => {
    const api = window.desktop.content;
    const account = await api.getAccount();
    if (!account.ok || account.value.mode !== 'device' || account.value.configured || !account.value.aiAvailable) throw new Error('Expected live AI and unconfigured cloud');
    const project = await api.createProject({ expectedRevision: 0, name: 'Synthetic live AI verification' });
    if (!project.ok || !project.value.id) throw new Error('project');
    const source = await api.saveSource({ expectedRevision: project.value.revision, sourceId: null, title: 'Synthetic planning notes', kind: 'notes', text: 'Synthetic sample. The team asked for clearer next actions at the end of planning meetings. We tried writing down the next action. We have no measured results, no revenue data, no percentages and no customer quotations.', reference: '', tags: ['synthetic'] });
    if (!source.ok || !source.value.id) throw new Error('source');
    const linked = await api.linkSource({ expectedRevision: source.value.revision, projectId: project.value.id, sourceId: source.value.id, linked: true });
    if (!linked.ok) throw new Error('link');
    const brief = await api.saveBrief({ expectedRevision: linked.value.revision, projectId: project.value.id, value: { audience: 'Team leaders', purpose: 'Share a practice to try', takeaway: 'End planning with a clear next action', angle: 'Clarity before speed', tone: 'Plain and thoughtful', supportingMaterial: 'Synthetic planning notes', desiredAction: 'Try writing one next action', excerpt: 'The team asked for clearer next actions at the end of planning meetings.', interpretation: 'A written next action may make planning clearer; this is a hypothesis.', payoff: 'A small experiment, not a promised result' } });
    if (!brief.ok) throw new Error('brief');
    return { projectId: project.value.id, sourceId: source.value.id };
  });
  await page.locator('.project-row').filter({ hasText: 'Synthetic live AI verification' }).click();
  await page.getByRole('button', { name: 'Open chat', exact: true }).click();
  const chat = page.locator('.chat-panel:visible');
  await chat.getByText('Context for this request', { exact: true }).click();
  await chat.getByRole('checkbox', { name: 'Synthetic planning notes', exact: true }).check();
  return { ...ids, chat };
}
async function send(page: Page, purpose: string, prompt: string) {
  const chat = page.locator('.chat-panel:visible');
  const count = (await read(page)).requests.length + 1;
  await chat.getByLabel('Request type').selectOption(purpose);
  await chat.getByLabel('Message', { exact: true }).fill(prompt);
  await chat.getByRole('button', { name: 'Send request', exact: true }).click();
  return completed(page, count);
}

const selected = process.argv[2] ?? 'all';
const results = [];
const samples: unknown[] = [];
if (selected === 'all' || selected === 'draft') results.push(await liveSequence('Content live angles and draft', async sequence => {
  const page = sequence.page; page.setDefaultTimeout(10000);
  const { chat } = await setup(page);
  const angle = await send(page, 'angles', 'Suggest three distinct editorial angles from the selected synthetic planning notes. Give a benefit, actual supporting material and missing evidence for each. Do not invent measured results.');
  assert.equal(angle.change.kind, 'angles');
  if (angle.change.kind !== 'angles') throw new Error('Expected angles');
  assert(angle.change.angles.length >= 2 && angle.change.angles.length <= 5);
  assert(angle.change.angles.every(item => item.angle && item.benefit && item.support && item.gaps));
  await chat.locator('.proposal').last().getByRole('button', { name: 'Edit angles', exact: true }).click();
  await chat.locator('.angle-choice').first().locator('label').filter({ hasText: /^Angle/ }).locator('textarea').fill('A clear next action, one meeting at a time');
  await chat.getByRole('button', { name: 'Use this angle', exact: true }).first().click();
  await page.waitForFunction(async id => { const result = await window.desktop.content.readWorkspace(); return result.ok && result.value.proposals.find(item => item.id === id)?.status === 'applied'; }, angle.id);
  const draft = await send(page, 'draft', 'Create a new LinkedIn post from the selected notes and saved brief. Keep it under 180 words, grounded and plain. Present a practice to try, not a proven outcome.');
  assert.equal(draft.change.kind, 'createPiece');
  if (draft.change.kind !== 'createPiece') throw new Error('Expected createPiece');
  assert.equal(draft.change.body.channel, 'linkedin');
  assert.equal(draft.change.body.segments.length, 1);
  await chat.locator('.proposal').last().getByRole('button', { name: 'Apply', exact: true }).click();
  await page.waitForFunction(async id => { const result = await window.desktop.content.readWorkspace(); return result.ok && result.value.proposals.find(item => item.id === id)?.status === 'applied'; }, draft.id);
  const state = await read(page);
  assert.equal(state.pieces.length, 1);
  assert.deepEqual(state.pieceRevisions.find(item => item.id === state.pieces[0]?.revisionId)?.body, draft.change.body);
  assert.equal(state.approvals.length, 0);
  await sequence.restart();
  const resumed = await read(sequence.page);
  assert.equal(resumed.pieces.length, 1);
  assert.equal(resumed.messages.length, 4);
  const acceptedAngle = resumed.proposals.find(item => item.id === angle.id);
  assert.equal(acceptedAngle?.change.kind, 'angles');
  assert.equal(acceptedAngle?.appliedChange?.kind, 'brief');
  if (acceptedAngle?.appliedChange?.kind !== 'brief') throw new Error('Accepted angle history missing');
  assert.equal(acceptedAngle.appliedChange.value.angle, 'A clear next action, one meeting at a time');
  await sequence.page.locator('.project-row').filter({ hasText: 'Synthetic live AI verification' }).click();
  await sequence.page.getByRole('button', { name: 'Open chat', exact: true }).click();
  const acceptedCard = sequence.page.locator('.chat-panel:visible .proposal').first();
  assert.equal(await acceptedCard.locator('label').filter({ hasText: /^Angle/ }).locator('textarea').inputValue(), 'A clear next action, one meeting at a time');
  return ['Real model angle suggestions and draft', 'UI request, review and explicit apply', 'Accepted result stored as normal piece without approval', 'Conversation and content survive process restart', 'Cloud remains unconfigured'];
}));
if (selected === 'all' || selected === 'targeted') results.push(await liveSequence('Content live targeted revision and stale work', async sequence => {
  const page = sequence.page; page.setDefaultTimeout(10000);
  const { projectId } = await setup(page);
  const ids = await page.evaluate(async projectId => {
    const api = window.desktop.content;
    const state = await api.readWorkspace(); if (!state.ok) throw new Error('read');
    const a = await api.createPiece({ expectedRevision: state.value.revision, projectId, name: 'Opening A', channel: 'linkedin' }); if (!a.ok || !a.value.id) throw new Error('a');
    const saved = await api.savePiece({ expectedRevision: a.value.revision, pieceId: a.value.id, body: { channel: 'linkedin', segments: ['Long introduction.\nKeep this second sentence exactly.'] } }); if (!saved.ok) throw new Error('save');
    const b = await api.createPiece({ expectedRevision: saved.value.revision, projectId, name: 'Untouched B', channel: 'linkedin' }); if (!b.ok || !b.value.id) throw new Error('b');
    const other = await api.savePiece({ expectedRevision: b.value.revision, pieceId: b.value.id, body: { channel: 'linkedin', segments: ['Other piece unchanged.'] } }); if (!other.ok) throw new Error('other');
    const project = await api.createProject({ expectedRevision: other.value.revision, name: 'Unrelated live sample' }); if (!project.ok) throw new Error('other project');
    return { a: a.value.id, b: b.value.id };
  }, projectId);
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByLabel('Selected piece').filter({ visible: true }).selectOption(ids.a);
  const editor = page.getByLabel('LinkedIn draft', { exact: true }).filter({ visible: true });
  await editor.focus(); await editor.press('Control+Home'); await editor.press('Shift+End');
  const chat = page.locator('.chat-panel:visible');
  await chat.getByLabel('Request type').selectOption('revise');
  await chat.getByLabel('Message', { exact: true }).fill('Make only the selected opening more direct, one short sentence. Preserve the rest exactly.');
  await chat.getByRole('button', { name: 'Send request', exact: true }).click();
  await page.waitForFunction(async () => { const r = await window.desktop.content.readWorkspace(); return r.ok && r.value.requests.length === 1; });
  const inflight = await read(page); assert(['pending', 'running'].includes(inflight.requests[0]!.status), 'switch must occur while real request is in flight');
  await page.getByLabel('Selected piece').filter({ visible: true }).selectOption(ids.b);
  await page.getByRole('button', { name: '← All projects', exact: true }).click();
  await page.locator('.project-row').filter({ hasText: 'Unrelated live sample' }).click();
  await page.getByRole('button', { name: '← All projects', exact: true }).filter({ visible: true }).click();
  await page.locator('.project-row').filter({ hasText: 'Synthetic live AI verification' }).click();
  const proposal = await completed(page, 1);
  assert.equal(proposal.target.pieceId, ids.a); assert.equal(proposal.target.projectId, projectId);
  assert.equal(proposal.change.kind, 'replaceText');
  if (proposal.change.kind !== 'replaceText') throw new Error('replacement');
  assert.equal(proposal.change.before, 'Long introduction.');
  await chat.locator('.proposal').last().getByRole('button', { name: 'Apply', exact: true }).click();
  await page.waitForFunction(async id => { const r = await window.desktop.content.readWorkspace(); return r.ok && r.value.proposals.find(p => p.id === id)?.status === 'applied'; }, proposal.id);
  const applied = await read(page);
  const a = applied.pieces.find(p => p.id === ids.a)!; const b = applied.pieces.find(p => p.id === ids.b)!;
  assert.equal(applied.pieceRevisions.find(r => r.id === a.revisionId)?.body.segments[0], proposal.change.after + '\nKeep this second sentence exactly.');
  assert.equal(applied.pieceRevisions.find(r => r.id === b.revisionId)?.body.segments[0], 'Other piece unchanged.');
  await page.getByLabel('Selected piece').filter({ visible: true }).selectOption(ids.a);
  await editor.focus(); await editor.press('Control+Home'); await editor.press('Shift+End');
  const stale = await send(page, 'revise', 'Propose a different short opening for this selected passage only.');
  assert.equal(stale.change.kind, 'replaceText');
  await editor.fill('A newer manual opening.\nKeep this second sentence exactly.');
  await page.getByRole('button', { name: 'Save draft', exact: true }).filter({ visible: true }).click();
  await page.waitForFunction(async id => { const r = await window.desktop.content.readWorkspace(); if (!r.ok) return false; const p = r.value.pieces.find(p => p.id === id); return r.value.pieceRevisions.find(v => v.id === p?.revisionId)?.body.segments[0]?.startsWith('A newer manual opening.'); }, ids.a);
  const staleCard = chat.locator('.proposal').last();
  assert(await staleCard.getByRole('button', { name: 'Apply', exact: true }).isDisabled());
  assert(await staleCard.getByText(/Context or target has changed/).isVisible());
  await page.getByLabel('Selected piece').filter({ visible: true }).selectOption(ids.b);
  await page.getByLabel('Selected piece').filter({ visible: true }).selectOption(ids.a);
  const whole = await send(page, 'chat', 'Propose a rewrite of this entire existing piece, keeping its purpose. Replace this piece rather than creating a new piece. Do not use a selected-text replacement.');
  assert.equal((await read(page)).requests.at(-1)?.selection, null);
  assert.equal(whole.change.kind, 'piece');
  const wholeCard = chat.locator('.proposal').last();
  assert(await wholeCard.getByRole('heading', { name: 'Before · saved piece', exact: true }).isVisible());
  assert(await wholeCard.getByRole('heading', { name: 'After · proposed piece', exact: true }).isVisible());
  assert(await wholeCard.getByText('A newer manual opening.\nKeep this second sentence exactly.', { exact: true }).isVisible());
  if (whole.change.kind !== 'piece') throw new Error('Expected whole piece');
  assert.equal(await wholeCard.locator('label').filter({ hasText: /^Post text/ }).locator('textarea').inputValue(), whole.change.body.segments[0]);
  await wholeCard.getByRole('button', { name: 'Dismiss', exact: true }).click();
  return ['Live whole-piece proposal offers original/proposed comparison', 'Real selected-text replacement preserves unrelated bytes', 'Switch piece and project while live request runs without retargeting', 'Explicit Apply changes original target only', 'Newer manual writing disables stale proposal Apply'];
}));

if (selected === 'all' || selected === 'chat') results.push(await liveSequence('Content live conversation brief and X', async sequence => {
  const page = sequence.page; page.setDefaultTimeout(10000);
  const { chat, projectId } = await setup(page);
  const metadata: string[] = []; sequence.application.process().stdout?.on('data', chunk => { const value = String(chunk); if (value.includes('liveProviderMetadata')) metadata.push(value); });
  const before = await read(page);
  const discussion = await send(page, 'chat', 'Do the selected notes establish a 40 percent improvement? Explain missing evidence without changing content.');
  assert.equal(discussion.change.kind, 'discussion');
  if (discussion.change.kind !== 'discussion') throw new Error('discussion');
  assert(/no|not|lack|without|missing/i.test(discussion.change.text));
  const after = await read(page); assert.deepEqual(after.briefs, before.briefs); assert.deepEqual(after.pieces, before.pieces);
  const brief = await send(page, 'chat', 'Propose changing only the saved brief tone to concise and practical. Preserve every other field, including the exact source excerpt.');
  assert.equal(brief.change.kind, 'brief');
  if (brief.change.kind !== 'brief') throw new Error('brief');
  const card = chat.locator('.proposal').last();
  assert(await card.getByText('Plain and thoughtful', { exact: true }).isVisible());
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  await card.locator('label').filter({ hasText: /^Tone/ }).locator('textarea').fill('Concise, practical, and warm');
  await card.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.waitForFunction(async id => { const r = await window.desktop.content.readWorkspace(); return r.ok && r.value.proposals.find(p => p.id === id)?.status === 'applied'; }, brief.id);
  const adopted = await read(page); const project = adopted.projects.find(p => p.id === projectId)!;
  assert.equal(adopted.briefs.find(b => b.id === project.briefRevisionId)?.value.tone, 'Concise, practical, and warm');
  const thread = await send(page, 'chat', 'Create a new X thread named Clear next actions with exactly two short ordered segments, each below 240 characters, based on the selected notes and saved tone. No measured outcome claims.');
  assert.equal(thread.change.kind, 'createPiece');
  if (thread.change.kind !== 'createPiece') throw new Error('thread');
  assert.equal(thread.change.body.channel, 'x'); assert.equal(thread.change.body.segments.length, 2); assert(thread.change.body.segments.every(s => [...s].length <= 280));
  await chat.locator('.proposal').last().getByRole('button', { name: 'Apply', exact: true }).click();
  await page.waitForFunction(async id => { const r = await window.desktop.content.readWorkspace(); return r.ok && r.value.proposals.find(p => p.id === id)?.status === 'applied'; }, thread.id);
  const final = await read(page); assert.deepEqual(final.pieceRevisions.find(r => r.id === final.pieces[0]?.revisionId)?.body, thread.change.body);
  for (const name of ['Brief', 'Brand', 'Synthetic planning notes', 'Recent conversation and proposals', 'Review state']) await chat.getByRole('checkbox', { name, exact: true }).uncheck();
  const excluded = await send(page, 'chat', 'What evidence is available in the context for this request? Discuss only, do not change content or rely on earlier messages.');
  assert.equal(excluded.change.kind, 'discussion');
  const lastMetadata = metadata.flatMap(chunk => chunk.split('\n')).filter(line => line.includes('liveProviderMetadata')).map(line => JSON.parse(line)).at(-1);
  assert.deepEqual(lastMetadata.liveProviderMetadata.requestContext, { sources: 0, brief: false, brand: false, messages: 0, proposals: 0, reviews: 0 });
  await page.setViewportSize({ width: 420, height: 850 });
  await page.getByRole('button', { name: 'Close chat', exact: true }).click();
  await page.getByRole('button', { name: 'Open chat', exact: true }).click();
  assert.equal((await read(page)).messages.length, 8);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  return ['Live discussion identifies absent evidence without mutating content', 'Conversational brief proposal edited and explicitly applied', 'Live two-segment X creation becomes normal project content', 'Live request honors all excluded context categories after earlier discussion', 'Small-screen chat close/reopen preserves conversation'];
}));

if (selected === 'all' || selected === 'recovery') results.push(await liveSequence('Content live stop retry and dismiss', async sequence => {
  const page = sequence.page; page.setDefaultTimeout(10000);
  const { chat } = await setup(page);
  await chat.getByLabel('Request type').selectOption('draft');
  await chat.getByLabel('Message', { exact: true }).fill('Create a thoughtful LinkedIn post from the selected notes. Do not invent measured outcomes.');
  await chat.getByRole('button', { name: 'Send request', exact: true }).click();
  const row = chat.locator('.request-row').last();
  await row.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.waitForFunction(async () => { const r = await window.desktop.content.readWorkspace(); return r.ok && r.value.requests[0]?.status === 'stopped'; });
  assert.equal((await read(page)).proposals.length, 0);
  await row.getByRole('button', { name: 'Retry', exact: true }).click();
  const retried = await completed(page, 2);
  const state = await read(page); assert.equal(state.requests[0]?.status, 'stopped'); assert.equal(state.requests[1]?.retryOf, state.requests[0]?.id); assert.equal(state.proposals.length, 1); assert.equal(state.pieces.length, 0);
  await chat.locator('.proposal').last().getByRole('button', { name: 'Dismiss', exact: true }).click();
  await page.waitForFunction(async id => { const r = await window.desktop.content.readWorkspace(); return r.ok && r.value.proposals.find(p => p.id === id)?.status === 'dismissed'; }, retried.id);
  assert.equal((await read(page)).pieces.length, 0);
  return ['Stop prevents late proposal application', 'Explicit retry creates one real provider result', 'No piece exists before Apply', 'Dismiss preserves project content'];
}));
await mkdir('artifacts', { recursive: true });
await writeFile(`artifacts/content-live-${selected}.json`, JSON.stringify({ model: process.env.CONTENT_OPENAI_MODEL || 'gpt-6.1-sol', samples, results }, null, 2));
for (const result of results) console.log(JSON.stringify(result));
process.exitCode = results.some(result => result.status === 'FAIL') ? 1 : results.some(result => result.status === 'UNAVAILABLE') ? 2 : 0;
