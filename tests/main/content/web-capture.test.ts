import { createHash, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { Result } from '../../../src/shared/types/ipc';
import type { WebPreview, Workspace } from '../../../src/shared/schemas/content';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
vi.mock('../../../src/electron-main/startup/delivery', () => ({
  deliverApprovedText: async () => true,
}));
import { createStore } from '../../../src/electron-main/features/content/store';

type Store = Awaited<ReturnType<typeof createStore>>;
type Ready = Extract<WebPreview, { status: 'ready' }>;
type Settled = Extract<WebPreview, { status: 'failed' }> | Ready;
type Ctx = { windowId: number; isAuthorized: () => boolean };

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map(dispose => dispose()));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const context = (windowId: number): Ctx => ({ windowId, isAuthorized: () => true });
const uuid = () => randomUUID();
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const code = <T,>(result: Result<T>) => (result.ok ? 'OK' : result.error.code);
const value = <T,>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
};
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const checks = { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true };

const blocks = ['Trial findings', '41 of 80 participants returned.', '“Why did the others leave?” 答案仍在審議中. 🙂'];
const requested = 'https://example.com/reports/trial';
const redirected = 'https://example.com/reports/trial-2026';
const retrievedAt = '2026-02-03T04:05:06.000Z';

type Extraction = {
  version: 1;
  title: string | null;
  byline: string | null;
  date: string | null;
  finalUrl: string;
  retrievedAt: string;
  extractorVersion: string;
  coverage: 'extracted' | 'partial';
  limitations: string;
  blocks: string[];
};
const extraction = (overrides: Partial<Extraction> = {}): Extraction => ({
  version: 1,
  title: 'Trial report',
  byline: 'A. Author',
  date: '2026-01-02',
  finalUrl: redirected,
  retrievedAt,
  extractorVersion: 'extractor-1',
  coverage: 'extracted',
  limitations: '',
  blocks,
  ...overrides,
});

function deviceFixture(extract?: (url: string, signal: AbortSignal) => Promise<unknown>) {
  let raw: string | null = null;
  const published: Array<{ event: string; payload: unknown }> = [];
  const services: ContentServices = {
    getAccount: () => ({ epoch: 0, configured: false, mode: 'device', email: '', aiAvailable: false }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }),
    signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
    recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    loadWorkspace: async () => ({ ok: true, value: null }),
    saveWorkspace: async () => ({ ok: false, error: { code: 'UNAVAILABLE', message: 'Device workspace', requestId: '' } }),
    generate: async () => { throw new Error('AI_UNAVAILABLE'); },
    dispose: () => {},
  };
  if (extract) services.extractArticle = extract;
  return {
    services,
    published,
    publish: (event: string, payload: unknown) => { published.push({ event, payload }); },
    handle: (): ResourceHandle<'content.workspace'> => ({
      [resourceHandleBrand]: { resource: 'content.workspace', invariant: (resource: 'content.workspace') => resource },
      read: async () => raw,
      replace: async (text: string) => { raw = text; },
    }),
    bytes: () => raw,
  };
}

function accountFixture(webAccountEnabled = true) {
  const snapshot = { epoch: 0, configured: true, mode: 'account' as const, email: 'synthetic@example.com', aiAvailable: false };
  let cloud: Workspace | null = null;
  const published: Array<{ event: string; payload: unknown }> = [];
  const services: ContentServices = {
    webAccountEnabled,
    extractArticle: async () => ({ error: 'offline' }),
    getAccount: () => ({ ...snapshot }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }),
    signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
    recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    loadWorkspace: async () => ({ ok: true, value: cloud === null ? null : structuredClone(cloud) }),
    saveWorkspace: async (workspace, expectedRevision) => {
      if ((cloud?.revision ?? 0) !== expectedRevision)
        return { ok: false, error: { code: 'CONFLICT', message: 'Workspace changed', requestId: '' } };
      cloud = structuredClone(workspace);
      return { ok: true, value: null };
    },
    generate: async () => { throw new Error('AI_UNAVAILABLE'); },
    dispose: () => {},
  };
  return {
    services,
    published,
    publish: (event: string, payload: unknown) => { published.push({ event, payload }); },
    handle: (): ResourceHandle<'content.workspace'> => ({
      [resourceHandleBrand]: { resource: 'content.workspace', invariant: (resource: 'content.workspace') => resource },
      read: async () => null,
      replace: async () => { throw new Error('Account workspaces are not written to the device'); },
    }),
    cloud: () => cloud,
    bumpEpoch: () => { snapshot.epoch += 1; },
  };
}

async function deviceStore(extract?: (url: string, signal: AbortSignal) => Promise<unknown>) {
  const fixture = deviceFixture(extract);
  const store = await createStore(fixture.handle(), fixture.publish, fixture.services);
  disposers.push(store.dispose);
  return { ...fixture, store, ctx: context(1) };
}

async function accountStore(webAccountEnabled = true) {
  const fixture = accountFixture(webAccountEnabled);
  const store = await createStore(fixture.handle(), fixture.publish, fixture.services);
  disposers.push(store.dispose);
  return { ...fixture, store, ctx: context(1) };
}

async function settled(store: Store, ctx: Ctx, previewId: string, expectedAccountEpoch = 0): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const preview = value(await store.getWebPreview({ expectedAccountEpoch, previewId }, ctx));
    if (preview.status !== 'pending') return preview;
    await sleep(5);
  }
  throw new Error('Preview did not settle');
}

