import { describe, expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Workspace } from '../../../src/shared/schemas/content';
import type { Result } from '../../../src/shared/types/ipc';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';

const allowed = { isAuthorized: () => true };
function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
function cloudFixture() {
  let remote: Workspace | null = null;
  const clients = () => {
    let epoch = 0;
    let signedIn = false;
    let started!: () => void;
    const generating = new Promise<void>(resolve => { started = resolve; });
    const handle: ResourceHandle<'content.workspace'> = {
      [resourceHandleBrand]: { resource: 'content.workspace', invariant: v => v },
      read: vi.fn(async () => { throw new Error('Account content must not read device storage'); }),
      replace: vi.fn(async () => { throw new Error('Account content must not write device storage'); }),
    };
    const services: ContentServices = {
      getAccount: () => ({ epoch, configured: true, mode: signedIn ? 'account' : 'signedOut', email: signedIn ? 'synthetic@example.com' : '', aiAvailable: true }),
      signIn: async () => { ++epoch; signedIn = true; return { ok: true, value: { status: 'signedIn' } }; },
      signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      signOut: async () => { ++epoch; signedIn = false; return { ok: true, value: { status: 'signedOut' } }; },
      recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      loadWorkspace: async () => ({ ok: true, value: structuredClone(remote) }),
      saveWorkspace: async (workspace, expectedRevision) => {
        if (expectedRevision !== (remote?.revision ?? 0)) return { ok: false, error: { code: 'CONFLICT', message: 'Workspace changed', requestId: '' } };
        remote = structuredClone(workspace);
        return { ok: true, value: null };
      },
      generateIdea: async (_request, _workspace, signal) => {
        started();
        return new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('AI_STOPPED')), { once: true }); });
      },
      generate: async (_request, _workspace, signal) => {
        started();
        return new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('AI_STOPPED')), { once: true }); });
      },
      dispose: () => {},
    };
    return { handle, services, generating };
  };
  return { clients };
}
async function open(client: ReturnType<ReturnType<typeof cloudFixture>['clients']>) {
  const store = await createStore(client.handle, () => {}, client.services);
  value(await store.signIn({ email: 'synthetic@example.com', password: 'Synthetic-password' }, allowed));
  return store;
}
async function begin(store: Awaited<ReturnType<typeof open>>) {
  const project = value(await store.createProject({ expectedRevision: 0, name: 'Cloud interruption' }, allowed));
  const request = value(await store.startAssistance({
    expectedRevision: project.revision, projectId: project.id!, pieceId: null,
    sourceIds: [], includeBrief: true, includeBrand: false,
    purpose: 'chat', prompt: 'Discuss this project', channel: 'linkedin', selection: null,
  }, allowed));
  return request.id!;
}

