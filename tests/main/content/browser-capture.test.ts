import { createHash, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { Result } from '../../../src/shared/types/ipc';
import type { Workspace } from '../../../src/shared/schemas/content';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
vi.mock('../../../src/electron-main/startup/delivery', () => ({
  deliverApprovedText: async () => true,
}));
import { parseBrowserCapture } from "../../../src/shared/schemas/content";
import { validWebSources } from '../../../src/electron-main/features/content/web-material';
import { providerSource } from '../../../src/electron-main/features/content/research-citations';
import { createStore } from '../../../src/electron-main/features/content/store';

type Ctx = { windowId: number; isAuthorized: () => boolean };

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map(dispose => dispose()));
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

const url = 'https://example.com/reports/trial';
const pageTitle = 'Trial report';
const text = '41 of 80 participants returned.';
const capturedAt = '2026-02-04T05:06:07.000Z';
const canonical = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const envelope = (fields: Record<string, unknown> = {}) => JSON.stringify({ format: 'content-selection/1', url, text, ...fields });

type Overrides = Partial<{ expectedAccountEpoch: number; expectedRevision: number; projectId: string | null; title: string; tags: string[] }>;
const capture = (captureId: string, raw: string, overrides: Overrides = {}) => ({
  expectedAccountEpoch: 0, expectedRevision: 0, captureId, projectId: null, title: 'Browser selection', tags: ['research'],
  material: { browserCapture: raw }, ...overrides,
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
      replace: async (contents: string) => { raw = contents; },
    }),
    bytes: () => raw,
  };
}

function accountFixture() {
  const snapshot = { epoch: 0, configured: true, mode: 'account' as const, email: 'synthetic@example.com', aiAvailable: false };
  let cloud: Workspace | null = null;
  const published: Array<{ event: string; payload: unknown }> = [];
  const services: ContentServices = {
    webAccountEnabled: true,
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
  };
}

async function deviceStore(extract?: (url: string, signal: AbortSignal) => Promise<unknown>) {
  const fixture = deviceFixture(extract);
  const store = await createStore(fixture.handle(), fixture.publish, fixture.services);
  disposers.push(store.dispose);
  return { ...fixture, store, ctx: context(1) };
}

function expectSinglePassage(passages: Array<{ ordinal: number; start: number; end: number }>, retained: string) {
  expect(passages).toHaveLength(1);
  expect(passages[0]).toMatchObject({ ordinal: 0, start: 0, end: retained.length });
  expect(retained.slice(passages[0]!.start, passages[0]!.end)).toBe(retained);
}

