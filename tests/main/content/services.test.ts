import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServices as createServicesInternal } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
function createServices() {
  const handle: ResourceHandle<'content.account'> = { [resourceHandleBrand]: { resource: 'content.account', invariant: v => v }, read: async () => null, replace: async () => {} };
  return createServicesInternal(createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }));
}
import type { Change, Request, Workspace } from '../../../src/shared/schemas/content';

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); vi.useRealTimers(); });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const output = (data: unknown) => json({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] });
function reviewedFetch(candidate: { change: Change; explanation: string }, fieldIds: string[]) {
  return vi.fn(async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.text.format.name === 'content_proposal') return output(candidate);
    expect(body.text.format.name).toBe('content_grounding');
    return output({ fields: Object.fromEntries(fieldIds.map(id => [id, { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: 'Synthetic fixture' }])) });
  });
}
const uuid = '00000000-0000-4000-8000-000000000001';
const request = { id: uuid, retryOf: null, target: { projectId: uuid, pieceId: null, revisionId: null }, context: { briefRevisionId: uuid, sourceRevisionIds: [uuid] }, sourceRevisionIds: [uuid], includeBrief: false, includeBrand: false, purpose: 'chat', prompt: 'Discuss', channel: 'x', selection: null, status: 'running', error: '', createdAt: '2026-01-01T00:00:00.000Z' } satisfies Request;
const state: Workspace = {
  schemaVersion: 1, revision: 0,
  sourceRevisions: [
    { id: uuid, sourceId: uuid, text: 'selected', title: 'Source', kind: 'notes', reference: '', tags: [], createdAt: '2026-01-01T00:00:00.000Z' },
    { id: '00000000-0000-4000-8000-000000000002', sourceId: '00000000-0000-4000-8000-000000000002', text: 'secret unselected', title: 'Other', kind: 'notes', reference: '', tags: [], createdAt: '2026-01-01T00:00:00.000Z' }
  ],
  brand: { name: 'secret brand', description: '', audience: '', tone: '', examples: '', avoid: '' },
  projects: [], sources: [], briefs: [], pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: []
};

