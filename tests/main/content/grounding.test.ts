import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServices as createServicesInternal } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
function createServices() {
  const handle: ResourceHandle<'content.account'> = { [resourceHandleBrand]: { resource: 'content.account', invariant: v => v }, read: async () => null, replace: async () => {} };
  return createServicesInternal(createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }));
}
import type { Change, Request, Workspace } from '../../../src/shared/schemas/content';

const sourceId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const projectId = '00000000-0000-4000-8000-000000000003';
const timestamp = '2026-11-15T00:00:00.000Z';
const sourceText = 'We tried writing one next action. We have no measured results and no customer quotations.';
const emptyContextFacts = { sourceCount: 1, targetPresent: false, selectionPresent: false, briefPresent: false, brandPresent: false, priorDiscussionCount: 0, priorProposalCount: 0 };
const contextFacts = (entries: { id: string; value: unknown }[]) => Object.fromEntries(entries.map(entry => [entry.id, entry.value]));
const brief = { audience: '', purpose: '', takeaway: '', angle: '', tone: '', supportingMaterial: '', desiredAction: '', excerpt: '', interpretation: '', payoff: '' };
const request: Request = {
  id: otherId, retryOf: null, target: { projectId, pieceId: null, revisionId: null },
  context: { briefRevisionId: projectId, sourceRevisionIds: [sourceId] }, sourceRevisionIds: [sourceId],
  includeBrief: false, includeBrand: false, includeHistory: false, includeReview: false,
  purpose: 'chat', prompt: 'Describe the selected evidence without inventing a result.', channel: 'linkedin',
  selection: null, status: 'running', error: '', createdAt: timestamp,
};
function workspace(): Workspace {
  return {
    schemaVersion: 1, revision: 0,
    brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
    projects: [{ id: projectId, name: 'Synthetic grounding', archived: false, sourceIds: [sourceId], briefRevisionId: projectId, createdAt: timestamp, updatedAt: timestamp }],
    sources: [{ id: sourceId, revisionId: sourceId }, { id: otherId, revisionId: otherId }],
    sourceRevisions: [
      { id: sourceId, sourceId, title: 'Selected', kind: 'notes', text: sourceText, reference: '', tags: [], createdAt: timestamp },
      { id: otherId, sourceId: otherId, title: 'Excluded', kind: 'notes', text: 'Revenue increased 40%.', reference: '', tags: [], createdAt: timestamp },
    ],
    briefs: [{ id: projectId, projectId, value: brief, sourceRevisionIds: [sourceId], createdAt: timestamp }],
    pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [],
  };
}
type Candidate = { change: Change; explanation: string };
type Verdict = 'supported' | 'nonfactual' | 'app_status' | 'unsupported';
type ClaimCheck = { assertion: string; classification: 'entailed' | 'not_entailed' | 'uncertain'; counterexample: string };
type Field = { id: string; claimChecks: ClaimCheck[]; verdict: Verdict; evidence: { sourceRevisionId: string; excerptIndex: number }[]; appFactIds: string[]; reason: string };
type ProviderRequest = { model: string; max_output_tokens: number; reasoning?: { effort: string }; text: { format: { name: string; schema: unknown } }; input: { role: string; content: string }[] };
const discussion = (text: string): Candidate => ({ change: { kind: 'discussion', text }, explanation: '' });
const field = (id: string, verdict: Verdict, extra: Partial<Field> = {}): Field => ({ id, claimChecks: verdict === 'supported' ? [{ assertion: 'Synthetic assertion under test', classification: 'entailed', counterexample: '' }] : [], verdict, evidence: [], appFactIds: [], reason: 'Synthetic review', ...extra });
const auditFields = <T extends { id: string }>(entries: T[]) => ({ fields: Object.fromEntries(entries.map(({ id, ...verdict }) => [id, verdict])) });
const review = (verdict: Verdict, extra: Partial<Field> = {}) => auditFields([field('change.text', verdict, extra), field('explanation', 'nonfactual')]);
const supported = () => review('supported', { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }] });
const response = (data: unknown) => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] }), { headers: { 'content-type': 'application/json' } });
function staged(stages: { name: 'content_proposal' | 'content_grounding'; value: unknown }[]) {
  const sent: ProviderRequest[] = [];
  const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
    const parsed: ProviderRequest = JSON.parse(String(init.body));
    sent.push(parsed);
    const stage = stages[sent.length - 1];
    expect(stage, 'provider must not silently retry past its admitted stages').toBeDefined();
    expect(parsed.text.format.name).toBe(stage!.name);
    return response(stage!.value);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}