describe('browser selection capture', () => {
  it('confirms a browser selection with browser provenance and the authoritative save time', async () => {
    const fixture = await deviceStore();
    const captureId = uuid(), raw = envelope({ title: pageTitle, capturedAt });

    const saved = value(await fixture.store.saveWebCapture(capture(captureId, raw), fixture.ctx));
    expect(saved).toMatchObject({ revision: 1, unchanged: false });
    expect(typeof saved.id).toBe('string');
    expect(typeof saved.revisionId).toBe('string');

    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.revision).toBe(1);
    expect(snapshot.sources).toEqual([{ id: saved.id, revisionId: saved.revisionId }]);
    const revision = snapshot.sourceRevisions[0]!;
    expect(revision).toMatchObject({ id: saved.revisionId, sourceId: saved.id, kind: 'research', title: 'Browser selection', reference: url, text, tags: ['research'] });
    expect(revision.web).toMatchObject({
      captureId, method: 'browser', metadataOrigin: 'browser', finalUrl: url,
      title: pageTitle, byline: null, date: null, capturedAt, coverage: 'selection',
    });
    expect(revision.web?.digest).toBe(sha256(text));
    expect(revision.web?.savedAt).toMatch(canonical);
    expect(revision.web?.savedAt).not.toBe(capturedAt);
    expect(revision.web?.receipt).toMatchObject({ projectId: null });
    expect(revision.web?.receipt?.submission).toMatch(/^[a-f0-9]{64}$/);
    expectSinglePassage(revision.web!.passages, text);
    for (const absent of ['requestedUrl', 'retrievedAt', 'extractorVersion', 'limitations']) expect(revision.web).not.toHaveProperty(absent);
    expect(fixture.bytes()).not.toBeNull();
    expect(fixture.published).toContainEqual({ event: 'changed', payload: { revision: 1, accountEpoch: 0 } });
  });

  it('records absent browser metadata as null instead of inventing facts', async () => {
    const fixture = await deviceStore();
    const saved = value(await fixture.store.saveWebCapture(capture(uuid(), envelope()), fixture.ctx));
    const revision = value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions.find(item => item.id === saved.revisionId)!;
    expect(revision.web).toMatchObject({ method: 'browser', metadataOrigin: 'browser', title: null, byline: null, date: null, capturedAt: null, coverage: 'selection' });
    expect(revision.title).toBe('Browser selection');
    expectSinglePassage(revision.web!.passages, text);
  });

  it('preserves the exact supplied selection without splitting or rewriting it', async () => {
    const supplied = '  41 of 80 participants returned.\n\n“Why did the others leave?” 漢字 🙂  ';
    const fixture = await deviceStore();
    const saved = value(await fixture.store.saveWebCapture(capture(uuid(), envelope({ text: supplied, title: pageTitle })), fixture.ctx));
    const revision = value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions.find(item => item.id === saved.revisionId)!;
    expect(revision.text).toBe(supplied);
    expect(revision.web?.digest).toBe(sha256(supplied));
    expectSinglePassage(revision.web!.passages, supplied);
  });

  it('rejects malformed or oversized envelopes without writing or announcing a change', async () => {
    const fixture = await deviceStore();
    const tooLarge = `{"format":"content-selection/1","url":"${url}","text":"${'漢'.repeat(33000)}"}`;
    const invalid = [
      envelope({ format: 'content-selection/2' }),
      envelope({ extra: 1 }),
      envelope({ url: 'http://example.com/reports/trial' }),
      envelope({ url: 'https://0x7f.0.0.0xff/' }),
      envelope({ url: 'https://user:secret@example.com/reports/trial' }),
      envelope({ text: '   ' }),
      '{',
    ];
    for (const raw of invalid) expect(code(await fixture.store.saveWebCapture(capture(uuid(), raw), fixture.ctx))).toBe('INVALID_INPUT');
    for (const raw of [envelope({ text: 'a'.repeat(48001) }), tooLarge]) {
      const result = await fixture.store.saveWebCapture(capture(uuid(), raw), fixture.ctx);
      expect(['INVALID_INPUT', 'LIMIT_EXCEEDED']).toContain(code(result));
    }
    expect(fixture.bytes()).toBeNull();
    expect(fixture.published).toHaveLength(0);
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.revision).toBe(0);
    expect(snapshot.sources).toHaveLength(0);
    expect(snapshot.sourceRevisions).toHaveLength(0);
  });

  it('persists the confirmed capture across a restart and replays its original receipt', async () => {
    const fixture = await deviceStore();
    const captureId = uuid(), raw = envelope({ title: pageTitle, capturedAt });
    const first = value(await fixture.store.saveWebCapture(capture(captureId, raw), fixture.ctx));

    await fixture.store.dispose();
    disposers.splice(disposers.indexOf(fixture.store.dispose), 1);
    const reopened = await createStore(fixture.handle(), fixture.publish, fixture.services);
    disposers.push(reopened.dispose);
    const restored = value(await reopened.readWorkspace(null, fixture.ctx));
    expect(restored.revision).toBe(1);
    expect(restored.sources).toEqual([{ id: first.id, revisionId: first.revisionId }]);
    const revision = restored.sourceRevisions[0]!;
    expect(revision.text).toBe(text);
    expect(revision.web).toMatchObject({ captureId, method: 'browser', metadataOrigin: 'browser', title: pageTitle, capturedAt });

    // An identical replay resolves to the original commit before stale-revision checks.
    const replay = await reopened.saveWebCapture(capture(captureId, raw, { expectedRevision: 0 }), fixture.ctx);
    expect(code(replay)).toBe('OK');
    expect(value(replay)).toMatchObject({ id: first.id, revisionId: first.revisionId, unchanged: false });
    const structured = await reopened.saveWebCapture({
      ...capture(captureId, raw), material: { browserCapture: parseBrowserCapture(raw)! },
    }, fixture.ctx);
    expect(structured).toEqual(replay);
    const afterReplay = value(await reopened.readWorkspace(null, fixture.ctx));
    expect(afterReplay.revision).toBe(1);
    expect(afterReplay.sourceRevisions).toHaveLength(1);
    expect(fixture.published.filter(entry => entry.event === 'changed')).toHaveLength(1);

    // Changed choices under the same capture ID conflict and change nothing.
    const changed = await reopened.saveWebCapture(capture(captureId, envelope({ title: 'Edited in the browser' }), { expectedRevision: 1 }), fixture.ctx);
    expect(code(changed)).toBe('CONFLICT');
    const held = value(await reopened.readWorkspace(null, fixture.ctx));
    expect(held.revision).toBe(1);
    expect(held.sourceRevisions).toHaveLength(1);
    expect(held.sourceRevisions[0]!.web?.title).toBe(pageTitle);
  });

  it('links a browser selection into a project and rewrites its brief context', async () => {
    const fixture = await deviceStore();
    const projectId = value(await fixture.store.createProject({ expectedRevision: 0, name: 'Trial project' }, fixture.ctx)).id!;
    const before = value(await fixture.store.readWorkspace(null, fixture.ctx));
    const briefBefore = before.projects[0]!.briefRevisionId;

    const saved = value(await fixture.store.saveWebCapture(capture(uuid(), envelope({ title: pageTitle }), { expectedRevision: before.revision, projectId }), fixture.ctx));
    const after = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(after.revision).toBe(before.revision + 1);
    const project = after.projects[0]!;
    expect(project.sourceIds).toEqual([saved.id]);
    expect(project.briefRevisionId).not.toBe(briefBefore);
    expect(after.briefs.find(item => item.id === project.briefRevisionId)?.sourceRevisionIds).toEqual([saved.revisionId]);
    expect(after.sources[0]!.revisionId).toBe(saved.revisionId);
    expect(after.sourceRevisions.find(item => item.id === saved.revisionId)!.web?.receipt).toMatchObject({ projectId });
  });

  it('pins a research excerpt to the browser revision and preserves its reported time', async () => {
    const { store, ctx } = await deviceStore();
    const captureId = uuid();
    const saved = value(await store.saveWebCapture(capture(captureId, envelope({ title: pageTitle, capturedAt })), ctx));
    const projectId = value(await store.createProject({ expectedRevision: 1, name: 'Evidence' }, ctx)).id!;
    const selection = { start: 0, end: 8 };
    value(await store.addResearchToProject({ expectedRevision: 2, expectedAccountEpoch: 0, projectId,
      items: [{ sourceId: saved.id, sourceRevisionId: saved.revisionId, expectedHeadId: saved.revisionId, selection }] }, ctx));
    const workspace = value(await store.readWorkspace(null, ctx));
    const excerpt = workspace.sourceRevisions.at(-1)!;
    expect(excerpt).toMatchObject({ text: '41 of 80', reference: url, web: { captureId, capturedAt, method: 'browser',
      parent: { ...selection, sourceId: saved.id, sourceRevisionId: saved.revisionId, parentDigest: sha256(text) } } });
    expect(excerpt.web?.receipt).toBeUndefined();
    expect(providerSource(excerpt).web).toEqual({ method: 'browser', coverage: 'selection', limitations: 'Creator supplied' });
    expect(validWebSources(workspace)).toBe(true);
    if (excerpt.web?.method !== 'browser') throw new Error('Missing browser attribution');
    excerpt.web.capturedAt = null;
    expect(validWebSources(workspace)).toBe(false);
  });

  it('keeps browser provenance through restore and metadata edits but refuses quote rewrites', async () => {
    const fixture = await deviceStore();
    const captureId = uuid(), saved = value(await fixture.store.saveWebCapture(capture(captureId, envelope({ title: pageTitle, capturedAt })), fixture.ctx));
    const original = value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions[0]!;

    const restoredId = value(await fixture.store.restoreSource({ expectedRevision: 1, sourceId: saved.id, revisionId: saved.revisionId }, fixture.ctx)).id!;
    const afterRestore = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(afterRestore.revision).toBe(2);
    const restored = afterRestore.sourceRevisions.find(item => item.id === restoredId)!;
    expect(restoredId).not.toBe(saved.revisionId);
    expect(restored.text).toBe(original.text);
    expect(restored.reference).toBe(url);
    expect(restored.web).toMatchObject({ captureId, method: 'browser', metadataOrigin: 'browser', title: pageTitle, capturedAt, digest: sha256(text) });
    expect(restored.web?.passages).toEqual(original.web?.passages);
    expect(restored.web?.receipt).toBeUndefined();

    for (const rewrite of [
      { title: 'Rewritten', kind: 'research' as const, text: `${text} edited`, reference: url },
      { title: 'Rewritten', kind: 'notes' as const, text, reference: url },
      { title: pageTitle, kind: 'research' as const, text, reference: 'https://example.com/other' },
    ]) {
      expect(code(await fixture.store.saveSource({ expectedRevision: 2, sourceId: saved.id, tags: [], ...rewrite }, fixture.ctx))).toBe('INVALID_INPUT');
    }

    const edited = value(await fixture.store.saveSource({
      expectedRevision: 2, sourceId: saved.id, title: 'Trial report (metadata)', kind: 'research', text, reference: url, tags: ['reviewed'],
    }, fixture.ctx));
    const after = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(edited.id).toBe(saved.id);
    expect(after.sources[0]!.revisionId).not.toBe(restoredId);
    const revision = after.sourceRevisions.find(item => item.id === after.sources[0]!.revisionId)!;
    expect(revision.text).toBe(text);
    expect(revision.web).toMatchObject({ captureId, method: 'browser', metadataOrigin: 'browser', capturedAt, digest: sha256(text) });
    expect(revision.web?.receipt).toBeUndefined();
  });

  it('does not treat a browser selection as a refreshable article', async () => {
    const requestedUrls: string[] = [];
    const fixture = await deviceStore(async target => { requestedUrls.push(target); return { error: 'offline' }; });
    const saved = value(await fixture.store.saveWebCapture(capture(uuid(), envelope({ title: pageTitle })), fixture.ctx));
    const refresh = await fixture.store.startWebPreview({ expectedAccountEpoch: 0, previewId: uuid(), selector: { sourceId: saved.id, expectedHead: saved.revisionId } }, fixture.ctx);
    expect(code(refresh)).toBe('INVALID_INPUT');
    expect(requestedUrls).toEqual([]);
  });

  it('serializes identical replays into one revision and conflicts on a different capture', async () => {
    const fixture = await deviceStore();
    const captureId = uuid(), raw = envelope({ title: pageTitle });
    const [left, right] = await Promise.all([
      fixture.store.saveWebCapture(capture(captureId, raw), fixture.ctx),
      fixture.store.saveWebCapture(capture(captureId, raw), fixture.ctx),
    ]);
    expect([code(left), code(right)]).toEqual(['OK', 'OK']);
    expect(value(left)).toMatchObject({ revision: 1, unchanged: false });
    expect(value(right)).toMatchObject({ revision: 1, unchanged: false, id: value(left).id, revisionId: value(left).revisionId });
    const snapshot = value(await fixture.store.readWorkspace(null, fixture.ctx));
    expect(snapshot.sources).toHaveLength(1);
    expect(snapshot.sourceRevisions).toHaveLength(1);

    const [first, second] = await Promise.all([
      fixture.store.saveWebCapture(capture(uuid(), envelope({ text: 'First synthetic passage' }), { expectedRevision: 1 }), fixture.ctx),
      fixture.store.saveWebCapture(capture(uuid(), envelope({ text: 'Second synthetic passage' }), { expectedRevision: 1 }), fixture.ctx),
    ]);
    expect([code(first), code(second)]).toEqual(['OK', 'CONFLICT']);
    expect(value(await fixture.store.readWorkspace(null, fixture.ctx)).sourceRevisions).toHaveLength(2);
  });

  it('keeps one originating revision when another window wins the account compare-and-set race', async () => {
    const fixture = accountFixture();
    const first = await createStore(fixture.handle(), fixture.publish, fixture.services);
    const second = await createStore(fixture.handle(), fixture.publish, fixture.services);
    disposers.push(first.dispose, second.dispose);
    value(await first.readWorkspace(null, context(1)));
    value(await second.readWorkspace(null, context(2)));
    const captureId = uuid(), raw = envelope({ title: pageTitle, capturedAt });

    const winner = value(await first.saveWebCapture(capture(captureId, raw), context(1)));
    const replay = await second.saveWebCapture(capture(captureId, raw), context(2));
    expect(code(replay)).toBe('OK');
    expect(value(replay)).toMatchObject({ id: winner.id, revisionId: winner.revisionId, unchanged: false });

    const cloud = fixture.cloud()!;
    expect(cloud.revision).toBe(1);
    expect(cloud.sources).toHaveLength(1);
    expect(cloud.sourceRevisions).toHaveLength(1);
    const revision = cloud.sourceRevisions[0]!;
    expect(revision.web).toMatchObject({ captureId, method: 'browser', metadataOrigin: 'browser', title: pageTitle, capturedAt, byline: null, date: null });
    expect(fixture.published.filter(entry => entry.event === 'changed')).toHaveLength(1);

    const loser = await second.saveWebCapture(capture(uuid(), envelope({ text: 'Other synthetic passage' }), { expectedRevision: 0 }), context(2));
    expect(code(loser)).toBe('CONFLICT');
    expect(fixture.cloud()!.sourceRevisions).toHaveLength(1);
  });
});