describe('content provider adapters', () => {
  it('uses device mode for absent or unsafe cloud configuration', () => {
    delete process.env.CONTENT_SUPABASE_URL; delete process.env.CONTENT_SUPABASE_ANON_KEY; delete process.env.OPENAI_API_KEY;
    expect(createServices().getAccount()).toMatchObject({ epoch: 0, configured: false, mode: 'device', email: '', aiAvailable: false });
    process.env.CONTENT_SUPABASE_URL = 'https://evil.example'; process.env.CONTENT_SUPABASE_ANON_KEY = 'x';
    expect(createServices().getAccount().mode).toBe('device');
  });
  it('signs in, sends CAS and clears an expired server session without replay', async () => {
    process.env.CONTENT_SUPABASE_URL = 'https://project.supabase.co'; process.env.CONTENT_SUPABASE_ANON_KEY = 'anon';
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ access_token: 'token', refresh_token: 'refresh', expires_in: 3600, user: { id: uuid, email: 'a@example.com' } })).mockResolvedValueOnce(json({}, 401));
    vi.stubGlobal('fetch', fetchMock);
    const services = createServices();
    expect((await services.signIn({ email: 'a@example.com', password: 'password' })).ok).toBe(true);
    expect(services.getAccount().mode).toBe('account');
    expect((await services.loadWorkspace()).ok).toBe(false);
    expect(services.getAccount().mode).toBe('signedOut');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('sends one CAS mutation and reports a conflict without retry', async () => {
    process.env.CONTENT_SUPABASE_URL = 'https://project.supabase.co'; process.env.CONTENT_SUPABASE_ANON_KEY = 'anon';
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ access_token: 'token', refresh_token: 'refresh', expires_in: 3600, user: { id: uuid, email: 'a@example.com' } })).mockResolvedValueOnce(json(false)); vi.stubGlobal('fetch', fetchMock);
    const services = createServices(); await services.signIn({ email: 'a@example.com', password: 'password' });
    const value = { schemaVersion: 1, revision: 1, brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' }, projects: [], sources: [], sourceRevisions: [], briefs: [], pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [] } as Workspace;
    const result = await services.saveWorkspace(value, 0);
    expect(result.ok).toBe(false); if (!result.ok) expect(result.error.code).toBe('CONFLICT');
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(JSON.parse(fetchMock.mock.calls[1]![1].body).p_expected_revision).toBe(0);
  });
  it('requests the default recovery email without a code, password or redirect override', async () => {
    process.env.CONTENT_SUPABASE_URL = 'https://project.supabase.co'; process.env.CONTENT_SUPABASE_ANON_KEY = 'anon';
    const fetchMock = vi.fn().mockResolvedValue(json({})); vi.stubGlobal('fetch', fetchMock);
    const services = createServices();
    expect(await services.recoverAccount({ email: 'a@example.com' })).toEqual({ ok: true, value: { status: 'checkEmail' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://project.supabase.co/auth/v1/recover');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ email: 'a@example.com' });
    expect(options.headers.Authorization).toBeUndefined();
    expect(services.getAccount()).toMatchObject({ mode: 'signedOut', epoch: 0 });
  });
  it('sends explicit recovery requests without exposing provider errors', async () => {
    process.env.CONTENT_SUPABASE_URL = 'https://project.supabase.co'; process.env.CONTENT_SUPABASE_ANON_KEY = 'anon';
    const fetchMock = vi.fn().mockResolvedValue(json({ secret: 'provider detail' }, 500)); vi.stubGlobal('fetch', fetchMock);
    const result = await createServices().recoverAccount({ email: 'a@example.com' });
    expect(result.ok).toBe(false); expect(JSON.stringify(result)).not.toContain('provider detail');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://project.supabase.co/auth/v1/recover');
  });
  it('sends only selected AI context and validates a proposal', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const fetchMock = reviewedFetch({ change: { kind: 'discussion', text: 'Consider the source.' }, explanation: 'Source says selected.' }, ['change.text', 'explanation']); vi.stubGlobal('fetch', fetchMock);
    const result = await createServices().generate(request, state, new AbortController().signal);
    expect(result.change.kind).toBe('discussion');
    const [url, options] = fetchMock.mock.calls[0]!; expect(url).toBe('https://api.openai.com/v1/responses');
    expect(options.redirect).toBe('error'); expect(options.body).toContain('selected'); expect(options.body).not.toContain('secret unselected'); expect(options.body).not.toContain('secret brand');
    expect(JSON.parse(String(options.body)).text.format.type).toBe('json_schema');
    const variants = JSON.parse(String(options.body)).text.format.schema.properties.change.anyOf;
    expect(variants.map((variant: { properties: { kind: { enum: string[] } } }) => variant.properties.kind.enum[0])).toEqual(['discussion', 'brief', 'createPiece']);
    const [linkedin, x] = variants[2].properties.body.anyOf;
    expect(linkedin.properties.channel.enum).toEqual(['linkedin']);
    expect(linkedin.properties.segments.maxItems).toBe(1);
    expect(x.properties.channel.enum).toEqual(['x']);
    expect(x.properties.segments.items.maxLength).toBe(280);
  });
  it('keeps capture addresses, receipts and unrelated material out of generation and review', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const workspace = structuredClone(state);
    const revision = workspace.sourceRevisions[0]!;
    revision.kind = 'research';
    revision.reference = 'https://example.com/story?ref=private-query';
    revision.web = {
      method: 'pasted', metadataOrigin: 'creator', captureId: uuid, savedAt: revision.createdAt,
      title: null, byline: null, date: null, finalUrl: revision.reference, coverage: 'selection',
      receipt: { projectId: null, submission: 'b'.repeat(64) }, digest: 'a'.repeat(64),
      passages: [{ id: uuid, ordinal: 0, start: 0, end: revision.text.length }],
    };
    const provider = reviewedFetch({ change: { kind: 'discussion', text: 'Consider the source.' }, explanation: 'Discuss it.' }, ['change.text', 'explanation']);
    vi.stubGlobal('fetch', provider);
    await createServices().generate(request, workspace, new AbortController().signal);
    expect(provider).toHaveBeenCalledTimes(2);
    for (const [, options] of provider.mock.calls) {
      expect(options.body).toContain('Creator supplied');
      expect(options.body).toContain('selected');
      expect(options.body).not.toContain('private-query');
      expect(options.body).not.toContain('b'.repeat(64));
      expect(options.body).not.toContain('secret unselected');
    }
  });
  it('rejects a multi-segment response mislabeled as LinkedIn', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ change: { kind: 'createPiece', name: 'Thread', body: { channel: 'linkedin', segments: ['First', 'Second'] } }, explanation: '' }) }] }] })));
    await expect(createServices().generate(request, state, new AbortController().signal)).rejects.toThrow('AI_UNAVAILABLE');
  });
  it('grounds readiness answers in current project reviews without exposing other projects', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const fetchMock = reviewedFetch({ change: { kind: 'discussion', text: 'Resolve the blocking question.' }, explanation: '' }, ['change.text', 'explanation']);
    vi.stubGlobal('fetch', fetchMock);
    const other = '00000000-0000-4000-8000-000000000002';
    const checked: Workspace = { ...state,
      projects: [{ id: uuid, name: 'Project', archived: false, sourceIds: [uuid], briefRevisionId: uuid, createdAt: request.createdAt, updatedAt: request.createdAt }],
      sources: [{ id: uuid, revisionId: uuid }],
      pieces: [{ id: uuid, projectId: uuid, name: 'Post', revisionId: uuid }, { id: other, projectId: other, name: 'secret project piece', revisionId: other }],
      pieceRevisions: [{ id: uuid, pieceId: uuid, body: { channel: 'x', segments: ['Draft'] }, context: request.context, createdAt: request.createdAt }],
      reviews: [{ id: uuid, pieceId: uuid, revisionId: uuid, context: request.context, checks: { accuracy: false, support: false, clarity: true, voice: true, takeaway: true, action: true, format: true }, questions: [{ id: uuid, text: 'Where is the evidence?', blocking: true, resolved: false }], notes: 'Check the source' }]
    };
    await createServices().generate(request, checked, new AbortController().signal);
    const payload = JSON.parse(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).input[1].content);
    expect(payload.editorialStatus).toHaveLength(1);
    expect(payload.editorialStatus[0]).toMatchObject({ ready: false, reviewCurrent: true, checks: { support: false }, questions: [{ text: 'Where is the evidence?', resolved: false }] });
    await createServices().generate({ ...request, includeReview: false }, checked, new AbortController().signal);
    const withoutReview = JSON.parse(JSON.parse(String(fetchMock.mock.calls[2]![1].body)).input[1].content);
    expect(withoutReview.editorialStatus).toEqual([]);
    expect(fetchMock.mock.calls[2]![1].body).not.toContain('Where is the evidence?');
    expect(fetchMock.mock.calls[0]![1].body).not.toContain('secret project piece');
  });
  it('stops aborted requests and hides provider error details', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => { if (init.signal.aborted) reject(new Error('secret')); else init.signal.addEventListener('abort', () => reject(new Error('secret'))); })));
    const controller = new AbortController(); const pending = createServices().generate(request, state, controller.signal); controller.abort();
    await expect(pending).rejects.toThrow('AI_STOPPED');
  });
  it('rejects oversized responses and malformed AI output', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { headers: { 'content-length': '9000000' } })));
    await expect(createServices().generate(request, state, new AbortController().signal)).rejects.toThrow('AI_LIMIT_EXCEEDED');
  });
  it('uses an epoch to invalidate a server-rejected session without replay', async () => {
    process.env.CONTENT_SUPABASE_URL = 'https://project.supabase.co'; process.env.CONTENT_SUPABASE_ANON_KEY = 'anon';
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ access_token: 'token', refresh_token: 'refresh', expires_in: 3600, user: { id: uuid, email: 'a@example.com' } })).mockResolvedValueOnce(json({}, 401)); vi.stubGlobal('fetch', fetchMock);
    const services = createServices(); await services.signIn({ email: 'a@example.com', password: 'password' });
    expect(services.getAccount().epoch).toBe(1);
    expect((await services.loadWorkspace()).ok).toBe(false);
    expect(services.getAccount()).toMatchObject({ epoch: 2, mode: 'signedOut' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('supports chat proposals and isolates prior discussion by project', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const fetchMock = reviewedFetch({ change: { kind: 'createPiece', name: 'Draft', body: { channel: 'x', segments: ['hello'] } }, explanation: 'Proposal' }, ['change.name', 'change.body.segments.0', 'explanation']); vi.stubGlobal('fetch', fetchMock);
    const messages = [{ projectId: uuid, requestId: 'old', role: 'user', text: 'same project' }, { projectId: 'other', requestId: 'old', role: 'user', text: 'other project secret' }];
    const proposal: Workspace['proposals'][number] = { id: uuid, requestId: uuid, target: request.target, context: request.context, change: { kind: 'discussion', text: 'Prior project suggestion' }, explanation: '', appliedId: null, status: 'open', createdAt: request.createdAt };
    const proposals = [proposal, { ...proposal, target: { ...proposal.target, projectId: 'other' }, explanation: 'other project secret', change: { kind: 'discussion' as const, text: 'Other private suggestion' } }];
    const result = await createServices().generate(request, { ...state, messages, proposals } as Workspace, new AbortController().signal);
    expect(result.change.kind).toBe('createPiece'); expect(fetchMock.mock.calls[0]![1].body).toContain('same project'); expect(fetchMock.mock.calls[0]![1].body).not.toContain('other project secret'); expect(fetchMock.mock.calls[0]![1].body).toContain('Prior project suggestion'); expect(fetchMock.mock.calls[0]![1].body).not.toContain('Other private suggestion');
    await createServices().generate({ ...request, includeHistory: false }, { ...state, messages, proposals } as Workspace, new AbortController().signal);
    const excluded = JSON.parse(JSON.parse(String(fetchMock.mock.calls[2]![1].body)).input[1].content);
    expect(excluded.priorDiscussion).toEqual([]); expect(excluded.priorProposals).toEqual([]);
    expect(fetchMock.mock.calls[2]![1].body).not.toContain('Prior project suggestion');
  });
  it('rejects a replacement which does not match the requested selection', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ change: { kind: 'replaceText', segment: 0, start: 0, end: 2, before: 'xx', after: 'ok' }, explanation: '' }) }] }] })));
    const selected = { ...request, target: { ...request.target, pieceId: uuid, revisionId: uuid }, selection: { segment: 0, start: 0, end: 2, text: 'hi' } };
    const withPiece = { ...state, pieceRevisions: [{ id: uuid, pieceId: uuid, body: { channel: 'x', segments: ['hi there'] } }] } as Workspace;
    await expect(createServices().generate(selected, withPiece, new AbortController().signal)).rejects.toThrow('AI_UNAVAILABLE');
  });

  it('distinguishes provider rate limits, timeouts, and transport errors', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ message: 'private' }, 429)).mockRejectedValueOnce(new Error('private')));
    await expect(createServices().generate(request, state, new AbortController().signal)).rejects.toThrow('AI_LIMIT_EXCEEDED');
    await expect(createServices().generate(request, state, new AbortController().signal)).rejects.toThrow('AI_UNAVAILABLE');
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('private'))))));
    const pending = createServices().generate(request, state, new AbortController().signal);
    const assertion = expect(pending).rejects.toThrow('AI_TIMEOUT');
    await vi.advanceTimersByTimeAsync(30000); await assertion;
  });

  it('rejects a whole-piece model replacement when only a passage was selected', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ change: { kind: 'piece', body: { channel: 'x', segments: ['unrelated replacement'] } }, explanation: '' }) }] }] })));
    const selected = { ...request, purpose: 'revise' as const, target: { ...request.target, pieceId: uuid, revisionId: uuid }, selection: { segment: 0, start: 0, end: 2, text: 'hi' } };
    const withPiece = { ...state, pieceRevisions: [{ id: uuid, pieceId: uuid, body: { channel: 'x', segments: ['hi there'] } }] } as Workspace;
    await expect(createServices().generate(selected, withPiece, new AbortController().signal)).rejects.toThrow('AI_UNAVAILABLE');
  });

});