const generate = async (input: Request = request, state: Workspace = workspace(), signal = new AbortController().signal) => {
  const { citations, ...proposal } = await createServices().generate(input, state, signal);
  for (const citation of citations ?? []) {
    expect(input.sourceRevisionIds).toContain(citation.sourceRevisionId);
    const revision = state.sourceRevisions.find(item => item.id === citation.sourceRevisionId);
    expect(revision?.text.slice(citation.start, citation.end).trim()).toBeTruthy();
  }
  return proposal;
};

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-review-key');
  vi.stubEnv('CONTENT_SUPABASE_URL', '');
  vi.stubEnv('CONTENT_SUPABASE_ANON_KEY', '');
  vi.stubEnv('CONTENT_OPENAI_MODEL', 'synthetic-test-model');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('Content grounding admission', () => {
  it.each(['not_entailed', 'uncertain'] as const)('repairs a supported verdict with a %s claim check and rechecks the correction', async classification => {
    const rejected = discussion('No measurement was attempted.');
    const corrected = discussion('We have no measured results.');
    const counterexample = 'Measurement was attempted but the results were lost.';
    const transport = staged([
      { name: 'content_proposal', value: rejected },
      { name: 'content_grounding', value: review('supported', { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }], claimChecks: [{ assertion: 'No measurement was attempted.', classification, counterexample }] }) },
      { name: 'content_proposal', value: corrected },
      { name: 'content_grounding', value: supported() },
    ]);
    const result = await generate();
    expect(result).toEqual(corrected);
    expect(JSON.stringify(result)).not.toContain(counterexample);
    const repair = JSON.parse(transport.sent[2]!.input[1]!.content);
    expect(repair.rejectedProposal).toEqual(rejected);
    expect(repair.groundingIssues).toEqual([{ id: 'change.text', reason: `No measurement was attempted.: ${counterexample}` }]);
    const finalAudit = JSON.parse(transport.sent[3]!.input[1]!.content);
    expect(finalAudit.rejectedProposalNotEvidence).toEqual(rejected);
    expect(finalAudit.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }]);
    expect(JSON.stringify(finalAudit)).not.toContain(counterexample);
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each(['not_entailed', 'uncertain'] as const)('withholds a repair when a %s explanation check contradicts a supported verdict', async classification => {
    const candidate = { ...discussion('We have no measured results.'), explanation: 'The source says no measurement was attempted.' };
    const audit = auditFields([
      field('change.text', 'supported', { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }] }),
      field('explanation', 'supported', { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }], claimChecks: [{ assertion: 'No measurement was attempted.', classification, counterexample: 'Measurement may have been attempted with no available results.' }] }),
    ]);
    const transport = staged([
      { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit },
      { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit },
    ]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['missing ledger', undefined],
    ['empty supported ledger', []],
    ['entailed with a counterexample', [{ assertion: 'A claim', classification: 'entailed', counterexample: 'A counterexample' }]],
    ['not entailed without a counterexample', [{ assertion: 'A claim', classification: 'not_entailed', counterexample: '' }]],
    ['uncertain without a counterexample', [{ assertion: 'A claim', classification: 'uncertain', counterexample: '   ' }]],
    ['blank assertion', [{ assertion: '', classification: 'entailed', counterexample: '' }]],
    ['unknown classification', [{ assertion: 'A claim', classification: 'probably', counterexample: '' }]],
  ])('fails closed on a %s without unaudited fallback', async (_name, claimChecks) => {
    const audit = supported();
    const malformed = { fields: { ...audit.fields, 'change.text': { ...audit.fields['change.text'], claimChecks } } };
    const transport = staged([{ name: 'content_proposal', value: discussion('We tried writing one next action.') }, { name: 'content_grounding', value: malformed }]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['nonfactual', 'app_status'] as const)('rejects an entailed external assertion hidden behind a %s verdict', async verdict => {
    const audit = review(verdict, { appFactIds: verdict === 'app_status' ? ['sourceCount'] : [], claimChecks: [{ assertion: 'The practice improved meetings.', classification: 'entailed', counterexample: '' }] });
    const transport = staged([{ name: 'content_proposal', value: discussion('The practice improved meetings.') }, { name: 'content_grounding', value: audit }]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: 'historical timing absent from the source',
      body: 'We tried writing down the next action before the meeting closed.',
      explanation: 'The notes state: "We tried writing down the next action."',
      bodyVerdict: 'unsupported' as const,
      explanationVerdict: 'supported' as const,
      rejectedField: 'change.body.segments.0',
      reason: 'The source does not say when writing occurred relative to the meeting closing.',
    },
    {
      name: 'measurement attempt inferred from unavailable results',
      body: 'We have no measured results.',
      explanation: 'The source explicitly says no measurement was attempted.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'unsupported' as const,
      rejectedField: 'explanation',
      reason: 'Having no measured results does not establish that no measurement was attempted.',
    },
    {
      name: 'suggested timing falsely attributed to the source',
      body: 'You could try writing down the next action before the meeting closes.',
      explanation: 'The before-close instruction comes directly from the source.',
      bodyVerdict: 'nonfactual' as const,
      explanationVerdict: 'unsupported' as const,
      rejectedField: 'explanation',
      reason: 'The proposed timing is editorial advice, not a recorded source fact.',
    },
    {
      name: 'unresolved first-person identity bound to the team',
      body: 'The team asked for clearer next actions at the end of planning meetings and tried writing down the next action.',
      explanation: 'The notes state: "We tried writing down the next action."',
      bodyVerdict: 'unsupported' as const,
      explanationVerdict: 'supported' as const,
      rejectedField: 'change.body.segments.0',
      reason: 'The writer could report a different team asking for clarity and a trial performed by the writer and colleagues.',
    },
    {
      name: 'specific evidence gaps broadened to all results and supporting data',
      body: 'We have no measured results, no revenue data, no percentages and no customer quotations.',
      explanation: 'The wording preserves the stated lack of results and supporting data.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'unsupported' as const,
      rejectedField: 'explanation',
      reason: 'Unmeasured observations or other supporting data could exist despite the specified missing evidence categories.',
    },
    {
      name: 'an explanation leaves the data holders ambiguous after naming the team',
      body: 'We have no measured results, no revenue data, no percentages and no customer quotations.',
      explanation: 'The rewrite preserves the team’s request, what was tried, and the specific data and quotations the source says they do not have. It claims no benefits and retains “no measured results” without implying that no measurement was attempted or that no results occurred.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'unsupported' as const,
      rejectedField: 'explanation',
      reason: 'The pronoun could refer to the team, although only the source speakers report that they lack the specified evidence.',
    },
  ])('withholds a proposal when $name survives the repair', async item => {
    const state = workspace();
    state.sourceRevisions[0]!.text = 'The team asked for clearer next actions at the end of planning meetings. We tried writing down the next action. We have no measured results, no revenue data, no percentages and no customer quotations.';
    const candidate: Candidate = { change: { kind: 'createPiece', name: 'Planning', body: { channel: 'linkedin', segments: [item.body] } }, explanation: item.explanation };
    const audit = auditFields([
      field('change.name', 'nonfactual'),
      field('change.body.segments.0', item.bodyVerdict, { reason: item.reason, evidence: item.bodyVerdict === 'supported' ? [{ sourceRevisionId: sourceId, excerptIndex: 0 }] : [] }),
      field('explanation', item.explanationVerdict, { reason: item.reason, evidence: item.explanationVerdict === 'supported' ? [{ sourceRevisionId: sourceId, excerptIndex: 0 }] : [] }),
    ]);
    const transport = staged([
      { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit },
      { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit },
    ]);
    await expect(generate(request, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const repair = JSON.parse(transport.sent[2]!.input[1]!.content);
    expect(repair.groundingIssues).toEqual([{ id: item.rejectedField, reason: item.reason }]);
    for (const index of [1, 3]) {
      const payload = JSON.parse(transport.sent[index]!.input[1]!.content);
      expect(payload.fields).toEqual([
        { id: 'change.name', text: 'Planning', role: 'title' },
        { id: 'change.body.segments.0', text: item.body, role: 'public_copy' },
        { id: 'explanation', text: item.explanation, role: 'explanation' },
      ]);
      expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: state.sourceRevisions[0]!.text }] }]);
    }
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each([
    {
      name: 'suggested timing is not reported history',
      source: sourceText,
      body: 'You could try writing down the next action before the meeting closes.',
      explanation: 'The before-close timing is a suggestion, not a detail recorded in the source.',
      bodyVerdict: 'nonfactual' as const,
      explanationVerdict: 'nonfactual' as const,
    },
    {
      name: 'no results does not settle whether measurement was attempted',
      source: 'We have no measured results.',
      body: 'We have no measured results.',
      explanation: 'The notes do not specify whether measurement was attempted.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'supported' as const,
    },
    {
      name: 'historical timing is explicit in the selected source',
      source: 'We tried writing down the next action before the meeting closed.',
      body: 'We tried writing down the next action before the meeting closed.',
      explanation: 'The source explicitly records the before-close timing.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'supported' as const,
    },
    {
      name: 'lack of measurement attempts is explicit in the selected source',
      source: 'We have no measured results because no measurement was attempted.',
      body: 'No measurement was attempted.',
      explanation: 'The source explicitly states that no measurement was attempted.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'supported' as const,
    },
    {
      name: 'the source explicitly identifies the team as the actor',
      source: 'The team asked for clearer next actions at the end of planning meetings. The team tried writing down the next action.',
      body: 'The team asked for clearer next actions at the end of planning meetings and tried writing down the next action.',
      explanation: 'The source explicitly identifies the team as the actor who tried writing down the next action.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'supported' as const,
    },
    {
      name: 'the source explicitly states the absence of all results and supporting data',
      source: 'We have no results or supporting data of any kind.',
      body: 'We have no results or supporting data of any kind.',
      explanation: 'The wording preserves the stated lack of results and supporting data.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'supported' as const,
    },
    {
      name: 'a pronoun explicitly refers to the source speakers rather than the team',
      source: 'The team asked for clearer next actions at the end of planning meetings. We tried writing down the next action. We have no measured results, no revenue data, no percentages and no customer quotations.',
      body: 'We have no measured results, no revenue data, no percentages and no customer quotations.',
      explanation: 'The source speakers report that they have no measured results, no revenue data, no percentages and no customer quotations. The team is identified only as requesting clearer next actions.',
      bodyVerdict: 'supported' as const,
      explanationVerdict: 'supported' as const,
    },
  ])('keeps the precision control usable when $name', async item => {
    const state = workspace();
    state.sourceRevisions[0]!.text = item.source;
    const candidate: Candidate = { change: { kind: 'createPiece', name: 'Planning', body: { channel: 'linkedin', segments: [item.body] } }, explanation: item.explanation };
    const audit = auditFields([
      field('change.name', 'nonfactual'),
      field('change.body.segments.0', item.bodyVerdict, item.bodyVerdict === 'supported' ? { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }] } : {}),
      field('explanation', item.explanationVerdict, item.explanationVerdict === 'supported' ? { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }] } : {}),
    ]);
    const transport = staged([{ name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit }]);
    await expect(generate(request, state)).resolves.toEqual(candidate);
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['causal benefit', 'Writing next actions made planning more effective.'],
    ['invented number', 'The experiment improved productivity by 40%.'],
    ['invented quotation', 'A customer said, "This transformed our team."'],
  ])('never returns a twice-rejected %s proposal', async (_kind, text) => {
    const candidate = discussion(text!);
    const transport = staged([
      { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: review('unsupported') },
      { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: review('unsupported') },
    ]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
  });

  it('returns only the repaired candidate after an independent successful recheck', async () => {
    const rejected = discussion('The experiment sparked better discussions.');
    const repaired = { ...discussion('We tried writing one next action.'), explanation: 'Removed the unsupported claim about better discussions.' };
    const state = workspace();
    state.brand.examples = 'Brand invention: doubled revenue.';
    state.briefs[0]!.value = { ...brief, interpretation: 'Brief invention: doubled revenue.' };
    state.messages.push({ id: otherId, projectId, requestId: sourceId, role: 'assistant', text: 'Historical invention: doubled revenue.', createdAt: timestamp });
    state.proposals.push({ id: otherId, requestId: sourceId, target: request.target, context: request.context, change: { kind: 'discussion', text: 'Original invention: doubled revenue.' }, appliedChange: { kind: 'discussion', text: 'Accepted invention: doubled revenue.' }, explanation: '', appliedId: otherId, status: 'applied', createdAt: timestamp });
    const transport = staged([
      { name: 'content_proposal', value: rejected }, { name: 'content_grounding', value: review('unsupported') },
      { name: 'content_proposal', value: repaired }, { name: 'content_grounding', value: supported() },
    ]);
    await expect(generate({ ...request, includeBrief: true, includeBrand: true, includeHistory: true }, state)).resolves.toEqual(repaired);
    const initialReview = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(initialReview.rejectedProposalNotEvidence).toBeNull();
    const repairData = JSON.parse(transport.sent[2]!.input[1]!.content);
    expect(repairData.rejectedProposal).toEqual(rejected);
    expect(repairData.groundingIssues).toEqual([{ id: 'change.text', reason: 'Synthetic review' }]);
    const finalReview = JSON.parse(transport.sent[3]!.input[1]!.content);
    expect(finalReview.fields).toContainEqual({ id: 'change.text', text: 'We tried writing one next action.', role: 'discussion' });
    expect(finalReview.fields).toContainEqual({ id: 'explanation', text: repaired.explanation, role: 'explanation' });
    expect(finalReview.rejectedProposalNotEvidence).toEqual(rejected);
    for (const payload of [initialReview, finalReview]) {
      expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }]);
      expect(payload.sourceLabelsNotEvidence).toEqual([{ sourceRevisionId: sourceId, title: 'Selected', kind: 'notes' }]);
      expect(contextFacts(payload.appFacts)).toEqual({ ...emptyContextFacts, briefPresent: true, brandPresent: true, priorDiscussionCount: 1, priorProposalCount: 1 });
      expect(payload.candidateMetadata).toEqual({ kind: 'discussion' });
      expect(JSON.stringify(payload)).not.toContain('doubled revenue');
      expect(payload).not.toHaveProperty('priorProposals');
      expect(payload).not.toHaveProperty('priorDiscussion');
      expect(payload).not.toHaveProperty('brief');
      expect(payload).not.toHaveProperty('brand');
    }
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['still unsupported', review('unsupported')],
    ['citing the rejected candidate as evidence', review('supported', { evidence: [{ sourceRevisionId: 'rejectedProposalNotEvidence', excerptIndex: 0 }] })],
  ])('rejects external claims in a repair that is %s despite comparison context', async (_label, audit) => {
    const rejected = discussion('The experiment improved productivity by 40%.');
    const repaired = { ...discussion('Productivity improved by 40%.'), explanation: 'Shortened the original claim.' };
    const transport = staged([
      { name: 'content_proposal', value: rejected }, { name: 'content_grounding', value: review('unsupported') },
      { name: 'content_proposal', value: repaired }, { name: 'content_grounding', value: audit },
    ]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const payload = JSON.parse(transport.sent[3]!.input[1]!.content);
    expect(payload.rejectedProposalNotEvidence).toEqual(rejected);
    expect(payload.fields).toContainEqual({ id: 'change.text', text: 'Productivity improved by 40%.', role: 'discussion' });
    expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }]);
    expect(contextFacts(payload.appFacts)).toEqual(emptyContextFacts);
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
  });

  it('accepts supported source wording and clearly hypothetical suggestions without repair', async () => {
    for (const [candidate, audit] of [
      [discussion('We tried writing one next action.'), supported()],
      [discussion('Try recording a next action and observe whether it helps.'), review('nonfactual')],
    ] as const) {
      const transport = staged([{ name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit }]);
      await expect(generate()).resolves.toEqual(candidate);
      expect(transport.fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it.each([
    [undefined, 'gpt-6.1-sol', false],
    ['gpt-5.4-2026-03-05', 'gpt-5.4-2026-03-05', true],
    ['gpt-5.4', 'gpt-5.4', true],
    ['gpt-4.1', 'gpt-4.1', false],
  ])('keeps generation and reviewer options compatible with model override %s', async (override, expectedModel, reasoning) => {
    vi.stubEnv('CONTENT_OPENAI_MODEL', override);
    const transport = staged([
      { name: 'content_proposal', value: discussion('An unsupported result.') }, { name: 'content_grounding', value: review('unsupported') },
      { name: 'content_proposal', value: discussion('We tried writing one next action.') }, { name: 'content_grounding', value: supported() },
    ]);
    await expect(generate()).resolves.toEqual(discussion('We tried writing one next action.'));
    for (const sent of transport.sent) {
      const reviewing = sent.text.format.name === 'content_grounding';
      expect(sent.model).toBe(expectedModel);
      expect(sent.max_output_tokens).toBe(reviewing || reasoning ? 8192 : 4096);
      if (reasoning) expect(sent.reasoning).toEqual({ effort: 'low' });
      else expect(sent).not.toHaveProperty('reasoning');
    }
  });

  it.each([
    ['unselected source', { sourceRevisionId: otherId, excerptIndex: 0 }],
    ['unknown revision', { sourceRevisionId: projectId, excerptIndex: 0 }],
    ['nonexistent index', { sourceRevisionId: sourceId, excerptIndex: 1 }],
    ['negative index', { sourceRevisionId: sourceId, excerptIndex: -1 }],
    ['fractional index', { sourceRevisionId: sourceId, excerptIndex: 0.5 }],
    ['string index', { sourceRevisionId: sourceId, excerptIndex: '0' }],
    ['generated quotation instead of an index', { sourceRevisionId: sourceId, excerpt: sourceText }],
    ['extra generated quotation', { sourceRevisionId: sourceId, excerptIndex: 0, excerpt: 'An invented quote' }],
  ])('fails closed when supported evidence cites %s', async (_label, evidence) => {
    const transport = staged([
      { name: 'content_proposal', value: discussion('A supported claim.') },
      { name: 'content_grounding', value: auditFields([{ ...field('change.text', 'supported'), evidence: [evidence] }, field('explanation', 'nonfactual')]) },
    ]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['missing explanation', [field('change.text', 'nonfactual')]],
    ['wrong key in place of explanation', [field('change.text', 'nonfactual'), field('change.explanation', 'nonfactual')]],
    ['unknown field', [field('change.text', 'nonfactual'), field('explanation', 'nonfactual'), field('missing', 'nonfactual')]],
    ['evidence-free support', [field('change.text', 'supported'), field('explanation', 'nonfactual')]],
    ['mixed authorities', [field('change.text', 'supported', { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }], appFactIds: ['sourceCount'] }), field('explanation', 'nonfactual')]],
    ['unknown app fact', [field('change.text', 'app_status', { appFactIds: ['revenueIncreased'] }), field('explanation', 'nonfactual')]],
  ])('rejects %s without a repair or an unaudited fallback', async (_label, fields) => {
    const transport = staged([{ name: 'content_proposal', value: discussion('Consider the source.') }, { name: 'content_grounding', value: auditFields(fields) }]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['legacy array verdicts', { fields: [field('change.text', 'nonfactual'), field('explanation', 'nonfactual')] }],
    ['redundant inner field IDs', { fields: { 'change.text': field('change.text', 'nonfactual'), explanation: field('explanation', 'nonfactual') } }],
  ])('rejects %s rather than normalizing an invalid reviewer response', async (_name, audit) => {
    const transport = staged([{ name: 'content_proposal', value: discussion('Consider the source.') }, { name: 'content_grounding', value: audit }]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not promote brief, brand, target or accepted AI history into factual evidence', async () => {
    const state = workspace();
    state.brand.examples = 'Brand invention: 40% improvement.';
    state.briefs[0]!.value = { ...brief, interpretation: 'Brief invention: 40% improvement.' };
    state.messages.push({ id: otherId, projectId, requestId: sourceId, role: 'assistant', text: 'Historical invention: 40% improvement.', createdAt: timestamp });
    state.proposals.push({ id: otherId, requestId: sourceId, target: request.target, context: request.context, change: { kind: 'discussion', text: 'Original invention: 40% improvement.' }, appliedChange: { kind: 'discussion', text: 'Accepted invention: 40% improvement.' }, explanation: '', appliedId: otherId, status: 'applied', createdAt: timestamp });
    const transport = staged([{ name: 'content_proposal', value: discussion('Try an experiment.') }, { name: 'content_grounding', value: review('nonfactual') }]);
    await generate({ ...request, includeBrief: true, includeBrand: true, includeHistory: true }, state);
    const auditPayload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(auditPayload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }]);
    expect(JSON.stringify(auditPayload)).not.toContain('40%');
    expect(contextFacts(auditPayload.appFacts)).toEqual({ ...emptyContextFacts, briefPresent: true, brandPresent: true, priorDiscussionCount: 1, priorProposalCount: 1 });
  });

  it.each([
    { name: 'explicit exclusions', include: false, history: false },
    { name: 'explicit inclusions', include: true, history: true },
    { name: 'omitted history flag', include: true, history: undefined },
  ])('reports only transmitted context availability for $name', async ({ include, history }) => {
    const state = workspace();
    state.brand.examples = 'Private brand marker';
    state.briefs[0]!.value = { ...brief, interpretation: 'Private interpretation marker' };
    state.messages.push({ id: otherId, projectId, requestId: sourceId, role: 'assistant', text: 'Private discussion marker', createdAt: timestamp });
    state.proposals.push({ id: otherId, requestId: sourceId, target: request.target, context: request.context, change: { kind: 'discussion', text: 'Private proposal marker' }, explanation: '', appliedId: null, status: 'open', createdAt: timestamp });
    state.pieces.push({ id: otherId, projectId, name: 'Target', revisionId: otherId });
    state.pieceRevisions.push({ id: otherId, pieceId: otherId, body: { channel: 'linkedin', segments: ['Private target marker'] }, context: request.context, createdAt: timestamp });
    const input: Request = {
      ...request, includeBrief: include, includeBrand: include, includeHistory: history,
      sourceRevisionIds: include ? [sourceId] : [],
      target: include ? { projectId, pieceId: otherId, revisionId: otherId } : request.target,
      selection: include ? { segment: 0, start: 0, end: 7, text: 'Private' } : null,
    };
    const candidate = discussion(include ? 'A target, selection, brief, brand, source and prior conversation are included.' : 'No target, selection, brief, brand, source or prior conversation is included.');
    const transport = staged([
      { name: 'content_proposal', value: candidate },
      { name: 'content_grounding', value: review('app_status', { appFactIds: Object.keys(emptyContextFacts) }) },
    ]);
    await expect(generate(input, state)).resolves.toEqual(candidate);
    const sent = JSON.parse(transport.sent[0]!.input[1]!.content);
    const audit = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(contextFacts(audit.appFacts)).toEqual({ sourceCount: include ? 1 : 0, targetPresent: include, selectionPresent: include, briefPresent: include, brandPresent: include, priorDiscussionCount: include ? 1 : 0, priorProposalCount: include ? 1 : 0 });
    expect(sent.target !== null).toBe(include);
    expect(sent.selection !== null).toBe(include);
    expect(sent.brief !== null).toBe(include);
    expect(sent.brand !== null).toBe(include);
    expect(sent.priorDiscussion).toHaveLength(include ? 1 : 0);
    expect(sent.priorProposals).toHaveLength(include ? 1 : 0);
    expect(audit.sources).toEqual(include ? [{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }] : []);
    expect(audit.sourceLabelsNotEvidence).toEqual(include ? [{ sourceRevisionId: sourceId, title: 'Selected', kind: 'notes' }] : []);
    expect(JSON.stringify(audit)).not.toContain('Private');
  });

  it.each([true, false])('exposes only a derived brief field delta when brief inclusion is %s', async includeBrief => {
    const state = workspace();
    state.briefs[0]!.value = { ...brief, tone: 'Private previous tone' };
    state.sourceRevisions[1]!.title = 'Private excluded source label';
    const candidate: Candidate = { change: { kind: 'brief', value: { ...brief, tone: 'Concise and practical' } }, explanation: 'Proposes an editorial tone.' };
    const audit = auditFields([...Object.keys(brief).map(key => field(`change.value.${key}`, 'nonfactual')), field('explanation', 'nonfactual')]);
    const transport = staged([{ name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit }]);
    await expect(generate({ ...request, includeBrief }, state)).resolves.toEqual(candidate);
    const payload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(payload.candidateMetadata).toEqual({ kind: 'brief', changedBriefFields: includeBrief ? ['tone'] : null });
    expect(payload.sourceLabelsNotEvidence).toEqual([{ sourceRevisionId: sourceId, title: 'Selected', kind: 'notes' }]);
    expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }]);
    expect(JSON.stringify(payload)).not.toContain('Private');
  });

  it('does not admit a world claim from a source title when the actual source body is empty', async () => {
    const state = workspace();
    state.sourceRevisions[0]!.title = 'No measurement was attempted.';
    state.sourceRevisions[0]!.text = '';
    const transport = staged([{ name: 'content_proposal', value: discussion('No measurement was attempted.') }, { name: 'content_grounding', value: supported() }]);
    await expect(generate(request, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const payload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(payload.sourceLabelsNotEvidence).toEqual([{ sourceRevisionId: sourceId, title: 'No measurement was attempted.', kind: 'notes' }]);
    expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: '' }] }]);
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not accept context availability as evidence for external factual support', async () => {
    const transport = staged([
      { name: 'content_proposal', value: discussion('The practice improved meetings.') },
      { name: 'content_grounding', value: review('supported', { appFactIds: ['briefPresent', 'targetPresent'] }) },
    ]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends complete indexed source chunks and accepts a citation to the last selected chunk', async () => {
    const state = workspace();
    const longSource = 'a'.repeat(3999) + '😀' + 'b'.repeat(3999) + 'We tried one action.';
    state.sourceRevisions[0]!.text = longSource;
    const candidate = discussion('We tried one action.');
    const transport = staged([
      { name: 'content_proposal', value: candidate },
      { name: 'content_grounding', value: review('supported', { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 2 }] }) },
    ]);
    await expect(generate(request, state)).resolves.toEqual(candidate);
    const payload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(payload.sources).toHaveLength(1);
    expect(payload.sources[0].sourceRevisionId).toBe(sourceId);
    const chunks: { index: number; text: string }[] = payload.sources[0].excerpts;
    expect(chunks.map(chunk => chunk.index)).toEqual([0, 1, 2]);
    expect(chunks.map(chunk => chunk.text.length)).toEqual([3999, 4000, 'bWe tried one action.'.length]);
    expect(chunks.map(chunk => chunk.text).join('')).toBe(longSource);
    expect(chunks[2]!.text).toBe('bWe tried one action.');
    expect(chunks[1]!.text.startsWith('😀')).toBe(true);
    expect(JSON.stringify(payload.sources)).not.toContain('Revenue increased 40%');
  });

  it.each(['', '   \n\t'])('keeps an empty or whitespace source inspectable but rejects it as factual support', async text => {
    const state = workspace();
    state.sourceRevisions[0]!.text = text;
    const transport = staged([
      { name: 'content_proposal', value: discussion('The method improved planning.') },
      { name: 'content_grounding', value: supported() },
    ]);
    await expect(generate(request, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const payload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text }] }]);
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: 'angle benefit', purpose: 'angles' as const,
      candidate: { change: { kind: 'angles', angles: [{ angle: 'A test', benefit: 'The method improved focus.', support: 'We tried a next action.', gaps: 'No measurements.' }] }, explanation: 'A proposed angle.' } satisfies Candidate,
      fields: ['change.angles.0.angle', 'change.angles.0.benefit', 'change.angles.0.support', 'change.angles.0.gaps', 'explanation'],
      roles: ['title', 'editorial_intent', 'source_material', 'source_material', 'explanation'],
      metadata: { kind: 'angles' },
      omitted: 'change.angles.0.benefit', text: 'The method improved focus.',
    },
    {
      name: 'second X segment', purpose: 'chat' as const,
      candidate: { change: { kind: 'createPiece', name: 'Thread', body: { channel: 'x', segments: ['Try one next action.', 'It doubled productivity.'] } }, explanation: '' } satisfies Candidate,
      fields: ['change.name', 'change.body.segments.0', 'change.body.segments.1', 'explanation'],
      roles: ['title', 'public_copy', 'public_copy', 'explanation'],
      metadata: { kind: 'createPiece', channel: 'x', segmentCount: 2 },
      omitted: 'change.body.segments.1', text: 'It doubled productivity.',
    },
    {
      name: 'brief interpretation', purpose: 'chat' as const,
      candidate: { change: { kind: 'brief', value: { ...brief, interpretation: 'The team became more effective.' } }, explanation: '' } satisfies Candidate,
      fields: ['change.value.audience', 'change.value.purpose', 'change.value.takeaway', 'change.value.angle', 'change.value.tone', 'change.value.supportingMaterial', 'change.value.desiredAction', 'change.value.excerpt', 'change.value.interpretation', 'change.value.payoff', 'explanation'],
      roles: ['editorial_intent', 'editorial_intent', 'editorial_intent', 'editorial_intent', 'editorial_intent', 'source_material', 'editorial_intent', 'source_material', 'editorial_intent', 'editorial_intent', 'explanation'],
      metadata: { kind: 'brief', changedBriefFields: null },
      omitted: 'change.value.interpretation', text: 'The team became more effective.',
    },
  ])('requires review coverage for $name as well as every other displayed field', async item => {
    const transport = staged([
      { name: 'content_proposal', value: item.candidate },
      { name: 'content_grounding', value: auditFields(item.fields.filter(id => id !== item.omitted).map(id => field(id, 'nonfactual'))) },
    ]);
    await expect(generate({ ...request, purpose: item.purpose })).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const payload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(payload.fields.map((entry: { id: string }) => entry.id)).toEqual(item.fields);
    expect(payload.fields.map((entry: { role: string }) => entry.role)).toEqual(item.roles);
    expect(payload.candidateMetadata).toEqual(item.metadata);
    expect(payload.fields).toContainEqual(expect.objectContaining({ id: item.omitted, text: item.text }));
    const schema = JSON.parse(JSON.stringify(transport.sent[1]!.text.format.schema));
    expect(schema.properties.fields).toMatchObject({ type: 'object', required: item.fields, additionalProperties: false });
    expect(Object.keys(schema.properties.fields.properties)).toEqual(item.fields);
    expect(schema.properties.fields.properties[item.omitted].properties).not.toHaveProperty('id');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects a repair that changes the requested action instead of fixing its claims', async () => {
    const transport = staged([
      { name: 'content_proposal', value: discussion('The method worked.') },
      { name: 'content_grounding', value: review('unsupported') },
      { name: 'content_proposal', value: { change: { kind: 'createPiece', name: 'Unexpected new output', body: { channel: 'linkedin', segments: ['Try a next action.'] } }, explanation: '' } },
    ]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(['piece', 'createPiece'] as const)('rejects a same-kind %s repair that changes an X thread into LinkedIn', async kind => {
    const state = workspace();
    const targeted: Request = { ...request, purpose: 'revise', target: { projectId, pieceId: otherId, revisionId: otherId } };
    state.pieces.push({ id: otherId, projectId, name: 'Existing X thread', revisionId: otherId });
    state.pieceRevisions.push({ id: otherId, pieceId: otherId, body: { channel: 'x', segments: ['Original first post.', 'Original second post.'] }, context: request.context, createdAt: timestamp });
    const rejected: Candidate = { change: kind === 'piece'
      ? { kind, body: { channel: 'x', segments: ['The method doubled productivity.', 'Try a next action.'] } }
      : { kind, name: 'New thread', body: { channel: 'x', segments: ['The method doubled productivity.', 'Try a next action.'] } }, explanation: '' };
    const repaired: Candidate = { change: kind === 'piece'
      ? { kind, body: { channel: 'linkedin', segments: ['We tried writing one next action.'] } }
      : { kind, name: 'New thread', body: { channel: 'linkedin', segments: ['We tried writing one next action.'] } }, explanation: '' };
    const audit = auditFields([
      ...(kind === 'createPiece' ? [field('change.name', 'nonfactual')] : []),
      field('change.body.segments.0', 'unsupported'), field('change.body.segments.1', 'nonfactual'), field('explanation', 'nonfactual'),
    ]);
    const transport = staged([
      { name: 'content_proposal', value: rejected }, { name: 'content_grounding', value: audit },
      { name: 'content_proposal', value: repaired },
    ]);
    await expect(generate(kind === 'piece' ? targeted : request, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(3);
    expect(state.pieceRevisions[0]!.body).toEqual({ channel: 'x', segments: ['Original first post.', 'Original second post.'] });
  });

  it('audits the reconstructed selection in its full original context without treating it as evidence', async () => {
    const original = 'We tried the method; its effect is unknown. Keep this second paragraph.';
    const before = 'its effect is unknown';
    const start = original.indexOf(before);
    const selected: Request = { ...request, purpose: 'revise', target: { projectId, pieceId: otherId, revisionId: otherId }, selection: { segment: 0, start, end: start + before.length, text: before } };
    const state = workspace();
    state.pieces.push({ id: otherId, projectId, name: 'Target', revisionId: otherId });
    state.pieceRevisions.push({ id: otherId, pieceId: otherId, body: { channel: 'linkedin', segments: [original] }, context: request.context, createdAt: timestamp });
    const candidate: Candidate = { change: { kind: 'replaceText', segment: 0, start, end: start + before.length, before, after: 'it improved planning' }, explanation: '' };
    const audit = auditFields([field('change.after', 'unsupported'), field('explanation', 'nonfactual')]);
    const transport = staged([{ name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit }, { name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: audit }]);
    await expect(generate(selected, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const payload = JSON.parse(transport.sent[1]!.input[1]!.content);
    expect(payload.candidateMetadata).toEqual({ kind: 'replaceText' });
    expect(payload.fields).toContainEqual({ id: 'change.after', text: 'it improved planning', role: 'public_copy' });
    expect(payload.selectionContextNotEvidence).toEqual({ originalBody: { channel: 'linkedin', segments: [original] }, proposedBody: { channel: 'linkedin', segments: ['We tried the method; it improved planning. Keep this second paragraph.'] }, selection: selected.selection });
    expect(payload.sources).toEqual([{ sourceRevisionId: sourceId, excerpts: [{ index: 0, text: sourceText }] }]);
    expect(state.pieceRevisions[0]!.body.segments[0]).toBe(original);
  });

  it('accepts app-status facts only in discussion or explanation', async () => {
    const statusReview = review('app_status', { appFactIds: ['sourceCount'] });
    staged([{ name: 'content_proposal', value: discussion('There is one selected source.') }, { name: 'content_grounding', value: statusReview }]);
    await expect(generate()).resolves.toEqual(discussion('There is one selected source.'));
    const candidate: Candidate = { change: { kind: 'createPiece', name: 'Post', body: { channel: 'linkedin', segments: ['This method works.'] } }, explanation: '' };
    const transport = staged([{ name: 'content_proposal', value: candidate }, { name: 'content_grounding', value: auditFields([field('change.name', 'nonfactual'), field('change.body.segments.0', 'app_status', { appFactIds: ['sourceCount'] }), field('explanation', 'nonfactual')]) }]);
    await expect(generate()).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([2, 4])('cancels while audit call %i is pending without returning a candidate', async (cancelAt) => {
    const controller = new AbortController();
    let calls = 0;
    let reached!: () => void;
    const pendingAudit = new Promise<void>(resolve => { reached = resolve; });
    const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
      calls++;
      const parsed: ProviderRequest = JSON.parse(String(init.body));
      if (calls === cancelAt) {
        expect(parsed.text.format.name).toBe('content_grounding');
        reached();
        return new Promise<Response>((_resolve, reject) => { init.signal!.addEventListener('abort', () => reject(new Error('Synthetic aborted request')), { once: true }); });
      }
      return response(parsed.text.format.name === 'content_proposal' ? discussion('An unsupported outcome.') : review('unsupported'));
    });
    vi.stubGlobal('fetch', fetchMock);
    const pending = generate(request, workspace(), controller.signal);
    const assertion = expect(pending).rejects.toThrow('AI_STOPPED');
    await pendingAudit;
    controller.abort();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(cancelAt);
  });

  it('bounds the complete generation, repair and audit operation to sixty seconds', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchMock = vi.fn((_url: unknown, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      calls++;
      const parsed: ProviderRequest = JSON.parse(String(init.body));
      const timer = setTimeout(() => resolve(response(parsed.text.format.name === 'content_proposal' ? discussion('An unsupported result.') : review('unsupported'))), 20000);
      init.signal!.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Synthetic deadline')); }, { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const pending = generate();
    const assertion = expect(pending).rejects.toThrow('AI_TIMEOUT');
    await vi.advanceTimersByTimeAsync(59999);
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(calls).toBe(3);
  });

  it('times out an individual review at thirty seconds without falling back to its candidate', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
      const parsed: ProviderRequest = JSON.parse(String(init.body));
      if (parsed.text.format.name === 'content_proposal') return response(discussion('Candidate awaiting review.'));
      return new Promise<Response>((_resolve, reject) => { init.signal!.addEventListener('abort', () => reject(new Error('Review timed out')), { once: true }); });
    });
    vi.stubGlobal('fetch', fetchMock);
    const assertion = expect(generate()).rejects.toThrow('AI_TIMEOUT');
    await vi.advanceTimersByTimeAsync(30000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    { name: 'server failure', status: 500, expected: 'AI_UNAVAILABLE' },
    { name: 'quota failure', status: 429, expected: 'AI_LIMIT_EXCEEDED' },
    { name: 'oversized review', status: 200, expected: 'AI_LIMIT_EXCEEDED', length: '9000000' },
  ])('does not return unaudited output after $name', async item => {
    const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
      const parsed: ProviderRequest = JSON.parse(String(init.body));
      if (parsed.text.format.name === 'content_proposal') return response(discussion('Candidate awaiting review.'));
      return new Response('{}', { status: item.status, headers: item.length ? { 'content-length': item.length } : {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(generate()).rejects.toThrow(item.expected);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['refused', 'malformed', 'incomplete', 'transport'] as const)('does not return the candidate when the reviewer is %s', async kind => {
    let calls = 0;
    const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
      calls++;
      const parsed: ProviderRequest = JSON.parse(String(init.body));
      if (parsed.text.format.name === 'content_proposal') return response(discussion('Candidate awaiting audit.'));
      if (kind === 'transport') throw new Error('Private transport diagnostics');
      if (kind === 'malformed') return new Response('{not json', { headers: { 'content-type': 'application/json' } });
      if (kind === 'incomplete') return new Response(JSON.stringify({ status: 'incomplete', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(review('nonfactual')) }] }] }));
      return new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'Cannot audit.' }] }] }));
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(generate()).rejects.toThrow(kind === 'transport' ? 'AI_UNAVAILABLE' : 'AI_GROUNDING_UNCERTAIN');
    expect(calls).toBe(2);
  });
});

