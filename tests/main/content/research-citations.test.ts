import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServices as createServicesInternal } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { Change, Request, Workspace } from '../../../src/shared/schemas/content';
import {
  deriveCitations,
  evidenceChunk,
  evidenceExcerpts,
  evidenceRange,
  maxCitations,
  providerSource,
  retainedCitations,
  validCitation,
  validMessageCitations,
} from '../../../src/electron-main/features/content/research-citations';

type Revision = Workspace['sourceRevisions'][number];
const at = '2026-11-15T00:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const digest = 'a'.repeat(64);
const report = 'https://example.com/report?edition=2';
const sourceId = id(1);
const revisionId = id(2);
const projectId = id(3);
const requestId = id(4);
const webText = 'Alpha claim.\n\nBeta claim.';
const passages = [
  { id: id(10), ordinal: 0, start: 0, end: 12 },
  { id: id(11), ordinal: 1, start: 14, end: 25 },
];

function webRevision(text = webText, method: 'retrieved' | 'pasted' = 'retrieved'): Revision {
  const common = { id: revisionId, sourceId, title: 'Report', kind: 'research' as const, text, reference: report, tags: ['saved'], createdAt: at };
  if (method === 'pasted') return { ...common, web: { method, metadataOrigin: 'creator', captureId: id(90), savedAt: at, digest, passages, title: 'Report', byline: null, date: null, finalUrl: report, coverage: 'selection' } };
  return {
    ...common,
    web: {
      method, metadataOrigin: 'publisher', captureId: id(90), savedAt: at, digest, passages,
      title: 'Report', byline: 'A. Writer', date: '2026-11-01', finalUrl: report, requestedUrl: report,
      retrievedAt: at, extractorVersion: '1.0.0', coverage: 'extracted', limitations: 'Extracted article text only.', selection: null,
    },
  };
}
const importedRevision = (text: string, importedTexts: string[]): Revision => ({
  id: revisionId, sourceId, title: 'Recording', kind: 'transcript', text, reference: '', tags: [], createdAt: at,
  imported: {
    runId: id(80), origin: 'automatic', coverage: 'complete', limitations: 'Automatically generated.',
    passages: importedTexts.map((item, index) => ({ id: id(20 + index), text: item, startSeconds: index, endSeconds: index + 1, speaker: '', uncertain: false, page: null })),
  },
});
const plainRevision = (text: string): Revision => ({ id: revisionId, sourceId, title: 'Notes', kind: 'notes', text, reference: '', tags: [], createdAt: at });
const excerptRevision = (text: string): Revision => ({ ...plainRevision(text), provenance: { ideaId: id(70), referenceId: id(71), sourceId: id(72), sourceRevisionId: id(73), excerpt: text } });

