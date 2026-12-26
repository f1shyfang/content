import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator } from 'playwright';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  return runElectronSequence('Content delayed native export', async sequence => {
    const page = sequence.page;
    page.setDefaultTimeout(8000);
    const directory = await mkdtemp(path.join(tmpdir(), 'content-delayed-export-'));
    const destination = path.join(directory, 'approved.json');
    const cancelledDestination = path.join(directory, 'cancelled.json');
    const failedDestination = path.join(directory, 'missing-directory', 'private-destination.json');
    const slowDestination = path.join(directory, 'slow-approved.json');
    const read = () => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    const openDialog = async (button: Locator) => {
      await sequence.application.evaluate(({ dialog }) => {
        Reflect.set(dialog, 'contentExportTestCount', 0);
        dialog.showSaveDialog = () => {
          Reflect.set(dialog, 'contentExportTestCount', Reflect.get(dialog, 'contentExportTestCount') + 1);
          return new Promise(resolve => { Reflect.set(dialog, 'contentExportTestResolve', resolve); });
        };
      });
      await button.click();
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        if (await sequence.application.evaluate(({ dialog }) => Reflect.get(dialog, 'contentExportTestCount') === 1)) return;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      assert.fail('The visible export action did not open the native save dialog');
    };
    const finishDialog = (canceled: boolean, filePath: string) => sequence.application.evaluate(({ dialog }, selection) => {
      const finish = Reflect.get(dialog, 'contentExportTestResolve');
      Reflect.deleteProperty(dialog, 'contentExportTestResolve');
      if (typeof finish !== 'function') throw new Error('Native save dialog was not pending');
      finish(selection);
    }, { canceled, filePath });
    const delayedPending = async (button: Locator) => {
      await new Promise(resolve => setTimeout(resolve, 11_100));
      const visible = await page.locator('body').innerText();
      assert(!visible.includes('Outcome unknown'), 'An open native save dialog must not report the ten-second transport timeout');
      assert(!/Exported \d/.test(visible), 'An open native save dialog must not report success');
      assert(await button.isDisabled(), 'The export button must prevent a duplicate export while the dialog is open');
      await button.evaluate(element => { if (element instanceof HTMLButtonElement) element.click(); });
      assert.equal(await sequence.application.evaluate(({ dialog }) => Reflect.get(dialog, 'contentExportTestCount')), 1, 'A repeated click must not open another native dialog');
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([read(), new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(new Error('Workspace reads were blocked by the native save dialog')), 2000); })]);
      } finally { clearTimeout(deadline); }
    };
    await sequence.application.evaluate(({ dialog }) => { Reflect.set(dialog, 'contentExportTestOriginal', dialog.showSaveDialog); });
    try {
      await page.evaluate(() => { location.hash = '#/content'; });
      await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
      await page.getByLabel('Project name', { exact: true }).fill('Delayed export sample');
      await page.getByRole('button', { name: 'New project', exact: true }).click();
      await page.getByRole('heading', { name: 'Delayed export sample', exact: true }).waitFor();
      const sample = await page.evaluate(async () => {
        const api = window.desktop.content;
        const initial = await api.readWorkspace();
        if (!initial.ok) throw new Error('Workspace missing');
        const projectId = initial.value.projects[0]?.id;
        if (!projectId) throw new Error('Project missing');
        const created = await api.createPiece({ expectedRevision: initial.value.revision, projectId, name: 'Approved delayed export', channel: 'x' });
        if (!created.ok || !created.value.id) throw new Error('Piece creation failed');
        const pieceId = created.value.id;
        const saved = await api.savePiece({ expectedRevision: created.value.revision, pieceId, body: { channel: 'x', segments: ['First approved sample segment.', 'Second approved sample segment.'] } });
        if (!saved.ok || !saved.value.id) throw new Error('Piece save failed');
        const reviewed = await api.saveReview({ expectedRevision: saved.value.revision, pieceId, checks: { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true }, questions: [], notes: 'Private export regression review note' });
        if (!reviewed.ok) throw new Error('Review failed');
        const approved = await api.approvePiece({ expectedRevision: reviewed.value.revision, pieceId });
        if (!approved.ok) throw new Error('Approval failed');
        return { pieceId, revisionId: saved.value.id };
      });
      await page.locator('.studio-layout:visible').getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Delivery', exact: true }).click();
      const projectExport = page.getByRole('button', { name: 'Export approved', exact: true });
      await openDialog(projectExport);
      const pendingWorkspace = await delayedPending(projectExport);
      assert.equal(pendingWorkspace.deliveries.length, 0, 'A pending export must not create delivery history');
      assert.deepEqual(await readdir(directory), [], 'A pending export must not write a file');
      await finishDialog(false, destination);
      await page.getByText(/^Exported 1 pieces?\.$/).filter({ visible: true }).waitFor();
      assert(await projectExport.isEnabled(), 'Export becomes available after completion');
      const bytes = await readFile(destination, 'utf8');
      assert.deepEqual(JSON.parse(bytes), { pieces: [{ name: 'Approved delayed export', channel: 'x', segments: ['First approved sample segment.', 'Second approved sample segment.'], revisionId: sample.revisionId }] });
      assert(!bytes.includes('Private export regression review note'));
      const savedWorkspace = await read();
      assert.equal(savedWorkspace.deliveries.length, 1);
      assert.equal(savedWorkspace.deliveries[0]?.method, 'export');
      assert.deepEqual(savedWorkspace.deliveries[0]?.pieceIds, [sample.pieceId]);

      await page.locator('.content-sidebar').getByRole('button', { name: 'Ready to share', exact: true }).click();
      const readyExport = page.locator('.ready-row:visible').getByRole('button', { name: 'Export', exact: true });
      await openDialog(readyExport);
      const cancellingWorkspace = await delayedPending(readyExport);
      assert.equal(cancellingWorkspace.deliveries.length, 1);
      await finishDialog(true, cancelledDestination);
      await page.getByText('Export cancelled.', { exact: true }).filter({ visible: true }).waitFor();
      assert(await readyExport.isEnabled(), 'Export becomes available after cancellation');
      assert.deepEqual(await readdir(directory), ['approved.json'], 'A cancelled dialog must not create a file');
      assert.equal((await read()).deliveries.length, 1, 'Cancellation must not add delivery history');
      assert.equal(await readFile(destination, 'utf8'), bytes, 'Cancellation must preserve prior exported content');

      await openDialog(readyExport);
      await finishDialog(false, failedDestination);
      await page.waitForFunction(() => {
        const statuses = [...document.querySelectorAll('[role="status"]')].filter(element => element.getClientRects().length > 0).map(element => element.textContent ?? '');
        return statuses.some(status => /failed|unavailable|could not/i.test(status));
      });
      const failureText = await page.locator('body').innerText();
      assert(!/Exported \d/.test(failureText), 'A failed write must not report export success');
      assert(!failureText.includes(failedDestination), 'Export failure must not leak the chosen path');
      assert(!failureText.includes('ENOENT'), 'Export failure must not leak filesystem details');
      assert(await readyExport.isEnabled(), 'Export becomes available after a failed write');
      assert.equal((await read()).deliveries.length, 1, 'A failed write must not add delivery history');
      assert.deepEqual(await readdir(directory), ['approved.json']);
      await sequence.application.evaluate(({ dialog }, destination) => {
        const fs = process.getBuiltinModule('fs/promises');
        const rename = fs.rename;
        Reflect.set(dialog, 'contentExportTestRename', rename);
        fs.rename = (source, target) => {
          if (target !== destination) return rename(source, target);
          const pending = new Promise<void>(resolve => { Reflect.set(dialog, 'contentExportTestReleaseWrite', resolve); }).then(() => rename(source, target));
          Reflect.set(dialog, 'contentExportTestWrite', pending);
          return pending;
        };
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination });
      }, slowDestination);
      await readyExport.click();
      const writeDeadline = Date.now() + 8000;
      let writeStarted = false;
      while (Date.now() < writeDeadline) {
        writeStarted = await sequence.application.evaluate(({ dialog }) => typeof Reflect.get(dialog, 'contentExportTestReleaseWrite') === 'function');
        if (writeStarted) break;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      assert(writeStarted, 'The approved export must reach the test-owned filesystem destination');
      await new Promise(resolve => setTimeout(resolve, 11_100));
      await page.getByText('Confirming export status...', { exact: true }).filter({ visible: true }).waitFor();
      const writingText = await page.locator('body').innerText();
      assert(!/outcome.*unknown/i.test(writingText), 'A timed-out status read must keep reconciling the same export');
      assert(!/Exported \d/.test(writingText), 'An unfinished file write must not report success');
      assert(await readyExport.isDisabled(), 'A timed-out status read must not permit a duplicate export');
      await sequence.application.evaluate(({ dialog }) => {
        const release = Reflect.get(dialog, 'contentExportTestReleaseWrite');
        if (typeof release !== 'function') throw new Error('Export write was not pending');
        release();
      });
      await page.getByText('Exported 1 piece.', { exact: true }).filter({ visible: true }).waitFor();
      assert(await readyExport.isEnabled(), 'Export becomes available after its delayed write is confirmed');
      assert.equal(await readFile(slowDestination, 'utf8'), bytes, 'A delayed file write must preserve the exact approved package');
      const completedWorkspace = await read();
      assert.equal(completedWorkspace.deliveries.length, 2, 'A status timeout must not retry the export or duplicate its history');
      assert.deepEqual(completedWorkspace.deliveries[1]?.pieceIds, [sample.pieceId]);
      assert.equal(completedWorkspace.deliveries[1]?.method, 'export');
      await page.locator('.content-sidebar').getByRole('button', { name: 'Projects', exact: true }).click();
      await page.getByRole('button', { name: 'Preview project package', exact: true }).click();
      await page.getByRole('heading', { name: 'Included', exact: true }).waitFor();
      await openDialog(projectExport);
      const changed = await page.evaluate(({ expectedRevision, pieceId }) => window.desktop.content.savePiece({
        expectedRevision, pieceId, body: { channel: 'x', segments: ['Unapproved replacement'] }
      }), { expectedRevision: completedWorkspace.revision, pieceId: sample.pieceId });
      assert(changed.ok);
      await finishDialog(false, cancelledDestination);
      const region = page.getByRole('region', { name: 'Project package' });
      await region.getByText(/Export failed/).waitFor();
      await region.getByText(/preview is out of date/).waitFor();
      assert(await projectExport.isDisabled());
      assert.deepEqual((await readdir(directory)).sort(), ['approved.json', 'slow-approved.json']);
      assert.equal((await read()).deliveries.length, 2);
      return ['Changed preview during controlled Save prevents writing and recording', 'Project export stays pending beyond the ten-second transport deadline', 'Workspace reads remain responsive while a native dialog is open', 'Both export surfaces disable duplicate clicks while pending', 'Successful delayed export writes exact public JSON and one delivery record', 'Ready export cancellation after eleven seconds writes no file or history', 'Failed destination write reports a safe failure without false success or history', 'An eleven-second filesystem write causes a status timeout that reconciles to success without duplicate export or history'];
    } finally {
      await sequence.application.evaluate(async ({ dialog }) => {
        const finish = Reflect.get(dialog, 'contentExportTestResolve');
        if (typeof finish === 'function') finish({ canceled: true });
        const rename = Reflect.get(dialog, 'contentExportTestRename');
        if (typeof rename === 'function') process.getBuiltinModule('fs/promises').rename = rename;
        const release = Reflect.get(dialog, 'contentExportTestReleaseWrite');
        if (typeof release === 'function') release();
        const write = Reflect.get(dialog, 'contentExportTestWrite');
        if (write instanceof Promise) await write.catch(() => {});
        dialog.showSaveDialog = Reflect.get(dialog, 'contentExportTestOriginal');
        for (const key of ['contentExportTestOriginal', 'contentExportTestResolve', 'contentExportTestCount', 'contentExportTestRename', 'contentExportTestReleaseWrite', 'contentExportTestWrite']) Reflect.deleteProperty(dialog, key);
      });
      await rm(directory, { recursive: true, force: true });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const evidence = await scenario();
  console.log(JSON.stringify(evidence));
  process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
}
