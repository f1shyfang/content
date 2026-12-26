import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Workspace } from '../../../src/shared/schemas/content';
import type { Desktop } from '../../../src/shared/types/desktop.generated';
import { runElectronSequence } from '../../../scripts/electron-harness';

type Account = { email: string; password: string; id: string; token: string };
type Check = { name: string; status: 'PASS' };
const origin = process.env.CONTENT_SUPABASE_URL;
const publishableKey = process.env.CONTENT_SUPABASE_ANON_KEY;
const accountFile = process.env.CONTENT_LIVE_ACCOUNT_FILE;
const output = path.resolve(process.env.CONTENT_LIVE_REPORT_DIR ?? `artifacts/content-cloud-live-${randomUUID()}`);
if (!process.env.OPENAI_API_KEY || !publishableKey || !accountFile) throw new Error('UNAVAILABLE: cloud, AI and synthetic account configuration are required');
if (origin !== 'https://tnlaeeyenowarngrzops.supabase.co' || !publishableKey.startsWith('sb_publishable_')) throw new Error('UNAVAILABLE: expected the configured Content project and publishable key');
if ((await stat(accountFile)).mode & 0o077) throw new Error('Synthetic account file must be private');
const credentials: unknown = JSON.parse(await readFile(accountFile, 'utf8'));
function account(value: unknown): Account {
  if (!value || typeof value !== 'object') throw new Error('Invalid synthetic account');
  const item = value as Partial<Account>;
  if (typeof item.email !== 'string' || !/^content-(?:cloud|combined)-[a-zA-Z0-9-]+@example\.com$/.test(item.email) || typeof item.password !== 'string' || item.password.length < 8 || typeof item.id !== 'string' || !/^[a-f0-9-]{36}$/.test(item.id) || typeof item.token !== 'string' || item.token.length < 20) throw new Error('Invalid synthetic account');
  return item as Account;
}
const primary = account(credentials);
const secondValue = Reflect.get(Object(credentials), 'secondAccount');
const second = secondValue === undefined ? undefined : account(secondValue);
await mkdir(output, { recursive: true });
const checks: Check[] = [];
const samples: unknown[] = [];
let finalWorkspace: Workspace | undefined;
let phase = 'launch';
const projectName = `Synthetic combined workflow ${randomUUID().slice(0, 8)}`;
const sourceText = 'Synthetic sample. The team asked for clearer next actions at the end of planning meetings. The project authors tried writing down the next action. The authors have no measured results, no revenue data, no percentages and no customer quotations.';
const sourceTitle = 'Synthetic combined planning notes';
const passed = (name: string) => { checks.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); };
const result = await runElectronSequence('Content cloud and live AI workflow', async sequence => {
  let page = sequence.page;
  page.setDefaultTimeout(15000);
  const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  const studio = () => page.locator('.studio-layout:visible');
  const chat = () => page.locator('.chat-panel:visible');
  const section = (name: string) => studio().getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name, exact: true }).click();
  const sidebar = (name: string) => page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
  const read = (): Promise<Workspace> => page.evaluate(async () => {
    const value = await (Reflect.get(window, 'desktop') as Desktop).content.readWorkspace();
    if (!value.ok) throw new Error(value.error.code);
    return value.value;
  });
  const saved = async (predicate: (workspace: Workspace) => boolean, description: string, timeoutMs = 20000) => {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const workspace = await read();
      if (predicate(workspace)) return workspace;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error(`Save was not observed: ${description}`);
  };
  const signIn = async (who: Account) => {
    await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
    await sequence.application.context().tracing.stop();
    try {
      await field('Email').fill(who.email);
      await field('Password').fill(who.password);
      await button('Sign in').click();
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    } catch {
      throw new Error('Synthetic UI sign-in failed; credentials omitted');
    } finally {
      for (const name of ['Email', 'Password']) {
        const input = field(name);
        if (await input.count()) await input.fill('').catch(() => {});
      }
      await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false });
    }
  };
  const signOut = async () => {
    await sidebar('Brand & account');
    await button('Sign out').click();
    await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
    assert(!(await page.locator('body').innerText()).includes(projectName), 'Signed-out UI must clear private project text');
    const denied = await page.evaluate(async () => (Reflect.get(window, 'desktop') as Desktop).content.readWorkspace());
    assert(!denied.ok && denied.error.code === 'FORBIDDEN', 'Signed-out workspace reads must be denied');
  };
  const send = async (purpose: 'angles' | 'draft' | 'chat', prompt: string) => {
    const before = await read();
    const priorIds = before.requests.map(request => request.id);
    await chat().getByLabel('Request type').selectOption(purpose);
    await chat().getByLabel('Message', { exact: true }).fill(prompt);
    await chat().getByRole('button', { name: 'Send request', exact: true }).click();
    const until = Date.now() + 75000;
    while (Date.now() < until) {
      const workspace = await read();
      const request = workspace.requests.find(item => !priorIds.includes(item.id));
      if (request?.status === 'failed') throw new Error(`Live ${purpose} request failed: ${request.error}`);
      if (request?.status === 'completed') {
        const proposal = workspace.proposals.find(item => item.requestId === request.id);
        assert(proposal, 'Completed request must have a saved proposal');
        assert.equal(proposal.status, 'open');
        assert.deepEqual(workspace.pieces, before.pieces, 'AI must not change pieces before Apply');
        samples.push({ purpose, prompt, sources: request.sourceRevisionIds.map(id => workspace.sourceRevisions.find(source => source.id === id)?.text), change: proposal.change, explanation: proposal.explanation });
        return proposal;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`Live ${purpose} response deadline exceeded`);
  };
  const remote = async () => {
    const response = await fetch(`${origin}/rest/v1/content_workspace?select=owner,value`, { headers: { apikey: publishableKey, Authorization: `Bearer ${primary.token}` }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200, 'Independent REST workspace read must succeed');
    const rows: unknown = await response.json();
    assert(Array.isArray(rows) && rows.length === 1 && rows[0]?.owner === primary.id, 'REST must return only the synthetic owner workspace');
    return rows[0].value as Workspace;
  };
  await page.evaluate(() => { location.hash = '#/content'; });
  phase = 'cloud sign-in';
  const initialAccount = await page.evaluate(async () => (Reflect.get(window, 'desktop') as Desktop).content.getAccount());
  assert(initialAccount.ok && initialAccount.value.configured && initialAccount.value.mode === 'signedOut' && initialAccount.value.aiAvailable, 'Cloud and live AI must be configured together');
  await signIn(primary);
  assert.equal((await read()).projects.length, 0, 'Synthetic primary account must start empty');
  passed('Cloud sign-in opens an empty account with live AI enabled');

  phase = 'brand, project, source and brief';
  await sidebar('Brand & account');
  for (const [name, value] of Object.entries({ 'Brand name': 'Synthetic combined brand', Description: 'Synthetic verification material only', 'Default audience': 'Team leaders', Tone: 'Plain and thoughtful', 'Writing examples': 'Try writing down one next action.', 'Words or claims to avoid': 'Guaranteed results' })) await field(name).fill(value);
  await button('Save brand').click();
  await saved(workspace => workspace.brand.name === 'Synthetic combined brand', 'brand');
  await page.getByText('Brand saved.', { exact: true }).waitFor();
  await sidebar('Projects');
  await field('Project name').fill(projectName);
  await field('Project name').press('Enter');
  await page.getByRole('heading', { name: projectName, exact: true }).waitFor();
  const projectId = (await read()).projects.find(project => project.name === projectName)!.id;
  await sidebar('Sources');
  await field('Source title').fill(sourceTitle);
  await field('Source text').fill(sourceText);
  await field('Reference URL').fill('https://example.com/synthetic-planning');
  await field('Tags, separated by commas').fill('synthetic, combined');
  await button('Save source').click();
  await page.getByText('Source saved.', { exact: true }).waitFor();
  await button('Add to current project').click();
  await saved(workspace => workspace.projects.find(project => project.id === projectId)?.sourceIds.length === 1, 'source link');
  await sidebar('Projects');
  await section('Brief');
  for (const [name, value] of Object.entries({ Audience: 'Team leaders', Purpose: 'Share a practice to try', 'Main takeaway': 'Try writing down one clear next action', Angle: 'A small planning experiment', Tone: 'Plain and thoughtful', 'Supporting material': sourceTitle, 'Desired action': 'Try writing one next action', 'Source excerpt': 'The team asked for clearer next actions at the end of planning meetings.', 'Your interpretation': 'A written next action might help; this is an unmeasured hypothesis.', 'Audience payoff': 'An experiment to try, not a promised result' })) await field(name).fill(value);
  await button('Save brief').click();
  await saved(workspace => workspace.briefs.find(brief => brief.id === workspace.projects.find(project => project.id === projectId)?.briefRevisionId)?.value.payoff === 'An experiment to try, not a promised result', 'brief');
  await studio().getByText('Unsaved brief', { exact: true }).waitFor({ state: 'hidden' });
  passed('Brand, project, original source and complete brief save through visible controls');

  phase = 'live angles';
  await button('Open chat').click();
  await chat().getByText('Context for this request', { exact: true }).click();
  await chat().getByRole('checkbox', { name: sourceTitle, exact: true }).check();
  const angle = await send('angles', 'Suggest two editorial angles from the selected synthetic source. Separate actual support from missing evidence. Do not invent outcomes or add unstated timing, agency or causation.');
  assert.equal(angle.change.kind, 'angles');
  await chat().locator('.proposal').last().getByRole('button', { name: 'Edit angles', exact: true }).click();
  const acceptedAngle = 'One next action as a planning experiment';
  await chat().locator('.angle-choice').first().locator('label').filter({ hasText: /^Angle/ }).locator('textarea').fill(acceptedAngle);
  await chat().getByRole('button', { name: 'Use this angle', exact: true }).first().click();
  await saved(workspace => workspace.proposals.find(item => item.id === angle.id)?.status === 'applied', 'accepted angle');
  passed('Real AI angles remain proposals until an edited angle is explicitly adopted');

  phase = 'live LinkedIn draft';
  const linkedinProposal = await send('draft', 'Create a new LinkedIn post named Synthetic LinkedIn from the selected source and saved brief. Use fewer than 130 words. Attribute source facts to the notes and present any benefit as an unmeasured possibility to test. Do not invent results.');
  assert.equal(linkedinProposal.change.kind, 'createPiece');
  if (linkedinProposal.change.kind !== 'createPiece') throw new Error('LinkedIn response was not a new piece');
  assert.equal(linkedinProposal.change.body.channel, 'linkedin');
  await chat().locator('.proposal').last().getByRole('button', { name: 'Apply', exact: true }).click();
  let workspace = await saved(value => value.proposals.find(item => item.id === linkedinProposal.id)?.status === 'applied', 'LinkedIn Apply');
  const linkedinPiece = workspace.pieces.find(piece => workspace.pieceRevisions.find(revision => revision.id === piece.revisionId)?.body.channel === 'linkedin');
  assert(linkedinPiece, 'Applied LinkedIn piece must exist');
  const linkedinId = linkedinPiece.id;
  assert.deepEqual(workspace.pieceRevisions.find(revision => revision.id === linkedinPiece.revisionId)?.body, linkedinProposal.change.body);
  assert.equal(workspace.approvals.length, 0, 'Applying a proposal must not approve writing');
  passed('Real LinkedIn proposal is explicitly applied and saved without implicit approval');

  phase = 'live X draft';
  const xProposal = await send('chat', 'Create a NEW X thread named Synthetic X with exactly two ordered segments, each below 240 characters. Base it on the selected synthetic source and the accepted brief. Offer a practice to try, with no measured outcome claims.');
  assert.equal(xProposal.change.kind, 'createPiece');
  if (xProposal.change.kind !== 'createPiece') throw new Error('X response was not a new piece');
  assert.equal(xProposal.change.body.channel, 'x');
  assert.equal(xProposal.change.body.segments.length, 2);
  assert(xProposal.change.body.segments.every(segment => [...segment].length <= 280));
  await chat().locator('.proposal').last().getByRole('button', { name: 'Apply', exact: true }).click();
  workspace = await saved(value => value.proposals.find(item => item.id === xProposal.id)?.status === 'applied', 'X Apply');
  const xPiece = workspace.pieces.find(piece => workspace.pieceRevisions.find(revision => revision.id === piece.revisionId)?.body.channel === 'x');
  assert(xPiece, 'Applied X piece must exist');
  const xId = xPiece.id;
  assert.deepEqual(workspace.pieceRevisions.find(revision => revision.id === xPiece.revisionId)?.body, xProposal.change.body);
  passed('Real X proposal preserves two ordered segments when applied to cloud storage');

  phase = 'manual draft, review and exact approvals';
  await button('Close chat').click();
  await section('Write');
  await field('Selected piece').selectOption(linkedinId);
  const originalLinkedin = linkedinProposal.change.body.segments[0]!;
  const editedLinkedin = originalLinkedin + '\n\nSynthetic editorial note: treat this as an experiment, not a promise.';
  await field('LinkedIn draft').fill(editedLinkedin);
  await button('Save draft').click();
  workspace = await saved(value => value.pieceRevisions.find(revision => revision.id === value.pieces.find(piece => piece.id === linkedinId)?.revisionId)?.body.segments[0] === editedLinkedin, 'manual LinkedIn edit');
  const approvedLinkedinRevision = workspace.pieces.find(piece => piece.id === linkedinId)!.revisionId;
  await studio().getByText('Saved draft', { exact: true }).waitFor();
  await field('New piece name').fill('Unfinished synthetic output');
  await button('Add LinkedIn post').click();
  await page.getByRole('heading', { name: 'Unfinished synthetic output', exact: true }).waitFor();
  for (const id of [linkedinId, xId]) {
    await field('Selected piece').selectOption(id);
    await section('Review');
    const review = studio().locator('section.writing-area:visible');
    for (const name of ['Accuracy', 'Source support', 'Clarity', 'Voice', 'Main takeaway', 'Desired action', 'Format']) await review.getByLabel(name, { exact: true }).check();
    await review.getByLabel('Internal notes', { exact: true }).fill('Private synthetic review note excluded from public delivery.');
    await button('Save review').click();
    await review.getByText('Review saved', { exact: true }).waitFor();
    await button('Approve revision').click();
    await saved(value => value.approvals.some(approval => approval.pieceId === id), 'exact approval');
  }
  passed('Manual edit, review checks and independent exact approvals persist remotely');

  phase = 'approved delivery';
  await section('Delivery');
  await button('Preview project package').click();
  await studio().getByRole('heading', { name: 'Included', exact: true }).waitFor();
  assert(await studio().getByText(/Unfinished synthetic output: Not currently approved/).isVisible());
  assert.equal(await studio().getByRole('region', { name: 'Project package' }).locator('pre').count(), 2);
  await button('Copy approved').click();
  await studio().getByText('Copied 2 pieces.', { exact: true }).waitFor();
  const copied = await sequence.application.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(copied, `${editedLinkedin}\n\n${xProposal.change.body.segments.join('\n\n')}`);
  assert(!copied.includes('Private synthetic review'));
  const exportPath = path.join(output, 'approved.json');
  await sequence.application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, exportPath);
  await button('Refresh preview').click();
  await studio().getByRole('heading', { name: 'Included', exact: true }).waitFor();
  await button('Export approved').click();
  await studio().getByText('Exported 2 pieces.', { exact: true }).waitFor();
  const exported = JSON.parse(await readFile(exportPath, 'utf8'));
  assert.equal(exported.pieces.length, 2);
  assert.deepEqual(exported.pieces[0].segments, [editedLinkedin]);
  assert.deepEqual(exported.pieces[1].segments, xProposal.change.body.segments);
  assert(!JSON.stringify(exported).includes('Private synthetic review'));
  passed('Copy and JSON export contain exact approved LinkedIn and X text, excluding unfinished work and private notes');

  phase = 'publication and learning';
  await field('Selected piece').selectOption(linkedinId);
  await field('Published revision').selectOption(approvedLinkedinRevision);
  await field('Publication date').fill('2026-11-16');
  await field('Publication URL').fill('https://example.com/synthetic-combined-publication');
  await field('Publication notes').fill('Synthetic manually recorded publication; no external posting occurred.');
  await button('Record publication').click();
  workspace = await saved(value => value.publications.length === 1, 'publication');
  await studio().getByText(`2026-11-16 · ${linkedinPiece.name}`, { exact: true }).click();
  await button('Add or edit learning').click();
  for (const [name, value] of Object.entries({ 'Audience questions': 'What is the next action?', Observations: 'Synthetic observation only', Results: 'No measured results', Interpretation: 'A possibility to test', Lesson: 'Keep a next action explicit', 'Next experiment': 'Try writing one action in another planning session' })) await field(name).fill(value);
  await button('Save learning').click();
  await saved(value => value.learnings[0]?.nextExperiment === 'Try writing one action in another planning session', 'learning');
  await section('Write');
  const laterText = editedLinkedin + '\n\nA later private editing pass.';
  await field('LinkedIn draft').fill(laterText);
  await button('Save draft').click();
  workspace = await saved(value => value.pieceRevisions.find(revision => revision.id === value.pieces.find(piece => piece.id === linkedinId)?.revisionId)?.body.segments[0] === laterText, 'post-publication editing');
  assert.equal(workspace.publications[0]?.body.segments[0], editedLinkedin, 'Publication must preserve the approved historical text');
  await studio().getByText('Saved draft', { exact: true }).waitFor();
  await sidebar('Ready to share');
  await page.locator('.ready-row:visible').getByText(xPiece.name, { exact: true }).waitFor();
  assert.equal(await page.locator('.ready-row:visible').count(), 1);
  finalWorkspace = await read();
  assert.deepEqual(await remote(), finalWorkspace, 'Independent REST read must match all acknowledged cloud records');
  await writeFile(path.join(output, 'workspace-before-restart.json'), JSON.stringify(finalWorkspace, null, 2) + '\n');
  passed('Publication snapshot, later draft history and learning save remotely without rewriting published text');

  phase = 'full process restart and remote project reopen';
  const firstPid = sequence.application.process().pid;
  await sequence.restart();
  assert.notEqual(sequence.application.process().pid, firstPid, 'Reopen must launch a new application process');
  page = sequence.page;
  page.setDefaultTimeout(15000);
  await page.evaluate(() => { location.hash = '#/content'; });
  const afterRestart = await page.evaluate(async () => (Reflect.get(window, 'desktop') as Desktop).content.getAccount());
  assert(afterRestart.ok && afterRestart.value.mode === 'signedOut' && afterRestart.value.configured && afterRestart.value.aiAvailable, 'Restart must clear the account session but retain service configuration');
  await signIn(primary);
  assert.deepEqual(await read(), finalWorkspace, 'Complete cloud workspace must survive full process restart and reauthentication');
  await field('Search projects').fill(projectName);
  await page.locator('.project-row:visible').filter({ hasText: projectName }).click();
  await page.getByRole('heading', { name: projectName, exact: true }).waitFor();
  assert.equal(await field('Angle').inputValue(), acceptedAngle);
  await section('Write');
  await field('Selected piece').selectOption(linkedinId);
  assert.equal(await field('LinkedIn draft').inputValue(), laterText);
  await field('Selected piece').selectOption(xId);
  assert.equal(await field('X segment 1').inputValue(), xProposal.change.body.segments[0]);
  assert.equal(await field('X segment 2').inputValue(), xProposal.change.body.segments[1]);
  await button('Open chat').click();
  assert.equal(await chat().locator('.proposal').count(), 3);
  assert.equal((await read()).messages.length, 6);
  await page.screenshot({ path: path.join(output, 'reopened-project.png') });
  passed('A new process requires sign-in and restores exact source, brief, drafts, AI decisions, approvals, publication and learning');

  phase = 'close with live request in flight';
  const requestsBeforeClose = (await read()).requests.map(request => request.id);
  await chat().getByLabel('Request type').selectOption('chat');
  await chat().getByLabel('Message', { exact: true }).fill('Discuss the missing evidence in this synthetic source without proposing any content change.');
  await chat().getByRole('button', { name: 'Send request', exact: true }).click();
  const running = await saved(value => value.requests.some(request => !requestsBeforeClose.includes(request.id) && request.status === 'running'), 'in-flight live request');
  const interruptedId = running.requests.find(request => !requestsBeforeClose.includes(request.id))!.id;
  const runningPid = sequence.application.process().pid;
  await sequence.restart();
  assert.notEqual(sequence.application.process().pid, runningPid);
  page = sequence.page;
  page.setDefaultTimeout(15000);
  await page.evaluate(() => { location.hash = '#/content'; });
  await signIn(primary);
  const recovered = await read();
  const interrupted = recovered.requests.find(request => request.id === interruptedId);
  assert(interrupted?.status === 'failed', 'Closing with a live cloud request must not leave it running after reopen');
  assert(interrupted.error.length > 0, 'Interrupted request needs a visible failure reason');
  assert(!recovered.proposals.some(proposal => proposal.requestId === interruptedId), 'Interrupted request must not save a late proposal');
  for (const key of ['brand', 'projects', 'sources', 'sourceRevisions', 'briefs', 'pieces', 'pieceRevisions', 'reviews', 'approvals', 'publications', 'learnings', 'proposals', 'deliveries'] as const) assert.deepEqual(recovered[key], finalWorkspace[key], `Interrupted close must preserve ${key}`);
  assert.deepEqual(await remote(), recovered, 'Interrupted failure must be saved to cloud');
  finalWorkspace = recovered;
  passed('Closing a live in-flight request persists interruption without a late proposal or lost project records');

  phase = 'sign-out and account isolation';
  await signOut();
  passed('Sign-out clears private project UI and denies workspace reads');
  if (second) {
    await signIn(second);
    const other = await read();
    assert.equal(other.projects.length, 0);
    assert.equal(other.sources.length, 0);
    assert.equal(other.proposals.length, 0);
    assert.equal(other.revision, 0);
    assert(!(await page.locator('body').innerText()).includes(projectName));
    await signOut();
    passed('A second cloud account cannot see the first account project or AI history');
  }
  return checks.map(check => check.name);
}, undefined, { timeoutMs: 300000 });
await writeFile(path.join(output, 'samples.json'), JSON.stringify(samples, null, 2) + '\n');
if (finalWorkspace) await writeFile(path.join(output, 'final-workspace.json'), JSON.stringify(finalWorkspace, null, 2) + '\n');
await writeFile(path.join(output, 'summary.json'), JSON.stringify({ result, lastPhase: phase, checks, synthetic: true, cloudConfigured: true, aiConfigured: true, providerInterception: false, secondAccountTested: !!second, exportDialog: 'Only the save destination is substituted with a test-owned path; actual export and file contents are verified.', passwordRecovery: 'DEFERRED; no recovery request sent', cleanup: 'Synthetic account provisioning and cleanup are owned by the invoking coordinator.' }, null, 2) + '\n');
console.log(JSON.stringify({ status: result.status, checks: checks.length, phase, output, evidence: result.path }));
process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