describe('reviewed answer citations', () => {
  it('keeps evidence chunks and citation ranges on identical boundaries', () => {
    const text = 'a'.repeat(evidenceChunk - 1) + '😀' + 'b'.repeat(evidenceChunk - 1) + 'tail';
    const revision = plainRevision(text);
    const chunks = evidenceExcerpts(text);
    expect(chunks.map(chunk => chunk.index)).toEqual([0, 1, 2]);
    expect(chunks.map(chunk => chunk.text).join('')).toBe(text);
    expect(evidenceRange(revision, 0)).toEqual({ start: 0, end: evidenceChunk - 1 });
    expect(evidenceRange(revision, 1)).toEqual({ start: evidenceChunk - 1, end: evidenceChunk * 2 - 1 });
    expect(evidenceRange(revision, 2)).toEqual({ start: evidenceChunk * 2 - 1, end: text.length });
    expect(evidenceRange(revision, 3)).toBeNull();
    expect(evidenceRange(revision, -1)).toBeNull();
    expect(evidenceRange(revision, 1.5)).toBeNull();
  });

  it('maps reviewer indices to exact web passages', () => {
    const revision = webRevision();
    expect(deriveCitations([revision], [{ sourceRevisionId: revisionId, excerptIndex: 0 }, { sourceRevisionId: revisionId, excerptIndex: 1 }])).toEqual([
      { sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 12 },
      { sourceRevisionId: revisionId, passageId: id(11), start: 14, end: 25 },
    ]);
  });

  it('derives passage offsets for imported and unpassaged revisions without inventing ranges', () => {
    const imported = importedRevision('One sentence.\n\nTwo sentence.', ['One sentence.', 'Two sentence.']);
    expect(deriveCitations([imported], [{ sourceRevisionId: revisionId, excerptIndex: 0 }])).toEqual([
      { sourceRevisionId: revisionId, passageId: id(20), start: 0, end: 13 },
      { sourceRevisionId: revisionId, passageId: id(21), start: 15, end: 28 },
    ]);
    const plain = plainRevision('Only selected words.');
    expect(deriveCitations([plain], [{ sourceRevisionId: revisionId, excerptIndex: 0 }])).toEqual([
      { sourceRevisionId: revisionId, passageId: null, start: 0, end: plain.text.length },
    ]);
    expect(() => deriveCitations([plain], [{ sourceRevisionId: id(99), excerptIndex: 0 }])).toThrow();
    expect(() => deriveCitations([plain], [{ sourceRevisionId: revisionId, excerptIndex: 7 }])).toThrow();
  });

  it('rejects malformed ranges, deduplicates citations and keeps deterministic order', () => {
    const revision = webRevision();
    const kept = retainedCitations([revision], [
      { sourceRevisionId: revisionId, passageId: id(11), start: 14, end: 25 },
      { sourceRevisionId: revisionId, passageId: id(11), start: 14, end: 25 },
      { sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 12 },
    ]);
    for (const invalid of [
      { sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 99 },
      { sourceRevisionId: revisionId, passageId: id(10), start: 10, end: 14 },
      { sourceRevisionId: revisionId, passageId: null, start: 3, end: 3 },
      { sourceRevisionId: id(99), passageId: null, start: 0, end: 4 },
    ]) expect(() => retainedCitations([revision], [invalid])).toThrow();
    expect(kept).toEqual([
      { sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 12 },
      { sourceRevisionId: revisionId, passageId: id(11), start: 14, end: 25 },
    ]);
    expect(retainedCitations([revision], Array.from({ length: 90 }, () => ({ sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 12 })))).toHaveLength(1);
    expect(maxCitations).toBe(300);
  });

  it('rejects a citation range that splits a surrogate pair', () => {
    const revision = plainRevision('😀 emoji');
    expect(validCitation({ sourceRevisionId: revisionId, passageId: null, start: 0, end: 2 }, revision)).toBe(true);
    expect(validCitation({ sourceRevisionId: revisionId, passageId: null, start: 1, end: 3 }, revision)).toBe(false);
    expect(validCitation({ sourceRevisionId: revisionId, passageId: null, start: 0, end: 0 }, revision)).toBe(false);
  });

  it('validates historical citations without requiring the source to stay linked', () => {
    const revision = webRevision();
    const revisions = [revision];
    const citations = [
      { sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 12 },
      { sourceRevisionId: revisionId, passageId: id(11), start: 14, end: 25 },
    ];
    expect(validMessageCitations({ role: 'assistant', text: 'Answer', citations }, revisions)).toBe(true);
    expect(validMessageCitations({ role: 'assistant', text: 'Answer' }, revisions)).toBe(true);
    expect(validMessageCitations({ role: 'user', text: 'Question', citations }, revisions)).toBe(false);
    expect(validMessageCitations({ role: 'assistant', text: 'Answer', citations: [{ sourceRevisionId: revisionId, passageId: id(11), start: 0, end: 12 }] }, revisions)).toBe(false);
    expect(validMessageCitations({ role: 'assistant', text: 'Answer', citations: [{ sourceRevisionId: id(99), passageId: null, start: 0, end: 12 }] }, revisions)).toBe(false);
    expect(validMessageCitations({ role: 'assistant', text: 'Answer', citations: [citations[0]!, citations[0]!] }, revisions)).toBe(false);
    expect(validMessageCitations({ role: 'assistant', text: 'Answer', citations: Array.from({ length: maxCitations + 1 }, (_, index) => ({ sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 1 + index * 0 })) }, revisions)).toBe(false);
  });

  it.each(['retrieved', 'pasted'] as const)('keeps web addresses, capture identity and private metadata away from the %s provider payload', method => {
    const revision = webRevision(webText, method);
    const payload = providerSource(revision);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('https://');
    expect(serialized).not.toContain(id(90));
    expect(serialized).not.toContain('A. Writer');
    expect(serialized).not.toContain(digest);
    expect(serialized).not.toContain('"saved"');
    expect(payload).toEqual({
      sourceRevisionId: revisionId, title: 'Report', kind: 'research', text: webText,
      web: { method, coverage: method === 'retrieved' ? 'extracted' : 'selection', limitations: method === 'retrieved' ? 'Extracted article text only.' : 'Creator supplied' },
    });
  });

  it('marks an Idea excerpt as selected context without sending its provenance identifiers', () => {
    const revision = excerptRevision('Clipped words only.');
    const payload = providerSource(revision);
    expect(payload).toEqual({ sourceRevisionId: revisionId, title: 'Notes', kind: 'notes', text: 'Clipped words only.', selectedExcerpt: true });
    expect(JSON.stringify(payload)).not.toContain(id(70));
  });
});

