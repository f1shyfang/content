import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServices } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { IdeaChange, IdeaRequest, Workspace } from '../../../src/shared/schemas/content';

const originalEnv = { ...process.env };
afterEach(() => { process.env = { ...originalEnv }; vi.unstubAllGlobals(); vi.useRealTimers(); });
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-01-01T00:00:00.000Z';
const development = { audience: '', angle: '', benefit: '', takeaway: '', preferredFormat: '' as const };
const revision = { id: id(2), sourceId: id(3), title: 'Source', kind: 'notes' as const, text: 'private before SELECTED private after', reference: '', tags: [], createdAt: at };
const idea = { id: id(1), captureId: id(4), captureTitle: '', originalThought: 'editorial thought', version: 1, value: { title: '', notes: '', development, triage: 'captured' as const, starred: false, tags: [] }, archived: false, projectId: null, sources: [{ id: id(5), sourceId: id(3), sourceRevisionId: id(2), title: revision.title, kind: revision.kind, sourceText: revision.text, reference: '', excerpt: 'SELECTED', createdAt: at }], createdAt: at, updatedAt: at };
const state: Workspace = { schemaVersion: 1, revision: 0, brand: { name: 'hidden brand', description: '', audience: '', tone: '', examples: '', avoid: '' }, projects: [], sources: [{ id: id(3), revisionId: id(2) }], sourceRevisions: [revision, { ...revision, id: id(8), text: 'hidden source' }], briefs: [], pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [], ideas: [idea], ideaMessages: [{ id: id(6), ideaId: id(1), requestId: id(7), role: 'user', text: 'hidden history', createdAt: at }] };
const request: IdeaRequest = { id: id(9), retryOf: null, ideaId: id(1), ideaVersion: 1, sourceReferenceIds: [id(5)], sourceHeads: [{ sourceId: id(3), revisionId: id(2) }], includeHistory: false, purpose: 'chat', prompt: 'Explore', status: 'running', error: '', createdAt: at };
function service() {
  const handle: ResourceHandle<'content.account'> = { [resourceHandleBrand]: { resource: 'content.account', invariant: v => v }, read: async () => null, replace: async () => {} };
  return createServices(createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }));
}
const output = (value: unknown) => new Response(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] }] }), { status: 200 });
const verdict = { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: '' };
function mock(change: IdeaChange) {
  return vi.fn(async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.text.format.name === 'idea_proposal') return output({ change, explanation: 'A possibility to explore.' });
    const fields = JSON.parse(body.input[1].content).fields as Array<{ id: string }>;
    return output({ fields: Object.fromEntries(fields.map(field => [field.id, verdict])) });
  });
}

