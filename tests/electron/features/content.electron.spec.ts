import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runElectronSequence } from '../../../scripts/electron-harness';
import { scenario as manualUiScenario } from './content-ui.check';
import { scenario as multiwindowScenario } from './content-multiwindow.check';
import { scenario as accountScenario } from './content-account.check';
import { scenario as exportScenario } from './content-export.check';
import { scenario as ideasScenario, reliabilityScenario as ideaReliabilityScenario } from './content-ideas.check';
import { scenario as importScenario } from './content-import.check';
import { scenario as calendarScenario } from './content-calendar.check';
import { scenario as chatScenario } from './content-chat.check';

const evidence = await runElectronSequence('Content manual release', async sequence => {
  const page = sequence.page;
  await page.evaluate(() => { location.hash = '#/content'; });
  await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  await page.getByLabel('Project name', { exact: true }).fill('Acceptance sample project');
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('heading', { name: 'Acceptance sample project', exact: true }).waitFor();
  const result = await page.evaluate(async () => {
    const api = window.desktop.content;
    const initial = await api.readWorkspace();
    if (!initial.ok) throw new Error('workspace missing');
    const project = initial.value.projects.find(item => item.name === 'Acceptance sample project');
    if (!project) throw new Error('UI did not create project');
    let rev = initial.value.revision;
    const helper = { accept<T extends { revision: number }>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
      if (!result.ok) throw new Error(result.error.code);
      rev = result.value.revision; return result.value;
    } };
    const source = helper.accept(await api.saveSource({ expectedRevision: rev, sourceId: null, title: 'Clearly labelled sample notes', kind: 'notes', text: 'Sample material: We tested shorter planning sessions. The team asked for clearer next actions. No measured result is available.', reference: '', tags: ['sample'] }));
    if (!source.id) throw new Error('missing source');
    helper.accept(await api.linkSource({ expectedRevision: rev, projectId: project.id, sourceId: source.id, linked: true }));
    helper.accept(await api.saveBrief({ expectedRevision: rev, projectId: project.id, value: { audience: 'Team leaders', purpose: 'Share a practice', takeaway: 'End planning with a clear next action', angle: 'Clarity over meeting length', tone: 'Plain and thoughtful', supportingMaterial: 'Sample notes only', desiredAction: 'Try one clear next action', excerpt: 'The team asked for clearer next actions.', interpretation: 'Clarity may matter more than duration.', payoff: 'A practical experiment' } }));
    const linkedin = helper.accept(await api.createPiece({ expectedRevision: rev, projectId: project.id, name: 'Sample LinkedIn post', channel: 'linkedin' }));
    const thread = helper.accept(await api.createPiece({ expectedRevision: rev, projectId: project.id, name: 'Sample X thread', channel: 'x' }));
    const unfinished = helper.accept(await api.createPiece({ expectedRevision: rev, projectId: project.id, name: 'Unfinished sample', channel: 'linkedin' }));
    if (!linkedin.id || !thread.id || !unfinished.id) throw new Error('missing piece');
    helper.accept(await api.savePiece({ expectedRevision: rev, pieceId: linkedin.id, body: { channel: 'linkedin', segments: ['Sample post. End your next planning session with one clear action.'] } }));
    helper.accept(await api.savePiece({ expectedRevision: rev, pieceId: thread.id, body: { channel: 'x', segments: ['Sample segment one. Ask what comes next.', 'Sample segment two. Record the next action.'] } }));
    const checks = { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true };
    for (const pieceId of [linkedin.id, thread.id]) {
      helper.accept(await api.saveReview({ expectedRevision: rev, pieceId, checks, questions: [], notes: 'Internal sample note must never appear in public delivery' }));
      helper.accept(await api.approvePiece({ expectedRevision: rev, pieceId }));
    }
    const delivery = await api.getDelivery({ projectId: project.id, pieceId: null });
    if (!delivery.ok) throw new Error('delivery failed');
    return { projectId: project.id, sourceId: source.id, linkedinId: linkedin.id, threadId: thread.id, unfinishedId: unfinished.id, delivery: delivery.value };
  });
  assert.equal(result.delivery.pieces.length, 2);
  assert.equal(result.delivery.excluded[0]?.pieceId, result.unfinishedId);
  assert.deepEqual(result.delivery.pieces.find(piece => piece.pieceId === result.threadId)?.body.segments, ['Sample segment one. Ask what comes next.', 'Sample segment two. Record the next action.']);
  const copy = await page.evaluate(async id => window.desktop.content.copyDelivery({ projectId: null, pieceId: id }), result.linkedinId);
  assert(copy.ok && copy.value.outcome === 'copied' && copy.value.count === 1);
  // This unrelated receipt alone invalidates an observed package. No second copy or dialog.
  const stale = await page.evaluate(async ({ projectId, delivery }) => {
    const api = window.desktop.content;
    const selector = { projectId, pieceId: null, expectation: {
      projectId, expectedRevision: delivery.revision, expectedAccountEpoch: delivery.accountEpoch
    } };
    const retry = await api.copyDelivery(selector);
    const start = await api.exportDelivery({ ...selector, exportId: crypto.randomUUID() });
    return [retry.ok ? 'unexpected copy' : retry.error.code, start.ok ? 'unexpected export' : start.error.code];
  }, result);
  assert.deepEqual(stale, ['CONFLICT', 'CONFLICT']);
  const copied = await sequence.application.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(copied, result.delivery.pieces.find(piece => piece.pieceId === result.linkedinId)?.text);
  assert(!copied.includes('Internal sample note'));
  const exportedDirectory = await mkdtemp(path.join(os.tmpdir(), 'content-export-test-'));
  try {
    const destination = path.join(exportedDirectory, 'approved.json');
    await sequence.application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, destination);
    const exported = await page.evaluate(async id => {
      const api = window.desktop.content;
      const exportId = crypto.randomUUID();
      const preview = await api.getDelivery({ projectId: id, pieceId: null });
      if (!preview.ok) throw new Error('refresh failed');
      let result = await api.exportDelivery({ exportId, projectId: id, pieceId: null, expectation: {
        projectId: id, expectedRevision: preview.value.revision, expectedAccountEpoch: preview.value.accountEpoch
      } });
      const deadline = Date.now() + 8000;
      while (result.ok && result.value.status === 'pending' && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 50));
        result = await api.getExportStatus({ exportId });
      }
      return result;
    }, result.projectId);
    assert(exported.ok && exported.value.status === 'completed' && exported.value.receipt.count === 2);
    const bytes = await readFile(destination, 'utf8');
    const saved: { pieces: Array<{ segments: string[] }> } = JSON.parse(bytes);
    assert.equal(saved.pieces.length, 2);
    assert.deepEqual(saved.pieces[1]?.segments, result.delivery.pieces[1]?.body.segments);
    assert(!bytes.includes('Internal sample note'));
  } finally { await rm(exportedDirectory, { recursive: true, force: true }); }
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByLabel('Selected piece').selectOption(result.linkedinId);
  await page.getByLabel('LinkedIn draft').waitFor();
  await page.getByLabel('LinkedIn draft').fill('Sample edited post. Make the next action explicit.');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await page.waitForFunction(async id => { const result = await window.desktop.content.getDelivery({ pieceId: id, projectId: null }); return result.ok && result.value.pieces.length === 0; }, result.linkedinId);
  const historical = await page.evaluate(async ids => {
    const api = window.desktop.content;
    const initial = await api.readWorkspace(); if (!initial.ok) throw new Error('read');
    const earlier = initial.value.pieceRevisions.find(item => item.pieceId === ids.linkedinId && item.body.segments[0] === 'Sample post. End your next planning session with one clear action.');
    if (!earlier) throw new Error('history missing');
    const publication = await api.recordPublication({ expectedRevision: initial.value.revision, pieceId: ids.linkedinId, revisionId: earlier.id, publishedAt: '2026-11-15', reference: '', notes: 'Manually recorded sample' });
    if (!publication.ok || !publication.value.id) throw new Error('publication');
    const learning = await api.saveLearning({ expectedRevision: publication.value.revision, value: { publicationId: publication.value.id, audienceQuestions: 'What is the next action?', observations: 'One sample question', results: 'No measured results', interpretation: 'Clarity may help', lesson: 'Ask for the next action', nextExperiment: 'Try a written action' } });
    if (!learning.ok) throw new Error('learning');
    const archive = await api.archiveProject({ expectedRevision: learning.value.revision, projectId: ids.projectId }); if (!archive.ok) throw new Error('archive');
    const restored = await api.restoreProject({ expectedRevision: archive.value.revision, projectId: ids.projectId }); if (!restored.ok) throw new Error('restore');
    const source = await api.saveSource({ expectedRevision: restored.value.revision, sourceId: ids.sourceId, title: 'Corrected sample notes', kind: 'notes', text: 'Corrected sample material. No measured result exists.', reference: '', tags: ['sample'] }); if (!source.ok) throw new Error('source update');
    const delivery = await api.getDelivery({ projectId: ids.projectId, pieceId: null }); if (!delivery.ok) throw new Error('delivery');
    return { publicationId: publication.value.id, remainingReady: delivery.value.pieces.length };
  }, result);
  assert.equal(historical.remainingReady, 0);
  await sequence.restart();
  await sequence.page.evaluate(() => { location.hash = '#/content'; });
  const restored = await sequence.page.evaluate(async () => window.desktop.content.readWorkspace());
  assert(restored.ok);
  assert.equal(restored.value.projects[0]?.archived, false);
  assert.equal(restored.value.publications.find(item => item.id === historical.publicationId)?.body.segments[0], 'Sample post. End your next planning session with one clear action.');
  assert.equal(restored.value.learnings.length, 1);
  assert.equal(restored.value.sourceRevisions.length, 2);
  await sequence.page.setViewportSize({ width: 420, height: 850 });
  await sequence.page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  assert.equal(await sequence.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'small screen must not horizontally overflow');
  return ['UI project creation and draft editing', 'separate LinkedIn/X approval', 'native exact approved copy and JSON export', 'unfinished outputs excluded', 'edits and context changes remove readiness', 'publication snapshots immutable', 'learning retained', 'archive/restore', 'full process restart recovery', '420px layout without horizontal overflow'];
});
const checks = [evidence, await multiwindowScenario(), await manualUiScenario(), await accountScenario(), await exportScenario(), await ideasScenario(), await ideaReliabilityScenario(), await importScenario(), await calendarScenario(), await chatScenario()];
for (const check of checks) console.log(JSON.stringify(check));
process.exitCode = checks.some(check => check.status === 'FAIL') ? 1 : checks.some(check => check.status === 'UNAVAILABLE') ? 2 : 0;
