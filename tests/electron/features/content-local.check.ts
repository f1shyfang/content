import assert from 'node:assert/strict';
import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';
import { cancelOwnedExportDialog, findOwnedExportDialog, focusOwnedExportDialog, isOwnedExportDialog } from '../../../scripts/native-export-dialog';

// Device-mode proof. No credentials, provider interception or native-dialog substitution.
for (const key of ['OPENAI_API_KEY', 'CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE']) delete process.env[key];
const output = path.resolve('artifacts', `content-local-paths-${randomUUID()}`);
await mkdir(output, { recursive: true });
const scratch = await mkdtemp(path.join(tmpdir(), 'content-local-export-'));
const actions: Array<{ name: string; startedAt: string; completedAt?: string }> = [];
const nativeCommands: Array<{ tool: string; args: string[]; exit: number | null; stdout: string; stderr: string }> = [];
const tools = process.env.DUNE_NATIVE_TOOLS;
const toolEnv = { ...process.env, ...(tools ? {
  LD_LIBRARY_PATH: path.join(tools, 'usr/lib/x86_64-linux-gnu'),
  MAGICK_CONFIGURE_PATH: path.join(tools, 'etc/ImageMagick-6'),
  MAGICK_CODER_MODULE_PATH: path.join(tools, 'usr/lib/x86_64-linux-gnu/ImageMagick-6.9.12/modules-Q16/coders'),
} : {}) };
const xdotool = tools ? path.join(tools, 'usr/bin/xdotool') : 'xdotool';
const capture = tools ? path.join(tools, 'usr/bin/import-im6.q16') : 'import';
const save = (name: string, value: unknown) => writeFile(path.join(output, name), JSON.stringify(value, null, 2) + '\n');
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function native(tool: string, args: string[], allowFailure = false): string {
  const result = spawnSync(tool, args, { env: toolEnv, encoding: 'utf8', timeout: 5000 });
  nativeCommands.push({ tool, args, exit: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' });
  if (result.error) throw new Error(`UNAVAILABLE: native tool ${path.basename(tool)}: ${result.error.message}`);
  if (!allowFailure) assert.equal(result.status, 0, result.stderr);
  return result.status === 0 ? result.stdout.trim() : '';
}
async function step(name: string, perform: () => Promise<void>) {
  const action = { name, startedAt: new Date().toISOString() };
  actions.push(action); await save('actions.json', actions);
  await perform(); Object.assign(action, { completedAt: new Date().toISOString() });
  await save('actions.json', actions);
}

try {
  const evidence = await runElectronSequence('Content remaining local UI paths', async sequence => {
    let page = sequence.page;
    page.setDefaultTimeout(8000);
    const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const studio = () => page.locator('.studio-layout:visible');
    const sidebar = (name: string) => page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
    const section = (name: string) => studio().getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name, exact: true }).click();
    const read = (): Promise<Workspace> => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    const saved = async (predicate: (workspace: Workspace) => boolean, description: string) => {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const workspace = await read();
        if (predicate(workspace)) return workspace;
        await pause(50);
      }
      assert.fail(`Save not observed: ${description}`);
    };
    const screenshot = async (name: string) => {
      await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
      await writeFile(path.join(output, `${name}.aria.txt`), await page.locator('body').ariaSnapshot());
    };
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    const runtime = await sequence.application.evaluate(({ app, BrowserWindow }) => ({
      pid: process.pid, profile: app.getPath('userData'),
      windows: BrowserWindow.getAllWindows().map(win => ({ url: win.webContents.getURL(), persistent: win.webContents.session.isPersistent(), preferences: Reflect.get(win.webContents, 'getLastWebPreferences').call(win.webContents) })),
      sandboxDisabled: app.commandLine.hasSwitch('no-sandbox'),
    }));
    assert(runtime.profile === sequence.profile || runtime.profile.startsWith(sequence.profile + path.sep),
      'userData must be isolated in the owned profile'); assert.equal(runtime.sandboxDisabled, false);
    assert.equal(runtime.pid, sequence.application.process().pid);
    for (const win of runtime.windows) {
      assert.equal(win.url, 'app://desktop/index.html#/content'); assert.equal(win.persistent, false);
      assert.equal(win.preferences.sandbox, true); assert.equal(win.preferences.contextIsolation, true);
      assert.equal(win.preferences.nodeIntegration, false); assert.equal(win.preferences.webSecurity, true);
    }
    const account = await page.evaluate(() => window.desktop.content.getAccount());
    assert(account.ok && account.value.mode === 'device' && !account.value.aiAvailable);
    assert.equal((await read()).revision, 0);
    await save('doctor.json', runtime);
    native(xdotool, ['version']); native(capture, ['-version']);
    await step('Offline account information and visible project setup', async () => {
      await sidebar('Brand & account');
      await page.getByText('Work stays on this device. Cloud access is not configured, so cross-device access is unavailable.', { exact: true }).waitFor();
      await page.getByText('Assistance is unavailable. Manual writing remains available when your workspace is open.', { exact: true }).waitFor();
      await sidebar('Projects'); await field('Project name').fill('Remaining local paths'); await button('New project').click();
      await page.getByRole('heading', { name: 'Remaining local paths', exact: true }).waitFor();
    });
    const original = 'Synthetic source: The team asked for clearer next actions. No measured results are available.';
    await step('New source, type filtering, search, row reopening, source restore and both linking entries', async () => {
      await sidebar('Sources'); await field('Source title').fill('Local notes'); await field('Source text').fill(original);
      await button('Save source').click(); await saved(w => w.sources.length === 1, 'first source');
      await page.getByText('Source saved.', { exact: true }).waitFor();
      await button('New source').click(); await field('Source title').fill('Local research'); await field('Source text').fill('Synthetic research: No numerical outcome was reported.');
      await page.locator('.content-panel:visible').getByRole('combobox').selectOption('research');
      await button('Save source').click(); await saved(w => w.sources.length === 2, 'second source');
      const filter = page.locator('.content-toolbar:visible').getByRole('combobox');
      await filter.selectOption('research'); assert.equal(await page.locator('.source-row:visible').count(), 1);
      await page.locator('.source-row:visible').filter({ hasText: 'Local research' }).click();
      assert.equal(await field('Source text').inputValue(), 'Synthetic research: No numerical outcome was reported.');
      await filter.selectOption('notes'); assert.equal(await page.locator('.source-row:visible').count(), 1);
      await filter.selectOption('all'); assert.equal(await page.locator('.source-row:visible').count(), 2);
      await field('Search sources').fill('not present'); assert.equal(await page.locator('.source-row:visible').count(), 0);
      await field('Search sources').fill('clearer'); assert.equal(await page.locator('.source-row:visible').count(), 1);
      await page.locator('.source-row:visible').click(); await field('Search sources').fill('');
      await field('Source text').fill('Corrected synthetic source: We do not have measured outcomes.'); await button('Save source').click();
      await saved(w => w.sourceRevisions.length === 3, 'source correction');
      const history = page.locator('details.history-row:visible').filter({ hasText: original });
      await history.locator('summary').click(); await history.getByRole('button', { name: 'Restore', exact: true }).click();
      await saved(w => w.sourceRevisions.length === 4, 'source restored as another revision');
      assert.equal(await field('Source text').inputValue(), original);
      await button('Add to current project').click(); await saved(w => w.projects[0]!.sourceIds.length === 1, 'library link');
      await sidebar('Projects'); await section('Sources');
      const linked = studio().getByRole('checkbox', { name: 'Local notes notes', exact: true });
      await linked.click(); await saved(w => w.projects[0]!.sourceIds.length === 0, 'project unlink');
      await linked.and(page.locator('input:not(:checked)')).waitFor();
      assert.equal(await linked.isChecked(), false);
      await linked.click(); await saved(w => w.projects[0]!.sourceIds.length === 1, 'project checkbox link');
      await linked.and(page.locator('input:checked')).waitFor();
      assert.equal(await linked.isChecked(), true);
      await screenshot('sources');
    });
    await step('Brief save, brand adoption and history loaded and saved as a new brief', async () => {
      await section('Brief'); await field('Audience').fill('Original audience'); await field('Purpose').fill('Share a synthetic practice');
      await field('Angle').fill('Make the next action explicit'); await field('Main takeaway').fill('Ask for a next action'); await field('Source excerpt').fill('The team asked for clearer next actions.');
      await button('Save brief').click(); await saved(w => w.briefs.some(b => b.value.audience === 'Original audience'), 'original brief');
      await sidebar('Brand & account'); await field('Default audience').fill('Adopted audience'); await field('Tone').fill('Plain and thoughtful');
      await button('Save brand').click(); await page.getByText('Brand saved.', { exact: true }).waitFor();
      await sidebar('Projects'); await section('Brief'); await button('Adopt brand defaults').click();
      await saved(w => w.briefs.find(b => b.id === w.projects[0]!.briefRevisionId)?.value.audience === 'Adopted audience', 'brand adopted');
      assert.equal(await field('Audience').inputValue(), 'Adopted audience');
      await studio().getByRole('button', { name: /Load as draft/ }).nth(1).click();
      assert.equal(await field('Audience').inputValue(), 'Original audience');
      await button('Save brief').click(); await saved(w => w.briefs.find(b => b.id === w.projects[0]!.briefRevisionId)?.value.audience === 'Original audience', 'history saved');
    });
    const linkedin = 'Synthetic post. Ask for a clear next action.';
    const segments = ['Synthetic first post.', 'Synthetic second post.'];
    await step('Independent pieces, downward and upward segment movement, and explicit draft saves', async () => {
      await section('Write'); await field('New piece name').fill('Local post'); await button('Add LinkedIn post').click();
      await field('LinkedIn draft').fill(linkedin); await button('Save draft').click();
      await saved(w => w.pieceRevisions.some(r => r.body.segments[0] === linkedin), 'LinkedIn saved');
      await field('New piece name').fill('Local post'); await button('Add X thread').click();
      await field('X segment 1').fill(segments[0]!); await button('Add segment').click(); await field('X segment 2').fill(segments[1]!);
      await studio().locator('.segment').nth(0).getByRole('button', { name: 'Move down', exact: true }).click();
      assert.equal(await field('X segment 1').inputValue(), segments[1]);
      await studio().locator('.segment').nth(1).getByRole('button', { name: 'Move up', exact: true }).click();
      assert.equal(await field('X segment 1').inputValue(), segments[0]);
      await button('Save draft').click(); await saved(w => w.pieceRevisions.some(r => r.body.segments.join('|') === segments.join('|')), 'ordered X saved');
    });
    const [first, second] = (await read()).pieces;
    assert(first && second && first.name === second.name && first.id !== second.id);
    await step('Blocking question rejects approval, optional question permits it, and pieces approve separately', async () => {
      for (const piece of [first, second]) {
        await field('Selected piece').selectOption(piece.id); await section('Review');
        const review = studio().locator('section.writing-area:visible');
        for (const check of ['Accuracy', 'Source support', 'Clarity', 'Voice', 'Main takeaway', 'Desired action', 'Format']) await review.getByLabel(check, { exact: true }).check();
        await review.getByLabel('Internal notes', { exact: true }).fill('PRIVATE local verification notes');
        if (piece === first) {
          await field('Question').fill('Resolve this blocker'); await button('Add question').click();
          await button('Save review').click(); await review.getByText('Review saved', { exact: true }).waitFor();
          const before = await read(); await button('Approve revision').click();
          await page.locator('.content-top').getByText('Conflict. Your draft is retained. Review and save again.', { exact: true }).waitFor();
          assert.deepEqual(await read(), before, 'blocked approval must not change durable state');
          await screenshot('blocked-approval');
          await review.getByRole('checkbox', { name: /Resolve this blocker/ }).check();
          await field('Blocks approval').uncheck(); await field('Question').fill('Optional follow-up'); await button('Add question').click();
        }
        await button('Save review').click(); await review.getByText('Review saved', { exact: true }).waitFor();
        await button('Approve revision').click();
        await saved(w => w.approvals.some(a => a.pieceId === piece.id), `${piece.id} approval`);
      }
    });
    await step('O4 keyboard and mouse open the second same-name Ready revision and return focus without writes', async () => {
      // Start with the first piece selected so that the test catches early focus on an old panel.
      await field('Selected piece').selectOption(first.id);
      await sidebar('Ready to share');
      const rows = page.locator('.ready-row:visible').filter({ hasText:'Local post' });
      await rows.nth(1).waitFor();
      assert.equal(await rows.count(), 2);
      const row = rows.nth(1);
      assert.match(await row.innerText(), new RegExp(second.revisionId));
      await row.getByRole('button', { name: 'Copy', exact: true }).click(); await page.getByText('Copied 1 piece.', { exact: true }).waitFor();
      assert.equal(await sequence.application.evaluate(({ clipboard }) => clipboard.readText()), segments.join('\n\n'));
      const before = await saved(w => w.deliveries.length === 1, 'exactly one copy receipt');
      const open = row.getByRole('button', { name:'Open in Delivery', exact:true });
      for (const method of ['keyboard','mouse']) {
        if (method === 'keyboard') await open.press('Enter');
        else await open.click();
        await page.getByRole('heading', { name: 'Remaining local paths', exact: true }).waitFor();
        await studio().locator('[data-publication-heading]:focus').waitFor();
        assert.equal(await field('Selected piece').inputValue(), second.id);
        assert.equal(await field('Published revision').inputValue(), second.revisionId);
        for (const text of segments) await studio().locator('.delivery').getByText(text,{exact:true}).waitFor();
        await button('← Back to Ready').click();
        await open.waitFor();
        assert(await open.evaluate(element => document.activeElement === element));
      }
      assert.deepEqual(await read(), before);
      // Retain the studio selection for the following independent package scenario.
      await open.click();
      await studio().locator('[data-publication-heading]:focus').waitFor();
    });

    const exportNative = async (entry: 'project' | 'individual', cancel: boolean, delay: boolean) => {
      if (entry === 'project') { await sidebar('Projects'); await section('Delivery'); }
      else await sidebar('Ready to share');
      const trigger = entry === 'project' ? button('Export approved') : page.locator('.ready-row:visible').filter({ hasText: second.revisionId }).getByRole('button', { name: 'Export', exact: true });
      const before = await read(); const label = `${entry}-${cancel ? 'cancel' : 'saved'}`;
      const destination = path.join(scratch, `${label}.json`);
      const ownerPid = sequence.application.process().pid;
      assert(ownerPid, 'An owned Electron process is required');
      const xdo = (args: string[], allowFailure = false) => native(xdotool, args, allowFailure);
      let dialogId = '';
      const key = (value: string) => {
        assert(focusOwnedExportDialog(xdo, ownerPid, dialogId), 'Export dialog ownership or focus changed');
        xdo(['key', '--clearmodifiers', value]);
      };
      try {
        await trigger.click();
        const deadline = Date.now() + 10000;
        while (!dialogId && Date.now() < deadline) {
          dialogId = findOwnedExportDialog(xdo, ownerPid);
          if (!dialogId) await pause(100);
        }
        assert(dialogId, 'Real native Save dialog did not appear');
        assert(isOwnedExportDialog(xdo, ownerPid, dialogId));
        native(capture, ['-window', dialogId, path.join(output, `${label}-dialog.png`)]);
        if (delay) {
          await pause(11100);
          const during = await read(); assert.deepEqual(during, before, 'open dialog must not commit');
          assert(await trigger.isDisabled());
          assert(!/Outcome unknown|Exported \d/.test(await page.locator('body').innerText()));
          assert(isOwnedExportDialog(xdo, ownerPid, dialogId));
          native(capture, ['-window', dialogId, path.join(output, `${label}-delayed.png`)]);
        }
        if (cancel) assert(cancelOwnedExportDialog(xdo, ownerPid, dialogId));
        else {
          key('ctrl+l');
          key('ctrl+a');
          assert(focusOwnedExportDialog(xdo, ownerPid, dialogId));
          xdo(['type', '--clearmodifiers', '--delay', '1', destination]);
          await pause(200);
          key('alt+s');
        }
        if (cancel) {
          await page.getByText('Export cancelled.', { exact: true }).filter({ visible: true }).waitFor();
          await assert.rejects(access(destination), { code: 'ENOENT' });
          assert.deepEqual(await read(), before, 'cancel must not create history or alter work');
        } else {
          const count = entry === 'project' ? 2 : 1;
          await page.getByText(`Exported ${count} piece${count === 1 ? '' : 's'}.`, { exact: true }).filter({ visible: true }).waitFor();
          const after = await saved(w => w.deliveries.length === before.deliveries.length + 1, 'one export receipt');
          const bytes = await readFile(destination, 'utf8'); const data = JSON.parse(bytes);
          assert.equal(data.pieces.length, count); assert(!bytes.includes('PRIVATE'));
          for (const piece of data.pieces) {
            const current = after.pieces.find(p => p.revisionId === piece.revisionId)!;
            assert.equal(current.name, piece.name);
            const revision = after.pieceRevisions.find(r => r.id === current.revisionId)!;
            assert.equal(piece.revisionId, revision.id); assert.deepEqual(piece.segments, revision.body.segments);
          }
          if (entry === 'individual') assert.deepEqual(data.pieces[0].segments, segments);
          await writeFile(path.join(output, `${label}.json`), bytes);
        }
        await screenshot(label);
      } finally {
        if (isOwnedExportDialog(xdo, ownerPid, dialogId)) {
          native(capture, ['-window', dialogId, path.join(output, `${label}-pending.png`)]);
          cancelOwnedExportDialog(xdo, ownerPid, dialogId);
        }
      }
    }

    await step('Real project Save dialog delayed beyond IPC deadline, then cancelled without side effects', () => exportNative('project', true, true));
    await step('Real project package Save delayed beyond IPC deadline and exact exported bytes', () => exportNative('project', false, true));
    await step('Real individual ready-queue Save and exact exported bytes', () => exportNative('individual', false, false));

    await step('O5 the learning suggestion focuses the exact first publication without changing workspace revision', async () => {
      await sidebar('Projects'); await section('Delivery');
      for (const piece of [second, first]) {
        await field('Selected piece').selectOption(piece.id);
        await field('Published revision').selectOption(piece.revisionId);
        await field('Publication date').fill('2026-03-02');
        await button('Record publication').click();
        await button('Record another').waitFor();
        await saved(w => w.publications.some(item => item.pieceId === piece.id && item.revisionId === piece.revisionId), 'published current revision');
      }
      const before = await read();
      const publication = before.publications[0]!;
      assert.equal(publication.pieceId, second.id);
      await button('← All projects').click();
      await page.locator('.project-row:visible').focus();
      await page.keyboard.press('Tab');
      const suggestion = button('Add observations and a lesson');
      assert(await suggestion.evaluate(element => document.activeElement === element));
      await page.keyboard.press('Enter');
      await studio().locator(`details[data-publication-id="${publication.id}"][open] > summary:focus`).waitFor();
      assert.equal(await field('Selected piece').inputValue(), second.id);
      assert.deepEqual(await read(), before);
    });
    await step('Offline chat request, explicit retry, context controls, and retained manual writing', async () => {
      await sidebar('Projects'); await section('Write'); await field('Selected piece').selectOption(first.id);
      await button('Open chat').click(); const chat = page.locator('.chat-panel:visible');
      await chat.getByText('Context for this request', { exact: true }).click();
      for (const name of ['Brief', 'Brand', 'Recent conversation and proposals', 'Review state', 'Local notes']) await chat.getByRole('checkbox', { name, exact: true }).uncheck();
      await chat.getByLabel('Request type').selectOption('draft'); await chat.getByLabel('Message', { exact: true }).fill('Draft only from synthetic source material.');
      await chat.getByRole('button', { name: 'Send request', exact: true }).click();
      await saved(w => w.requests.length === 1 && w.requests[0]!.status === 'failed', 'unconfigured assistance fails safely');
      assert.equal(await chat.locator('.proposal').count(), 0);
      await chat.locator('.request-row').getByRole('button', { name: 'Retry', exact: true }).click();
      const failed = await saved(w => w.requests.length === 2 && w.requests.every(r => r.status === 'failed'), 'explicit retry fails safely');
      assert(failed.requests.every(r => !r.includeBrief && !r.includeBrand && !r.includeHistory && !r.includeReview && r.sourceRevisionIds.length === 0));
      await button('Close chat').click(); await button('Open chat').click(); assert.equal(await chat.locator('.request-row').count(), 2);
      await button('Close chat').click(); await field('LinkedIn draft').fill('Manual writing still works after unavailable assistance.'); await button('Save draft').click();
      await saved(w => w.pieceRevisions.some(r => r.body.segments[0] === 'Manual writing still works after unavailable assistance.'), 'manual writing remains usable');
      await screenshot('offline-chat-manual');
    });
    const committed = await read();
    const bytes = await readFile(path.join(runtime.profile, 'resources/content/workspace.json'), 'utf8');
    assert.deepEqual(JSON.parse(bytes), committed); await writeFile(path.join(output, 'workspace.json'), bytes);
    await step('Full process restart and exact durable state with failed requests and delivery history', async () => {
      const pid = sequence.application.process().pid; await sequence.restart(); assert.notEqual(sequence.application.process().pid, pid);
      assert.equal(await sequence.application.evaluate(({ app }) => app.getPath('userData')), runtime.profile);
      page = sequence.page; page.setDefaultTimeout(8000); await page.evaluate(() => { location.hash = '#/content'; });
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor(); assert.deepEqual(await read(), committed);
      await page.locator('.project-row:visible').filter({ hasText: 'Remaining local paths' }).click(); await section('Write');
      await field('Selected piece').selectOption(first.id); assert.equal(await field('LinkedIn draft').inputValue(), 'Manual writing still works after unavailable assistance.');
      await button('Open chat').click(); assert.equal(await page.locator('.chat-panel:visible .request-row').count(), 2);
      await screenshot('reopened');
    });
    return actions.map(action => action.name);
  }, undefined, { timeoutMs: 180000 });
  await save('native-commands.json', nativeCommands);
  const report = JSON.parse(await readFile(evidence.path!, 'utf8'));
  await assert.rejects(access(report.profile), { code: 'ENOENT' });
  const summary = { status: evidence.status, evidence, output, actions, provider: 'unconfigured; no provider calls', nativeSaveDialog: 'real GTK dialog driven with xdotool, no dialog substitution' };
  await save('summary.json', summary); console.log(JSON.stringify(summary));
  process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
} finally {
  await save('native-commands.json', nativeCommands);
  await rm(scratch, { recursive: true, force: true });
}
