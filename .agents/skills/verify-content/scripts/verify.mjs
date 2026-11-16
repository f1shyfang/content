#!/usr/bin/env -S node --import tsx
import assert from 'node:assert/strict';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runElectronSequence } from '../../../../scripts/electron-harness.ts';

const mode = process.argv[2];
if (!['doctor', 'projects'].includes(mode)) {
  console.log('Usage from repo root: ./.agents/skills/verify-content/scripts/verify.mjs doctor|projects');
  process.exitCode = mode === '--help' ? 0 : 1;
} else {
  assert.equal(process.cwd(), path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'), 'Run from repository root');
  // This helper deliberately proves the device workspace without external services.
  for (const key of ['OPENAI_API_KEY', 'CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE']) delete process.env[key];
  const output = path.resolve('artifacts', `verify-content-${mode}-${randomUUID()}`);
  await mkdir(output, { recursive: true });
  const actions = [];
  const save = (name, value) => writeFile(path.join(output, name), JSON.stringify(value, null, 2) + '\n');
  async function action(name, perform) {
    const record = { name, startedAt: new Date().toISOString() };
    actions.push(record);
    await save('actions.json', actions);
    await perform();
    record.completedAt = new Date().toISOString();
    await save('actions.json', actions);
  }
  const evidence = await runElectronSequence(`verify-content-${mode}`, async sequence => {
    let page = sequence.page;
    page.setDefaultTimeout(8000);
    const button = name => page.getByRole('button', { name, exact: true });
    const field = name => page.getByLabel(name, { exact: true }).filter({ visible: true });
    const heading = name => page.getByRole('heading', { name, exact: true });
    const read = () => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    async function capture(name) {
      await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
      await writeFile(path.join(output, `${name}.aria.txt`), await page.locator('body').ariaSnapshot());
    }
    async function doctor(name) {
      await heading('Projects').waitFor();
      const runtime = await sequence.application.evaluate(({ app, BrowserWindow }) => ({
        pid: process.pid, version: process.versions.electron, userData: app.getPath('userData'),
        windows: BrowserWindow.getAllWindows().map(win => ({
          url: win.webContents.getURL(), persistent: win.webContents.session.isPersistent(),
          preferences: Reflect.get(win.webContents, 'getLastWebPreferences').call(win.webContents)
        })),
        unsafeFlags: ['no-sandbox', 'disable-web-security'].filter(flag => app.commandLine.hasSwitch(flag))
      }));
      const manifest = JSON.parse(await readFile('package.json', 'utf8'));
      assert.equal(runtime.version, manifest.devDependencies.electron);
      assert.equal(runtime.pid, sequence.application.process().pid);
      assert.equal(runtime.userData, sequence.profile);
      assert.deepEqual(runtime.unsafeFlags, []);
      assert.equal(runtime.windows.length, 1);
      for (const win of runtime.windows) {
        assert.equal(win.url, 'app://desktop/index.html#/content');
        assert.equal(win.persistent, false);
        for (const name of ['sandbox', 'contextIsolation', 'webSecurity']) assert.equal(win.preferences[name], true);
        for (const name of ['nodeIntegration', 'nodeIntegrationInWorker', 'nodeIntegrationInSubFrames', 'allowRunningInsecureContent', 'webviewTag']) assert.equal(win.preferences[name], false);
      }
      const account = await page.evaluate(() => window.desktop.content.getAccount());
      assert(account.ok);
      assert.equal(account.value.mode, 'device');
      assert.equal(account.value.aiAvailable, false);
      const workspace = await read();
      await save(`${name}.json`, { status: 'PASS', runtime, account: account.value, workspaceRevision: workspace.revision });
      return workspace;
    }
    await page.evaluate(() => { location.hash = '#/content'; });
    const initial = await doctor('doctor');
    assert.equal(initial.revision, 0);
    assert.equal(initial.projects.length, 0);
    await capture('before');
    if (mode === 'doctor') return ['Read-only instance inspection: owned PID/profile, pinned Electron, production URL, sandbox, device workspace ready'];

    await action('Create through New project button', async () => {
      await field('Project name').fill('Verification button project');
      await button('New project').click();
      await heading('Verification button project').waitFor();
    });
    await action('Rename through project actions', async () => {
      await field('Project name').fill('Verification renamed project');
      await button('Rename').click();
      await heading('Verification renamed project').waitFor();
    });
    await action('Archive, find in archived list, and restore', async () => {
      await button('Archive project').click();
      await button('Restore project').waitFor();
      await button('← All projects').click();
      assert.equal(await page.locator('.project-row:visible').count(), 0);
      await field('Show archived').check();
      await page.locator('.project-row:visible').filter({ hasText: 'Verification renamed project' }).click();
      await button('Restore project').click();
      await button('Archive project').waitFor();
      await button('← All projects').click();
      await field('Show archived').uncheck();
    });
    await action('Create through Project name Enter submission', async () => {
      await field('Project name').fill('Verification keyboard project');
      await field('Project name').press('Enter');
      await heading('Verification keyboard project').waitFor();
      await button('← All projects').click();
    });
    await action('Search and reopen from project row', async () => {
      await field('Search projects').fill('renamed');
      assert.equal(await page.locator('.project-row:visible').count(), 1);
      await field('Search projects').fill('');
      assert.equal(await page.locator('.project-row:visible').count(), 2);
      await field('Search projects').fill('renamed');
      await page.locator('.project-row:visible').filter({ hasText: 'Verification renamed project' }).click();
      await heading('Verification renamed project').waitFor();
    });
    const committed = await read();
    assert.equal(committed.projects.length, 2);
    assert(committed.projects.every(project => !project.archived));
    assert.equal(committed.revision, 5);
    const disk = await readFile(path.join(sequence.profile, 'resources/content/workspace.json'), 'utf8');
    assert.deepEqual(JSON.parse(disk), committed);
    await writeFile(path.join(output, 'workspace.json'), disk);
    await capture('saved');
    const firstPid = sequence.application.process().pid;
    await action('Close entire application and launch a new process with the same owned profile', () => sequence.restart());
    page = sequence.page;
    page.setDefaultTimeout(8000);
    assert.notEqual(sequence.application.process().pid, firstPid);
    await page.evaluate(() => { location.hash = '#/content'; });
    const restored = await doctor('doctor-restarted');
    assert.deepEqual(restored, committed);
    await action('Reopen saved project after full restart', async () => {
      await page.locator('.project-row:visible').filter({ hasText: 'Verification renamed project' }).click();
      await heading('Verification renamed project').waitFor();
    });
    await capture('reopened');
    return ['Button and Enter creation', 'Rename', 'Archive list and restore', 'Search and row reopen', 'Exact revision-5 workspace on disk', 'New PID restores exact workspace', 'Visible project reopened after restart'];
  });
  await save('evidence.json', evidence);
  const report = JSON.parse(await readFile(evidence.path, 'utf8'));
  const checks = [evidence];
  try {
    await access(report.profile);
    checks.push({ name: 'Owned profile removed', status: 'FAIL' });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    checks.push({ name: 'Owned profile removed', status: 'PASS' });
  }
  const required = ['before.png', 'before.aria.txt', 'doctor.json', ...(mode === 'projects' ? ['actions.json', 'workspace.json', 'saved.png', 'saved.aria.txt', 'reopened.png', 'reopened.aria.txt', 'doctor-restarted.json'] : [])];
  for (const phase of report.phases) {
    for (const file of [phase.screenshot, phase.trace].filter(Boolean)) {
      try { await access(file); checks.push({ name: `Harness evidence survives cleanup: ${path.basename(file)}`, status: 'PASS' }); }
      catch { checks.push({ name: `Harness evidence survives cleanup: ${path.basename(file)}`, status: 'FAIL' }); }
    }
  }
  for (const name of required) {
    try { await access(path.join(output, name)); checks.push({ name: `Evidence survives cleanup: ${name}`, status: 'PASS' }); }
    catch { checks.push({ name: `Evidence survives cleanup: ${name}`, status: evidence.status === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'FAIL' }); }
  }
  const status = checks.some(check => check.status === 'FAIL') ? 'FAIL' : checks.some(check => check.status === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'PASS';
  const summary = { status, mode, output, checks, harnessReport: evidence.path, limitations: ['Device workspace only', 'Production bundles under Playwright; hardened release, cloud, protected remembering and live AI not exercised'] };
  await save('summary.json', summary);
  console.log(JSON.stringify(summary, null, 2));
  process.exitCode = status === 'PASS' ? 0 : status === 'UNAVAILABLE' ? 2 : 1;
}
