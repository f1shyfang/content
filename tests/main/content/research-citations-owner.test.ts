import { describe, expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Citation } from '../../../src/electron-main/features/content/research-citations';
import type { Change, Request, Workspace } from '../../../src/shared/schemas/content';
import type { Result } from '../../../src/shared/types/ipc';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';

const allowed = { isAuthorized: () => true };
const at = '2026-11-15T00:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function value<T>(result: Result<T>): T { if (!result.ok) throw new Error(result.error.code); return result.value; }
const account = { epoch: 0, configured: false, mode: 'device' as const, email: '', aiAvailable: true };
const brand = { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' };
const brief = { audience: '', purpose: '', takeaway: '', angle: '', tone: '', supportingMaterial: '', desiredAction: '', excerpt: '', interpretation: '', payoff: '' };

function workspace(messages: Workspace['messages']): Workspace {
  return {
    schemaVersion: 1, revision: 4, brand,
    projects: [{ id: id(1), name: 'Research', archived: false, sourceIds: [id(2)], briefRevisionId: id(3), createdAt: at, updatedAt: at }],
    sources: [{ id: id(2), revisionId: id(4) }],
    sourceRevisions: [{ id: id(4), sourceId: id(2), title: 'Report', kind: 'research', text: 'Alpha claim.', reference: '', tags: [], createdAt: at }],
    briefs: [{ id: id(3), projectId: id(1), value: brief, sourceRevisionIds: [id(4)], createdAt: at }],
    pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [],
    requests: [{ id: id(6), target: { projectId: id(1), pieceId: null, revisionId: null }, retryOf: null,
      context: { briefRevisionId: id(3), sourceRevisionIds: [id(4)] }, sourceRevisionIds: [id(4)], includeBrand: false,
      includeBrief: false, purpose: 'chat', prompt: 'Compare', channel: 'linkedin', selection: null, status: 'completed', error: '', createdAt: at }], proposals: [], messages, deliveries: [],
  };
}
const message = (citations?: Citation[]) => Object.assign(
  { id: id(5), projectId: id(1), requestId: id(6), role: 'assistant' as const, text: 'Alpha claim.', createdAt: at },
  citations === undefined ? {} : { citations },
);

async function storeFor(initial: Workspace | null, services: ContentServices) {
  let raw = initial ? JSON.stringify(initial) : null;
  const handle: ResourceHandle<'content.workspace'> = {
    [resourceHandleBrand]: { resource: 'content.workspace', invariant: item => item },
    read: async () => raw,
    replace: async item => { raw = item; },
  };
  const content = await createStore(handle, () => {}, services);
  return { content, saved: () => (raw === null ? null : JSON.parse(raw) as Workspace) };
}

describe('reviewed citations at the content owner', () => {
  it('saves only valid citations in the same commit as the assistant answer', async () => {
    const change: Change = { kind: 'discussion', text: 'Alpha claim.' };
    const services: ContentServices = {
      getAccount: () => account,
      signIn: async () => ({ ok: true, value: { status: 'signedIn' } }),
      signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
      recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      loadWorkspace: async () => ({ ok: true, value: null }),
      saveWorkspace: async () => ({ ok: true, value: null }),
      generate: async (request: Request) => {
        return { change, explanation: '', citations: [
          { sourceRevisionId: request.sourceRevisionIds[0]!, passageId: null, start: 0, end: 12 },
        ] };
      },
      dispose: () => {},
    };
    const { content, saved } = await storeFor(null, services);
    try {
      const projectId = value(await content.createProject({ expectedRevision: 0, name: 'Research' }, allowed)).id!;
      const sourceId = value(await content.saveSource({ expectedRevision: 1, sourceId: null, title: 'Report', kind: 'research', text: 'Alpha claim.', reference: '', tags: [] }, allowed)).id!;
      value(await content.linkSource({ expectedRevision: 2, projectId, sourceId, linked: true }, allowed));
      const before = value(await content.readWorkspace(null, allowed));
      const started = value(await content.startAssistance({ expectedRevision: before.revision, projectId, pieceId: null, sourceIds: [sourceId], includeBrief: false, includeBrand: false, includeHistory: false, includeReview: false, purpose: 'chat', prompt: 'What does the report say?', channel: 'linkedin', selection: null }, allowed));
      await vi.waitFor(async () => {
        expect(value(await content.readWorkspace(null, allowed)).requests.find(item => item.id === started.id)?.status).toBe('completed');
      });
      const after = value(await content.readWorkspace(null, allowed));
      expect(after.revision).toBe(before.revision + 3);
      expect(after.proposals.map(item => item.requestId)).toEqual([started.id]);
      const answer = after.messages.filter(item => item.role === 'assistant').at(-1)!;
      expect(answer).toMatchObject({
        requestId: started.id,
        text: 'Alpha claim.',
        citations: [{ sourceRevisionId: after.requests.find(item => item.id === started.id)!.sourceRevisionIds[0], passageId: null, start: 0, end: 12 }],
      });
      expect(saved()!.messages.at(-1)).toMatchObject({ citations: [{ passageId: null, start: 0, end: 12 }] });
    } finally { await content.dispose(); }
  });

  it('keeps a historical answer with valid citations readable', async () => {
    const services = { getAccount: () => account, signIn: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), signUp: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), signOut: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), recoverAccount: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), loadWorkspace: async () => ({ ok: true as const, value: null }), saveWorkspace: async () => ({ ok: true as const, value: null }), generate: async () => { throw new Error('AI_UNAVAILABLE'); }, dispose: () => {} } satisfies ContentServices;
    const citations: Citation[] = [{ sourceRevisionId: id(4), passageId: null, start: 0, end: 12 }];
    const { content } = await storeFor(workspace([message(citations)]), services);
    try {
      expect(value(await content.readWorkspace(null, allowed)).messages.at(-1)).toMatchObject({ citations });
    } finally { await content.dispose(); }
  });

  it.each([
    ['an unknown revision', [{ sourceRevisionId: id(9), passageId: null, start: 0, end: 12 }]],
    ['an out-of-range range', [{ sourceRevisionId: id(4), passageId: null, start: 0, end: 99 }]],
    ['a nonexistent passage', [{ sourceRevisionId: id(4), passageId: id(7), start: 0, end: 12 }]],
    ['a duplicate citation', [{ sourceRevisionId: id(4), passageId: null, start: 0, end: 12 }, { sourceRevisionId: id(4), passageId: null, start: 0, end: 12 }]],
  ] as [string, Citation[]][])('refuses to load a saved answer with %s', async (_name, citations) => {
    const services = { getAccount: () => account, signIn: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), signUp: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), signOut: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), recoverAccount: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), loadWorkspace: async () => ({ ok: true as const, value: null }), saveWorkspace: async () => ({ ok: true as const, value: null }), generate: async () => { throw new Error('AI_UNAVAILABLE'); }, dispose: () => {} } satisfies ContentServices;
    const { content } = await storeFor(workspace([message(citations)]), services);
    try {
      const result = await content.readWorkspace(null, allowed);
      expect(result.ok).toBe(false);
      expect(result.ok ? '' : result.error.code).toBe('STORE_UNAVAILABLE');
    } finally { await content.dispose(); }
  });

  it('never attaches citations to a user message', async () => {
    const services = { getAccount: () => account, signIn: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), signUp: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), signOut: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), recoverAccount: async () => ({ ok: true as const, value: { status: 'signedOut' as const } }), loadWorkspace: async () => ({ ok: true as const, value: null }), saveWorkspace: async () => ({ ok: true as const, value: null }), generate: async () => { throw new Error('AI_UNAVAILABLE'); }, dispose: () => {} } satisfies ContentServices;
    const question = Object.assign({ id: id(5), projectId: id(1), requestId: id(6), role: 'user' as const, text: 'What does the report say?', createdAt: at }, { citations: [{ sourceRevisionId: id(4), passageId: null, start: 0, end: 12 }] });
    const { content } = await storeFor(workspace([question]), services);
    try {
      expect((await content.readWorkspace(null, allowed)).ok).toBe(false);
    } finally { await content.dispose(); }
  });
});