describe('idea assistance', () => {
  it('restricts evidence to the selected excerpt and leaves the workspace unchanged', async () => {
    process.env.OPENAI_API_KEY = 'test';
    const fetchMock = mock({ kind: 'discussion', text: 'Could this be explored?' }); vi.stubGlobal('fetch', fetchMock);
    const before = JSON.stringify(state);
    expect(await service().generateIdea!(request, state, new AbortController().signal)).toMatchObject({ change: { kind: 'discussion' } });
    expect(JSON.stringify(state)).toBe(before);
    const bodies = fetchMock.mock.calls.map(call => String(call[1].body)).join('\n');
    expect(bodies).toContain('SELECTED');
    for (const hidden of ['private before', 'private after', 'hidden history', 'hidden source', 'hidden brand']) expect(bodies).not.toContain(hidden);
    const review = JSON.parse(JSON.parse(String(fetchMock.mock.calls[1]![1].body)).input[1].content);
    expect(review.sources[0].excerpts).toEqual([{ index: 0, text: 'SELECTED' }]);
  });
  it.each<IdeaChange>([{ kind: 'note', text: 'A possible note' }, { kind: 'development', value: development }, { kind: 'angles', angles: [{ angle: 'Try this', benefit: 'Possible value', support: '', gaps: 'Needs evidence' }] }])('accepts and reviews $kind fields', async change => {
    process.env.OPENAI_API_KEY = 'test'; const fetchMock = mock(change); vi.stubGlobal('fetch', fetchMock);
    expect((await service().generateIdea!(request, state, new AbortController().signal)).change).toEqual(change);
    const fields = JSON.parse(JSON.parse(String(fetchMock.mock.calls[1]![1].body)).input[1].content).fields;
    expect(fields.length).toBeGreaterThan(1);
  });
  it('includes only idea-local history when requested', async () => {
    process.env.OPENAI_API_KEY = 'test';
    const fetchMock = mock({ kind: 'discussion', text: 'Consider a hypothesis.' }); vi.stubGlobal('fetch', fetchMock);
    const withOther: Workspace = { ...state, ideaMessages: [...(state.ideaMessages ?? []), { id: id(10), ideaId: id(11), requestId: id(7), role: 'user', text: 'other idea private', createdAt: at }] };
    await service().generateIdea!({ ...request, includeHistory: true }, withOther, new AbortController().signal);
    const bodies = fetchMock.mock.calls.map(call => String(call[1].body)).join('\n');
    expect(bodies).toContain('hidden history'); expect(bodies).not.toContain('other idea private');
  });
  it('restricts an angles request to angle proposals', async () => {
    process.env.OPENAI_API_KEY = 'test'; const fetchMock = mock({ kind: 'note', text: 'not an angle' }); vi.stubGlobal('fetch', fetchMock);
    await expect(service().generateIdea!({ ...request, purpose: 'angles' }, state, new AbortController().signal)).rejects.toThrow();
    const variants = JSON.parse(String(fetchMock.mock.calls[0]![1].body)).text.format.schema.properties.change.anyOf;
    expect(variants.map((variant: { properties: { kind: { enum: string[] } } }) => variant.properties.kind.enum[0])).toEqual(['angles']);
  });
  it('rejects stale snapshots and unavailable source material before contacting the provider', async () => {
    process.env.OPENAI_API_KEY = 'test'; const fetchMock = mock({ kind: 'discussion', text: '' }); vi.stubGlobal('fetch', fetchMock);
    for (const invalid of [{ ...request, ideaVersion: 2 }, { ...request, sourceHeads: [{ sourceId: id(3), revisionId: null }] }]) await expect(service().generateIdea!(invalid, state, new AbortController().signal)).rejects.toThrow('AI_UNAVAILABLE');
    await expect(service().generateIdea!(request, { ...state, sourceRevisions: [] }, new AbortController().signal)).rejects.toThrow('AI_UNAVAILABLE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('repairs an unsupported claim and reviews the correction', async () => {
    process.env.OPENAI_API_KEY = 'test'; let calls = 0;
    const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body)); calls++;
      if (body.text.format.name === 'idea_proposal') return output({ change: { kind: 'discussion', text: calls === 1 ? 'Unsupported claim' : 'Could we test it?' }, explanation: '' });
      const fields = JSON.parse(body.input[1].content).fields as Array<{ id: string }>;
      return output({ fields: Object.fromEntries(fields.map(field => [field.id, calls === 2 && field.id === 'change.text' ? { ...verdict, verdict: 'unsupported', reason: 'No evidence' } : verdict])) });
    }); vi.stubGlobal('fetch', fetchMock);
    expect((await service().generateIdea!(request, state, new AbortController().signal)).change).toEqual({ kind: 'discussion', text: 'Could we test it?' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it('fails closed on malformed review and rejects sourced verdicts without sources', async () => {
    process.env.OPENAI_API_KEY = 'test';
    const fetchMock = vi.fn().mockResolvedValueOnce(output({ change: { kind: 'discussion', text: 'Claim' }, explanation: '' })).mockResolvedValueOnce(output({ fields: {} })); vi.stubGlobal('fetch', fetchMock);
    await expect(service().generateIdea!(request, state, new AbortController().signal)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const noSources = { ...request, sourceReferenceIds: [], sourceHeads: [] };
    const invalidEvidence = vi.fn().mockResolvedValueOnce(output({ change: { kind: 'discussion', text: 'Claim' }, explanation: '' })).mockResolvedValueOnce(output({ fields: { 'change.text': { ...verdict, verdict: 'supported', claimChecks: [{ assertion: 'Claim', classification: 'entailed', counterexample: '' }], evidence: [{ sourceRevisionId: id(2), excerptIndex: 0 }] }, explanation: verdict } })); vi.stubGlobal('fetch', invalidEvidence);
    await expect(service().generateIdea!(noSources, state, new AbortController().signal)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    const good = mock({ kind: 'discussion', text: 'Perhaps test this?' }); vi.stubGlobal('fetch', good);
    await expect(service().generateIdea!(noSources, state, new AbortController().signal)).resolves.toMatchObject({ change: { kind: 'discussion' } });
  });
  it('does not permit app-status claims in an appended note', async () => {
    process.env.OPENAI_API_KEY = 'test';
    const fetchMock = vi.fn().mockResolvedValueOnce(output({ change: { kind: 'note', text: 'There is one source.' }, explanation: '' })).mockResolvedValueOnce(output({ fields: { 'change.text': { ...verdict, verdict: 'app_status', appFactIds: ['sourceCount'] }, explanation: verdict } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(service().generateIdea!(request, state, new AbortController().signal)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).input[0].content).toContain('only the new text to append');
  });
  it('honors cancellation', async () => {
    process.env.OPENAI_API_KEY = 'test'; vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('stopped'))))));
    const controller = new AbortController(); const pending = service().generateIdea!(request, state, controller.signal); controller.abort();
    await expect(pending).rejects.toThrow('AI_STOPPED');
  });
});