describe('cloud assistance across process owners', () => {
  it.each(['start', 'completion', 'failure'] as const)('makes an idea request retryable after a %s compare-and-set conflict', async stage => {
    const cloud = cloudFixture();
    const first = cloud.clients(), owner = await open(first);
    const second = cloud.clients(), observer = await open(second);
    const captured = value(await owner.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 1, captureId: crypto.randomUUID(), text: 'Which question should we investigate?', title: '' }, allowed));
    let finish!: (value: { change: { kind: 'note'; text: string }; explanation: string }) => void;
    let reject!: (error: Error) => void;
    let started!: () => void;
    const generating = new Promise<void>(resolve => { started = resolve; });
    const generate = vi.fn(async () => { started(); return new Promise<{ change: { kind: 'note'; text: string }; explanation: string }>((resolve, fail) => { finish = resolve; reject = fail; }); });
    first.services.generateIdea = generate;
    const originalSave = first.services.saveWorkspace;
    let intervened = false;
    first.services.saveWorkspace = async (candidate, revision) => {
      if (!intervened && candidate.ideaRequests?.some(request => request.status === (stage === 'start' ? 'running' : stage === 'completion' ? 'completed' : 'failed'))) {
        intervened = true;
        const remote = value(await observer.readWorkspace(null, allowed));
        value(await observer.saveBrand({ expectedRevision: remote.revision, value: { ...remote.brand, name: 'Another device edit' } }, allowed));
      }
      return originalSave(candidate, revision);
    };
    const request = value(await owner.startIdeaAssistance({ expectedRevision: captured.revision, expectedAccountEpoch: 1, ideaId: captured.id!, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: 'chat', prompt: 'Suggest a question' }, allowed));
    if (stage !== 'start') {
      await generating;
      if (stage === 'failure') reject(new Error('AI_UNAVAILABLE'));
      else finish({ change: { kind: 'note', text: 'A possible question' }, explanation: 'An explicit proposal' });
    }
    await vi.waitFor(async () => {
      const saved = value(await owner.readWorkspace(null, allowed));
      expect(saved.ideaRequests?.find(item => item.id === request.id)?.status).toBe('failed');
      expect(saved.brand.name).toBe('Another device edit');
      expect(saved.ideaProposals).toHaveLength(0);
    });
    if (stage === 'start') expect(generate).not.toHaveBeenCalled();
    expect(first.handle.replace).not.toHaveBeenCalled();
    await owner.dispose();
    await observer.dispose();
  });
  it('makes its in-flight cloud request retryable after a graceful close and sign-in', async () => {
    const cloud = cloudFixture();
    const first = cloud.clients();
    const owner = await open(first);
    const id = await begin(owner);
    await first.generating;
    expect(value(await owner.readWorkspace(null, allowed)).requests.find(request => request.id === id)?.status).toBe('running');
    await owner.dispose();
    const resumed = await open(cloud.clients());
    try {
      const snapshot = value(await resumed.readWorkspace(null, allowed));
      expect(snapshot.requests.find(request => request.id === id)?.status).toBe('failed');
      expect(snapshot.requests.find(request => request.id === id)?.error).toMatch(/interrupt|clos/i);
      expect(snapshot.proposals).toHaveLength(0);
      expect(snapshot.messages.map(message => message.role)).toEqual(['user']);
      const retry = value(await resumed.retryAssistance({ expectedRevision: snapshot.revision, requestId: id }, allowed));
      expect(retry.id).not.toBe(id);
    } finally { await resumed.dispose(); }
  });

  it('does not interrupt another device\'s active cloud request when an observer opens and closes', async () => {
    const cloud = cloudFixture();
    const first = cloud.clients();
    const owner = await open(first);
    const id = await begin(owner);
    await first.generating;
    try {
      const observer = await open(cloud.clients());
      expect(value(await observer.readWorkspace(null, allowed)).requests.find(request => request.id === id)?.status).toBe('running');
      await observer.dispose();
      const snapshot = value(await owner.readWorkspace(null, allowed));
      expect(snapshot.requests.find(request => request.id === id)?.status).toBe('running');
      expect(snapshot.proposals).toHaveLength(0);
    } finally { await owner.dispose(); }
  });

  it('drains an accepted pending request and makes it retryable without starting the provider', async () => {
    const cloud = cloudFixture();
    const client = cloud.clients();
    const generate = vi.spyOn(client.services, 'generate');
    const save = client.services.saveWorkspace;
    let reached!: () => void;
    let release!: () => void;
    const committing = new Promise<void>(resolve => { reached = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    client.services.saveWorkspace = async (workspace, revision) => {
      if (workspace.requests.some(request => request.status === 'pending')) {
        reached();
        await resume;
      }
      return save(workspace, revision);
    };
    const owner = await open(client);
    const request = begin(owner);
    await committing;
    const closed = owner.dispose();
    release();
    const id = await request;
    await closed;
    expect(generate).not.toHaveBeenCalled();
    const resumed = await open(cloud.clients());
    try {
      const snapshot = value(await resumed.readWorkspace(null, allowed));
      expect(snapshot.requests.find(item => item.id === id)?.status).toBe('failed');
      expect(snapshot.proposals).toHaveLength(0);
    } finally { await resumed.dispose(); }
  });

  it('preserves another device\'s intervening edit and active request while closing its own request', async () => {
    const cloud = cloudFixture();
    const first = cloud.clients();
    const owner = await open(first);
    const ownedId = await begin(owner);
    await first.generating;
    const second = cloud.clients();
    const other = await open(second);
    try {
      const original = value(await other.readWorkspace(null, allowed));
      const projectId = original.projects[0]!.id;
      const renamed = value(await other.renameProject({ expectedRevision: original.revision, projectId, name: 'Saved on the other device' }, allowed));
      const remoteRequest = value(await other.startAssistance({
        expectedRevision: renamed.revision, projectId, pieceId: null,
        sourceIds: [], includeBrief: true, includeBrand: false,
        purpose: 'chat', prompt: 'Other device discussion', channel: 'linkedin', selection: null,
      }, allowed));
      await second.generating;
      await owner.dispose();
      const saved = value(await other.readWorkspace(null, allowed));
      expect(saved.projects[0]?.name).toBe('Saved on the other device');
      expect(saved.requests.find(request => request.id === ownedId)?.status).toBe('failed');
      expect(saved.requests.find(request => request.id === remoteRequest.id)?.status).toBe('running');
      expect(saved.messages.map(message => message.text)).toEqual(['Discuss this project', 'Other device discussion']);
    } finally { await other.dispose(); }
  });

  it('reports a session change during shutdown without writing to cloud or device storage', async () => {
    const cloud = cloudFixture();
    const client = cloud.clients();
    const owner = await open(client);
    await begin(owner);
    await client.generating;
    const load = client.services.loadWorkspace;
    client.services.loadWorkspace = async () => {
      const result = await load();
      await client.services.signOut();
      return result;
    };
    const save = vi.spyOn(client.services, 'saveWorkspace');
    const dispose = vi.spyOn(client.services, 'dispose');
    await expect(owner.dispose()).rejects.toThrow('Account changed during shutdown');
    expect(save).not.toHaveBeenCalled();
    expect(client.handle.read).not.toHaveBeenCalled();
    expect(client.handle.replace).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('reports a shutdown save conflict once without retrying and still disposes services', async () => {
    const cloud = cloudFixture();
    const client = cloud.clients();
    const owner = await open(client);
    const id = await begin(owner);
    await client.generating;
    const save = vi.spyOn(client.services, 'saveWorkspace').mockResolvedValue({ ok: false, error: { code: 'CONFLICT', message: 'Workspace changed again', requestId: '' } });
    const dispose = vi.spyOn(client.services, 'dispose');
    await expect(owner.dispose()).rejects.toThrow('Interrupted assistance could not be saved during shutdown');
    expect(save).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    const resumed = await open(cloud.clients());
    try {
      expect(value(await resumed.readWorkspace(null, allowed)).requests.find(request => request.id === id)?.status).toBe('running');
    } finally { await resumed.dispose(); }
  });

  it('closes completed assistance without contacting an unavailable cloud', async () => {
    const cloud = cloudFixture();
    const client = cloud.clients();
    client.services.generate = async () => ({ change: { kind: 'discussion', text: 'Completed discussion' }, explanation: 'Completed explanation' });
    const owner = await open(client);
    const id = await begin(owner);
    await vi.waitFor(async () => {
      expect(value(await owner.readWorkspace(null, allowed)).requests.find(request => request.id === id)?.status).toBe('completed');
    });
    const load = vi.spyOn(client.services, 'loadWorkspace').mockResolvedValue({ ok: false, error: { code: 'UNAVAILABLE', message: 'Offline', requestId: '' } });
    const save = vi.spyOn(client.services, 'saveWorkspace');
    const dispose = vi.spyOn(client.services, 'dispose');
    await expect(owner.dispose()).resolves.toBeUndefined();
    expect(load).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
  });
  it('interrupts only its own idea request at graceful shutdown', async () => {
    const cloud = cloudFixture();
    const first = cloud.clients(), owner = await open(first);
    const idea = value(await owner.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 1, captureId: crypto.randomUUID(), text: 'Thought', title: 'Idea' }, allowed));
    const owned = value(await owner.startIdeaAssistance({ expectedRevision: idea.revision, expectedAccountEpoch: 1, ideaId: idea.id!, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: 'chat', prompt: 'First' }, allowed));
    await first.generating;
    const second = cloud.clients(), other = await open(second);
    const state = value(await other.readWorkspace(null, allowed));
    const remote = value(await other.startIdeaAssistance({ expectedRevision: state.revision, expectedAccountEpoch: 1, ideaId: idea.id!, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: 'chat', prompt: 'Second' }, allowed));
    await second.generating;
    await owner.dispose();
    const saved = value(await other.readWorkspace(null, allowed));
    expect(saved.ideaRequests?.find(item => item.id === owned.id)?.status).toBe('failed');
    expect(saved.ideaRequests?.find(item => item.id === remote.id)?.status).toBe('running');
    await other.dispose();
  });
  it('rejects a cloud idea save without falling back to device storage', async () => {
    const cloud = cloudFixture(), client = cloud.clients(), owner = await open(client);
    vi.spyOn(client.services, 'saveWorkspace').mockResolvedValue({ ok: false, error: { code: 'FORBIDDEN', message: 'Rejected', requestId: '' } });
    const result = await owner.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 1, captureId: crypto.randomUUID(), text: 'Thought', title: 'Idea' }, allowed);
    expect(result.ok).toBe(false);
    expect(client.handle.read).not.toHaveBeenCalled();
    expect(client.handle.replace).not.toHaveBeenCalled();
    await owner.dispose();
  });
  it('does not save a late idea result after account change', async () => {
    const cloud = cloudFixture(), client = cloud.clients();
    let finish!: (value: { change: { kind: 'note'; text: string }; explanation: string }) => void;
    let started!: () => void;
    const running = new Promise<void>(resolve => { started = resolve; });
    client.services.generateIdea = async () => ({ change: { kind: 'note', text: 'Earlier' }, explanation: 'Earlier' });
    const owner = await open(client);
    const idea = value(await owner.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 1, captureId: crypto.randomUUID(), text: 'Thought', title: 'Idea' }, allowed));
    value(await owner.startIdeaAssistance({ expectedRevision: idea.revision, expectedAccountEpoch: 1, ideaId: idea.id!, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: 'chat', prompt: 'First' }, allowed));
    let before = value(await owner.readWorkspace(null, allowed));
    await vi.waitFor(async () => { before = value(await owner.readWorkspace(null, allowed)); expect(before.ideaProposals).toHaveLength(1); });
    const proposalId = before.ideaProposals![0]!.id;
    client.services.generateIdea = async () => { started(); return new Promise(resolve => { finish = resolve; }); };
    value(await owner.startIdeaAssistance({ expectedRevision: before.revision, expectedAccountEpoch: 1, ideaId: idea.id!, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: 'chat', prompt: 'Help' }, allowed));
    await running;
    value(await owner.signOut(null, allowed));
    finish({ change: { kind: 'note', text: 'Late' }, explanation: 'Late' });
    await new Promise(resolve => setTimeout(resolve, 0));
    const signIn = value(await owner.signIn({ email: 'synthetic@example.com', password: 'Synthetic-password' }, allowed));
    expect(signIn.status).toBe('signedIn');
    const state = value(await owner.readWorkspace(null, allowed));
    expect(state.ideaProposals).toHaveLength(1);
    expect((await owner.applyIdeaProposal({ expectedRevision: state.revision, expectedAccountEpoch: 1, proposalId, editedChange: null }, allowed)).ok).toBe(false);
    expect(value(await owner.readWorkspace(null, allowed)).ideas![0]!.value.notes).toBe('');
    await owner.dispose();
  });
});
