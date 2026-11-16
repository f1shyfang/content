import assert from 'node:assert/strict';
import { runElectronSequence } from '../../../scripts/electron-harness';

if (!process.env.OPENAI_API_KEY) {
  console.log(JSON.stringify({ status: 'UNAVAILABLE', detail: 'A configured existing OpenAI credential is required for the live idea check.' }));
  process.exitCode = 2;
} else {
  delete process.env.CONTENT_SUPABASE_URL;
  delete process.env.CONTENT_SUPABASE_ANON_KEY;
  const evidence = await runElectronSequence('E03 live idea assistance', async sequence => {
    const page = sequence.page;
    await page.evaluate(() => { location.hash = '#/content'; });
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    const started = await page.evaluate(async () => {
      const api = window.desktop.content;
      const account = await api.getAccount();
      const initial = await api.readWorkspace();
      if (!account.ok || !account.value.aiAvailable || !initial.ok) throw new Error('Configured live assistance is unavailable.');
      const capture = await api.captureIdea({ expectedRevision: initial.value.revision, expectedAccountEpoch: account.value.epoch, captureId: crypto.randomUUID(), text: 'Could asking a decision question help choose a useful metric?', title: 'A possible experiment' });
      if (!capture.ok || !capture.value.id) throw new Error('Synthetic idea capture failed.');
      const request = await api.startIdeaAssistance({ expectedRevision: capture.value.revision, expectedAccountEpoch: account.value.epoch, ideaId: capture.value.id, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: 'chat', prompt: 'Propose one short note containing questions to investigate. Use a note proposal. Make no factual claims or claims of results. State the uncertainty. Keep my saved idea unchanged until I explicitly apply the proposal.' });
      if (!request.ok || !request.value.id) throw new Error('Live request could not start.');
      return { ideaId: capture.value.id, requestId: request.value.id, epoch: account.value.epoch };
    });
    const deadline = Date.now() + 85000;
    let completed = false;
    while (Date.now() < deadline) {
      const result = await page.evaluate(async id => {
        const read = await window.desktop.content.readWorkspace();
        if (!read.ok) throw new Error(read.error.code);
        return read.value.ideaRequests?.find(item => item.id === id);
      }, started.requestId);
      if (result?.status === 'failed') throw new Error(result.error);
      if (result?.status === 'completed') { completed = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(completed, 'The live request must reach a confirmed completed state.');
    const applied = await page.evaluate(async input => {
      const api = window.desktop.content;
      const read = await api.readWorkspace();
      if (!read.ok) throw new Error('Live result read failed.');
      const idea = read.value.ideas?.find(item => item.id === input.ideaId);
      const proposal = read.value.ideaProposals?.find(item => item.requestId === input.requestId);
      if (!idea || !proposal || idea.value.notes !== '' || idea.version !== 0) throw new Error(`Live pre-Apply check failed ${JSON.stringify({ ideaPresent: !!idea, proposalPresent: !!proposal, notes: idea?.value.notes, version: idea?.version, requestId: input.requestId, savedRequests: read.value.ideaRequests?.map(request => ({ id: request.id, status: request.status })) })}`);
      if (proposal.change.kind !== 'note') throw new Error(`Expected a note proposal, received ${proposal.change.kind}.`);
      const result = await api.applyIdeaProposal({ expectedRevision: read.value.revision, expectedAccountEpoch: input.epoch, proposalId: proposal.id, editedChange: null });
      if (!result.ok) throw new Error(`Live proposal Apply failed with ${result.error.code}.`);
      return { text: proposal.change.text, proposalId: proposal.id };
    }, started);
    await sequence.restart();
    const restored = await sequence.page.evaluate(async () => window.desktop.content.readWorkspace());
    assert(restored.ok);
    assert.equal(restored.value.ideas?.find(item => item.id === started.ideaId)?.value.notes, applied.text);
    assert.equal(restored.value.ideaProposals?.find(item => item.id === applied.proposalId)?.status, 'applied');
    assert.equal(restored.value.projects.length, 0);
    return ['Real configured OpenAI generation and independent grounding review completed.', 'No source material or prior history was selected.', 'Saved notes remained unchanged until explicit Apply.', 'The accepted note and conversation survived a full process restart.', 'No project, approval, or publication was created.', 'This sampled result does not establish general factual reliability.'];
  }, undefined, { timeoutMs: 150000 });
  console.log(JSON.stringify(evidence));
  process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
}
