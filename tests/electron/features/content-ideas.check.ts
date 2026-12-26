import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  return runElectronSequence('E03 Idea Backlog visible acceptance', async sequence => {
    let page = sequence.page;
    page.setDefaultTimeout(10000);
    const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
    const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    const sidebar = (name: string) => page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
    const read = () => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    const saved = async (predicate: (workspace: Workspace) => boolean) => {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const workspace = await read();
        if (predicate(workspace)) return workspace;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      assert.fail('Expected saved workspace state was not observed.');
    };
    const panels = () => page.locator('section.content-panel:visible');
    const projectPanel = () => panels().filter({ has: page.getByRole('heading', { name: 'Project', exact: true }) });
    const assistant = () => panels().filter({ has: page.getByRole('heading', { name: 'Idea assistant', exact: true }) });
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    await button('Capture idea').click();
    await field('Original thought').fill('Explain why we stopped measuring this metric.');
    await field('Original thought').press('Control+Enter');
    let workspace = await saved(value => value.ideas?.length === 1);
    const ideaId = workspace.ideas![0]!.id;
    await page.locator('.project-row:visible').filter({ hasText: 'Explain why we stopped' }).click();
    assert.equal((await read()).ideas![0]!.value.triage, 'captured');
    await field('Title').fill('Metric questions');
    await field('Notes').fill('Keep this original development note.');
    await page.locator('summary:visible').filter({ hasText: /^Develop idea$/ }).click();
    await field('Audience').fill('Team leaders');
    await field('Angle').fill('Choose a question before a metric');
    await field('Benefit').fill('A possible experiment');
    await field('Takeaway').fill('Ask which decision the metric informs');
    await field('Preferred format').selectOption('linkedin');
    await field('Triage').selectOption('exploring');
    await field('Starred').check();
    await field('Tags, separated by commas').fill('metrics, questions');
    await button('Save idea').click();
    await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.value.title === 'Metric questions');
    await page.locator('.project-row[aria-current="true"]:visible strong').filter({ hasText: /^★ Metric questions$/ }).waitFor();
    const original = panels().filter({ has: page.getByRole('heading', { name: 'Original thought', exact: true }) });
    await original.getByText('Explain why we stopped measuring this metric.', { exact: true }).waitFor();

    await sidebar('Sources');
    await field('Source title').fill('Original interview');
    await field('Source text').fill('The team asked which decision the metric informs. No outcome was measured.');
    await field('Reference URL').fill('https://example.com/interview');
    await button('Save source').click();
    workspace = await saved(value => value.sources.length === 1);
    const sourceId = workspace.sources[0]!.id;
    await sidebar('Ideas');
    await field('Source from library').selectOption(sourceId);
    await field('Excerpt (optional)').fill('The team asked which decision the metric informs.');
    await button('Link source').click();
    workspace = await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.sources.length === 1);
    const referenceId = workspace.ideas!.find(idea => idea.id === ideaId)!.sources[0]!.id;
    await page.locator('summary:visible').filter({ hasText: /^Capture pasted source$/ }).click();
    await field('Source title').fill('Unselected material');
    await field('Source text').fill('This material should remain outside the project.');
    await button('Save source').click();
    workspace = await saved(value => value.sources.length === 2);
    const secondId = workspace.sources.find(source => source.id !== sourceId)!.id;
    await page.locator('summary:visible').filter({ hasText: /^Capture pasted source$/ }).click();
    await field('Source from library').selectOption(secondId);
    await field('Excerpt (optional)').fill('');
    await button('Link source').click();
    await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.sources.length === 2);

    await projectPanel().getByRole('button', { name: 'Preview conversion', exact: true }).click();
    await sidebar('Sources');
    await page.locator('.source-row:visible').filter({ hasText: 'Original interview' }).click();
    await field('Source text').fill('Updated interview. The earlier question is retained in its previous version.');
    await button('Save source').click();
    await saved(value => value.sourceRevisions.length === 3);
    await sidebar('Ideas');
    await projectPanel().getByText(/Saved idea or sources changed/).waitFor();
    assert(await projectPanel().getByRole('button', { name: 'Create project', exact: true }).isDisabled());
    const oldReference = page.locator('details:visible').filter({ has: page.locator('summary').filter({ hasText: /Original interview.*Updated/ }) }).first();
    await oldReference.locator('summary').first().click();
    assert(await oldReference.getByText('The team asked which decision the metric informs. No outcome was measured.', { exact: true }).isVisible());
    assert(await oldReference.getByText('Updated interview. The earlier question is retained in its previous version.', { exact: true }).isVisible());
    await projectPanel().getByRole('button', { name: 'Refresh preview', exact: true }).click();

    await assistant().getByLabel('Message', { exact: true }).fill('Offer a delayed question to save as a note.');
    await assistant().getByRole('button', { name: 'Send request', exact: true }).click();
    await saved(value => value.ideaRequests?.some(request => request.status === 'running'));
    await field('Original thought').fill('A second idea with an independent conversation.');
    await button('Save and open').click();
    workspace = await saved(value => value.ideas?.length === 2);
    const secondIdea = workspace.ideas!.find(idea => idea.id !== ideaId)!;
    await saved(value => value.ideaProposals?.length === 1);
    assert.equal((await read()).ideaMessages!.filter(message => message.ideaId === secondIdea.id).length, 0);
    await button('Back to ideas').click();
    await field('Search ideas').fill('original development');
    assert.equal(await page.locator('.project-row:visible').count(), 1);
    await field('Star').selectOption('starred');
    await field('Tag').fill('metrics');
    await field('Triage').selectOption('exploring');
    await page.locator('.project-row:visible').filter({ hasText: 'Metric questions' }).click();
    assert.equal((await read()).ideas!.find(idea => idea.id === ideaId)!.value.notes, 'Keep this original development note.');
    await assistant().getByRole('button', { name: 'Edit', exact: true }).click();
    await field('Text').fill('A creator-edited question to investigate.');
    await assistant().getByRole('button', { name: 'Append note', exact: true }).click();
    workspace = await saved(value => value.ideaProposals?.[0]?.status === 'applied');
    assert.equal(workspace.ideas!.find(idea => idea.id === ideaId)!.value.notes, 'Keep this original development note.\n\nA creator-edited question to investigate.');
    assert.equal(workspace.ideas!.find(idea => idea.id === ideaId)!.value.triage, 'exploring');
    assert.equal(workspace.ideas!.find(idea => idea.id === ideaId)!.value.starred, true);

    await projectPanel().getByRole('button', { name: 'Preview conversion', exact: true }).click();
    await projectPanel().getByLabel('Project name', { exact: true }).fill('Questions before metrics');
    await projectPanel().getByRole('checkbox', { name: /^Audience:/ }).uncheck();
    await projectPanel().getByRole('checkbox', { name: /^Benefit:/ }).uncheck();
    await projectPanel().getByRole('checkbox', { name: /Unselected material/ }).uncheck();
    await projectPanel().getByRole('button', { name: 'Create project', exact: true }).click();
    await page.getByRole('heading', { name: 'Questions before metrics', exact: true }).waitFor();
    workspace = await read();
    const projectId = workspace.ideas!.find(idea => idea.id === ideaId)!.projectId!;
    const project = workspace.projects.find(item => item.id === projectId)!;
    const brief = workspace.briefs.find(item => item.id === project.briefRevisionId)!;
    assert.equal(brief.value.audience, '');
    assert.equal(brief.value.payoff, '');
    assert.equal(brief.value.angle, 'Choose a question before a metric');
    assert.equal(brief.value.supportingMaterial, '');
    assert.equal(project.sourceIds.length, 1);
    const carried = workspace.sourceRevisions.find(item => item.sourceId === project.sourceIds[0])!;
    assert.equal(carried.text, 'The team asked which decision the metric informs.');
    assert.equal(carried.provenance?.referenceId, referenceId);
    assert.equal(workspace.approvals.length, 0);
    await button('Open original idea').click();
    await field('Notes').fill('A later idea edit must not change the project.');
    await button('Save idea').click();
    await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.value.notes === 'A later idea edit must not change the project.');
    await button('Archive idea').click();
    await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.archived === true);
    await button('Restore idea').click();
    workspace = await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.archived === false);
    assert.equal(workspace.ideas!.find(idea => idea.id === ideaId)!.value.triage, 'exploring');
    assert.equal(workspace.ideas!.find(idea => idea.id === ideaId)!.projectId, projectId);
    assert.equal(workspace.ideaProposals!.length, 1);
    assert.deepEqual(workspace.briefs.find(item => item.id === project.briefRevisionId), brief);
    await button('Open project').click();
    const studio = () => page.locator('.studio-layout:visible');
    await studio().getByRole('button', { name: 'Write', exact: true }).click();
    await field('New piece name').fill('An explicit question');
    await button('Add LinkedIn post').click();
    await field('LinkedIn draft').fill('Which decision does this metric inform?');
    await button('Save draft').click();
    await saved(value => value.pieceRevisions.some(item => item.body.segments[0] === 'Which decision does this metric inform?'));
    await studio().getByRole('button', { name: 'Review', exact: true }).click();
    for (const name of ['Accuracy', 'Source support', 'Clarity', 'Voice', 'Main takeaway', 'Desired action', 'Format']) await studio().getByLabel(name, { exact: true }).check();
    await button('Save review').click();
    await saved(value => value.reviews.length === 1);
    await button('Approve revision').click();
    await saved(value => value.approvals.length === 1);
    await studio().getByRole('button', { name: 'Delivery', exact: true }).click();
    const destination = path.join(sequence.profile, 'idea-approved.json');
    await sequence.application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, destination);
    await button('Export approved').click();
    await saved(value => value.deliveries.some(item => item.method === 'export'));
    const exported: { pieces: Array<{ segments: string[] }> } = JSON.parse(await readFile(destination, 'utf8'));
    assert.deepEqual(exported.pieces.map(item => item.segments), [['Which decision does this metric inform?']]);
    const approved = await read();
    await button('Open original idea').click();
    await field('Notes').fill('A later idea edit after project approval.');
    await button('Save idea').click();
    workspace = await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.value.notes === 'A later idea edit after project approval.');
    assert.deepEqual(workspace.approvals, approved.approvals);
    assert.deepEqual(workspace.pieceRevisions, approved.pieceRevisions);
    const unchangedApproval = await page.evaluate(async id => window.desktop.content.getDelivery({ projectId: id, pieceId: null }), projectId);
    assert(unchangedApproval.ok && unchangedApproval.value.pieces.length === 1);
    await sequence.restart();
    page = sequence.page;
    page.setDefaultTimeout(10000);
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    workspace = await read();
    assert.equal(workspace.ideas!.find(idea => idea.id === ideaId)!.projectId, projectId);
    assert.equal(workspace.ideaProposals![0]!.appliedChange?.kind, 'note');
    assert.equal(workspace.projects.length, 1);
    await page.setViewportSize({ width: 420, height: 850 });
    await sidebar('Ideas');
    await field('Conversion').selectOption('converted');
    await page.locator('.project-row:visible').filter({ hasText: 'Metric questions' }).click();
    const missing = page.locator('summary:visible').filter({ hasText: /Original interview.*Missing/ }).first();
    await missing.click();
    assert(await page.getByText('The team asked which decision the metric informs. No outcome was measured.', { exact: true }).filter({ visible: true }).isVisible());
    const stillApproved = await page.evaluate(async id => window.desktop.content.getDelivery({ projectId: id, pieceId: null }), projectId);
    assert(stillApproved.ok && stillApproved.value.pieces.length === 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await button('Open project').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Questions before metrics', exact: true }).waitFor();
    assert(await page.getByRole('heading', { name: 'Questions before metrics', exact: true }).evaluate(heading => { const box = heading.getBoundingClientRect(); return box.top >= 0 && box.top < innerHeight; }), 'Opening a project must reveal its heading and next step.');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await button('Open original idea').click();
    await button('Back to ideas').click();
    assert(await field('Search ideas').evaluate(input => input.getBoundingClientRect().width >= 250), 'Mobile search must have a usable full row.');
    for (const label of ['Triage', 'Star', 'Tag', 'Conversion', 'Archive']) assert(await field(label).evaluate(input => input.getBoundingClientRect().width >= 120), 'Mobile filters must remain readable.');
    await page.screenshot({ path: path.resolve('artifacts/e03/backlog-mobile.png'), fullPage: true });
    return [
      'Keyboard capture with no optional fields, reopen, rename, and independent organization.',
      'Search thought/title/notes with triage, star, and tag filters.',
      'Existing and pasted sources, retained excerpt, changed-source inspection and stale preview.',
      'Replayed provider conversation stays with its idea; editable proposal explicitly appends notes.',
      'Conversion carries only selected saved direction and exact selected excerpt snapshots.',
      'One linked project, reverse idea link, independent archive/restore and later edits.',
      'Converted project completes ordinary draft, review, approval, and exact native-adapter export.',
      'Full process restart retains ideas, accepted proposal, and linkage.',
      'A deliberately unavailable historical source remains visible without losing the idea or invalidating the project snapshot.',
      '420px keyboard navigation has no horizontal overflow.',
      'This scenario uses deterministic provider replay, not a live AI reliability claim.',
    ];
  }, undefined, { entry: 'tests/electron/features/content-ideas-main.cjs', timeoutMs: 180000 });
}