const env = { ...process.env };
function createServices() {
  const handle: ResourceHandle<'content.account'> = { [resourceHandleBrand]: { resource: 'content.account', invariant: v => v }, read: async () => null, replace: async () => {} };
  return createServicesInternal(createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }));
}
const brief = { audience: '', purpose: '', takeaway: '', angle: '', tone: '', supportingMaterial: '', desiredAction: '', excerpt: '', interpretation: '', payoff: '' };
const request: Request = {
  id: requestId, retryOf: null, target: { projectId, pieceId: null, revisionId: null },
  context: { briefRevisionId: projectId, sourceRevisionIds: [revisionId] }, sourceRevisionIds: [revisionId],
  includeBrief: false, includeBrand: false, includeHistory: false, includeReview: false,
  purpose: 'chat', prompt: 'Compare the two claims without inventing anything.', channel: 'linkedin',
  selection: null, status: 'running', error: '', createdAt: at,
};
function workspace(revisions: Revision[] = [webRevision()]): Workspace {
  return {
    schemaVersion: 1, revision: 0,
    brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
    projects: [{ id: projectId, name: 'Research', archived: false, sourceIds: [sourceId], briefRevisionId: projectId, createdAt: at, updatedAt: at }],
    sources: [{ id: sourceId, revisionId }],
    sourceRevisions: revisions,
    briefs: [{ id: projectId, projectId, value: brief, sourceRevisionIds: [revisionId], createdAt: at }],
    pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [],
  };
}
type Verdict = 'supported' | 'nonfactual' | 'app_status' | 'unsupported';
type Field = { id: string; claimChecks: { assertion: string; classification: 'entailed' | 'not_entailed' | 'uncertain'; counterexample: string }[]; verdict: Verdict; evidence: { sourceRevisionId: string; excerptIndex: number }[]; appFactIds: string[]; reason: string };
const field = (fieldId: string, verdict: Verdict, extra: Partial<Field> = {}): Field => ({ id: fieldId, claimChecks: verdict === 'supported' ? [{ assertion: 'Alpha claim.', classification: 'entailed', counterexample: '' }] : [], verdict, evidence: [], appFactIds: [], reason: 'Synthetic review', ...extra });
const audit = (fields: Field[]) => ({ fields: Object.fromEntries(fields.map(({ id: fieldId, ...verdict }) => [fieldId, verdict])) });
const discussion = (text: string): { change: Change; explanation: string } => ({ change: { kind: 'discussion', text }, explanation: '' });
const response = (data: unknown) => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] }), { headers: { 'content-type': 'application/json' } });
function staged(stages: { name: 'content_proposal' | 'content_grounding'; value: unknown }[]) {
  const sent: { text: { format: { name: string } }; input: { role: string; content: string }[] }[] = [];
  const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
    const parsed = JSON.parse(String(init.body));
    sent.push(parsed);
    const stage = stages[sent.length - 1];
    expect(stage, 'the provider must not be called beyond the admitted review stages').toBeDefined();
    expect(parsed.text.format.name).toBe(stage!.name);
    return response(stage!.value);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}
const payload = (entry: { input: { content: string }[] }) => JSON.parse(entry.input[1]!.content);

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-review-key');
  vi.stubEnv('CONTENT_SUPABASE_URL', '');
  vi.stubEnv('CONTENT_SUPABASE_ANON_KEY', '');
  vi.stubEnv('CONTENT_OPENAI_MODEL', 'synthetic-test-model');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); process.env = { ...env }; });

