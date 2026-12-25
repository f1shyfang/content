import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
const evidence = await runElectronSequence('Content visible manual workflow', async sequence => {
  let page = sequence.page;
  page.setDefaultTimeout(8000);
  const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const read = () => page.evaluate(async () => {
    const result = await window.desktop.content.readWorkspace();
    if (!result.ok) throw new Error(result.error.code);
    return result.value;
  });
  const saved = async (predicate: (workspace: Workspace) => boolean, description: string) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const workspace = await read();
      if (predicate(workspace)) return workspace;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    assert.fail(`Save was not observed: ${description}`);
  };
  const studio = () => page.locator('.studio-layout:visible');
  const section = (name: string) => studio().getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name, exact: true }).click();
  const sidebar = (name: string) => page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
  await page.evaluate(() => { location.hash = '#/content'; });
  await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();

  await sidebar('Brand & account');
  for (const [name, value] of Object.entries({ 'Brand name': 'Acceptance sample brand', Description: 'Clearly labelled synthetic creator', 'Default audience': 'Team leaders', Tone: 'Plain and thoughtful', 'Writing examples': 'Make the next action clear.', 'Words or claims to avoid': 'Guaranteed results' })) await field(name).fill(value);
  await button('Save brand').click();
  await saved(workspace => workspace.brand.name === 'Acceptance sample brand', 'brand profile');
  await page.getByText('Brand saved.', { exact: true }).waitFor();
  await sidebar('Projects');
  await field('Project name').fill('Visible manual sample');
  await field('Project name').press('Enter');
  await page.getByRole('heading', { name: 'Visible manual sample', exact: true }).waitFor();
  const initial = await read();
  const projectId = initial.projects.find(project => project.name === 'Visible manual sample')!.id;
  assert.equal(await field('Audience').inputValue(), 'Team leaders');
  assert.equal(await button('Close chat').count(), 0);

  await sidebar('Sources');
  await field('Source title').fill('Sample interview');
  await field('Source text').fill('Sample evidence: The team asked for clearer next actions. No measured results are available.');
  await field('Reference URL').fill('https://example.com/sample-reference');
  await field('Tags, separated by commas').fill('sample, planning');
  await button('Save source').click();
  await page.getByText('Source saved.', { exact: true }).waitFor();
  await saved(workspace => workspace.sources.length === 1, 'source capture');
  await field('Search sources').fill('clearer');
  assert.equal(await page.getByRole('button', { name: /Sample interview/ }).count(), 1);
  await field('Search sources').fill('');
  await button('Add to current project').click();
  await saved(workspace => workspace.projects.find(project => project.id === projectId)?.sourceIds.length === 1, 'source link');
  await sidebar('Projects');
  await section('Sources');
  const linkedSource = studio().getByRole('checkbox', { name: 'Sample interview notes', exact: true });
  await linkedSource.click();
  await saved(workspace => workspace.projects.find(project => project.id === projectId)?.sourceIds.length === 0, 'project checkbox unlink');
  // Main can confirm the save before the renderer applies the new workspace.
  await linkedSource.and(page.locator('input:not(:checked)')).waitFor();
  await linkedSource.click();
  await saved(workspace => workspace.projects.find(project => project.id === projectId)?.sourceIds.length === 1, 'project checkbox relink');
  await linkedSource.and(page.locator('input:checked')).waitFor();
  await studio().getByText('Inspect source', { exact: true }).click();
  assert(await studio().getByText('Sample evidence: The team asked for clearer next actions. No measured results are available.', { exact: true }).isVisible());
  await section('Brief');
  for (const [name, value] of Object.entries({ Audience: 'Team leaders', Purpose: 'Share a useful practice', 'Main takeaway': 'End planning with a clear next action', Angle: 'Clarity before speed', Tone: 'Thoughtful', 'Supporting material': 'Sample interview only', 'Desired action': 'Try a written next action', 'Source excerpt': 'The team asked for clearer next actions.', 'Your interpretation': 'Clarity may matter more than duration.', 'Audience payoff': 'A practical experiment' })) await field(name).fill(value);
  await button('Save brief').click();
  await saved(workspace => workspace.briefs.find(brief => brief.id === workspace.projects.find(project => project.id === projectId)?.briefRevisionId)?.value.payoff === 'A practical experiment', 'creative brief');
  await studio().getByText('Unsaved brief', { exact: true }).waitFor({ state: 'hidden' });

  await section('Write');
  await field('New piece name').fill('Sample LinkedIn');
  await button('Add LinkedIn post').click();
  await field('LinkedIn draft').waitFor();
  const linkedin = 'Sample post. End your next planning session with one clear action.';
  await field('LinkedIn draft').fill(linkedin);
  await button('Save draft').click();
  await studio().getByText('Saved draft', { exact: true }).waitFor();
  let workspace = await saved(value => value.pieceRevisions.some(revision => revision.body.segments[0] === linkedin), 'LinkedIn writing');
  const linkedinId = workspace.pieces.find(piece => piece.name === 'Sample LinkedIn')!.id;
  const approvedLinkedinRevision = workspace.pieces.find(piece => piece.id === linkedinId)!.revisionId;
  await field('New piece name').fill('Sample X');
  await button('Add X thread').click();
  await field('X segment 1').waitFor();
  await field('X segment 1').fill('Sample first. Ask what comes next.');
  await button('Add segment').click();
  await field('X segment 2').fill('Sample second. Record the next action.');
  await studio().locator('.segment').nth(1).getByRole('button', { name: 'Move up', exact: true }).click();
  assert.equal(await field('X segment 1').inputValue(), 'Sample second. Record the next action.');
  await button('Add segment').click();
  await field('X segment 3').fill('Remove this temporary segment.');
  await studio().locator('.segment').nth(2).getByRole('button', { name: 'Remove', exact: true }).click();
  await button('Save draft').click();
  await studio().getByText('Saved draft', { exact: true }).waitFor();
  workspace = await saved(value => value.pieceRevisions.some(revision => revision.body.channel === 'x' && revision.body.segments.length === 2 && revision.body.segments[0] === 'Sample second. Record the next action.'), 'ordered X thread');
  const threadId = workspace.pieces.find(piece => piece.name === 'Sample X')!.id;
  await field('New piece name').fill('Unfinished sample');
  await button('Add LinkedIn post').click();
  await page.getByRole('heading', { name: 'Unfinished sample', exact: true }).waitFor();

  for (const pieceName of ['Sample LinkedIn', 'Sample X']) {
    await field('Selected piece').selectOption({ label: pieceName });
    await section('Review');
    const review = studio().locator('section.writing-area:visible');
    for (const name of ['Accuracy', 'Source support', 'Clarity', 'Voice', 'Main takeaway', 'Desired action', 'Format']) await review.getByLabel(name, { exact: true }).check();
    await review.getByLabel('Internal notes', { exact: true }).fill('Private review note must stay out of delivery.');
    if (pieceName === 'Sample LinkedIn') {
      await review.getByLabel('Question', { exact: true }).fill('Confirm the source supports this wording');
      await button('Add question').click();
      await review.getByRole('checkbox', { name: /Confirm the source supports this wording/ }).check();
    }
    await button('Save review').click();
    await review.getByText('Review saved', { exact: true }).waitFor();
    await button('Approve revision').click();
    const pieceId = pieceName === 'Sample LinkedIn' ? linkedinId : threadId;
    await saved(value => value.approvals.some(approval => approval.pieceId === pieceId), `${pieceName} approval`);
  }

  await section('Delivery');
  await button('Preview project package').click();
  await studio().getByRole('heading', { name: 'Included', exact: true }).waitFor();
  assert(await studio().getByText(/Unfinished sample: Not currently approved/).isVisible());
  assert.equal(await studio().locator('pre').count(), 2);
  await button('Copy approved').click();
  await studio().getByText('Copied 2 pieces.', { exact: true }).waitFor();
  const copied = await sequence.application.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(copied, `${linkedin}\n\nSample second. Record the next action.\n\nSample first. Ask what comes next.`);
  assert(!copied.includes('Private review note'));
  await field('Selected piece').selectOption({ label: 'Sample LinkedIn' });
  await field('Published revision').selectOption(approvedLinkedinRevision);
  await field('Publication date').fill('2026-11-15');
  await field('Publication URL').fill('https://example.com/manual-publication');
  await field('Publication notes').fill('Manually recorded sample; external post not verified.');
  await button('Record publication').click();
  await saved(value => value.publications.length === 1, 'manual publication');
  await studio().getByText('2026-11-15 · Sample LinkedIn', { exact: true }).click();
  await button('Add or edit learning').click();
  for (const [name, value] of Object.entries({ 'Audience questions': 'What comes next?', Observations: 'One sample question', Results: 'No measured results', Interpretation: 'Clarity may help', Lesson: 'Ask for a next action', 'Next experiment': 'Try writing one action' })) await field(name).fill(value);
  await button('Save learning').click();
  await saved(value => value.learnings[0]?.nextExperiment === 'Try writing one action', 'learning');

  await section('Write');
  await field('LinkedIn draft').fill('A later edit must not change the published snapshot.');
  await button('Save draft').click();
  await studio().getByText('Saved draft', { exact: true }).waitFor();
  const history = studio().locator('details.history-row').filter({ hasText: linkedin });
  await history.locator('summary').click();
  await history.getByRole('button', { name: 'Restore as new revision', exact: true }).click();
  await saved(value => {
    const current = value.pieces.find(piece => piece.id === linkedinId);
    return current?.revisionId !== approvedLinkedinRevision && value.pieceRevisions.some(revision => revision.id === current?.revisionId && revision.body.segments[0] === linkedin);
  }, 'draft history restore');
  workspace = await read();
  assert.equal(workspace.publications[0]?.body.segments[0], linkedin);
  await sidebar('Ready to share');
  await page.locator('.ready-row:visible').getByText('Sample X', { exact: true }).waitFor();
  assert.equal(await page.locator('.ready-row:visible').count(), 1);
  assert(await page.locator('.ready-row:visible').getByText('Sample X', { exact: true }).isVisible());
  await sidebar('Projects');
  await button('Archive project').click();
  await saved(value => value.projects.find(project => project.id === projectId)?.archived === true, 'archive');
  await sidebar('Ready to share');
  await page.locator('.ready-row:visible').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.ready-row:visible').count(), 0);
  await sidebar('Projects');
  await button('← All projects').click();
  await field('Show archived').check();
  await page.getByRole('button', { name: /Visible manual sample.*Archived/ }).click();
  await button('Restore project').click();
  await saved(value => value.projects.find(project => project.id === projectId)?.archived === false, 'project restore');

  await sidebar('Sources');
  await field('Source text').fill('Corrected sample evidence. We did not measure an outcome.');
  await button('Save source').click();
  await saved(value => value.sourceRevisions.length === 2, 'source correction history');
  const originalSource = 'Sample evidence: The team asked for clearer next actions. No measured results are available.';
  const sourceHistory = page.locator('details.history-row:visible').filter({ hasText: originalSource });
  await sourceHistory.locator('summary').click();
  assert(await sourceHistory.getByText(originalSource, { exact: true }).isVisible(), 'source history exposes the original material');
  assert.equal(await field('Source text').inputValue(), 'Corrected sample evidence. We did not measure an outcome.');
  await sidebar('Projects');
  await section('Write');
  await field('Selected piece').selectOption({ label: 'Sample LinkedIn' });
  const context = studio().locator('.context-panel');
  await context.getByText('Latest source', { exact: true }).waitFor();
  assert(await context.getByText(originalSource, { exact: true }).isVisible(), 'editor retains the source version used by the draft');
  assert(await context.getByText('Corrected sample evidence. We did not measure an outcome.', { exact: true }).isVisible(), 'editor shows newer source material beside the used version');
  assert(await context.locator('summary').filter({ hasText: 'Updated' }).isVisible(), 'editor identifies changed source context');
  assert.equal(await field('LinkedIn draft').inputValue(), linkedin, 'correcting a source preserves the draft wording');
  await sidebar('Ready to share');
  await page.locator('.ready-row:visible').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.ready-row:visible').count(), 0);
  await sequence.restart();
  page = sequence.page;
  page.setDefaultTimeout(8000);
  await page.evaluate(() => { location.hash = '#/content'; });
  await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  workspace = await read();
  assert.equal(workspace.sourceRevisions.length, 2);
  assert.equal(workspace.publications[0]?.body.segments[0], linkedin);
  assert.equal(workspace.learnings[0]?.nextExperiment, 'Try writing one action');
  assert.equal(workspace.projects.find(project => project.id === projectId)?.archived, false);
  await page.setViewportSize({ width: 420, height: 850 });
  await field('Search projects').focus();
  await page.keyboard.type('Visible manual');
  await page.locator('.project-row:visible').filter({ hasText: 'Visible manual sample' }).click();
  await page.getByRole('heading', { name: 'Visible manual sample', exact: true }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '420px studio must not overflow horizontally');
  assert.equal(await button('Close chat').count(), 0);
  return ['Visible UI brand defaults and keyboard project creation', 'Source capture, search, inspection, library linking, project checkbox unlink/relink and revision history', 'Historical source text inspected after correction', 'Editor displays used and newer source versions with an Updated indicator while retaining draft wording', 'Manual angle and complete creative brief', 'LinkedIn and ordered X editing with segment removal', 'Explicit review checks and resolved blocker before independent approvals', 'Approved package preview excludes unfinished work', 'Native copy preserves approved text and excludes private notes', 'Manual publication and qualitative learning', 'Draft restore creates a new revision while retaining publication snapshot', 'Archive/restore and changed sources remove stale readiness', 'Full process restart recovers saved work', '420px keyboard-accessible studio without overflow', 'Every mutation used visible controls with chat closed'];
});
return evidence;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
const evidence = await scenario();
console.log(JSON.stringify(evidence));
process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
}
