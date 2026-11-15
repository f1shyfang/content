import { describe, expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Request } from '../../../src/shared/schemas/content';
import type { Result } from '../../../src/shared/types/ipc';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';

const allowed = { isAuthorized: () => true };
function value<T>(result: Result<T>): T { if (!result.ok) throw new Error(result.error.code); return result.value; }

describe('grounding rejection at the content owner', () => {
  it('records a safe failure without changing content, and retries only when requested', async () => {
    let raw: string | null = null;
    const handle: ResourceHandle<'content.workspace'> = {
      [resourceHandleBrand]: { resource:'content.workspace', invariant: value => value },
      read: async () => raw,
      replace: async value => { raw = value; },
    };
    const attempts: Request[] = [];
    const services: ContentServices = {
      getAccount: () => ({ epoch:0, configured:false, mode:'device', email:'', aiAvailable:true }),
      signIn: async () => ({ ok:true, value:{ status:'signedIn' } }),
      signUp: async () => ({ ok:true, value:{ status:'checkEmail' } }),
      signOut: async () => ({ ok:true, value:{ status:'signedOut' } }),
      resetPassword: async () => ({ ok:true, value:{ status:'signedIn' } }),
      recoverAccount: async () => ({ ok:true, value:{ status:'checkEmail' } }),
      loadWorkspace: async () => ({ ok:true, value:null }),
      saveWorkspace: async () => ({ ok:true, value:null }),
      generate: async request => { attempts.push(structuredClone(request)); throw new Error('AI_GROUNDING_UNCERTAIN'); },
      dispose: () => {},
    };
    const store = await createStore(handle, () => {}, services);
    try {
      const projectId = value(await store.createProject({ expectedRevision:0, name:'Evidence' }, allowed)).id!;
      const sourceId = value(await store.saveSource({ expectedRevision:1, sourceId:null, title:'Notes', kind:'notes', text:'We tried a new process.', reference:'', tags:[] }, allowed)).id!;
      value(await store.linkSource({ expectedRevision:2, projectId, sourceId, linked:true }, allowed));
      const pieceId = value(await store.createPiece({ expectedRevision:3, projectId, name:'Draft', channel:'linkedin' }, allowed)).id!;
      value(await store.savePiece({ expectedRevision:4, pieceId, body:{ channel:'linkedin', segments:['Original writing.'] } }, allowed));
      const before = value(await store.readWorkspace(null, allowed));
      const started = value(await store.startAssistance({ expectedRevision:before.revision, projectId, pieceId, sourceIds:[sourceId], includeBrief:true, includeBrand:false, includeHistory:false, includeReview:false, purpose:'revise', prompt:'Suggest a cautious revision.', channel:'linkedin', selection:null }, allowed));
      await vi.waitFor(async () => { const state = value(await store.readWorkspace(null, allowed)); expect(state.requests.find(item => item.id === started.id)?.status).toBe('failed'); });
      const failed = value(await store.readWorkspace(null, allowed));
      const first = failed.requests.find(item => item.id === started.id)!;
      expect(first.error).toBe('The suggestion could not be supported by the selected sources. Add supporting material or request a cautious rewrite.');
      expect(attempts).toHaveLength(1);
      expect(failed.proposals).toEqual(before.proposals);
      expect(failed.messages.filter(item => item.role === 'assistant')).toEqual(before.messages.filter(item => item.role === 'assistant'));
      expect(failed.pieces).toEqual(before.pieces);
      expect(failed.pieceRevisions).toEqual(before.pieceRevisions);
      expect(failed.briefs).toEqual(before.briefs);
      expect(failed.sources).toEqual(before.sources);
      expect(failed.approvals).toEqual(before.approvals);
      const retry = value(await store.retryAssistance({ expectedRevision:failed.revision, requestId:first.id }, allowed));
      await vi.waitFor(async () => { const state = value(await store.readWorkspace(null, allowed)); expect(state.requests.find(item => item.id === retry.id)?.status).toBe('failed'); });
      const after = value(await store.readWorkspace(null, allowed));
      const second = after.requests.find(item => item.id === retry.id)!;
      expect(attempts).toHaveLength(2);
      expect(second.retryOf).toBe(first.id);
      expect(second.target).toEqual(first.target);
      expect(second.context).toEqual(first.context);
      expect(second.sourceRevisionIds).toEqual(first.sourceRevisionIds);
      expect(second).toMatchObject({ prompt:first.prompt, purpose:first.purpose, includeBrief:true, includeBrand:false, includeHistory:false, includeReview:false, selection:null });
      expect(after.proposals).toEqual(before.proposals);
      expect(after.messages.filter(item => item.role === 'assistant')).toEqual(before.messages.filter(item => item.role === 'assistant'));
      expect(after.pieces).toEqual(before.pieces);
      expect(after.pieceRevisions).toEqual(before.pieceRevisions);
      expect(after.briefs).toEqual(before.briefs);
    } finally { await store.dispose(); }
  });
});
