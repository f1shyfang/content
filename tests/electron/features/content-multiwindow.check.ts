import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { runElectronSequence } from '../../../scripts/electron-harness';
import type { Evidence } from '../../../scripts/electron-harness';

// The existing two-window fixture registers all production features with the same Main owner.
// Only the test process observes native calls. No additional IPC or renderer grants are needed.
export async function scenario(): Promise<Evidence> {
  const directory = path.resolve('artifacts', `content-multiwindow-fixture-${randomUUID()}`);
  await mkdir(directory, { recursive:true });
  try {
    await build({
      configFile:false, logLevel:'error',
      build:{
        outDir:directory, emptyOutDir:false,
        lib:{ entry:'tests/electron/features/scratchpad-fixtures/main/bootstrap.ts', formats:['cjs'], fileName:() => 'bootstrap.cjs' },
        rollupOptions:{ external:['electron','node:path','node:fs/promises','node:crypto'], output:{inlineDynamicImports:true} },
      },
    });
    return await runElectronSequence('content-multiwindow-delivery', async sequence => {
      const { application, page:first } = sequence;
      if (application.windows().length < 2) await application.waitForEvent('window', { timeout:10000 });
      assert.equal(application.windows().length, 2);
      const second = application.windows().find(page => page !== first);
      assert(second);
      const peerErrors:string[] = [];
      second.on('pageerror', error => peerErrors.push(error.message));
      for (const page of [first, second]) {
        page.setDefaultTimeout(10000);
        await page.waitForLoadState();
        await page.evaluate(() => { location.hash = '#/content'; });
        await page.getByRole('heading', { name:'Projects', exact:true }).waitFor();
        const account = await page.evaluate(() => window.desktop.content.getAccount());
        assert(account.ok && account.value.mode === 'device');
      }
      const windows = await application.evaluate(({ app, BrowserWindow }) => {
        if (app.commandLine.hasSwitch('no-sandbox')) throw new Error('Sandbox disabled');
        return BrowserWindow.getAllWindows().map(win => {
          const contents = win.webContents;
          const prefs = Reflect.get(contents, 'getLastWebPreferences').call(contents);
          return { id:contents.id, url:contents.getURL(), sandbox:prefs.sandbox, isolated:prefs.contextIsolation, node:prefs.nodeIntegration };
        });
      });
      assert.equal(new Set(windows.map(win => win.id)).size, 2);
      for (const win of windows) {
        assert.equal(win.url, 'app://desktop/index.html#/content');
        assert.equal(win.sandbox, true);
        assert.equal(win.isolated, true);
        assert.equal(win.node, false);
      }
      await first.bringToFront();
      const preview = await first.evaluate(async () => {
        const api = window.desktop.content;
        const project = await api.createProject({ expectedRevision:0, name:'Two-window sample' });
        if (!project.ok || !project.value.id) throw new Error('Missing project');
        const projectId = project.value.id;
        const piece = await api.createPiece({ expectedRevision:project.value.revision, projectId, channel:'linkedin', name:'Approved piece' });
        if (!piece.ok || !piece.value.id) throw new Error('Missing piece');
        const pieceId = piece.value.id;
        const draft = await api.savePiece({ expectedRevision:piece.value.revision, pieceId, body:{channel:'linkedin',segments:['Observed public wording.']} });
        if (!draft.ok || !draft.value.id) throw new Error('Missing revision');
        const review = await api.saveReview({
          expectedRevision:draft.value.revision, pieceId,
          checks:{ accuracy:true, support:true, clarity:true, voice:true, takeaway:true, action:true, format:true },
          questions:[], notes:'Private review',
        });
        if (!review.ok) throw new Error('Failed review');
        const approval = await api.approvePiece({ expectedRevision:review.value.revision, pieceId });
        if (!approval.ok) throw new Error('Failed approval');
        const selection = await api.getDelivery({ projectId, pieceId:null });
        if (!selection.ok || selection.value.revision !== approval.value.revision) throw new Error('Missing preview');
        return { projectId, pieceId, revisionId:draft.value.id, selection:selection.value };
      });
      assert.deepEqual(preview.selection.pieces.map(item => item.revisionId), [preview.revisionId]);
      const button = (name:string) => first.getByRole('button', { name, exact:true });
      await button('Ready to share').click();
      await button('Open in Delivery').click();
      await first.locator('[data-publication-heading]:focus').waitFor();
      const revision = first.getByRole('combobox', { name:'Published revision', exact:true }).filter({ visible:true });
      assert.equal(await revision.inputValue(), preview.revisionId);
      await first.getByLabel('Publication date', { exact:true }).filter({ visible:true }).fill('2026-06-10');
      assert(await button('Record publication').isEnabled());
      await button('Preview project package').click();
      const region = first.getByRole('region', { name:'Project package' });
      await region.getByText('Observed public wording.', { exact:true }).waitFor();
      assert(await button('Copy approved').isEnabled());
      assert(await button('Export approved').isEnabled());

      // The second authorized sender advances the owner revision without changing the selected text.
      // This catches checks which compare only eligible piece IDs or bodies.
      const renamed = await second.evaluate(async ({ projectId, selection }) => {
        const api = window.desktop.content;
        const result = await api.renameProject({ projectId, expectedRevision:selection.revision, name:'Renamed by another window' });
        if (!result.ok) throw new Error(result.error.code);
        return api.getDelivery({ projectId, pieceId:null });
      }, preview);
      assert(renamed.ok);
      assert.deepEqual(renamed.value.pieces, preview.selection.pieces);
      assert.equal(renamed.value.revision, preview.selection.revision + 1);
      await region.getByText(/This preview is out of date/).waitFor();
      assert(await button('Copy approved').isDisabled());
      assert(await button('Export approved').isDisabled());

      // Count attempted writes and dialog starts at the Electron boundary in this disposable process.
      await application.evaluate(({ clipboard, dialog }) => {
        const calls = { clipboard:0, dialog:0 };
        Reflect.set(dialog, 'deliveryProbe', calls);
        clipboard.writeText = async () => {
          calls.clipboard++;
          throw new Error('Synthetic native acknowledgement failure');
        };
        dialog.showSaveDialog = async () => {
          calls.dialog++;
          return { canceled:true, filePath:'' };
        };
      });
      const rejected = await first.evaluate(async ({ projectId, selection, exportId }) => {
        const api = window.desktop.content;
        const input = {
          projectId, pieceId:null,
          expectation:{projectId, expectedRevision:selection.revision, expectedAccountEpoch:selection.accountEpoch},
        };
        const copy = await api.copyDelivery(input);
        const save = await api.exportDelivery({ ...input, exportId });
        const job = await api.getExportStatus({ exportId });
        return [copy, save, job].map(result => result.ok ? 'accepted' : result.error.code);
      }, { ...preview, exportId:randomUUID() });
      assert.deepEqual(rejected, ['CONFLICT', 'CONFLICT', 'NOT_FOUND']);
      const nativeCalls = await application.evaluate(({ dialog }) => Reflect.get(dialog, 'deliveryProbe'));
      assert.deepEqual(nativeCalls, { clipboard:0, dialog:0 });

      // With a fresh expectation, deliberately reject the native clipboard promise.
      // Main must await it instead of interpreting its creation as acknowledgement.
      await button('Refresh preview').click();
      await region.getByText('Observed public wording.', { exact:true }).waitFor();
      await button('Copy approved').click();
      await region.getByText('Copy outcome unknown. Check your clipboard before trying again.', { exact:true }).waitFor();
      const afterRejection = await application.evaluate(({ dialog }) => Reflect.get(dialog, 'deliveryProbe'));
      assert.deepEqual(afterRejection, { clipboard:1, dialog:0 });
      const unchanged = await second.evaluate(() => window.desktop.content.readWorkspace());
      assert(unchanged.ok);
      assert.equal(unchanged.value.deliveries.length, 0);
      assert.equal(unchanged.value.revision, renamed.value.revision);

      const edited = await second.evaluate(({ pieceId, expectedRevision }) => window.desktop.content.savePiece({
        pieceId, expectedRevision, body:{ channel:'linkedin', segments:['New wording from another window.'] },
      }), { pieceId:preview.pieceId, expectedRevision:renamed.value.revision });
      assert(edited.ok);
      await button('I reviewed this revision').waitFor();
      assert.equal(await revision.inputValue(), preview.revisionId);
      await first.locator('.delivery:visible').getByText('Observed public wording.', { exact:true }).waitFor();
      assert(await button('Record publication').isDisabled());
      const archived = await second.evaluate(input => window.desktop.content.archiveProject(input),
        { projectId:preview.projectId, expectedRevision:edited.value.revision });
      assert(archived.ok);
      await first.locator('h1:focus').filter({ hasText:'Ready to share' }).waitFor();
      await first.getByRole('heading', { name:'Nothing ready yet', exact:true }).waitFor();
      const current = await first.evaluate(() => window.desktop.content.readWorkspace());
      assert(current.ok);
      assert.equal(current.value.revision, preview.selection.revision + 3);
      assert.equal(current.value.deliveries.length, 0);
      assert.equal(current.value.publications.length, 0);
      assert.equal(current.value.approvals.length, 1);
      assert.deepEqual(peerErrors, []);
      return {
        assertions:[
          'Two registered sandboxed windows read and mutate one device workspace',
          'An unrelated rename invalidates the first preview despite identical selected wording',
          'Stale copy and export conflict without clipboard writes, dialogs, jobs or receipts',
          'A deliberately rejected clipboard promise reports uncertainty without a receipt or automatic retry',
          'A new head keeps the observed revision visible and requires manual review',
          'Archiving the project restores Ready heading focus without recording a publication',
        ],
        windows, rejected, nativeCalls, afterRejection, previewRevision:preview.selection.revision, finalRevision:current.value.revision,
      };
    }, undefined, { entry:path.join(directory, 'bootstrap.cjs') });
  } finally {
    await rm(directory, { recursive:true, force:true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const evidence = await scenario();
  console.log(JSON.stringify(evidence));
  process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
}
