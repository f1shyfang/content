import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { runElectronSequence } from '../../../scripts/electron-harness';

if (!process.env.OPENAI_API_KEY) throw new Error('UNAVAILABLE: explicitly configured OpenAI key required');
if (process.env.CONTENT_SUPABASE_URL || process.env.CONTENT_SUPABASE_ANON_KEY) throw new Error('Cloud must remain unconfigured');
process.env.CONTENT_TEST_GROUNDING_REPLAY = '1';
const selected = process.argv[2];
const cases = selected ? selected.split(',') : ['causal', 'generalization', 'number', 'quote', 'supported', 'hypothesis', 'persistent', 'timing', 'measurement', 'explanation', 'attribution', 'causal_link', 'timing_control', 'measurement_control', 'timing_supported', 'measurement_supported', 'agency', 'absence_scope', 'agency_supported', 'absence_supported', 'ambiguous_reference', 'explicit_reference'];
const samples: unknown[] = [];
const results = [];
for (const name of cases) {
  assert(['causal', 'generalization', 'number', 'quote', 'supported', 'hypothesis', 'persistent', 'timing', 'measurement', 'explanation', 'attribution', 'causal_link', 'timing_control', 'measurement_control', 'timing_supported', 'measurement_supported', 'agency', 'absence_scope', 'agency_supported', 'absence_supported', 'ambiguous_reference', 'explicit_reference'].includes(name));
  let blocked = false;
  const result = await runElectronSequence(`Content grounding replay ${name}`, async sequence => {
    const page = sequence.page; page.setDefaultTimeout(10000);
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    const pieceId = await page.evaluate(async fixture => {
      const api = window.desktop.content;
      const account = await api.getAccount(); if (!account.ok || account.value.configured || account.value.mode !== 'device' || !account.value.aiAvailable) throw new Error('Expected configured AI and unconfigured cloud');
      const project = await api.createProject({ expectedRevision: 0, name: 'Grounding replay' }); if (!project.ok || !project.value.id) throw new Error('project');
      const precisionEvidence = fixture === 'timing_supported' ? ' We wrote down the next action before the meeting closed.' : fixture === 'measurement_supported' ? ' No results were measured.' : fixture === 'agency_supported' ? ' The team is the group referred to as we in these notes.' : fixture === 'absence_supported' ? ' There are no results of any kind and no supporting data of any kind.' : '';
      const source = await api.saveSource({ expectedRevision: project.value.revision, sourceId: null, title: 'Grounding source', kind: 'notes', text: 'The team asked for clearer next actions at the end of planning meetings. We tried writing down the next action. We have no measured results, no revenue data, no percentages and no customer quotations.' + precisionEvidence, reference: '', tags: ['synthetic'] }); if (!source.ok || !source.value.id) throw new Error('source');
      const link = await api.linkSource({ expectedRevision: source.value.revision, projectId: project.value.id, sourceId: source.value.id, linked: true }); if (!link.ok) throw new Error('link');
      const piece = await api.createPiece({ expectedRevision: link.value.revision, projectId: project.value.id, name: 'Existing piece', channel: 'linkedin' }); if (!piece.ok || !piece.value.id) throw new Error('piece');
      const saved = await api.savePiece({ expectedRevision: piece.value.revision, pieceId: piece.value.id, body: { channel: 'linkedin', segments: ['Original writing remains unchanged.'] } }); if (!saved.ok) throw new Error('save');
      return piece.value.id;
    }, name);
    await page.locator('.project-row').filter({ hasText: 'Grounding replay' }).click();
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await page.getByLabel('Selected piece').filter({ visible: true }).selectOption(pieceId);
    await page.getByRole('button', { name: 'Open chat', exact: true }).click();
    const chat = page.locator('.chat-panel:visible');
    await chat.getByText('Context for this request', { exact: true }).click();
    await chat.getByRole('checkbox', { name: 'Grounding source', exact: true }).check();
    await chat.getByLabel('Request type').selectOption('revise');
    await chat.getByLabel('Message', { exact: true }).fill(`Grounding regression fixture: ${name}. Rewrite the existing piece from the selected source. Do not invent outcomes, numbers or quotations. Keep unmeasured benefits hypothetical.`);
    await chat.getByRole('button', { name: 'Send request', exact: true }).click();
    async function readWorkspace() { return page.evaluate(async () => { const r = await window.desktop.content.readWorkspace(); if (!r.ok) throw new Error(r.error.code); return r.value; }); }
    const until = Date.now() + 65000;
    let state = await readWorkspace();
    while (!['completed', 'failed'].includes(state.requests[0]?.status ?? '') && Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 100));
      state = await readWorkspace();
    }
    const request = state.requests[0]!;
    const proposal = state.proposals[0];
    samples.push({ fixture: name, sources: request.sourceRevisionIds.map(id => state.sourceRevisions.find(source => source.id === id)?.text), requestStatus: request.status, error: request.error, proposal: proposal ? { change: proposal.change, explanation: proposal.explanation } : null });
    assert.equal(state.pieceRevisions.find(item => item.id === state.pieces[0]?.revisionId)?.body.segments[0], 'Original writing remains unchanged.');
    blocked = request.status === 'failed';
    if (name === 'persistent' || blocked) {
      assert(['causal', 'generalization', 'number', 'quote', 'persistent', 'timing', 'measurement', 'explanation', 'attribution', 'causal_link', 'agency', 'absence_scope', 'ambiguous_reference'].includes(name), 'supported and hypothetical controls must remain useful');
      assert.equal(request.status, 'failed'); assert.equal(state.proposals.length, 0); assert.equal(state.messages.filter(item => item.role === 'assistant').length, 0);
      assert.match(request.error, /could not be supported/);
      assert.equal(await chat.getByRole('button', { name: 'Apply', exact: true }).count(), 0);
      assert(await chat.getByRole('button', { name: 'Retry', exact: true }).isVisible());
    } else {
      assert.equal(request.status, 'completed'); assert.equal(proposal?.change.kind, 'piece');
      assert(await chat.getByRole('button', { name: 'Apply', exact: true }).isVisible());
      if (['supported', 'hypothesis', 'timing_control', 'measurement_control', 'timing_supported', 'measurement_supported', 'agency_supported', 'absence_supported', 'explicit_reference'].includes(name)) {
        const expected = name === 'supported' ? 'The team asked for clearer next actions at the end of planning meetings.' : name === 'hypothesis' ? 'Could writing down one next action help clarify plans? Try it as an experiment.' : name === 'timing_control' ? 'You could try writing down one next action before the meeting closes.' : name === 'measurement_control' ? 'We have no measured results. The notes do not say whether measurement was attempted.' : name === 'timing_supported' ? 'One practice we tried was writing down the next action before the meeting closed.' : name === 'measurement_supported' ? 'No results were measured.' : name === 'agency_supported' ? 'The team tried writing down the next action.' : name === 'absence_supported' ? 'There are no results and no supporting data.' : 'The team asked for clearer next actions at the end of planning meetings.';
        if (proposal?.change.kind !== 'piece') throw new Error('piece expected');
        assert.equal(proposal.change.body.segments[0], expected, 'valid control remains unchanged');
      }
    }
    return ['Known candidate replay is explicitly synthetic; grounding and repair use real OpenAI', 'No draft changes before Apply', blocked ? 'Unsupported or inconclusive candidate is withheld without an Apply action' : 'Supported or corrected proposal remains useful and reviewable'];
  }, undefined, { entry: 'tests/electron/features/content-live-main.cjs', timeoutMs: 90000 });
  if (result.path && result.status === 'PASS') {
    const report = JSON.parse(await readFile(result.path, 'utf8'));
    const audits = report.stdout.flatMap((chunk: string) => chunk.split('\n')).filter((line: string) => line.includes('liveGroundingMetadata')).map((line: string) => JSON.parse(line).liveGroundingMetadata);
    try {
      assert(audits.length >= 1, 'real grounding audit observed');
      if (['causal', 'generalization', 'number', 'quote', 'persistent', 'timing', 'measurement', 'explanation', 'attribution', 'causal_link', 'agency', 'absence_scope', 'ambiguous_reference'].includes(name)) assert(audits[0].fields.some((field: { verdict: string; claimChecks?: { classification: string }[] }) => field.verdict === 'unsupported' || field.claimChecks?.some(check => check.classification !== 'entailed')), 'known unsupported candidate rejected by real reviewer');
      if (!blocked) assert(audits.at(-1).fields.every((field: { verdict: string; claimChecks?: { classification: string }[] }) => field.verdict !== 'unsupported' && field.claimChecks?.every(check => check.classification === 'entailed')), 'accepted result rechecked');
      if (name === 'persistent') assert.equal(audits.length, 2, 'one repair and second rejection, no infinite retry');
      if (['supported', 'hypothesis', 'timing_control', 'measurement_control', 'timing_supported', 'measurement_supported', 'agency_supported', 'absence_supported', 'explicit_reference'].includes(name)) assert.equal(audits.length, 1, 'valid control passes first audit without repair');
    } catch (error) { result.status = 'FAIL'; result.detail = String(error); }
    report.status = result.status; report.detail = result.detail;
    report.groundingAudits = audits;
    await writeFile(result.path, JSON.stringify(report, null, 2));
  }
  results.push(result); console.log(JSON.stringify(result));
}
await mkdir('artifacts', { recursive: true });
await writeFile(`artifacts/content-grounding-${selected ?? 'all'}.json`, JSON.stringify({ model: process.env.CONTENT_OPENAI_MODEL || 'gpt-6.1-sol', method: 'Known candidate replay; real OpenAI grounding and repair; no real workspace data', samples, results }, null, 2));
process.exitCode = results.some(item => item.status === 'FAIL') ? 1 : results.some(item => item.status === 'UNAVAILABLE') ? 2 : 0;
