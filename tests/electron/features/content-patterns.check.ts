import assert from 'node:assert/strict';
import { runElectronSequence } from '../../../scripts/electron-harness';

delete process.env.CONTENT_SUPABASE_URL;
delete process.env.CONTENT_SUPABASE_ANON_KEY;
delete process.env.ELECTRON_RUN_AS_NODE;
process.env.OPENAI_API_KEY = 'synthetic-writing';
const instruction = 'Open with a practical question.';
const result = await runElectronSequence('E16-B-patterns', async sequence => {
  let page = sequence.page;
  const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  const field = (name: string) => page.getByLabel(name, { exact: false }).filter({ visible: true });
  const text = (name: string) => page.getByText(name, { exact: true }).filter({ visible: true });
  const read = () => page.evaluate(async () => {
    const response = await window.desktop.content.readWorkspace();
    if (!response.ok) throw new Error(response.error.code);
    return response.value;
  });
  const open = async () => {
    page = sequence.page;
    page.setDefaultTimeout(18000);
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.locator('.content-sidebar').getByRole('button', { name: 'Chat', exact: true }).click();
    await page.getByRole('heading', { name: 'Chat', exact: true }).waitFor();
    const secure = await sequence.application.evaluate(({ BrowserWindow, app }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents;
      const prefs = contents && Reflect.get(contents, 'getLastWebPreferences').call(contents);
      return prefs?.sandbox && prefs.contextIsolation && !prefs.nodeIntegration && !app.commandLine.hasSwitch('no-sandbox');
    });
    assert(secure);
  };
  const draft = async (prompt: string) => {
    await field('Request type').selectOption('draft');
    await field('Writing channel').selectOption('x');
    await page.getByLabel('Message', {exact: true}).filter({visible:true}).fill(prompt);
  };
  await open();
  await field('Project name').fill('Pattern lab');
  await button('New project').click();

  for (const [index, question] of ['What did you notice?', 'What would you try next?'].entries()) {
    await draft(index ? 'Pattern sample B' : 'Pattern sample A');
    await button('Send request').click();
    const card = page.locator('.proposal:visible').filter({has: button('Apply')});
    await card.getByRole('button', { name: 'Edit', exact: true }).click();
    await card.getByLabel('Segment 1').fill(question);
    await button('Apply').click();
    await page.waitForFunction(async count => {
      const current = await window.desktop.content.readWorkspace();
      return current.ok && current.value.pieces.length === count;
    }, index + 1);
  }
  const before = await read();
  const calls = () => sequence.application.evaluate(() => Reflect.get(globalThis, 'writingCalls')());
  assert.equal((await calls()).length, 4);
  const memory = page.locator('details.writing-memory:visible').first();
  await memory.locator(':scope > summary').click();
  const panel = memory.locator('details.writing-patterns');
  await panel.locator(':scope > summary').press('Enter');
  await page.setViewportSize({ width: 450, height: 880 });
  await panel.getByRole('combobox').selectOption('x');
  await button('Show eligible writing').click();
  for (const name of ['Pattern sample A','Pattern sample B']) {
    const box = panel.getByRole('checkbox', {name, exact:true});
    assert.equal(await box.isChecked(), false);
    await box.press('Space');
  }
  const proposed = panel.getByRole('textbox', { name: 'Assistant proposed' }).first();
  await proposed.click();
  await proposed.press('Control+a');
  assert(await proposed.evaluate(el => el instanceof HTMLTextAreaElement && el.selectionEnd > el.selectionStart));
  await button('Exclude selected passage').first().click();
  await button('Include again').click();
  const second = panel.getByRole('textbox', { name: 'Assistant proposed' }).nth(1);
  await second.dblclick({ position: { x: 35, y: 18 } });
  const selected = await second.evaluate(el => el instanceof HTMLTextAreaElement ? el.value.slice(el.selectionStart, el.selectionEnd) : '');
  assert(selected.trim() && selected.length < 20);
  await button('Exclude selected passage').nth(2).click();
  assert.equal((await panel.locator('.writing-patterns-exclusions .writing-example').innerText()).trim(), selected.trim());
  await button('Include again').click();
  assert.equal(await button('Include again').count(), 0);
  await field('These examples represent the voice I want').check();
  await button('Find patterns · 2 selected').click();
  await panel.getByText('View examples', {exact:true}).click();
  await panel.getByText(/Supported by 2 of 2 selected pieces/).waitFor();
  assert.deepEqual(await read(), before);
  assert.equal((await calls()).length, 4);
  await panel.getByText(/Review the exact outgoing excerpts/).click();
  const send = button('Suggest style preferences with AI');
  assert(await send.isDisabled());
  await field('I reviewed these exact excerpts and agree to send them for a style suggestion').check();
  await send.click();
  await text('End with an open question.').waitFor();
  const outbound = await calls();
  assert.equal(outbound.length, 5);
  assert.deepEqual(Object.keys(outbound[4]), ['excerpts']);
  assert.equal(outbound[4].excerpts.length, 4);
  for (const privateValue of ['Pattern lab','Pattern sample', ...before.pieces.map(item => item.id)]) {
    assert(!JSON.stringify(outbound[4]).includes(privateValue));
  }
  assert.deepEqual(await read(), before);
  const ai = panel.locator('.writing-pattern-finding').filter({hasText: 'End with an open question.'});
  await ai.getByRole('button', { name: 'Dismiss' }).click();
  await button('Edit and save').click();
  await field('What should Content do next time?').fill(instruction);
  await button('Save preference').click();
  await page.waitForFunction(async () => {
    const current = await window.desktop.content.readWorkspace();
    return current.ok && current.value.writingPreferences?.length === 1;
  });
  const saved = await read();
  assert.equal(saved.revision, before.revision + 1);
  assert.deepEqual(saved.pieceRevisions, before.pieceRevisions);
  assert.equal(saved.writingSettings?.[0]?.enabled, false);
  assert.equal(saved.writingPreferences?.[0]?.scope, 'x');
  assert.equal(saved.writingPreferences?.[0]?.patternExamples?.length, 2);
  assert.equal(saved.writingPreferences?.[0]?.instruction, instruction);
  await sequence.restart();
  await open();
  await text('Writing memory · 1').first().click();
  await text(instruction).first().waitFor();
  assert.deepEqual(await read(), saved);
  assert.equal((await calls()).length, 0);
  return ['Sandbox and isolated context', 'Two verified proposal edits', 'Exclude and restore full and partial passages', 'Local scan without provider contact',
    'Explicit preview and one controlled AI request', 'Dismiss and individual edited save', 'Restart without automatic analysis'];
}, undefined, { entry: 'tests/electron/features/content-writing-main.cjs', chromiumSandbox: true, timeoutMs: 150000 });
console.log(JSON.stringify(result));
process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
