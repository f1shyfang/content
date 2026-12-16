const { app } = require('electron');
const path = require('node:path');
if (!process.env.DUNE_TEST_PROFILE || process.env.OPENAI_API_KEY !== 'synthetic-research') throw new Error('Isolated profile required');
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const answer = 'The first report says 41 returned. The second says 39.';
const empty = { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: 'No empirical assertions' };
globalThis.researchCalls = [];
globalThis.fetch = async (url, options) => {
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected network access');
  const input = JSON.parse(options.body);
  const payload = JSON.parse(input.input[1].content);
  globalThis.researchCalls.push(payload);
  let data;
  if (input.text.format.name === 'content_proposal') data = { change: { kind: 'discussion', text: answer }, explanation: '' };
  else if (input.text.format.name === 'content_grounding') {
    const evidence = payload.sources.map(source => ({ sourceRevisionId: source.sourceRevisionId, excerptIndex: 0 }));
    data = { fields: { explanation: empty, 'change.text': { ...empty, verdict: 'supported', evidence, reason: 'Two selected reports',
      claimChecks: [{ assertion: answer, classification: 'entailed', counterexample: '' }] } } };
  } else throw new Error('Unexpected request');
  return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] });
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
