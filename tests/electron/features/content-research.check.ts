import assert from 'node:assert/strict';
import { build } from 'vite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  const saved = { ...process.env };
  try {
    for (const name of ['CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE', 'CONTENT_EXTRACTOR_ENDPOINT']) delete process.env[name];
    process.env.OPENAI_API_KEY = 'synthetic-research';
    const result = await runElectronSequence('Content Research and reuse', async seq => {
      let page = seq.page;
      const start = async () => {
        page = seq.page;
        page.setDefaultTimeout(10000);
        await page.evaluate(() => { location.hash = '#/content'; });
        await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      };
      const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
      const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
      const sidebar = (name: string) => page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
      const read = () => page.evaluate(async () => {
        const result = await window.desktop.content.readWorkspace();
        if (!result.ok) throw new Error(result.error.code);
        return result.value;
      });
      const quote = '🙂 41 returned.';
      const parent = quote + ' EXCLUDED_PARENT ' + quote;
      await start();
      await sidebar('Sources');
      await button('Add from web').click();
      await button('Paste selection').click();
      await field('Page address').fill('https://example.org/research?edition=PRIVATE_QUERY');
      await field('Permitted text').fill(parent);
      await field('Library title').fill('Return study');
      await button('Save pasted selection').click();
      await page.locator('.source-row:visible').filter({ hasText: 'Return study' }).waitFor();
      await button('New source').click();
      await field('Source title').fill('Second report');
      await field('Source text').fill('39 returned.');
      await button('Save source').click();
      await page.locator('.source-row:visible').filter({ hasText: 'Second report' }).waitFor();
      await button('Research').click();
      await button('New collection').click();
      await field('Name').fill('Studies');
      await field('Return study').check();
      await button('Save collection').click();
      await button('Studies').click();
      await field('Host').selectOption('example.org');
      assert.equal(await page.locator('.research-results .research-hit:visible').count(), 1);
      await button('Edit').click();
      await field('Name').fill('Research reports');
      await button('Save collection').click();
      await button('Research reports').waitFor();
      page.once('dialog', dialog => void dialog.accept());
      await button('Remove').click();
      await button('Research reports').waitFor({ state: 'hidden' });
      await button('Clear filters').click();
      assert.equal((await read()).sources.length, 2);
      await field('Search saved material').fill('example.org 41');
      await page.locator('.research-hit:visible').click();
      await page.getByText('Choose a quote by typing', { exact: true }).filter({ visible: true }).press('Enter');
      await field('Exact quote').fill(quote);
      await field('Quote occurrence').selectOption({ index: 2 });
      await button('Select quote').press('Enter');
      await page.locator('.research-selection-readout:visible').filter({ hasText: quote }).waitFor();
      await field('Private note, optional').fill('PRIVATE_NOTE');
      await button('Save highlight').click();
      await button('Add to idea').click();
      const highlight = (await read()).highlights?.[0];
      assert(highlight);
      assert.equal(highlight.start, parent.lastIndexOf(quote));
      assert.equal(highlight.end, parent.length);
      await field('Your thought').fill('Compare the return studies');
      await button('Save to idea').click();
      await page.getByText('Idea saved with this passage.', { exact: true }).waitFor();
      await sidebar('Ideas');
      await page.locator('.project-row:visible').filter({ hasText: 'Compare the return studies' }).click();
      await button('Preview conversion').click();
      await field('Project name').fill('Return analysis');
      await button('Create project').click();
      await page.getByRole('heading', { name: 'Return analysis', exact: true }).waitFor();
      const converted = (await read()).sourceRevisions.at(-1);
      assert.equal(converted?.text, quote);
      assert.equal(converted?.web?.parent?.start, highlight.start);
      assert.equal(converted?.web?.receipt, undefined);
      await sidebar('Sources');
      await button('Add to question').click();
      await field('Search saved material').fill('Second report');
      await page.locator('.research-hit:visible').click();
      await button('Add whole source to question').click();
      await button('Ask in project…').click();
      const beforeCancel = await read();
      await page.locator('.research-picker-head:visible').getByRole('button', { name: 'Cancel' }).click();
      assert.deepEqual(await read(), beforeCancel);
      await button('Ask in project…').click();
      await button('Link sources and open Chat').click();
      await page.locator('.chat-panel:visible').waitFor();
      assert.equal((await read()).requests.length, 0);
      assert.equal(await field('Recent conversation and proposals').isChecked(), false);
      await field('Message').fill('Where do these reports disagree?');
      await button('Send request').click();
      const citations = page.locator('.chat-history:visible summary').filter({ hasText: 'Open cited passage' });
      await citations.nth(1).waitFor();
      for (const citation of await citations.all()) await citation.click();
      const quotes = await page.locator('.chat-history:visible mark').allTextContents();
      assert.deepEqual(quotes.sort(), [quote, '39 returned.'].sort());
      const calls = await seq.application.evaluate(() => Reflect.get(globalThis, 'researchCalls'));
      assert.equal(calls.length, 2);
      assert.doesNotMatch(JSON.stringify(calls), /PRIVATE_NOTE|PRIVATE_QUERY|EXCLUDED_PARENT/);
      const final = await read();
      assert.equal(final.messages.at(-1)?.citations?.length, 2);
      assert.deepEqual(JSON.parse(await readFile(join(await seq.application.evaluate(({ app }) => app.getPath('userData')), 'resources/content/workspace.json'), 'utf8')), final);
      await seq.restart();
      await start();
      await sidebar('Sources');
      await button('Research').click();
      await field('Search saved material').fill('EXCLUDED_PARENT');
      await page.locator('.research-hit:visible').filter({ hasText: 'EXCLUDED_PARENT' }).first().click();
      await page.getByText('PRIVATE_NOTE', { exact: true }).waitFor();
      assert.deepEqual(await read(), final);
      return ['Second Unicode occurrence saved and converted', 'Explicit two-source Chat with controlled provider and exact citations', 'Private note and parent excluded', 'Restart with immutable evidence'];
    }, undefined, { entry: 'tests/electron/features/content-research-main.cjs' });
    if (result.status !== 'PASS') return result;
    console.log(JSON.stringify(result));
    delete process.env.OPENAI_API_KEY;
    return await concurrentEdits();
  } finally {
    delete process.env.OPENAI_API_KEY;
    Object.assign(process.env, saved);
  }
}
async function concurrentEdits() {
  const directory = await mkdtemp('artifacts/research-windows-');
  try {
    // Reuse the existing two-window fixture with production registration and transport.
    await build({ configFile: false, logLevel: 'error', build: {
      outDir: directory, emptyOutDir: false,
      lib: { entry: 'tests/electron/features/scratchpad-fixtures/main/bootstrap.ts', formats: ['cjs'], fileName: () => 'bootstrap.cjs' },
      rollupOptions: { external: ['electron', 'node:path', 'node:fs/promises', 'node:crypto'], output: { codeSplitting: false } },
    } });
    return await runElectronSequence('Content concurrent research edits', async seq => {
      const first = seq.page;
      if (seq.application.windows().length < 2) await seq.application.waitForEvent('window', { timeout: 10000 });
      const second = seq.application.windows().find(page => page !== first);
      assert(second);
      const controls = (page: typeof first) => ({
        button: (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }),
        field: (name: string) => page.getByLabel(name, { exact: true }).filter({ visible: true }),
      });
      const a = controls(first), b = controls(second);
      for (const page of [first, second]) {
        page.setDefaultTimeout(10000);
        await page.evaluate(() => { location.hash = '#/content'; });
        await page.locator('.content-sidebar').getByRole('button', { name: 'Sources', exact: true }).click();
      }
      await a.field('Source title').fill('Study');
      await a.field('Source text').fill('Saved research');
      await a.button('Save source').click();
      for (const page of [first, second]) {
        await page.locator('.source-row:visible').filter({ hasText: 'Study' }).waitFor();
        await controls(page).button('Research').click();
        await page.locator('.research-hit:visible').click();
      }
      await a.button('New collection').click();
      await a.field('Name').fill('Group');
      await a.button('Save collection').click();
      await a.button('Group').waitFor();
      await a.field('Saved passage').press('Control+a');
      await a.field('Private note, optional').fill('Original');
      await a.button('Save highlight').click();
      for (const page of [first, second]) {
        await controls(page).button('Edit').click();
        await controls(page).button('Edit note').click();
      }
      await a.field('Name').fill('Local name');
      await a.field('Private note, optional').fill('Local note');
      await b.field('Name').fill('Other name');
      await b.button('Save collection').click();
      await first.getByText(/This collection changed/).waitFor();
      assert(await a.button('Save collection').isDisabled());
      assert.equal(await a.field('Name').inputValue(), 'Local name');
      await b.field('Private note, optional').fill('Other note');
      await b.button('Save note').click();
      await first.getByText(/This highlight changed/).waitFor();
      assert(await a.button('Save note').isDisabled());
      assert.equal(await a.field('Private note, optional').inputValue(), 'Local note');
      const saved = await first.evaluate(() => window.desktop.content.readWorkspace());
      assert(saved.ok);
      assert.equal(saved.value.collections?.[0]?.name, 'Other name');
      assert.equal(saved.value.highlights?.[0]?.note, 'Other note');
      await a.button('Add whole revision to idea').click();
      await a.field('Your thought').fill('Whole study');
      await a.button('Save to idea').click();
      await first.getByText('Idea saved with this passage.', { exact: true }).waitFor();
      await a.button('Add whole revision to idea').click();
      await first.locator('.research-picker select').selectOption({ index: 1 });
      assert(await a.button('Save to idea').isDisabled());
      return ['Both stale drafts retained and blocked', 'Unrelated changes allowed', 'Duplicate whole reference disabled'];
    }, undefined, { entry: join(directory, 'bootstrap.cjs') });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await scenario();
  console.log(JSON.stringify(result));
  process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
}