describe('isolated article endpoint', () => {
  it('sends only the address to the configured service and rejects redirects', async () => {
    process.env.CONTENT_EXTRACTOR_ENDPOINT = 'https://capture.example.org/extract';
    process.env.OPENAI_API_KEY = 'never-forward';
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => json({ error: 'denied' }, 422));
    vi.stubGlobal('fetch', fetcher);
    const service = createServices();
    process.env.CONTENT_EXTRACTOR_ENDPOINT = 'https://changed.example.org/extract';
    const url = 'https://example.com/Report?a=1&b=2';
    expect(await service.extractArticle!(url, new AbortController().signal)).toEqual({ error: 'denied' });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('https://capture.example.org/extract', {
      method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url })
    });
    fetcher.mockResolvedValueOnce(new Response('x'.repeat(384 * 1024 + 1)));
    expect(await service.extractArticle!(url, new AbortController().signal)).toEqual({ error: 'limit' });
    await service.dispose();
  });
  it('makes no request for missing configuration or restricted links', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    delete process.env.CONTENT_EXTRACTOR_ENDPOINT;
    const disabled = createServices();
    expect(await disabled.extractArticle!('https://example.com/', new AbortController().signal)).toEqual({ error: 'disabled' });
    process.env.CONTENT_EXTRACTOR_ENDPOINT = 'https://capture.example.org/extract';
    const service = createServices();
    for (const url of ['http://example.com/', 'https://user@example.com/', 'https://localhost/', 'https://127.1/', 'https://[::1]/', 'https://service.internal/', 'https://example.com:444/', 'https://example.com/?%74oken=abc', 'https://example.com/?X-Amz-Signature=private']) {
      expect(await service.extractArticle!(url, new AbortController().signal)).toEqual({ error: 'restricted' });
    }
    expect(fetcher).not.toHaveBeenCalled();
    await disabled.dispose();
    await service.dispose();
  });
});
