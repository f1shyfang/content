const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
if (!process.env.DUNE_TEST_PROFILE) throw new Error('Isolated test profile required');
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
delete process.env.CONTENT_SUPABASE_URL;
delete process.env.CONTENT_SUPABASE_ANON_KEY;
process.env.OPENAI_API_KEY = 'e03-synthetic-replay';
// Production bootstrap retains the pre-rename profile under the app-data directory.
const profile = path.resolve(process.env.DUNE_TEST_PROFILE);
const dataDirectory = path.join(app.getPath('appData'), 'dune-desktop');
if (!dataDirectory.startsWith(profile + path.sep)) throw new Error('Idea replay data directory escaped the isolated profile');
const storeFile = path.join(dataDirectory, 'resources/content/workspace.json');
if (fs.existsSync(storeFile)) {
  const workspace = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  const historical = workspace.ideas?.flatMap(idea => idea.sources).find(reference => workspace.sources.some(source => source.id === reference.sourceId && source.revisionId !== reference.sourceRevisionId));
  if (historical) {
    workspace.sourceRevisions = workspace.sourceRevisions.filter(revision => revision.id !== historical.sourceRevisionId);
    fs.writeFileSync(storeFile, JSON.stringify(workspace));
  }
}
globalThis.fetch = async (url, init) => {
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected network request in replay');
  const sent = JSON.parse(init.body);
  const data = JSON.parse(sent.input[1].content);
  let result;
  if (sent.text.format.name === 'idea_proposal') {
    if (data.prompt.includes('delayed')) await new Promise(resolve => setTimeout(resolve, 1800));
    result = {
      change: data.purpose === 'angles'
        ? { kind: 'angles', angles: [{ angle: 'A question to explore', benefit: 'A possible next experiment', support: 'No outcome is established.', gaps: 'What evidence would answer the question?' }] }
        : { kind: 'note', text: 'Ask what evidence would answer this question.' },
      explanation: 'A proposed question for investigation. This is not a verified outcome.',
    };
  } else if (sent.text.format.name === 'content_grounding') {
    result = { fields: Object.fromEntries(data.fields.map(field => [field.id, { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: 'A question or explicit proposal.' }])) };
  } else throw new Error('Unexpected provider format in idea replay');
  return new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(result) }] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
