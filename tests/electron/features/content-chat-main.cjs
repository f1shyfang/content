const { app } = require('electron');
const path = require('node:path');

if (!process.env.DUNE_TEST_PROFILE || process.env.OPENAI_API_KEY !== 'synthetic-project-chat') {
  throw new Error('Isolated Content Chat verification profile and synthetic key required');
}
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const review = Promise.withResolvers();
const reviewStarted = Promise.withResolvers();
globalThis.waitForContentChatReview = () => reviewStarted.promise;
globalThis.releaseContentChatReview = () => { review.resolve(); };
const nonfactual = { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: 'Synthetic nonfactual response' };

globalThis.fetch = async (url, options) => {
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected network access in Content Chat verification');
  const input = JSON.parse(options.body);
  let data;
  if (input.text.format.name === 'content_proposal') {
    data = { change: { kind: 'discussion', text: 'Reviewed synthetic reply' }, explanation: '' };
  } else if (input.text.format.name === 'content_grounding') {
    reviewStarted.resolve();
    await review.promise;
    data = { fields: { 'change.text': nonfactual, explanation: nonfactual } };
  } else throw new Error('Unexpected format in Content Chat verification');
  return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] });
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
