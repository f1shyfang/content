import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { zipSync, strToU8 } from 'fflate';
import { runElectronSequence } from '../../../scripts/electron-harness';
import type { Workspace } from '../../../src/shared/schemas/content';
import type { Desktop } from '../../../src/shared/types/desktop.generated';

function selectablePdf(text: string): Uint8Array {
  const commands = `BT /F1 12 Tf 30 100 Td (${text}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let document = '%PDF-1.7\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(document.length); document += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = document.length;
  document += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(document);
}

export async function scenario(live = false, executablePath?: string) {
  const directory = await mkdtemp(path.join(tmpdir(), 'draftroom-import-'));
  const text = 'The team asked for clearer next actions at the end of planning meetings. We tried writing down one next action before the meeting closed. We have no measured results. This is a practice to inspect, not a promise of improvement.';
  const filename = path.join(directory, 'planning.txt');
  await writeFile(filename, text);
  await writeFile(path.join(directory, 'blank.txt'), '   \n   ');
  await writeFile(path.join(directory, 'planning.pdf'), selectablePdf(text));
  await writeFile(path.join(directory, 'two-passages.txt'), `${text}\n\nThe team has a second observation about planning. A clear next action was the practice they tried, and the outcome has not been measured.`);
  await writeFile(path.join(directory, 'planning.docx'), zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'word/document.xml': strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`),
  }));
  if (live) {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'flite=text=The team asked for clearer next actions. We tried writing down one next action before the meeting closed. We have no measured results.:voice=slt', '-c:a', 'pcm_s16le', '-y', path.join(directory, 'planning.wav')]);
    for (const format of ['mp3', 'm4a', 'mp4', 'mov']) {
      const video = ['mp4', 'mov'].includes(format) ? ['-f', 'lavfi', '-i', 'color=black:s=32x32:r=10', '-c:v', 'mpeg4', '-shortest'] : [];
      execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(directory, 'planning.wav'), ...video, '-c:a', format === 'mp3' ? 'libmp3lame' : 'aac', '-b:a', '48k', '-y', path.join(directory, `planning.${format}`)]);
    }
  }
  try {
    return await runElectronSequence(live ? 'E01 live recordings and documents' : 'E01 document workflow', async sequence => {
      let page = sequence.page;
      await page.setViewportSize({ width: 1440, height: 1000 });
      page.setDefaultTimeout(15000);
      const read = async () => { const result = await page.evaluate(() => { const api: Desktop['content'] = Reflect.get(Reflect.get(window, 'desktop'), 'content'); return api.readWorkspace(); }); assert(result.ok); return result.value; };
      const wait = async (predicate: (w: Workspace) => boolean, timeout = 20000) => {
        const until = Date.now() + timeout;
        while (Date.now() < until) { const w = await read(); if (predicate(w)) return w; await new Promise(resolve => setTimeout(resolve, 100)); }
        throw new Error('Import state did not reach the expected result');
      };
      await page.evaluate(() => { location.hash = '#/content'; });
      await page.getByLabel('Project name', { exact: true }).fill('E01 intended destination');
      await page.getByRole('button', { name: 'New project', exact: true }).click();
      await page.getByRole('heading', { name: 'E01 intended destination', exact: true }).waitFor();
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Sources', exact: true }).click();
      await page.getByLabel('Choose a file', { exact: true }).filter({ visible: true }).setInputFiles(filename);
      await page.getByLabel('Title', { exact: true }).filter({ visible: true }).fill('Imported planning notes');
      await page.getByRole('button', { name: 'Import to E01 intended destination', exact: true }).click();
      await page.locator('.content-sidebar').getByRole('button', { name: 'Sources', exact: true }).click();
      let w = await wait(w => w.sourceRevisions.some(r => r.title === 'Imported planning notes'));
      const source = w.sources.find(s => s.import?.title === 'Imported planning notes'); assert(source?.import && source.revisionId);
      const sourceId = source.id;
      const project = w.projects.find(p => p.id === source.import?.destinationProjectId); assert(project); assert(project.sourceIds.includes(sourceId));
      assert.equal(w.sourceRevisions.find(r => r.id === source.revisionId)?.text, text);
      await page.locator('.source-row').filter({ hasText: 'Imported planning notes' }).click();
      await page.getByRole('heading', { name: 'Imported material', exact: true }).waitFor();
      await page.getByLabel('Passage', { exact: true }).filter({ visible: true }).fill(`${text} Creator correction.`);
      await page.getByRole('button', { name: 'Save correction', exact: true }).click();
      w = await wait(w => w.sourceRevisions.some(r => r.text.endsWith('Creator correction.')));
      const correctedId = w.sources.find(s => s.id === sourceId)?.revisionId;
      assert.equal(w.sourceRevisions.find(r => r.id === source.revisionId)?.text, text);
      const destination = path.join(directory, 'retained.txt');
      await sequence.application.evaluate(({ dialog }, destination) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination }); }, destination);
      await page.getByRole('button', { name: 'Save original file', exact: true }).click();
      await page.getByText('Original saved.', { exact: true }).waitFor();
      assert.equal(await readFile(destination, 'utf8'), text);
      await page.getByRole('button', { name: 'Reprocess original', exact: true }).click();
      await wait(w => !!w.sources.find(s => s.id === sourceId)?.import?.candidateRevisionId);
      assert.equal((await read()).sources.find(s => s.id === sourceId)?.revisionId, correctedId);
      await page.getByRole('button', { name: 'Adopt candidate', exact: true }).click();
      w = await wait(w => w.sources.find(s => s.id === sourceId)?.revisionId !== correctedId);
      assert(w.sourceRevisions.some(r => r.id === correctedId && r.text.endsWith('Creator correction.')));
      await page.getByLabel('Search sources', { exact: true }).fill('planning');
      assert.equal(await page.locator('.source-row').count(), 1);
      await page.getByLabel('Choose a file', { exact: true }).filter({ visible: true }).setInputFiles(path.join(directory, 'planning.docx'));
      await page.getByLabel('Title', { exact: true }).filter({ visible: true }).fill('Imported document');
      await page.getByRole('button', { name: 'Import to Source library', exact: true }).click();
      await wait(w => w.sourceRevisions.some(r => r.title === 'Imported document'));
      const checks = ['Project import stays in its captured destination after navigation', 'TXT and DOCX become searchable ordinary sources', 'Passage correction preserves the earlier revision', 'Saved original bytes remain unchanged', 'Reprocessing requires adoption and preserves corrections'];
      await page.getByLabel('Choose a file', { exact: true }).filter({ visible: true }).setInputFiles(path.join(directory, 'planning.pdf'));
      await page.getByLabel('Title', { exact: true }).filter({ visible: true }).fill('Imported PDF');
      await page.getByRole('button', { name: 'Import to Source library', exact: true }).click();
      const pdf = await wait(w => w.sources.some(s => s.import?.title === 'Imported PDF' && !!s.revisionId));
      const pdfSource = pdf.sources.find(s => s.import?.title === 'Imported PDF');
      assert.equal(pdfSource?.import?.status, 'partial');
      assert.equal(pdf.sourceRevisions.find(r => r.id === pdfSource?.revisionId)?.imported?.coverage, 'partial');
      checks.push('PDF text extraction works in Electron and identifies unverified image coverage');
      await page.getByLabel('Choose a file', { exact: true }).filter({ visible: true }).setInputFiles(path.join(directory, 'blank.txt'));
      await page.getByLabel('Title', { exact: true }).filter({ visible: true }).fill('Blank original');
      await page.getByRole('button', { name: 'Import to Source library', exact: true }).click();
      const failed = await wait(w => w.sources.some(s => s.import?.title === 'Blank original' && s.import.status === 'failed'));
      const blank = failed.sources.find(s => s.import?.title === 'Blank original'); assert(blank?.import?.retained && blank.revisionId === null && blank.import.error === 'noText');
      const blankDestination = path.join(directory, 'blank-original.txt');
      await sequence.application.evaluate(({ dialog }, destination) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination }); }, blankDestination);
      const failedRow = page.locator('.history-row').filter({ has: page.getByText('Blank original', { exact: true }) }).filter({ visible: true });
      await failedRow.getByRole('button', { name: 'Save original file', exact: true }).click();
      await failedRow.getByText('Original saved.', { exact: true }).waitFor();
      assert.equal(await readFile(blankDestination, 'utf8'), '   \n   ');
      checks.push('An original with no usable text remains inspectable without becoming a completed source');
      await page.getByLabel('Choose a file', { exact: true }).filter({ visible: true }).setInputFiles(path.join(directory, 'two-passages.txt'));
      await page.getByLabel('Title', { exact: true }).filter({ visible: true }).fill('Two passage draft regression');
      await page.getByRole('button', { name: 'Import to Source library', exact: true }).click();
      await wait(w => w.sourceRevisions.some(r => r.title === 'Two passage draft regression'));
      await page.getByLabel('Search sources', { exact: true }).fill('Two passage');
      await page.locator('.source-row').filter({ hasText: 'Two passage draft regression' }).click();
      const passageFields = page.getByLabel('Passage', { exact: true }).filter({ visible: true });
      assert.equal(await passageFields.count(), 2);
      await passageFields.nth(0).fill(`${text} First correction.`);
      const unsaved = 'The second correction must remain in the editor while the first correction is saved.';
      await passageFields.nth(1).fill(unsaved);
      await page.locator('.import-inspector:visible').getByRole('button', { name: 'Save correction', exact: true }).nth(0).click();
      await wait(w => w.sourceRevisions.some(r => r.text.includes('First correction.')));
      assert.equal(await passageFields.nth(1).inputValue(), unsaved);
      await page.getByLabel('Search passages', { exact: true }).filter({ visible: true }).fill('no matching passage');
      await page.getByLabel('Search passages', { exact: true }).filter({ visible: true }).fill('');
      assert.equal(await passageFields.nth(1).inputValue(), unsaved);
      await page.locator('.import-inspector:visible').getByRole('button', { name: 'Save correction', exact: true }).nth(1).click();
      await wait(w => w.sourceRevisions.some(r => r.text.includes('First correction.') && r.text.endsWith(unsaved)));
      const preview = page.locator('textarea[readonly]').filter({ visible: true });
      await page.waitForFunction(suffix => Array.from(document.querySelectorAll<HTMLTextAreaElement>('textarea[readonly]'))
        .some(field => field.getClientRects().length > 0 && field.value.endsWith(suffix)), unsaved);
      assert((await preview.inputValue()).endsWith(unsaved));
      checks.push('Saving and searching one passage preserve another unsaved passage draft');
      const reviewPieceId = await page.evaluate(async projectId => {
        const api: Desktop['content'] = Reflect.get(Reflect.get(window, 'desktop'), 'content'); const w = await api.readWorkspace(); if (!w.ok) throw new Error('read');
        const created = await api.createPiece({ expectedRevision: w.value.revision, projectId, name: 'Passage review regression', channel: 'linkedin' }); if (!created.ok || !created.value.id) throw new Error('piece');
        const saved = await api.savePiece({ expectedRevision: created.value.revision, pieceId: created.value.id, body: { channel: 'linkedin', segments: ['No measured results were reported.'] } }); if (!saved.ok) throw new Error('piece save'); return created.value.id;
      }, project.id);
      await page.locator('.content-sidebar').getByRole('button', { name: 'Projects', exact: true }).click();
      await page.getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name: 'Review', exact: true }).click();
      await page.locator('.piece-selector:visible select').selectOption(reviewPieceId);
      for (const name of ['Accuracy', 'Source support', 'Clarity', 'Voice', 'Main takeaway', 'Desired action', 'Format']) await page.getByRole('checkbox', { name, exact: true }).setChecked(true);
      const chooseSupport = async () => {
        await page.getByRole('checkbox', { name: 'Use passage 1 from Imported planning notes', exact: true }).setChecked(true);
        await page.getByRole('checkbox', { name: 'Faithful to original', exact: true }).setChecked(true);
        await page.getByRole('checkbox', { name: 'Suitable support for this piece', exact: true }).setChecked(true);
        await page.getByRole('button', { name: 'Save review', exact: true }).click();
        await page.getByRole('button', { name: 'Approve revision', exact: true }).click();
      };
      await chooseSupport();
      await wait(w => w.approvals.some(a => a.pieceId === reviewPieceId));
      const reviewNotes = page.locator('xpath=//label[normalize-space(text()[1])="Internal notes"]/textarea').filter({ visible: true });
      await reviewNotes.fill('Unsaved review notes must survive a source correction.');
      const changedRevision = await page.evaluate(async sourceId => {
        const api: Desktop['content'] = Reflect.get(Reflect.get(window, 'desktop'), 'content'); const w = await api.readWorkspace(); if (!w.ok) throw new Error('read');
        const source = w.value.sources.find(s => s.id === sourceId)!; const revision = w.value.sourceRevisions.find(r => r.id === source.revisionId)!; const passage = revision.imported!.passages[0]!;
        const result = await api.correctImportPassage({ expectedRevision: w.value.revision, sourceId, passageId: passage.id, text: `${passage.text} The source was checked again.`, speaker: passage.speaker, uncertain: passage.uncertain }); if (!result.ok) throw new Error(result.error.code); return result.value.id;
      }, sourceId);
      await wait(w => w.sources.find(s => s.id === sourceId)?.revisionId === changedRevision);
      assert.equal(await reviewNotes.inputValue(), 'Unsaved review notes must survive a source correction.');
      await chooseSupport();
      await wait(w => w.approvals.some(a => a.pieceId === reviewPieceId && a.context.sourceRevisionIds.includes(changedRevision!)));
      checks.push('The visible review form requires fresh passage checks after a source correction');
      await page.locator('.content-sidebar').getByRole('button', { name: 'Sources', exact: true }).click();
      if (live) {
        let recordingSourceId = '';
        for (const format of ['wav', 'mp3', 'm4a', 'mp4', 'mov']) {
          await page.getByLabel('Choose a file', { exact: true }).filter({ visible: true }).setInputFiles(path.join(directory, `planning.${format}`));
          await page.getByLabel('Title', { exact: true }).filter({ visible: true }).fill(`Recording ${format}`);
          await page.getByRole('button', { name: 'Import to Source library', exact: true }).click();
          const complete = await wait(w => w.sources.some(s => s.import?.title === `Recording ${format}` && !['uploading', 'queued', 'processing'].includes(s.import.status)), 120000);
          const recording = complete.sources.find(s => s.import?.title === `Recording ${format}`); assert(recording?.revisionId, `Real ${format} transcription failed with ${recording?.import?.error}`);
          if (format === 'wav') recordingSourceId = recording.id;
          const transcript = complete.sourceRevisions.find(r => r.id === recording.revisionId); assert(transcript && transcript.imported); assert(transcript.imported.passages.some(p => p.startSeconds !== null));
          assert.match(transcript.text, /clearer next actions/i);
          assert.match(transcript.text, /no measured results/i);
          await page.getByLabel('Search sources', { exact: true }).fill(`Recording ${format}`);
          await page.locator('.source-row').filter({ hasText: `Recording ${format}` }).click();
          const audio = page.locator('audio').filter({ visible: true }); await audio.waitFor();
          await audio.evaluate(element => new Promise<void>((resolve, reject) => { if (!(element instanceof HTMLAudioElement)) return reject(new Error('Expected an audio element')); if (element.readyState >= 1 && Number.isFinite(element.duration)) return resolve(); const timer = setTimeout(() => reject(new Error('Audio metadata unavailable')), 10000); element.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(); }, { once: true }); }));
          const passage = transcript.imported.passages.find(p => p.startSeconds !== null)!;
          await page.getByRole('button', { name: `${Math.floor(passage.startSeconds! / 60)}:${String(Math.floor(passage.startSeconds! % 60)).padStart(2, '0')}`, exact: true }).first().click();
          assert.equal(await audio.evaluate(element => { if (!(element instanceof HTMLAudioElement)) throw new Error('Expected an audio element'); return element.error?.code ?? null; }), null);
          if (format === 'mov') await page.locator('.import-inspector:visible').screenshot({ path: path.resolve('artifacts/e01/transcript.png') });
          checks.push(`Real ${format} transcription, timestamps, and normalized audio playback`);
        }
        const workflow = await page.evaluate(async ({ sourceId, projectId }) => {
          const api: Desktop['content'] = Reflect.get(Reflect.get(window, 'desktop'), 'content');
          const current = await api.readWorkspace(); if (!current.ok) throw new Error('read');
          const linked = await api.linkSource({ expectedRevision: current.value.revision, projectId, sourceId, linked: true }); if (!linked.ok) throw new Error(linked.error.code);
          const created = await api.createPiece({ expectedRevision: linked.value.revision, projectId, name: 'Imported recording piece', channel: 'linkedin' }); if (!created.ok || !created.value.id) throw new Error('piece');
          const body = { channel: 'linkedin' as const, segments: ['The team asked for clearer next actions. No measured results were reported.'] };
          const piece = await api.savePiece({ expectedRevision: created.value.revision, pieceId: created.value.id, body }); if (!piece.ok) throw new Error(piece.error.code);
          const state = await api.readWorkspace(); if (!state.ok) throw new Error('read');
          const project = state.value.projects.find(p => p.id === projectId)!;
          const supportingPassages = project.sourceIds.flatMap(id => { const source = state.value.sources.find(s => s.id === id); const revision = state.value.sourceRevisions.find(r => r.id === source?.revisionId); const passage = revision?.imported?.passages[0]; return revision && passage ? [{ sourceRevisionId: revision.id, passageId: passage.id, fidelity: true, suitability: true }] : []; });
          const reviewed = await api.saveReview({ expectedRevision: piece.value.revision, pieceId: created.value.id, checks: { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true }, questions: [], notes: 'Synthetic recording stimulus and exact passages checked by the scenario.', supportingPassages }); if (!reviewed.ok) throw new Error(reviewed.error.code);
          const approved = await api.approvePiece({ expectedRevision: reviewed.value.revision, pieceId: created.value.id }); if (!approved.ok) throw new Error(approved.error.code);
          const delivery = await api.getDelivery({ pieceId: created.value.id, projectId: null }); if (!delivery.ok || delivery.value.pieces.length !== 1) throw new Error('delivery');
          const published = await api.recordPublication({ expectedRevision: approved.value.revision, pieceId: created.value.id, revisionId: piece.value.id!, publishedAt: '2026-11-16', reference: '', notes: 'Synthetic publication snapshot' }); if (!published.ok) throw new Error(published.error.code);
          const source = state.value.sources.find(s => s.id === sourceId)!; const revision = state.value.sourceRevisions.find(r => r.id === source.revisionId)!; const passage = revision.imported!.passages[0]!;
          const corrected = await api.correctImportPassage({ expectedRevision: published.value.revision, sourceId, passageId: passage.id, text: `${passage.text} Creator correction.`, speaker: 'Known synthetic speaker', uncertain: false }); if (!corrected.ok) throw new Error(corrected.error.code);
          const after = await api.readWorkspace(); if (!after.ok) throw new Error('read');
          return { body: after.value.pieceRevisions.find(r => r.id === piece.value.id)?.body, publication: after.value.publications.find(p => p.id === published.value.id)?.body, expected: body, corrected: after.value.sourceRevisions.find(r => r.id === corrected.value.id)?.imported?.passages[0], timestamp: passage.startSeconds, ready: await api.getDelivery({ pieceId: created.value.id, projectId: null }) };
        }, { sourceId: recordingSourceId, projectId: project.id });
        assert.deepEqual(workflow.body, workflow.expected);
        assert.deepEqual(workflow.publication, workflow.expected);
        assert.equal(workflow.corrected?.startSeconds, workflow.timestamp);
        assert.equal(workflow.corrected?.speaker, 'Known synthetic speaker');
        assert(workflow.ready.ok && workflow.ready.value.pieces.length === 0);
        checks.push('A recording supports a reviewed and approved piece, with speaker correction and historical publication preservation');
        const assistanceId = await page.evaluate(async ({ sourceId, projectId }) => {
          const api: Desktop['content'] = Reflect.get(Reflect.get(window, 'desktop'), 'content'); const state = await api.readWorkspace(); if (!state.ok) throw new Error('read');
          const result = await api.startAssistance({ expectedRevision: state.value.revision, projectId, pieceId: null, sourceIds: [sourceId], includeBrief: false, includeBrand: false, includeHistory: false, includeReview: false, purpose: 'chat', prompt: 'Quote the supplied transcript sentence about measured results. Identify its supplied passage timestamp and whether this source revision is automatic or creator-corrected. Do not suggest a change or claim to have listened to the recording.', channel: 'linkedin', selection: null });
          if (!result.ok || !result.value.id) throw new Error('Imported-source chat could not start'); return result.value.id;
        }, { sourceId: recordingSourceId, projectId: project.id });
        const assisted = await wait(w => w.requests.some(r => r.id === assistanceId && ['completed', 'failed', 'stopped'].includes(r.status)), 90000);
        assert.equal(assisted.requests.find(r => r.id === assistanceId)?.status, 'completed');
        const proposal = assisted.proposals.find(p => p.requestId === assistanceId); assert(proposal?.change.kind === 'discussion');
        assert.match(proposal.change.text, /measured results/i);
        assert.equal(proposal.status, 'open');
        checks.push('Real chat uses the selected imported revision and returns an inspectable discussion proposal');
      }
      const before = await read();
      await sequence.restart(); page = sequence.page; page.setDefaultTimeout(15000);
      await page.evaluate(() => { location.hash = '#/content'; });
      assert.deepEqual(await read(), before);
      const original = await page.evaluate(sourceId => { const api: Desktop['content'] = Reflect.get(Reflect.get(window, 'desktop'), 'content'); return api.readOriginalChunk({ sourceId, offset: 0 }); }, sourceId);
      assert(original.ok && Buffer.from(original.value.base64, 'base64').toString() === text);
      checks.push('A fresh Electron process restores original bytes and revision history');
      return checks;
    }, executablePath, { timeoutMs: live ? 300000 : 90000 });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await scenario(process.argv.includes('--live'));
  console.log(JSON.stringify(result));
  process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
}