export async function reliabilityScenario() {
  return runElectronSequence('E03 uncertain saves and stale proposals', async sequence => {
    const page = sequence.page;
    page.setDefaultTimeout(15000);
    const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
    const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    const read = () => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    const saved = async (predicate: (workspace: Workspace) => boolean) => {
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const workspace = await read();
        if (predicate(workspace)) return workspace;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      assert.fail('Expected confirmed workspace state was not observed.');
    };
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    await sequence.application.evaluate(({ ipcMain }) => {
      const table: Map<string, (event: Electron.IpcMainInvokeEvent, input: unknown) => Promise<unknown>> = Reflect.get(ipcMain, '_invokeHandlers');
      for (const name of ['captureIdea', 'convertIdea']) {
        const channel = `feature:content:v1:command:${name}`;
        const original = table.get(channel);
        if (!original) throw new Error('Missing actual idea handler.');
        let delayed = false;
        table.set(channel, async (event, input) => {
          const result = await original(event, input);
          if (!delayed) { delayed = true; await new Promise(resolve => setTimeout(resolve, 11000)); }
          return result;
        });
      }
    });
    await button('Capture idea').click();
    await field('Original thought').fill('The first capture has an uncertain reply.');
    await button('Save and continue').click();
    await button('Retry previous capture').waitFor();
    let workspace = await read();
    assert.equal(workspace.ideas?.length, 1);
    const originalId = workspace.ideas![0]!.id;
    const firstRevision = workspace.revision;
    await field('Original thought').fill('A deliberately new capture after reconciliation.');
    await field('Original thought').press('Control+Enter');
    assert.equal((await read()).ideas?.length, 1);
    await button('Retry previous capture').click();
    await button('Retry previous capture').waitFor({ state: 'hidden' });
    assert.equal((await read()).revision, firstRevision);
    assert.equal(await field('Original thought').inputValue(), 'A deliberately new capture after reconciliation.');
    await button('Save and open').click();
    await field('Notes').waitFor();
    workspace = await read();
    const ideaId = workspace.ideas!.find(idea => idea.id !== originalId)!.id;
    assert.equal(workspace.ideas?.length, 2);
    await field('Notes').fill('An unsaved local decision.');
    const remote = await page.evaluate(async id => {
      const api = window.desktop.content;
      const read = await api.readWorkspace();
      if (!read.ok) throw new Error('Read failed.');
      const idea = read.value.ideas!.find(item => item.id === id)!;
      return api.saveIdea({ expectedRevision: read.value.revision, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: idea.version, value: { ...idea.value, title: 'Saved elsewhere', notes: 'A competing saved note.' } });
    }, ideaId);
    assert(remote.ok);
    await button('Save my version').waitFor();
    await button('Save idea').click();
    assert.equal((await read()).ideas!.find(idea => idea.id === ideaId)!.value.notes, 'A competing saved note.');
    assert.equal(await field('Notes').inputValue(), 'An unsaved local decision.');
    await button('Save my version').click();
    await saved(value => value.ideas?.find(idea => idea.id === ideaId)?.value.notes === 'An unsaved local decision.');
    await field('Message').fill('Offer a delayed note proposal.');
    await button('Send request').click();
    await saved(value => value.ideaRequests?.some(request => request.status === 'running') === true);
    await field('Notes').fill('A newer local decision.');
    await button('Save idea').click();
    await saved(value => value.ideaProposals?.length === 1);
    const stale = page.locator('.proposal:visible').filter({ has: page.getByText('Idea or source context changed. Request a fresh proposal.', { exact: true }) });
    await stale.waitFor();
    assert(await stale.getByRole('button', { name: 'Append note', exact: true }).isDisabled());
    await button('Dismiss').click();
    await button('Preview conversion').click();
    await field('Project name').fill('Recovered conversion');
    await button('Create project').click();
    await page.getByText('Conversion was not acknowledged. Refresh the workspace before retrying.', { exact: true }).waitFor();
    workspace = await read();
    assert.equal(workspace.projects.length, 1);
    const projectId = workspace.ideas!.find(idea => idea.id === ideaId)!.projectId!;
    const replay = await page.evaluate(async input => window.desktop.content.convertIdea({ expectedRevision: 0, expectedAccountEpoch: 0, ideaId: input.ideaId, expectedIdeaVersion: 0, name: 'Must not create this project', sourceSelections: [], fields: [] }), { ideaId });
    assert(replay.ok && replay.value.id === projectId);
    assert.equal((await read()).projects.length, 1);
    await button('Open project').click();
    await page.getByRole('heading', { name: 'Recovered conversion', exact: true }).waitFor();
    return ['Delayed capture reply times out after one commit; an explicit replay creates no duplicate.', 'Editing after uncertain capture keeps a fresh receipt and retains the entered text.', 'A competing saved idea cannot overwrite a dirty local draft; replacement requires an explicit choice.', 'A delayed AI proposal cannot overwrite newer idea wording.', 'Delayed conversion resolves through its durable link and stale replay opens exactly one project.'];
  }, undefined, { entry: 'tests/electron/features/content-ideas-main.cjs', timeoutMs: 150000 });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const evidence = [await scenario(), await reliabilityScenario()];
  for (const check of evidence) console.log(JSON.stringify(check));
  process.exitCode = evidence.some(check => check.status === 'FAIL') ? 1 : evidence.some(check => check.status === 'UNAVAILABLE') ? 2 : 0;
}