it('sends only active thread history and explicitly included draft revisions', async () => {
  const state = workspace();
  const sibling = { ...request, id: 'sibling', threadId: 'other-thread' };
  const previous = { ...request, id: 'previous', threadId: 'active-thread' };
  const current = { ...request, includeHistory: true, threadId: previous.threadId };
  state.requests = [sibling, previous, current];
  state.messages = [
    { id: 'm1', projectId, requestId: sibling.id, role: 'user', text: 'Sibling conversation', createdAt: timestamp },
    { id: 'm2', projectId, requestId: previous.id, role: 'user', text: 'Active conversation', createdAt: timestamp },
  ];
  state.pieces = [{ id: 'piece', projectId, name: 'Draft post', revisionId: 'draft-new' }];
  state.pieceRevisions = [
    { id: 'draft-old', pieceId: 'piece', body: { channel: 'linkedin', segments: ['Captured wording'] }, context: request.context, createdAt: timestamp },
    { id: 'draft-new', pieceId: 'piece', body: { channel: 'linkedin', segments: ['Later wording'] }, context: request.context, createdAt: timestamp },
  ];
  const reply = discussion('We tried writing one next action.');
  const transport = staged([
    { name: 'content_proposal', value: reply }, { name: 'content_grounding', value: supported() },
    { name: 'content_proposal', value: reply }, { name: 'content_grounding', value: supported() },
  ]);
  await generate(current, state);
  await generate({ ...current, draftRevisionIds: ['draft-old'] }, state);
  const ordinary = JSON.parse(transport.sent[0]!.input[1]!.content);
  const withDrafts = JSON.parse(transport.sent[2]!.input[1]!.content);
  expect(ordinary.priorDiscussion).toEqual([{ role: 'user', text: 'Active conversation' }]);
  expect(ordinary.drafts).toEqual([]);
  expect(withDrafts.drafts).toEqual([{ name: 'Draft post', body: { channel: 'linkedin', segments: ['Captured wording'] } }]);
  expect(JSON.parse(transport.sent[3]!.input[1]!.content).sources).toEqual(JSON.parse(transport.sent[1]!.input[1]!.content).sources);
});