async function readyPreview(store: Store, ctx: Ctx, previewId: string, expectedAccountEpoch = 0): Promise<Ready> {
  const preview = await settled(store, ctx, previewId, expectedAccountEpoch);
  if (preview.status !== 'ready') throw new Error(`Preview failed: ${preview.error}`);
  return preview;
}

async function until(predicate: () => boolean, label: string) {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (predicate()) return;
    await sleep(5);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function expectPassages(text: string, passages: Array<{ start: number; end: number }>, blockTexts: string[]) {
  expect(text).toBe(blockTexts.join('\n\n'));
  expect(passages).toHaveLength(blockTexts.length);
  let offset = 0;
  blockTexts.forEach((block, index) => {
    const passage = passages[index]!;
    expect(passage.start).toBe(offset);
    expect(passage.end).toBe(offset + block.length);
    expect(text.slice(passage.start, passage.end)).toBe(block);
    offset += block.length + 2;
  });
}

const startByUrl = (previewId: string, url = requested, expectedAccountEpoch = 0) => ({
  expectedAccountEpoch, previewId, selector: { url },
});
const startBySource = (previewId: string, sourceId: string, expectedHead: string, expectedAccountEpoch = 0) => ({
  expectedAccountEpoch, previewId, selector: { sourceId, expectedHead },
});

function manualCapture(captureId: string, title: string, projectId: string | null, text: string, expectedRevision: number, expectedAccountEpoch = 0) {
  return {
    expectedAccountEpoch, expectedRevision, captureId, projectId, title, tags: ['research'],
    material: { url: requested, text, byline: 'Creator supplied byline', date: '2026-01-02' },
  };
}

describe('web capture owner', () => {
  it('previews a permitted article and saves the extracted text in the library', async () => {
    const requestedUrls: string[] = [];
    const fixture = await deviceStore(async url => { requestedUrls.push(url); return extraction(); });
    const previewId = uuid(), captureId = uuid();

    expect(value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx))).toEqual({ status: 'pending' });
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    expect(requestedUrls).toEqual([requested]);
    expect(preview).toMatchObject({
      requestedUrl: requested, finalUrl: redirected, title: 'Trial report', byline: 'A. Author', date: '2026-01-02',
      retrievedAt, extractorVersion: 'extractor-1', coverage: 'extracted', limitations: '',
    });
    const text = blocks.join('\n\n');
    expect(preview.text).toBe(text);
    expect(preview.digest).toBe(sha256(text));
    expectPassages(text, preview.passages, blocks);
    expect(Number.isNaN(Date.parse(preview.expiresAt))).toBe(false);

    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Trial report', tags: ['health'],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));
    expect(saved).toMatchObject({ revision: 1, unchanged: false });

    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.revision).toBe(1);
    expect(snapshot.sources).toHaveLength(1);
    expect(snapshot.sourceRevisions).toHaveLength(1);
    const source = snapshot.sources[0]!;
    const revision = snapshot.sourceRevisions[0]!;
    expect(source).toEqual({ id: saved.id, revisionId: saved.revisionId });
    expect(revision).toMatchObject({ id: saved.revisionId, sourceId: saved.id, kind: 'research', title: 'Trial report', reference: redirected, text, tags: ['health'] });
    expect(revision.web).toMatchObject({
      captureId, method: 'retrieved', metadataOrigin: 'publisher', requestedUrl: requested, finalUrl: redirected,
      title: 'Trial report', byline: 'A. Author', date: '2026-01-02', retrievedAt, extractorVersion: 'extractor-1',
      coverage: 'extracted', limitations: '', selection: null,
    });
    expect(revision.web?.digest).toBe(sha256(text));
    expect(revision.web?.receipt).toMatchObject({ projectId: null });
    expect(revision.web?.receipt?.submission).toMatch(/^[a-f0-9]{64}$/);
    expectPassages(revision.text, revision.web!.passages, blocks);
    expect(fixture.bytes()).not.toBeNull();

    expect(code(await fixture.store.getWebPreview({ expectedAccountEpoch: 0, previewId }, fixture.ctx))).toBe('NOT_FOUND');
    expect(fixture.published.filter(entry => entry.event === 'changed')).toHaveLength(1);
  });

  it('saves a retrieved capture into a project and rewrites its brief context', async () => {
    const fixture = await deviceStore(async () => extraction());
    const projectId = value(await fixture.store.createProject({ expectedRevision: 0, name: 'Trial project' }, fixture.ctx)).id!;
    const before = value(await fixture.store.readWorkspace(null, fixture.ctx));
    const briefBefore = before.projects[0]!.briefRevisionId;
    const previewId = uuid(), captureId = uuid();

    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: before.revision, captureId, projectId, title: 'Trial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));

    const after = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(after.revision).toBe(before.revision + 1);
    const project = after.projects[0]!;
    expect(project.sourceIds).toEqual([saved.id]);
    expect(project.briefRevisionId).not.toBe(briefBefore);
    expect(after.briefs.find(item => item.id === project.briefRevisionId)?.sourceRevisionIds).toEqual([saved.revisionId]);
    expect(after.sources[0]!.revisionId).toBe(saved.revisionId);
  });

  it('saves a permitted paste in device mode without inventing retrieval facts', async () => {
    const fixture = await deviceStore();
    const previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    expect(await settled(fixture.store, fixture.ctx, previewId)).toEqual({ status: 'failed', error: 'disabled' });

    const captureId = uuid(), text = 'Only the passages the creator may use';
    const saved = value(await fixture.store.saveWebCapture(manualCapture(captureId, 'Pasted selection', null, text, 0), fixture.ctx));
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    const revision = snapshot.sourceRevisions.find(item => item.id === saved.revisionId)!;
    expect(revision).toMatchObject({ kind: 'research', reference: requested, text, title: 'Pasted selection' });
    expect(revision.web).toMatchObject({
      captureId, method: 'pasted', metadataOrigin: 'creator', finalUrl: requested,
      coverage: 'selection', byline: 'Creator supplied byline', date: '2026-01-02', title: null,
    });
    expect(revision.web).not.toHaveProperty('retrievedAt');
    expect(revision.web).not.toHaveProperty('extractorVersion');
    expect(revision.web?.digest).toBe(sha256(text));
    expect(revision.web?.receipt?.submission).toMatch(/^[a-f0-9]{64}$/);
    expectPassages(text, revision.web!.passages, [text]);
  });

  it('labels partial extraction and requires explicit acceptance before saving', async () => {
    const fixture = await accountStore();
    fixture.services.extractArticle = async () => extraction({ coverage: 'partial', limitations: 'Navigation and comments were omitted.' });
    const previewId = uuid(), captureId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    expect(preview).toMatchObject({ coverage: 'partial', limitations: 'Navigation and comments were omitted.' });

    const refused = await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Partial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx);
    expect(code(refused)).toBe('INVALID_INPUT');
    expect(fixture.cloud()).toBeNull();

    const accepted = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Partial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: true },
    }, fixture.ctx));
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    const revision = snapshot.sourceRevisions.find(item => item.id === accepted.revisionId)!;
    expect(revision.web).toMatchObject({ method: 'retrieved', coverage: 'partial', limitations: 'Navigation and comments were omitted.' });
    expect(fixture.cloud()?.revision).toBe(1);
  });

  it('clips the second of two identical Unicode passages without splitting surrogate pairs', async () => {
    const marker = 'Repeat marker 🙂';
    const repeated = [marker, marker];
    const text = repeated.join('\n\n');
    const start = text.lastIndexOf(marker);
    const end = start + marker.length;
    const fixture = await deviceStore(async () => extraction({ blocks: repeated }));
    const previewId = uuid(), captureId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    expect(preview.text).toBe(text);

    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Second passage', tags: [],
      material: { previewId, digest: preview.digest, selection: { start, end }, acceptPartial: false },
    }, fixture.ctx));
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    const revision = snapshot.sourceRevisions.find(item => item.id === saved.revisionId)!;
    expect(revision.text).toBe(marker);
    expect(revision.web?.digest).toBe(sha256(marker));
    expect(revision.web?.method === 'retrieved' && revision.web.selection).toEqual({ start, end, parentDigest: preview.digest });
    expect(revision.web?.passages[0]?.ordinal).toBe(1);
    expectPassages(revision.text, revision.web!.passages, [marker]);

    const splitPreview = uuid();
    value(await fixture.store.startWebPreview(startByUrl(splitPreview), fixture.ctx));
    const splitReady = await readyPreview(fixture.store, fixture.ctx, splitPreview);
    const surrogate = marker.indexOf('🙂');
    const split = await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: snapshot.revision, captureId: uuid(), projectId: null, title: 'Split passage', tags: [],
      material: { previewId: splitPreview, digest: splitReady.digest, selection: { start, end: start + surrogate + 1 }, acceptPartial: false },
    }, fixture.ctx);
    expect(code(split)).toBe('INVALID_INPUT');
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions).toHaveLength(1);

    const nextId = uuid();
    value(await fixture.store.startWebPreview(startBySource(nextId, saved.id, saved.revisionId), fixture.ctx));
    const next = await readyPreview(fixture.store, fixture.ctx, nextId);
    const moved = value(await fixture.store.adoptWebUpdate({
      expectedAccountEpoch: 0, expectedRevision: snapshot.revision, captureId: uuid(),
      sourceId: saved.id, expectedHead: saved.revisionId, previewId: nextId, digest: next.digest,
      selection: { start: 0, end: marker.length }, acceptPartial: false,
    }, fixture.ctx));
    expect(moved.unchanged).toBe(false);
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions[1]?.web?.passages[0]?.ordinal).toBe(0);
  });

  it('resolves an identical replay to the original commit before stale revision checks', async () => {
    const fixture = await deviceStore();
    const captureId = uuid(), text = 'A single permitted passage';
    const first = value(await fixture.store.saveWebCapture(manualCapture(captureId, 'Replay passage', null, text, 0), fixture.ctx));
    value(await fixture.store.createProject({ expectedRevision: 1, name: 'Later work' }, fixture.ctx));
    const afterWork = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(afterWork.revision).toBe(2);

    const replay = await fixture.store.saveWebCapture(manualCapture(captureId, 'Replay passage', null, text, 0), fixture.ctx);
    expect(code(replay)).toBe('OK');
    expect(value(replay)).toMatchObject({ id: first.id, revisionId: first.revisionId, unchanged: false });
    const afterReplay = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(afterReplay.revision).toBe(2);
    expect(afterReplay.sourceRevisions).toHaveLength(1);
    expect(afterReplay.sourceRevisions[0]!.web?.receipt).toEqual(afterWork.sourceRevisions[0]!.web?.receipt);

    const changed = await fixture.store.saveWebCapture(manualCapture(captureId, 'Different title', null, text, 2), fixture.ctx);
    expect(code(changed)).toBe('CONFLICT');
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions).toHaveLength(1);
  });

  it('reports no changes for an identical refresh and adopts a changed edition', async () => {
    const revisedBlocks = ['Trial findings', '39 of 80 participants returned.', blocks[2]!];
    const responses: unknown[] = [
      extraction(),
      extraction({ retrievedAt: '2026-05-01T00:00:00.000Z' }),
      extraction({ blocks: revisedBlocks }),
    ];
    const calls: string[] = [];
    const fixture = await deviceStore(async url => { calls.push(url); return responses.shift(); });
    const captureId = uuid(), previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Trial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));

    const unchangedPreview = uuid();
    value(await fixture.store.startWebPreview(startBySource(unchangedPreview, saved.id, saved.revisionId), fixture.ctx));
    const unchangedReady = await readyPreview(fixture.store, fixture.ctx, unchangedPreview);
    expect(calls[1]).toBe(requested);
    expect(unchangedReady.text).toBe(preview.text);
    const unchanged = value(await fixture.store.adoptWebUpdate({
      expectedAccountEpoch: 0, expectedRevision: 1, captureId: uuid(), sourceId: saved.id, expectedHead: saved.revisionId,
      previewId: unchangedPreview, digest: unchangedReady.digest, selection: null, acceptPartial: false,
    }, fixture.ctx));
    expect(unchanged).toEqual({ revision: 1, id: saved.id, revisionId: saved.revisionId, unchanged: true });
    const held = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(held.revision).toBe(1);
    expect(held.sourceRevisions).toHaveLength(1);

    const adoptId = uuid(), changedPreview = uuid();
    value(await fixture.store.startWebPreview(startBySource(changedPreview, saved.id, saved.revisionId), fixture.ctx));
    const changedReady = await readyPreview(fixture.store, fixture.ctx, changedPreview);
    const adopted = value(await fixture.store.adoptWebUpdate({
      expectedAccountEpoch: 0, expectedRevision: 1, captureId: adoptId, sourceId: saved.id, expectedHead: saved.revisionId,
      previewId: changedPreview, digest: changedReady.digest, selection: null, acceptPartial: false,
    }, fixture.ctx));
    expect(adopted).toMatchObject({ revision: 2, id: saved.id, unchanged: false });
    expect(adopted.revisionId).not.toBe(saved.revisionId);

    const after = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(after.sources[0]!.revisionId).toBe(adopted.revisionId);
    expect(after.sourceRevisions).toHaveLength(2);
    const original = after.sourceRevisions.find(item => item.id === saved.revisionId)!;
    const edition = after.sourceRevisions.find(item => item.id === adopted.revisionId)!;
    expect(original.text).toBe(preview.text);
    expect(original.web?.captureId).toBe(captureId);
    expect(original.web?.receipt?.submission).toMatch(/^[a-f0-9]{64}$/);
    expect(edition.text).toBe(revisedBlocks.join('\n\n'));
    expect(edition.web).toMatchObject({ method: 'retrieved', captureId: adoptId, requestedUrl: requested, finalUrl: redirected });
    expect(edition.web?.digest).toBe(sha256(revisedBlocks.join('\n\n')));
    expectPassages(edition.text, edition.web!.passages, revisedBlocks);
  });

  it('restores an earlier web revision with its capture facts and a fresh review requirement', async () => {
    const fixture = await deviceStore(async () => extraction());
    const captureId = uuid(), previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Trial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));
    const before = value(await fixture.store.readWorkspace(null, fixture.ctx));
    const original = before.sourceRevisions.find(item => item.id === saved.revisionId)!;

    const restoredId = value(await fixture.store.restoreSource({ expectedRevision: 1, sourceId: saved.id, revisionId: saved.revisionId }, fixture.ctx)).id!;
    const after = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(after.revision).toBe(2);
    expect(after.sources[0]!.revisionId).toBe(restoredId);
    expect(restoredId).not.toBe(saved.revisionId);
    const restored = after.sourceRevisions.find(item => item.id === restoredId)!;
    expect(restored.text).toBe(original.text);
    expect(restored.reference).toBe(original.reference);
    expect(restored.web?.captureId).toBe(captureId);
    expect(restored.web?.method).toBe('retrieved');
    expect(restored.web?.digest).toBe(original.web?.digest);
    expect(restored.web?.passages).toEqual(original.web?.passages);
    expect(restored.web?.receipt).toBeUndefined();
    expect(after.sourceRevisions.find(item => item.id === saved.revisionId)?.web?.receipt?.submission).toMatch(/^[a-f0-9]{64}$/);
  });

  it('binds a preview to the originating window', async () => {
    const requestedUrls: string[] = [];
    const fixture = await deviceStore(async url => { requestedUrls.push(url); return extraction(); });
    const owner = context(7), other = context(8);
    const previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), owner));
    const preview = await readyPreview(fixture.store, owner, previewId);

    expect(code(await fixture.store.startWebPreview(startByUrl(previewId), other))).toBe('NOT_FOUND');
    expect(code(await fixture.store.getWebPreview({ expectedAccountEpoch: 0, previewId }, other))).toBe('NOT_FOUND');
    expect(code(await fixture.store.discardWebPreview({ expectedAccountEpoch: 0, previewId }, other))).toBe('NOT_FOUND');
    expect(code(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Other window', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, other))).toBe('NOT_FOUND');
    expect(requestedUrls).toEqual([requested]);

    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Owner window', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, owner));
    expect(saved.revision).toBe(1);
    expect(value(await fixture.store.readWorkspace(null, owner)).sources).toHaveLength(1);
  });

  it('cancels a pending retrieval and ignores the late response', async () => {
    let release!: (result: unknown) => void;
    const signals: AbortSignal[] = [];
    const fixture = await deviceStore((_url, signal) => new Promise<unknown>(resolve => { signals.push(signal); release = resolve; }));
    const previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    await until(() => signals.length === 1, 'retrieval dispatch');

    expect(code(await fixture.store.discardWebPreview({ expectedAccountEpoch: 0, previewId }, fixture.ctx))).toBe('OK');
    expect(signals[0]!.aborted).toBe(true);
    expect(code(await fixture.store.getWebPreview({ expectedAccountEpoch: 0, previewId }, fixture.ctx))).toBe('NOT_FOUND');

    release(extraction());
    await sleep(30);
    expect(code(await fixture.store.getWebPreview({ expectedAccountEpoch: 0, previewId }, fixture.ctx))).toBe('NOT_FOUND');
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.revision).toBe(0);
    expect(snapshot.sources).toHaveLength(0);
    expect(fixture.published.filter(entry => entry.event === 'changed')).toHaveLength(0);
    expect(code(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Cancelled', tags: [],
      material: { previewId, digest: sha256('x'), selection: null, acceptPartial: false },
    }, fixture.ctx))).toBe('NOT_FOUND');
  });

  it('drops previews and late responses when the account epoch changes', async () => {
    let release!: (result: unknown) => void;
    const signals: AbortSignal[] = [];
    const fixture = await accountStore();
    fixture.services.extractArticle = (_url, signal) => new Promise<unknown>(resolve => { signals.push(signal); release = resolve; });
    const previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    await until(() => signals.length === 1, 'retrieval dispatch');

    fixture.bumpEpoch();
    value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(signals[0]!.aborted).toBe(true);
    expect(fixture.published).toContainEqual({ event: 'changed', payload: { revision: 0, accountEpoch: 1 } });

    release(extraction());
    await sleep(30);
    expect(code(await fixture.store.getWebPreview({ expectedAccountEpoch: 0, previewId }, fixture.ctx))).toBe('CONFLICT');
    expect(code(await fixture.store.getWebPreview({ expectedAccountEpoch: 1, previewId }, fixture.ctx))).toBe('NOT_FOUND');
    expect(code(await fixture.store.saveWebCapture(manualCapture(uuid(), 'Stale epoch', null, 'Synthetic text', 0), fixture.ctx))).toBe('CONFLICT');
    expect(fixture.cloud()).toBeNull();
  });

  it('rejects an unknown preview, stale revision or stale epoch without writing', async () => {
    const fixture = await accountStore();
    expect(code(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Unknown', tags: [],
      material: { previewId: uuid(), digest: sha256('text'), selection: null, acceptPartial: false },
    }, fixture.ctx))).toBe('NOT_FOUND');
    expect(code(await fixture.store.saveWebCapture(manualCapture(uuid(), 'Stale', null, 'Synthetic text', 4), fixture.ctx))).toBe('CONFLICT');
    expect(code(await fixture.store.saveWebCapture(manualCapture(uuid(), 'Wrong epoch', null, 'Synthetic text', 0, 9), fixture.ctx))).toBe('CONFLICT');
    expect(fixture.cloud()).toBeNull();
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).revision).toBe(0);
  });

  it('limits concurrent retrievals and retained previews', async () => {
    const pending = new Map<string, (result: unknown) => void>();
    const calls: string[] = [];
    const fixture = await deviceStore((url, _signal) => new Promise<unknown>(resolve => { calls.push(url); pending.set(url, resolve); }));
    const ids = [uuid(), uuid(), uuid()];
    const urls = [requested, 'https://example.com/reports/second', 'https://example.com/reports/third'];
    value(await fixture.store.startWebPreview(startByUrl(ids[0]!, urls[0]!), fixture.ctx));
    value(await fixture.store.startWebPreview(startByUrl(ids[1]!, urls[1]!), fixture.ctx));
    expect(code(await fixture.store.startWebPreview(startByUrl(ids[2]!, urls[2]!), fixture.ctx))).toBe('BUSY');
    await until(() => calls.length === 2, 'two dispatched retrievals');
    pending.get(urls[0]!)!(extraction({ finalUrl: urls[0]! }));
    await readyPreview(fixture.store, fixture.ctx, ids[0]!);
    value(await fixture.store.startWebPreview(startByUrl(ids[2]!, urls[2]!), fixture.ctx));

    const retained = await deviceStore(async url => extraction({ finalUrl: url }));
    for (let index = 0; index < 8; index++) {
      const id = uuid(), url = `https://example.com/reports/retained-${index}`;
      value(await retained.store.startWebPreview(startByUrl(id, url), retained.ctx));
      await readyPreview(retained.store, retained.ctx, id);
    }
    expect(code(await retained.store.startWebPreview(startByUrl(uuid(), 'https://example.com/reports/retained-8'), retained.ctx))).toBe('BUSY');
  });

  it('replays the original receipt when another window wins the cloud compare-and-set race', async () => {
    const fixture = accountFixture();
    const first = await createStore(fixture.handle(), fixture.publish, fixture.services);
    const second = await createStore(fixture.handle(), fixture.publish, fixture.services);
    disposers.push(first.dispose, second.dispose);
    const ctx = context(1);
    value(await first.readWorkspace(null, ctx));
    value(await second.readWorkspace(null, ctx));
    const captureId = uuid(), text = 'Synthetic shared passage';

    const winner = value(await first.saveWebCapture(manualCapture(captureId, 'Shared capture', null, text, 0), ctx));
    const replay = await second.saveWebCapture(manualCapture(captureId, 'Shared capture', null, text, 0), ctx);
    expect(code(replay)).toBe('OK');
    expect(value(replay)).toMatchObject({ id: winner.id, revisionId: winner.revisionId });
    const cloud = fixture.cloud()!;
    expect(cloud.revision).toBe(1);
    expect(cloud.sources).toHaveLength(1);
    expect(cloud.sourceRevisions).toHaveLength(1);
    expect(cloud.sourceRevisions[0]!.web?.captureId).toBe(captureId);
    expect(fixture.published.filter(entry => entry.event === 'changed')).toHaveLength(1);

    const loser = await second.saveWebCapture(manualCapture(uuid(), 'Different capture', null, 'Other synthetic passage', 0), ctx);
    expect(code(loser)).toBe('CONFLICT');
    expect(fixture.cloud()!.sourceRevisions).toHaveLength(1);
  });

  it('serializes concurrent saves of the same capture into one revision', async () => {
    const fixture = await deviceStore();
    const captureId = uuid(), text = 'Concurrent synthetic passage';
    const [left, right] = await Promise.all([
      fixture.store.saveWebCapture(manualCapture(captureId, 'Concurrent', null, text, 0), fixture.ctx),
      fixture.store.saveWebCapture(manualCapture(captureId, 'Concurrent', null, text, 0), fixture.ctx),
    ]);
    expect([code(left), code(right)]).toEqual(['OK', 'OK']);
    expect(value(left)).toMatchObject({ revision: 1, unchanged: false });
    expect(value(right)).toMatchObject({ revision: 1, unchanged: false, id: value(left).id, revisionId: value(left).revisionId });
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.revision).toBe(1);
    expect(snapshot.sources).toHaveLength(1);
    expect(snapshot.sourceRevisions).toHaveLength(1);
  });

  it('serializes two concurrent captures on the same revision into one commit', async () => {
    const fixture = await deviceStore();
    const [left, right] = await Promise.all([
      fixture.store.saveWebCapture(manualCapture(uuid(), 'First', null, 'First synthetic passage', 0), fixture.ctx),
      fixture.store.saveWebCapture(manualCapture(uuid(), 'Second', null, 'Second synthetic passage', 0), fixture.ctx),
    ]);
    expect([code(left), code(right)]).toEqual(['OK', 'CONFLICT']);
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.revision).toBe(1);
    expect(snapshot.sources).toHaveLength(1);
  });

  it('requires current web passage support for approval and drops it after an update', async () => {
    const revisedBlocks = ['Trial findings', '39 of 80 participants returned.'];
    const responses: unknown[] = [extraction({ blocks: [...blocks.slice(0, 2)] }), extraction({ blocks: revisedBlocks })];
    const fixture = await deviceStore(async () => responses.shift());
    const projectId = value(await fixture.store.createProject({ expectedRevision: 0, name: 'Trial project' }, fixture.ctx)).id!;
    const previewId = uuid(), captureId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 1, captureId, projectId, title: 'Trial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));
    const passageId = value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions.find(item => item.id === saved.revisionId)!.web!.passages[0]!.id;

    const pieceId = value(await fixture.store.createPiece({ expectedRevision: 2, projectId, name: 'Trial post', channel: 'linkedin' }, fixture.ctx)).id!;
    value(await fixture.store.savePiece({ expectedRevision: 3, pieceId, body: { channel: 'linkedin', segments: ['41 of 80 participants returned.'] } }, fixture.ctx));

    expect(code(await fixture.store.saveReview({
      expectedRevision: 4, pieceId, checks, questions: [], notes: '',
      supportingPassages: [{ sourceRevisionId: saved.revisionId, passageId: uuid(), fidelity: true, suitability: true }],
    }, fixture.ctx))).toBe('INVALID_INPUT');

    value(await fixture.store.saveReview({ expectedRevision: 4, pieceId, checks, questions: [], notes: '' }, fixture.ctx));
    expect(code(await fixture.store.approvePiece({ expectedRevision: 5, pieceId }, fixture.ctx))).toBe('CONFLICT');

    value(await fixture.store.saveReview({
      expectedRevision: 5, pieceId, checks, questions: [], notes: 'Reviewed the exact passage',
      supportingPassages: [{ sourceRevisionId: saved.revisionId, passageId, fidelity: true, suitability: true }],
    }, fixture.ctx));
    value(await fixture.store.approvePiece({ expectedRevision: 6, pieceId }, fixture.ctx));
    expect(value(await fixture.store.getDelivery({ projectId, pieceId: null }, fixture.ctx)).pieces).toHaveLength(1);

    const refreshId = uuid();
    value(await fixture.store.startWebPreview(startBySource(refreshId, saved.id, saved.revisionId), fixture.ctx));
    const refresh = await readyPreview(fixture.store, fixture.ctx, refreshId);
    const adopted = value(await fixture.store.adoptWebUpdate({
      expectedAccountEpoch: 0, expectedRevision: 7, captureId: uuid(), sourceId: saved.id, expectedHead: saved.revisionId,
      previewId: refreshId, digest: refresh.digest, selection: null, acceptPartial: false,
    }, fixture.ctx));
    expect(adopted.unchanged).toBe(false);
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).sources[0]!.revisionId).toBe(adopted.revisionId);
    expect(value(await fixture.store.getDelivery({ projectId, pieceId: null }, fixture.ctx)).pieces).toHaveLength(0);
  });

  it('rejects ordinary edits that would rewrite a captured quote', async () => {
    const fixture = await deviceStore(async () => extraction());
    const captureId = uuid(), previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Trial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));
    const text = blocks.join('\n\n');

    expect(code(await fixture.store.saveSource({
      expectedRevision: 1, sourceId: saved.id, title: 'Rewritten', kind: 'research', text: `${text} edited`, reference: redirected, tags: [],
    }, fixture.ctx))).toBe('INVALID_INPUT');
    expect(code(await fixture.store.saveSource({
      expectedRevision: 1, sourceId: saved.id, title: 'Trial report', kind: 'notes', text, reference: redirected, tags: [],
    }, fixture.ctx))).toBe('INVALID_INPUT');
    expect(code(await fixture.store.saveSource({
      expectedRevision: 1, sourceId: saved.id, title: 'Trial report', kind: 'research', text, reference: 'https://example.com/other', tags: [],
    }, fixture.ctx))).toBe('INVALID_INPUT');

    value(await fixture.store.saveSource({
      expectedRevision: 1, sourceId: saved.id, title: 'Trial report (metadata)', kind: 'research', text, reference: redirected, tags: ['reviewed'],
    }, fixture.ctx));
    const after = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(after.sourceRevisions).toHaveLength(2);
    const head = after.sources[0]!.revisionId!;
    expect(head).not.toBe(saved.revisionId);
    const revision = after.sourceRevisions.find(item => item.id === head)!;
    expect(revision.text).toBe(text);
    expect(revision.web?.method).toBe('retrieved');
    expect(revision.web?.captureId).toBe(captureId);
    expect(revision.web?.digest).toBe(sha256(text));
    expect(revision.web?.receipt).toBeUndefined();
  });

  it('starts a refresh from the saved request address and rejects unsupported selectors', async () => {
    const calls: string[] = [];
    const fixture = await deviceStore(async url => { calls.push(url); return extraction(); });
    const previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    const saved = value(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Trial report', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx));

    const refreshId = uuid();
    value(await fixture.store.startWebPreview(startBySource(refreshId, saved.id, saved.revisionId), fixture.ctx));
    await readyPreview(fixture.store, fixture.ctx, refreshId);
    expect(calls).toEqual([requested, requested]);

    expect(code(await fixture.store.startWebPreview(startBySource(uuid(), saved.id, uuid()), fixture.ctx))).toBe('CONFLICT');

    const pasted = value(await fixture.store.saveWebCapture(manualCapture(uuid(), 'Pasted', null, 'Pasted synthetic passage', 1), fixture.ctx));
    expect(code(await fixture.store.startWebPreview(startBySource(uuid(), pasted.id, pasted.revisionId), fixture.ctx))).toBe('INVALID_INPUT');

    for (const url of ['https://user:secret@example.com/report', 'https://localhost/report', 'HTTPS://EXAMPLE.COM/report']) {
      expect(code(await fixture.store.startWebPreview(startByUrl(uuid(), url), fixture.ctx))).toBe('INVALID_INPUT');
    }
    expect(calls).toEqual([requested, requested]);
  });

  it('reports safe failures for malformed and unavailable extractor responses', async () => {
    let call = 0;
    const fixture = await deviceStore(async () => {
      call++;
      if (call === 1) return { version: 1 };
      if (call === 2) return { error: 'denied' };
      throw new Error('Synthetic transport failure with secret detail');
    });
    const first = uuid(), second = uuid(), third = uuid();
    value(await fixture.store.startWebPreview(startByUrl(first), fixture.ctx));
    expect(await settled(fixture.store, fixture.ctx, first)).toEqual({ status: 'failed', error: 'unreadable' });
    value(await fixture.store.startWebPreview(startByUrl(second), fixture.ctx));
    expect(await settled(fixture.store, fixture.ctx, second)).toEqual({ status: 'failed', error: 'denied' });
    value(await fixture.store.startWebPreview(startByUrl(third), fixture.ctx));
    expect(await settled(fixture.store, fixture.ctx, third)).toEqual({ status: 'failed', error: 'offline' });
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).revision).toBe(0);
    expect(code(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Failed preview', tags: [],
      material: { previewId: third, digest: sha256('x'), selection: null, acceptPartial: false },
    }, fixture.ctx))).toBe('NOT_FOUND');
  });

  it('rejects markup, a bare link and a title masquerading as an extraction', async () => {
    const responses = ['<article>Raw HTML</article>', 'https://example.com/', 'Title only'];
    const fixture = await deviceStore(async () => extraction({ title: 'Title only', blocks: [responses.shift()!] }));
    while (responses.length) {
      const id = uuid();
      value(await fixture.store.startWebPreview(startByUrl(id), fixture.ctx));
      expect(await settled(fixture.store, fixture.ctx, id)).toEqual({ status: 'failed', error: 'unreadable' });
    }
  });

  it('refuses account saves while web capture is disabled for accounts', async () => {
    const fixture = await accountStore(false);
    fixture.services.extractArticle = async () => extraction();
    const previewId = uuid();
    value(await fixture.store.startWebPreview(startByUrl(previewId), fixture.ctx));
    const preview = await readyPreview(fixture.store, fixture.ctx, previewId);
    expect(code(await fixture.store.saveWebCapture({
      expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null, title: 'Account capture', tags: [],
      material: { previewId, digest: preview.digest, selection: null, acceptPartial: false },
    }, fixture.ctx))).toBe('FORBIDDEN');
    expect(code(await fixture.store.saveWebCapture(manualCapture(uuid(), 'Account paste', null, 'Synthetic passage', 0), fixture.ctx))).toBe('FORBIDDEN');
    expect(fixture.cloud()).toBeNull();
  });
});

