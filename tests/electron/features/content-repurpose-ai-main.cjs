const { app } = require('electron');
const path = require('node:path');
if (!process.env.DUNE_TEST_PROFILE || process.env.OPENAI_API_KEY !== 'synthetic-adaptation') {
  throw new Error('Isolated synthetic profile required');
}
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const calls = [];
const hold = Promise.withResolvers();
globalThis.adaptationCalls = () => calls;
globalThis.releaseAdaptationReview = () => hold.resolve();
let drafts = 0;
globalThis.fetch = async (url, options) => {
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected destination');
  const { input, text } = JSON.parse(options.body);
  const { name } = text.format;
  const payload = JSON.parse(input.at(-1).content);
  calls.push({ name, payload });
  let data;
  if (name === 'content_proposal') {
    drafts++;
    const question =
      drafts === 1
        ? 'Discard this late suggestion?'
        : drafts === 2
          ? 'What would you test next?'
          : 'Another experiment?';
    data = {
      change: {
        kind: 'createPiece',
        name: 'Next question',
        body: {
          channel: payload.channel,
          segments: [payload.writing.evidenceIndex === 0 ? '41 of 80 returned.' : question],
        },
      },
      explanation: 'Consider a follow-up question.',
    };
  } else if (name === 'content_grounding') {
    if (drafts === 1 && calls[0].payload.writing.evidenceIndex === undefined) await hold.promise;
    const verdict = {
      claimChecks: [],
      verdict: 'nonfactual',
      evidence: [],
      appFactIds: [],
      reason: 'Question or editorial direction',
    };
    data = {
      fields: Object.fromEntries(
        payload.fields.map((field) => [
          field.id,
          field.text === '41 of 80 returned.'
            ? {
                verdict: 'supported',
                reason: 'As reported.',
                appFactIds: [],
                claimChecks: [{ assertion: field.text, classification: 'entailed', counterexample: '' }],
                evidence: [{ sourceRevisionId: payload.sources[0].sourceRevisionId, excerptIndex: 0 }],
              }
            : verdict,
        ]),
      ),
    };
  } else throw new Error('Unexpected format');
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }],
  });
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