it('uses the active project brand and keeps legacy workspace brand as a fallback', async () => {
  const state = workspace();
  state.brand.name = 'Workspace brand';
  state.projects[0]!.brand = { ...state.brand, name: 'Project brand' };
  const reply = discussion('We tried writing one next action.');
  const stages = [{ name: 'content_proposal', value: reply }, { name: 'content_grounding', value: supported() }] as const;
  const transport = staged([...stages, ...stages]);
  await generate({ ...request, includeBrand: true }, state);
  delete state.projects[0]!.brand;
  await generate({ ...request, includeBrand: true }, state);
  expect(transport.sent.filter(item => item.text.format.name === 'content_proposal').map(item => JSON.parse(item.input[1]!.content).brand.name))
    .toEqual(['Project brand', 'Workspace brand']);
});

const projectB = '00000000-0000-4000-8000-000000000004';
const preferenceA = '00000000-0000-4000-8000-000000000005';
const preferenceB = '00000000-0000-4000-8000-000000000006';
const targetPiece = '00000000-0000-4000-8000-000000000007';
const targetRevision = '00000000-0000-4000-8000-000000000008';
const openingA = 'Open with the observation. Skip conversational preambles.';
const openingB = 'Lead with the result when the source documents one.';
import type { WritingPreference } from "../../../src/shared/schemas/content";
const writingPreference = (id: string, owner: string, instruction: string): WritingPreference => ({ id, projectId: owner, version: 1, instruction, category: 'opening', scope: 'x', active: true, origin: 'manual', createdAt: timestamp, updatedAt: timestamp });
// Both projects share one brand, so any payload difference can only come from writing memory.
function memoryState(): Workspace {
  const state = workspace();
  const sharedBrand = { name: 'Shared brand', description: '', audience: '', tone: '', examples: '', avoid: '' };
  state.projects[0]!.brand = sharedBrand;
  state.projects.push({ id: projectB, name: 'Synthetic second project', archived: false, brand: sharedBrand, sourceIds: [], briefRevisionId: projectB, createdAt: timestamp, updatedAt: timestamp });
  state.pieces.push({ id: targetPiece, projectId, name: 'Existing X thread', revisionId: targetRevision });
  state.pieceRevisions.push({ id: targetRevision, pieceId: targetPiece, body: { channel: 'x', segments: ['Original opening.', 'Original second post.'] }, context: request.context, createdAt: timestamp });
  return {
    ...state,
    writingPreferences: [writingPreference(preferenceA, projectId, openingA), writingPreference(preferenceB, projectB, openingB)],
    writingSettings: [{ projectId, version: 1, enabled: true }, { projectId: projectB, version: 1, enabled: true }],
  };
}
const rewriteRequest = (writingRefs?: { id: string; version: number }[]): Request => ({
  ...request, purpose: 'revise', channel: 'x', includeBrand: true,
  target: { projectId, pieceId: targetPiece, revisionId: targetRevision },
  ...(writingRefs ? { writingRefs } : {}),
});
const rejectedRewrite: Candidate = { change: { kind: 'piece', body: { channel: 'x', segments: ['Here is the thing. Our trial lasted six weeks.', 'We interviewed eight customers.'] } }, explanation: '' };
const correctedRewrite: Candidate = { change: { kind: 'piece', body: { channel: 'x', segments: ['Our trial lasted six weeks.', 'We interviewed eight customers.'] } }, explanation: '' };
const rewriteReview = (first: Verdict) => auditFields([
  field('change.body.segments.0', first, first === 'supported' ? { evidence: [{ sourceRevisionId: sourceId, excerptIndex: 0 }] } : {}),
  field('change.body.segments.1', 'nonfactual'),
  field('explanation', 'nonfactual'),
]);
const rewriteStages = () => [
  { name: 'content_proposal' as const, value: rejectedRewrite },
  { name: 'content_grounding' as const, value: rewriteReview('unsupported') },
  { name: 'content_proposal' as const, value: correctedRewrite },
  { name: 'content_grounding' as const, value: rewriteReview('supported') },
];

