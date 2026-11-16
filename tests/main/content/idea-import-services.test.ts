import { afterEach, expect, it, vi } from 'vitest';
import { createServices } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { IdeaRequest, Workspace } from '../../../src/shared/schemas/content';

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); });
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-01-01T00:00:00.000Z';
const output = (v: unknown) => new Response(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(v) }] }] }), { status: 200 });
const verdict = { claimChecks: [], verdict: 'nonfactual', evidence: [], appFactIds: [], reason: '' };

it('sends only selected imported evidence and its locators to generation, review and repair', async () => {
  process.env.OPENAI_API_KEY = 'test';
  const passage = { id: id(10), text: 'SELECTED words', startSeconds: 7, endSeconds: 12, speaker: 'Speaker 2', uncertain: true, page: 2 };
  const imported = { runId: id(11), origin: 'automatic' as const, coverage: 'partial' as const, limitations: 'Audio unclear', passages: [passage] };
  const text = 'BEFORE_SENTINEL\n\nSELECTED words\n\nAFTER_SENTINEL';
  const revision = { id: id(2), sourceId: id(3), title: 'Interview', kind: 'notes' as const, text, reference: '', tags: [], createdAt: at, imported: { ...imported, passages: [{ ...passage, id: id(12), text: 'BEFORE_SENTINEL', page: 1 }, passage, { ...passage, id: id(13), text: 'AFTER_SENTINEL', page: 3 }] } };
  const idea = { id: id(1), captureId: id(4), captureTitle: '', originalThought: 'Thought', version: 1, value: { title: '', notes: '', development: { audience: '', angle: '', benefit: '', takeaway: '', preferredFormat: '' as const }, triage: 'captured' as const, starred: false, tags: [] }, archived: false, projectId: null, sources: [{ id: id(5), sourceId: id(3), sourceRevisionId: id(2), title: revision.title, kind: revision.kind, sourceText: text, reference: '', excerpt: passage.text, selection: { start: 17, end: 31 }, imported, createdAt: at }], createdAt: at, updatedAt: at };
  const sourceImport = { filename: 'a.wav', format: 'wav' as const, byteLength: 3, base64: 'YWJj', sha256: '', retained: true, destinationProjectId: null, title: 'Interview', status: 'partial' as const, stage: 'transcription' as const, error: '' as const, runId: id(11), candidateRevisionId: null, durationSeconds: 20, attempts: [{ id: id(11), status: 'partial' as const, error: '' as const, createdAt: at, baseRevisionId: null, resultRevisionId: id(2) }] };
  const state: Workspace = { schemaVersion: 1, revision: 0, brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' }, projects: [], sources: [{ id: id(3), revisionId: id(2), import: sourceImport }], sourceRevisions: [revision], briefs: [], pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [], ideas: [idea] };
  const request: IdeaRequest = { id: id(9), retryOf: null, ideaId: id(1), ideaVersion: 1, sourceReferenceIds: [id(5)], sourceHeads: [{ sourceId: id(3), revisionId: id(2) }], includeHistory: false, purpose: 'chat', prompt: 'Explore', status: 'running', error: '', createdAt: at };
  let calls = 0;
  const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body)); calls++;
    if (body.text.format.name === 'idea_proposal') return output({ change: { kind: 'discussion', text: calls === 1 ? 'Unsupported claim' : 'Could we test it?' }, explanation: '' });
    const fields = JSON.parse(body.input[1].content).fields as Array<{ id: string }>;
    return output({ fields: Object.fromEntries(fields.map(field => [field.id, calls === 2 && field.id === 'change.text' ? { ...verdict, verdict: 'unsupported', reason: 'No evidence' } : verdict])) });
  });
  vi.stubGlobal('fetch', fetchMock);
  const handle: ResourceHandle<'content.account'> = { [resourceHandleBrand]: { resource: 'content.account', invariant: v => v }, read: async () => null, replace: async () => {} };
  const service = createServices(createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }));
  await service.generateIdea!(request, state, new AbortController().signal);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  for (const [, init] of fetchMock.mock.calls) {
    const content = JSON.parse(JSON.parse(String(init.body)).input[1].content);
    const payload = JSON.stringify(content);
    const objects: unknown[] = [];
    const visit = (v: unknown): void => { if (v && typeof v === 'object') { objects.push(v); for (const child of Object.values(v)) visit(child); } };
    visit(content);
    expect(objects).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'SELECTED words', startSeconds: 7, endSeconds: 12, speaker: 'Speaker 2', uncertain: true, page: 2 })]));
    expect(payload).toContain('SELECTED words');
    expect(payload).toContain('Audio unclear');
    expect(payload).toContain('partial');
    expect(payload).toContain('Speaker 2');
    expect(payload).toContain('uncertain');
    expect(payload).toContain('startSeconds');
    expect(payload).toContain('page');
    expect(payload).not.toContain('BEFORE_SENTINEL');
    expect(payload).not.toContain('AFTER_SENTINEL');
    expect(payload).not.toContain('YWJj');
  }
});
