import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  const env = { ...process.env };
  try {
    for (const key of ['OPENAI_API_KEY', 'CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE']) delete process.env[key];
    process.env.CONTENT_EXTRACTOR_ENDPOINT = 'https://capture.example.org/extract';
    process.env.CONTENT_TEST_ARTICLE = execFileSync('python3', ['-B', '-c', `
import json
from extractor.pipeline import extract_article
from extractor.fetching import FetchedDocument
html = '<article><h1>Return study</h1><p>41 of 80 returned.</p><ul><li>“Café” 🙂</li></ul></article>'
print(json.dumps(extract_article('https://example.org/Study', fetcher=lambda address, deadline: FetchedDocument(address.url, html, 'text/html'))))
`], { cwd: 'services/extractor', encoding: 'utf8' });
    return await runElectronSequence('Content web capture', async seq => {
      let page = seq.page;
      const start = async () => {
        page = seq.page;
        page.setDefaultTimeout(8000);
        await page.evaluate(() => { location.hash = '#/content'; });
        await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      };
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const field = (name: string) => page.getByLabel(name, { exact: true }).or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`)).filter({ visible: true });
      const calls = () => seq.application.evaluate(() => Reflect.get(globalThis, 'articleCalls'));
      const library = () => page.locator('.content-sidebar').getByRole('button', { name: 'Sources', exact: true }).click();
      const read = async () => {
        const result = await page.evaluate(() => window.desktop.content.readWorkspace());
        assert(result.ok);
        return result.value;
      };
      await start();
      await field('Project name').fill('Study project');
      await button('New project').click();
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Sources' }).click();
      await button('Add from web').click();
      await field('Article address').fill('https://example.org/Study?b=2&a=1#section');
      assert.equal(await calls(), 0);
      await button('Preview article').click();
      const text = 'Return study\n\n41 of 80 returned.\n\n“Café” 🙂';
      assert.equal(await field('Extracted article text').inputValue(), text);
      assert.equal(await calls(), 1);
      assert.equal((await read()).sources.length, 0);
      await button('Save extracted text').click();
      await field('Find a passage').waitFor();
      const first = await read();
      assert.deepEqual(first.projects[0]?.sourceIds, [first.sources[0]?.id]);
      assert.equal(first.sourceRevisions[0]?.web?.byline, null);
      assert.equal(first.sourceRevisions[0]?.text, text);
      assert(await field('Source text').isEditable() === false);
      await page.locator('.content-sidebar').getByRole('button', { name: 'Projects', exact: true }).click();
      const section = (name: string) => page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name, exact: true }).click();
      await section('Write');
      await field('New piece name').fill('Study note');
      await button('Add LinkedIn post').click();
      await field('LinkedIn draft').fill('41 of 80 returned.');
      await button('Save draft').click();
      await page.getByText('Saved draft', { exact: true }).filter({ visible: true }).waitFor();
      await section('Review');
      const check = (name: string) => page.getByRole('checkbox', { name, exact: true }).check();
      for (const name of ['Accuracy', 'Source support', 'Clarity', 'Voice', 'Main takeaway', 'Desired action', 'Format']) await check(name);
      await check('Use passage 2 from Return study');
      await check('Faithful to original');
      assert(await button('Approve revision').isDisabled());
      await check('Suitable support for this piece');
      await button('Save review').click();
      await button('Approve revision').click();
      const deliverable = () => page.evaluate(async () => {
        const api = window.desktop.content;
        const state = await api.readWorkspace();
        if (!state.ok) throw new Error('read failed');
        const delivery = await api.getDelivery({ projectId: state.value.projects[0]!.id, pieceId: null });
        if (!delivery.ok) throw new Error('delivery failed');
        return delivery.value.pieces.length;
      });
      await page.waitForFunction(async () => {
        const state = await window.desktop.content.readWorkspace();
        return state.ok && state.value.approvals.length === 1;
      });
      assert.equal(await deliverable(), 1);
      await library();
      await button('Check for updates').click();
      await button('Check for updates').click();
      await page.getByText('Added paragraphs', { exact: true }).waitFor();
      assert.equal(await deliverable(), 1);
      await button('Adopt update').click();
      await page.getByText(/Update adopted/).filter({visible:true}).waitFor();
      assert.equal((await read()).sourceRevisions[1]?.text, text.replace('41', '39'));
      assert.equal(await deliverable(), 0);
      const original = page.locator('details.history-row:visible').filter({ has: page.locator('button') }).filter({ hasText: '41 of 80' });
      await original.locator('summary').click();
      await original.getByRole('button', {name:'Restore'}).click();
      await page.waitForFunction(async () => {
        const r = await window.desktop.content.readWorkspace();
        return r.ok && r.value.sourceRevisions.length === 3;
      });
      assert.equal(await deliverable(), 0);
      await button('Add from web').click();
      await button('Paste selection').click();
      await field('Page address').fill('https://example.org/manual');
      await field('Permitted text').fill('  Exact quote 🙂  ');
      await field('Library title').fill('Offline quote');
      await button('Save pasted selection').click();
      await page.locator('.source-row:visible').filter({ hasText: 'Offline quote' }).waitFor();
      assert.equal(await calls(), 2);
      const saved = await read();
      assert.equal(saved.sourceRevisions[2]?.text, text);
      assert.equal(saved.sourceRevisions[2]?.web?.receipt, undefined);
      assert.equal(saved.sourceRevisions[3]?.text, '  Exact quote 🙂  ');
      assert.deepEqual(JSON.parse(await readFile(join(await seq.application.evaluate(({ app }) => app.getPath('userData')), 'resources/content/workspace.json'),'utf8')), saved);
      await seq.restart(); await start(); await library();
      await page.locator('.source-row:visible').filter({hasText:'Return study'}).click();
      await field('Find a passage').fill('Café');
      await page.getByText('Passage 3', { exact: true }).filter({visible:true}).click();
      await page.getByText('“Café” 🙂', { exact: true }).filter({visible:true}).waitFor();
      assert.deepEqual(await read(), saved);
      assert.equal(await calls(), 0);
      await button('Add from web').click();
      await field('Article address').fill('https://example.org/Partial');
      await button('Preview article').click();
      await field('Extracted article text').waitFor();
      await page.getByRole('combobox', { name: 'Or choose one paragraph' }).selectOption({ index: 3 });
      assert(await button('Save selection').isDisabled());
      await page.getByRole('checkbox', { name: /I accept that this extraction/ }).check();
      await button('Save selection').click();
      await page.locator('.source-row:visible').filter({ hasText: 'Selected quote' }).waitFor();
      const extracted = (await read()).sourceRevisions.at(-1)!;
      assert.equal(extracted.text, 'Repeat 🙂');
      assert.equal(extracted.web?.passages[0]?.ordinal, 2);
      assert.equal(extracted.web?.coverage, 'partial');
      assert(!JSON.stringify(extracted).includes('Private parent'));
      assert.equal(await calls(), 1);
      await button('Create editable notes copy').click();
      assert(await field('Source text').isEditable());
      assert.equal(await field('Source text').inputValue(), extracted.text);
      return ['Partial consent and exact repeated excerpt', 'Editable notes copy', 'Fixture HTML extraction', 'Explicit preview and project save', 'Review fidelity and suitability', 'Adopt and restore invalidate delivery', 'Manual selection without retrieval', 'Disk and full process restart'];
    }, undefined, { entry: 'tests/electron/features/content-web-main.cjs' });
  } finally { process.env = env; }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await scenario();
  console.log(JSON.stringify(result));
  process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
}
