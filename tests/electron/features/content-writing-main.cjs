const { app } = require('electron');
const path = require('node:path');
if (!process.env.DUNE_TEST_PROFILE || process.env.OPENAI_API_KEY !== 'synthetic-writing') {
  throw new Error('Isolated writing fixture required');
}
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const verdict = { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: 'Synthetic question' };
const calls = [];
globalThis.writingCalls = () => calls;
globalThis.fetch = async (url, options) => {
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected provider');
  const input = JSON.parse(options.body);
  const payload = JSON.parse(input.input[1].content);
  calls.push(payload);
  let data;
  if (input.text.format.name === 'content_proposal') {
    const sample = payload.prompt.startsWith('Pattern sample ');
    const name = sample ? payload.prompt : 'Next step';
    const question = name.endsWith('A') ? 'What did you notice?' : 'What would you try next?';
    data = { change: { kind: 'createPiece', name, body: { channel: payload.channel, segments: [sample ? "Here's the thing. " + question : question] } }, explanation: '' };
  } else if (input.text.format.name === 'writing_patterns') {
    const references = payload.excerpts.filter(item => item.side === 'after').map(item => ({
      label: item.label, start: 0, end: item.text.length,
    }));
    data = { findings: [{ category: 'ending', instruction: 'End with an open question.', references }] };
  } else if (input.text.format.name === 'content_grounding') {
    data = { fields: { 'change.name': verdict, 'change.body.segments.0': verdict, explanation: verdict } };
  } else throw new Error('Unexpected format');
  return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] });
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