describe('web capture recovery and reservation boundaries', () => {
  it('cancels before dispatch and expires ten minutes after completion despite reads', async () => {
    vi.useFakeTimers();
    const extract = vi.fn(async () => extraction());
    const { store, ctx } = await deviceStore(extract);
    const first = uuid();
    value(await store.startWebPreview(startByUrl(first), ctx));
    value(await store.discardWebPreview({ expectedAccountEpoch: 0, previewId: first }, ctx));
    await vi.advanceTimersByTimeAsync(100);
    expect(extract).not.toHaveBeenCalled();
    const previewId = uuid();
    const key = { expectedAccountEpoch: 0, previewId };
    value(await store.startWebPreview(startByUrl(previewId), ctx));
    await vi.advanceTimersByTimeAsync(100);
    const ready = value(await store.getWebPreview(key, ctx));
    if (ready.status !== 'ready') throw new Error('No preview');
    await vi.advanceTimersByTimeAsync(Date.parse(ready.expiresAt) - Date.now() - 1);
    expect(value(await store.getWebPreview(key, ctx))).toEqual(ready);
    await vi.advanceTimersByTimeAsync(1);
    expect(code(await store.getWebPreview(key, ctx))).toBe('NOT_FOUND');
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('recovers a lost acknowledgement after restart without a second retrieval or commit', async () => {
    const fixture = deviceFixture(async () => extraction());
    const first = await createStore(fixture.handle(), fixture.publish, fixture.services);
    const ctx = context(1), previewId = uuid();
    value(await first.startWebPreview(startByUrl(previewId), ctx));
    const preview = await readyPreview(first, ctx, previewId);
    const input = { expectedAccountEpoch: 0, expectedRevision: 0, captureId: uuid(), projectId: null,
      title: 'Interrupted', tags: [], material: { previewId, digest: preview.digest, selection: null, acceptPartial: false } };
    await first.saveWebCapture(input, ctx);
    await first.dispose();
    delete fixture.services.extractArticle;
    const restarted = await createStore(fixture.handle(), fixture.publish, fixture.services);
    disposers.push(restarted.dispose);
    const snapshot = value(await restarted.readWorkspace(null, ctx));
    const origin = snapshot.sourceRevisions.find(item => item.web?.captureId === input.captureId);
    expect(origin?.web?.receipt).toBeDefined();
    expect(value(await restarted.saveWebCapture(input, ctx)).revisionId).toBe(origin?.id);
    expect(value(await restarted.readWorkspace(null, ctx))).toEqual(snapshot);
  });

  it('rejects corrupted offsets, text and receipts on cloud readback', async () => {
    const fixture = await accountStore();
    value(await fixture.store.saveWebCapture(manualCapture(uuid(), 'Test', null, 'Body', 0), fixture.ctx));
    const cloud = fixture.cloud()!;
    const revision = cloud.sourceRevisions[0]!;
    revision.web!.passages[0]!.end++;
    expect(code(await fixture.store.readWorkspace(null, fixture.ctx))).toBe('STORE_UNAVAILABLE');
    revision.web!.passages[0]!.end--;
    revision.text = 'Fake';
    expect(code(await fixture.store.readWorkspace(null, fixture.ctx))).toBe('STORE_UNAVAILABLE');
    revision.text = 'Body';
    cloud.sourceRevisions.push({ ...structuredClone(revision), id: uuid() });
    expect(code(await fixture.store.readWorkspace(null, fixture.ctx))).toBe('STORE_UNAVAILABLE');
  });

  it('keeps byte reservations for pending uploads when an article cannot fit', async () => {
    const {store, ctx} = await deviceStore();
    for (let i = 0; i < 2; i++) value(await store.beginImport({ expectedRevision: i, importId: uuid(), projectId: null,
      title: 'Pending', filename: 'pending.txt', format: 'txt', byteLength: 1048576 }, ctx));
    const body = 'a'.repeat(48000);
    let revision = 2;
    while (revision < 10) {
      const result = await store.saveWebCapture(manualCapture(uuid(), 'Large', null, body, revision), ctx);
      if (!result.ok) {
        expect(result.error.code).toBe('LIMIT_EXCEEDED');
        break;
      }
      revision++;
    }
    expect(revision).toBeLessThan(10);
    const snapshot = value(await store.readWorkspace(null, ctx));
    expect(snapshot.revision).toBe(revision);
    expect(snapshot.sources).toHaveLength(revision);
    expect(snapshot.sources.filter(source => source.import?.status === 'uploading')).toHaveLength(2);
  });
});