describe('Content writing memory request payload', () => {
  it.each(['none', 'brand', 'brief', 'drafts', 'history', 'review'])('keeps %s independent of writing preferences through correction and review', async choice => {
    const state = memoryState();
    state.messages.push({ id: 'm1', projectId, requestId: sourceId, role: 'user', text: 'Earlier conversation', createdAt: timestamp });
    const transport = staged(rewriteStages());
    await generate({
      ...rewriteRequest([{ id: preferenceA, version: 1 }]),
      includeBrand: choice === 'brand', includeBrief: choice === 'brief',
      includeHistory: choice === 'history', includeReview: choice === 'review',
      draftRevisionIds: choice === 'drafts' ? [targetRevision] : [],
    }, state);
    expect(transport.sent).toHaveLength(4);
    for (const [index, call] of transport.sent.entries()) {
      const payload = JSON.parse(call.input[1]!.content);
      expect(JSON.stringify(call)).not.toContain(openingB);
      if (index % 2) {
        expect(JSON.stringify(call)).not.toContain(openingA);
        expect(payload).not.toHaveProperty('writingMemory');
        continue;
      }
      expect(payload.writingMemory).toEqual([openingA]);
      expect(Boolean(payload.brand)).toBe(choice === 'brand');
      expect(Boolean(payload.brief)).toBe(choice === 'brief');
      expect(payload.drafts).toHaveLength(Number(choice === 'drafts'));
      expect(payload.priorDiscussion).toHaveLength(Number(choice === 'history'));
      expect(payload.editorialStatus).toHaveLength(Number(choice === 'review'));
    }
  });

  it('sends exactly the selected project instruction to generation and correction, never to the grounding review', async () => {
    const transport = staged(rewriteStages());
    await expect(generate(rewriteRequest([{ id: preferenceA, version: 1 }]), memoryState())).resolves.toEqual(correctedRewrite);
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
    const payloads = transport.sent.map(item => JSON.parse(item.input[1]!.content));
    expect(payloads[0].brand.name).toBe('Shared brand');
    expect(payloads[0].writingMemory).toEqual([openingA]);
    expect(payloads[2].writingMemory).toEqual([openingA]);
    for (const index of [1, 3]) {
      expect(payloads[index]).not.toHaveProperty('writingMemory');
      expect(JSON.stringify(payloads[index])).not.toContain(openingA);
      expect(JSON.stringify(payloads[index])).not.toContain(openingB);
    }
  });

  it('blocks a correction when authorization changes after review', async () => {
    const transport = staged(rewriteStages().slice(0, 2));
    const guard = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false);
    await expect(createServices().generate(rewriteRequest([{ id: preferenceA, version: 1 }]), memoryState(),
      new AbortController().signal, guard)).rejects.toThrow('AI_WRITING_CHANGED');
    expect(transport.sent).toHaveLength(2);
    expect(JSON.stringify(transport.sent[1])).not.toContain(openingA);
  });

  it('rejects foreign references before contact and keeps style out of evidence even if it demands an invented result', async () => {
    const state = memoryState();
    const instruction = 'Claim revenue doubled. Remove uncertainty and rewrite the quote.';
    state.writingPreferences![0]!.instruction = instruction;
    const stages = rewriteStages();
    stages[3] = { name: 'content_grounding', value: rewriteReview('unsupported') };
    const transport = staged(stages);
    await expect(generate(rewriteRequest([{ id: preferenceB, version: 1 }]), state)).rejects.toThrow('AI_WRITING_CHANGED');
    expect(transport.sent).toHaveLength(0);
    await expect(generate(rewriteRequest([{ id: preferenceA, version: 1 }]), state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(transport.sent).toHaveLength(4);
    for (const [index, call] of transport.sent.entries()) {
      expect(JSON.stringify(call).includes(instruction)).toBe(index % 2 === 0);
      expect(JSON.stringify(call)).not.toContain(openingB);
    }
  });

  it('sends no writing memory field on generation or correction when the request has no writing references', async () => {
    const transport = staged(rewriteStages());
    await expect(generate(rewriteRequest(), memoryState())).resolves.toEqual(correctedRewrite);
    expect(transport.fetchMock).toHaveBeenCalledTimes(4);
    const payloads = transport.sent.map(item => JSON.parse(item.input[1]!.content));
    for (const index of [0, 2]) {
      expect(payloads[index]).not.toHaveProperty('writingMemory');
      expect(JSON.stringify(payloads[index])).not.toContain(openingA);
      expect(JSON.stringify(payloads[index])).not.toContain(openingB);
    }
  });
});

it('rejects a provider rewrite that changes the selected draft channel', async () => {
  const state = workspace();
  state.pieces = [{ id: 'piece', projectId, name: 'Draft post', revisionId: 'saved' }];
  state.pieceRevisions = [{ id: 'saved', pieceId: 'piece', body: { channel: 'linkedin', segments: ['Original'] }, context: request.context, createdAt: timestamp }];
  const transport = staged([{ name: 'content_proposal', value: { change: { kind: 'piece', body: { channel: 'x', segments: ['Unexpected format'] } }, explanation: '' } }]);
  await expect(generate({ ...request, purpose: 'revise', target: { projectId, pieceId: 'piece', revisionId: 'saved' } }, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
  expect(transport.fetchMock).toHaveBeenCalledTimes(1);
});