describe('Chat citations from reviewed evidence', () => {
  it('checks encoded bytes before sending a large selection to the provider', async () => {
    const services = createServices();
    const transport = staged([]);
    const large = plainRevision('報'.repeat(45000));
    await expect(services.generate(request, workspace([large]), new AbortController().signal)).rejects.toThrow('AI_LIMIT_EXCEEDED');
    expect(transport.fetchMock).not.toHaveBeenCalled();
  });

  it('saves citations for the exact reviewed chunks of the answer on the matching generation result', async () => {
    const services = createServices();
    const candidate = discussion('Alpha claim.');
    const transport = staged([
      { name: 'content_proposal', value: candidate },
      { name: 'content_grounding', value: audit([field('change.text', 'supported', { evidence: [{ sourceRevisionId: revisionId, excerptIndex: 0 }] }), field('explanation', 'nonfactual')]) },
    ]);
    await expect(services.generate(request, workspace(), new AbortController().signal)).resolves.toEqual({ ...candidate, citations: [{ sourceRevisionId: revisionId, passageId: id(10), start: 0, end: 12 }] });
    expect(transport.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the reviewed provider payload free of web addresses and capture identity in every phase', async () => {
    const services = createServices();
    const transport = staged([
      { name: 'content_proposal', value: discussion('Alpha claim.') },
      { name: 'content_grounding', value: audit([field('change.text', 'supported', { evidence: [{ sourceRevisionId: revisionId, excerptIndex: 0 }] }), field('explanation', 'nonfactual')]) },
    ]);
    await services.generate(request, workspace(), new AbortController().signal);
    const proposalPayload = payload(transport.sent[0]!);
    expect(proposalPayload.sources).toEqual([{
      sourceRevisionId: revisionId, title: 'Report', kind: 'research', text: webText,
      web: { method: 'retrieved', coverage: 'extracted', limitations: 'Extracted article text only.' },
    }]);
    const reviewPayload = payload(transport.sent[1]!);
    expect(reviewPayload.sources).toEqual([{ sourceRevisionId: revisionId, web: providerSource(webRevision()).web, excerpts: [{ index: 0, text: 'Alpha claim.' }, { index: 1, text: 'Beta claim.' }] }]);
    for (const entry of transport.sent) {
      const serialized = JSON.stringify(payload(entry));
      expect(serialized).not.toContain('https://');
      expect(serialized).not.toContain('A. Writer');
      expect(serialized).not.toContain(digest);
      expect(serialized).not.toContain(id(90));
    }
  });

  it('saves no citation for an editorial answer that asserts no sourced fact', async () => {
    const services = createServices();
    const candidate = discussion('The sources do not establish which claim is correct.');
    staged([
      { name: 'content_proposal', value: candidate },
      { name: 'content_grounding', value: audit([field('change.text', 'nonfactual'), field('explanation', 'nonfactual')]) },
    ]);
    await expect(services.generate(request, workspace(), new AbortController().signal)).resolves.toEqual(candidate);
  });

  it('fails closed and cites nothing when the reviewer references a chunk it never received', async () => {
    const services = createServices();
    staged([
      { name: 'content_proposal', value: discussion('Alpha claim.') },
      { name: 'content_grounding', value: audit([field('change.text', 'supported', { evidence: [{ sourceRevisionId: revisionId, excerptIndex: 9 }] }), field('explanation', 'nonfactual')]) },
    ]);
    await expect(services.generate(request, workspace(), new AbortController().signal)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
  });

  it('fails closed when no selected source can support the answer', async () => {
    const services = createServices();
    staged([
      { name: 'content_proposal', value: discussion('Revenue increased 40%.') },
      { name: 'content_grounding', value: audit([field('change.text', 'supported', { evidence: [] }), field('explanation', 'nonfactual')]) },
    ]);
    await expect(services.generate({ ...request, sourceRevisionIds: [], context: { briefRevisionId: projectId, sourceRevisionIds: [] } }, workspace([]), new AbortController().signal)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
  });

  it('cites the explanation reviewer evidence when the saved message is the explanation', async () => {
    const services = createServices();
    const revision = plainRevision('Only selected words.');
    const candidate: { change: Change; explanation: string } = { change: { kind: 'brief', value: { ...brief, excerpt: 'Only selected words.' } }, explanation: 'Quotes the saved excerpt.' };
    const evidence = [{ sourceRevisionId: revisionId, excerptIndex: 0 }];
    staged([
      { name: 'content_proposal', value: candidate },
      { name: 'content_grounding', value: audit([...Object.keys(brief).map(key => field(`change.value.${key}`, key === 'excerpt' ? 'supported' : 'nonfactual', key === 'excerpt' ? { evidence } : {})), field('explanation', 'supported', { evidence })]) },
    ]);
    await expect(services.generate(request, workspace([revision]), new AbortController().signal)).resolves.toEqual({ ...candidate, citations: [{ sourceRevisionId: revisionId, passageId: null, start: 0, end: revision.text.length }] });
  });
});
