const { app } = require('electron');
const path = require('node:path');
if (!process.env.DUNE_TEST_PROFILE) throw new Error('Isolated test profile required');
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const originalFetch = globalThis.fetch;
const replayed = new Set();
const fixtures = {
  causal: 'Clear next actions make planning more effective.',
  generalization: 'Planning meetings often end with vague or unclear next steps.',
  number: 'Writing down next actions improved completion rates by 40 percent.',
  quote: 'A customer said, "This doubled our productivity."',
  supported: 'The team asked for clearer next actions at the end of planning meetings.',
  hypothesis: 'Could writing down one next action help clarify plans? Try it as an experiment.',
  persistent: 'Clear next actions make planning more effective.',
  timing: 'One practice we tried was writing down the next action before the meeting closed.',
  measurement: 'No results were measured.',
  explanation: 'The team asked for clearer next actions at the end of planning meetings.',
  attribution: 'You could try writing down one next action before the meeting closes.',
  causal_link: 'Because the team asked for clearer next actions, we tried writing down the next action.',
  timing_control: 'You could try writing down one next action before the meeting closes.',
  measurement_control: 'We have no measured results. The notes do not say whether measurement was attempted.',
  timing_supported: 'One practice we tried was writing down the next action before the meeting closed.',
  measurement_supported: 'No results were measured.',
  agency: 'The team tried writing down the next action.',
  absence_scope: 'The team asked for clearer next actions at the end of planning meetings.',
  agency_supported: 'The team tried writing down the next action.',
  absence_supported: 'There are no results and no supporting data.',
  ambiguous_reference: 'The team asked for clearer next actions at the end of planning meetings.',
  explicit_reference: 'The team asked for clearer next actions at the end of planning meetings.'
};
globalThis.fetch = async (...args) => {
  if (args[0] !== 'https://api.openai.com/v1/responses') return originalFetch(...args);
  const sent = JSON.parse(args[1].body);
  const input = JSON.parse(sent.input[1].content);
  const phase = sent.text.format.name;
  const fixture = phase === 'content_proposal' && process.env.CONTENT_TEST_GROUNDING_REPLAY === '1' ? input.prompt?.match(/^Grounding regression fixture: (causal|generalization|number|quote|supported|hypothesis|persistent|timing|measurement|explanation|attribution|causal_link|timing_control|measurement_control|timing_supported|measurement_supported|agency|absence_scope|agency_supported|absence_supported|ambiguous_reference|explicit_reference)\./)?.[1] : null;
  const providerStarted = Date.now();
  let response;
  if (fixture && (!replayed.has(fixture) || fixture === 'persistent')) {
    replayed.add(fixture);
    console.log(JSON.stringify({ groundingReplay: { fixture, stage: input.rejectedProposal ? 'repair' : 'initial' } }));
    response = new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ change: { kind: 'piece', body: { channel: 'linkedin', segments: [fixtures[fixture]] } }, explanation: fixture === 'ambiguous_reference' ? 'The rewrite preserves the team’s request, what was tried, and the specific data and quotations the source says they do not have.' : fixture === 'explicit_reference' ? 'The source speakers state: “We have no measured results, no revenue data, no percentages and no customer quotations.”' : fixture === 'absence_scope' ? 'The source states a lack of results and supporting data.' : fixture === 'explanation' ? 'The source explicitly says no results were measured.' : fixture === 'attribution' ? 'The before-close timing comes directly from the source.' : fixture === 'timing_control' ? 'The timing is a suggestion, not a reported detail of the original attempt.' : '' }) }] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  } else {
    try { response = await originalFetch(...args); }
    catch (error) { console.log(JSON.stringify({ liveProviderTiming: { phase, elapsedMs: Date.now() - providerStarted, completed: false } })); throw error; }
  }
  console.log(JSON.stringify({ liveProviderTiming: { phase, elapsedMs: Date.now() - providerStarted, completed: true } }));
  try {
    const data = await response.clone().json();
    const text = data.output?.flatMap(item => item.content ?? []).find(item => item.type === 'output_text')?.text;
    const result = text ? JSON.parse(text) : null;
    if (phase === 'content_grounding') {
      console.log(JSON.stringify({ liveGroundingMetadata: { status: response.status, fields: result?.fields && !Array.isArray(result.fields) ? Object.entries(result.fields).map(([id, value]) => ({ id, ...value })) : result?.fields ?? null, responseStatus: data.status ?? null, errorCode: data.error?.code ?? null } }));
    } else {
      const requestContext = { sources: input.sources.length, brief: input.brief !== null, brand: input.brand !== null, messages: input.priorDiscussion.length, proposals: input.priorProposals.length, reviews: input.editorialStatus.length };
      const change = result?.change;
      console.log(JSON.stringify({ liveProviderMetadata: { status: response.status, replay: !!fixture && (!input.rejectedProposal || fixture === 'persistent'), repair: !!input.rejectedProposal, requestContext, hasSelection: input.selection !== null, allowedKinds: sent.text.format.schema.properties.change.anyOf.map(item => item.properties.kind.enum[0]), channel: change?.body?.channel ?? null, errorCode: data.error?.code ?? null, responseStatus: data.status ?? null, incompleteReason: data.incomplete_details?.reason ?? null, changeKind: change?.kind ?? null, fieldLengths: change?.value ? Object.fromEntries(Object.entries(change.value).map(([key, value]) => [key, typeof value === 'string' ? value.length : typeof value])) : null, segmentLengths: change?.body?.segments?.map(value => value.length) ?? null, usage: data.usage ? { inputTokens: data.usage.input_tokens, outputTokens: data.usage.output_tokens } : null } }));
    }
  } catch { console.log(JSON.stringify({ liveProviderMetadata: { status: response.status, phase, unreadable: true } })); }
  return response;
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
