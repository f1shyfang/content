import { acceptOutputs, validRepurpose } from '../../../src/electron-main/features/content/repurpose';
import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import { ResourceWriteError } from '../../../src/electron-main/persistence/public';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { Result } from '../../../src/shared/types/ipc';
import * as s from '../../../src/shared/schemas/content';
import type {
  Body,
  RepurposeOrigin,
  RepurposeSet,
  RepurposeValue,
  Workspace,
} from '../../../src/shared/schemas/content';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
vi.mock('../../../src/electron-main/startup/delivery', () => ({
  deliverApprovedText: async () => true,
}));
import { createStore } from '../../../src/electron-main/features/content/store';

const allowed = { isAuthorized: () => true };
const code = <T>(r: Result<T>) => (r.ok ? 'OK' : r.error.code);
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
};
type Store = Awaited<ReturnType<typeof createStore>>;
type RepurposeRange = Extract<RepurposeOrigin, { kind: 'piece' }>['range'];
type SourceRange = Extract<RepurposeOrigin, { kind: 'source' }>['range'];

function fixture() {
  let raw: string | null = null;
  const handle: ResourceHandle<'content.workspace'> = {
    [resourceHandleBrand]: {
      resource: 'content.workspace',
      invariant: (v) => v,
    },
    read: async () => raw,
    replace: async (text) => {
      raw = text;
    },
  };
  const services: ContentServices = {
    getAccount: () => ({
      epoch: 0,
      configured: false,
      mode: 'device',
      email: '',
      aiAvailable: false,
    }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }),
    signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
    recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    loadWorkspace: async () => ({ ok: true, value: null }),
    saveWorkspace: async () => ({ ok: true, value: null }),
    generate: async () => {
      throw new Error('unavailable');
    },
    dispose: () => {},
  };
  return {
    handle,
    services,
    bytes: () => raw,
    setRaw: (text: string) => {
      raw = text;
    },
    freshHandle: (): ResourceHandle<'content.workspace'> => ({
      [resourceHandleBrand]: { resource: 'content.workspace', invariant: (v) => v },
      read: async () => raw,
      replace: async (text) => {
        raw = text;
      },
    }),
  };
}
type Fixture = ReturnType<typeof fixture>;

const snap = async (store: Store): Promise<Workspace> => value(await store.readWorkspace(null, allowed));
const sets = (w: Workspace): RepurposeSet[] => w.repurposeSets ?? [];
const linkedin = (text: string): Body => ({ channel: 'linkedin', segments: [text] });
const thread = (...segments: string[]): Body => ({ channel: 'x', segments });
const fromPiece = (pieceId: string, revisionId: string, range: RepurposeRange = null): RepurposeOrigin => ({
  kind: 'piece',
  pieceId,
  revisionId,
  range,
});
const fromPublication = (
  publicationId: string,
  pieceId: string,
  revisionId: string,
  range: RepurposeRange = null,
): RepurposeOrigin => ({ kind: 'publication', publicationId, pieceId, revisionId, range });
const fromSource = (sourceId: string, revisionId: string, range: SourceRange = null): RepurposeOrigin => ({
  kind: 'source',
  sourceId,
  revisionId,
  range,
});
const draft = (
  name: string,
  body: Body,
  treatment: RepurposeValue['treatment'] = 'adapt',
  direction = '',
): RepurposeValue => ({ name, body, treatment, direction });

type Work = {
  f: Fixture;
  store: Store;
  projectId: string;
  otherProjectId: string;
  pieceId: string;
  pieceRevisionId: string;
  pieceText: string;
  sourceId: string;
  sourceRevisionId: string;
  sourceText: string;
  foreignSourceId: string;
  foreignRevisionId: string;
  otherPieceId: string;
  otherRevisionId: string;
  otherPublicationId: string;
};

async function work(deliver?: Parameters<typeof createStore>[3]): Promise<Work> {
  const f = fixture(),
    store = await createStore(f.handle, () => {}, f.services, deliver);
  const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Experiment' }, allowed)).id!;
  const otherProjectId = value(
    await store.createProject({ expectedRevision: 1, name: 'Other project' }, allowed),
  ).id!;
  const sourceText = 'Note about the run.\nThe team tested a reminder.\nThe team tested a reminder.\nEnd.';
  const sourceId = value(
    await store.saveSource(
      {
        expectedRevision: 2,
        sourceId: null,
        title: 'Report',
        kind: 'notes',
        text: sourceText,
        reference: '',
        tags: [],
      },
      allowed,
    ),
  ).id!;
  value(await store.linkSource({ expectedRevision: 3, projectId, sourceId, linked: true }, allowed));
  const foreignSourceId = value(
    await store.saveSource(
      {
        expectedRevision: 4,
        sourceId: null,
        title: 'Foreign report',
        kind: 'notes',
        text: 'Foreign material',
        reference: '',
        tags: [],
      },
      allowed,
    ),
  ).id!;
  value(
    await store.linkSource(
      { expectedRevision: 5, projectId: otherProjectId, sourceId: foreignSourceId, linked: true },
      allowed,
    ),
  );
  const pieceText = '41 of 80 participants returned for a second session.\nWe tested a reminder.';
  const pieceId = value(
    await store.createPiece(
      { expectedRevision: 6, projectId, name: 'LinkedIn post', channel: 'linkedin' },
      allowed,
    ),
  ).id!;
  value(await store.savePiece({ expectedRevision: 7, pieceId, body: linkedin(pieceText) }, allowed));
  const otherPieceId = value(
    await store.createPiece(
      { expectedRevision: 8, projectId: otherProjectId, name: 'Other post', channel: 'linkedin' },
      allowed,
    ),
  ).id!;
  value(
    await store.savePiece({ expectedRevision: 9, pieceId: otherPieceId, body: linkedin('Other body') }, allowed),
  );
  const beforePublish = await snap(store);
  const otherRevisionId = beforePublish.pieces.find((piece) => piece.id === otherPieceId)!.revisionId;
  const otherPublicationId = value(
    await store.recordPublication(
      {
        expectedRevision: beforePublish.revision,
        pieceId: otherPieceId,
        revisionId: otherRevisionId,
        publishedAt: '2026-11-18',
        reference: '',
        notes: '',
      },
      allowed,
    ),
  ).id!;
  const state = await snap(store);
  return {
    f,
    store,
    projectId,
    otherProjectId,
    pieceId,
    pieceText,
    sourceId,
    sourceText,
    foreignSourceId,
    pieceRevisionId: state.pieces.find((piece) => piece.id === pieceId)!.revisionId,
    sourceRevisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!,
    foreignRevisionId: state.sources.find((source) => source.id === foreignSourceId)!.revisionId!,
    otherPieceId,
    otherRevisionId,
    otherPublicationId,
  };
}

describe('E15-A repurpose sets: manual adaptation, one output', () => {
  it('keeps the recorded publication as the origin after its draft moves on', async () => {
    const f = fixture(),
      store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Experiment' }, allowed)).id!;
    const pieceId = value(
      await store.createPiece(
        { expectedRevision: 1, projectId, name: 'LinkedIn post', channel: 'linkedin' },
        allowed,
      ),
    ).id!;
    const recordedBody = '41 of 80 participants returned for a second session. We tested a reminder.';
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: linkedin(recordedBody) }, allowed));
    const beforePublish = await snap(store);
    const publishedRevisionId = beforePublish.pieces.find((piece) => piece.id === pieceId)!.revisionId;
    const publicationId = value(
      await store.recordPublication(
        {
          expectedRevision: beforePublish.revision,
          pieceId,
          revisionId: publishedRevisionId,
          publishedAt: '2026-11-20',
          reference: '',
          notes: 'private note',
        },
        allowed,
      ),
    ).id!;
    value(
      await store.savePiece(
        {
          expectedRevision: (await snap(store)).revision,
          pieceId,
          body: linkedin('39 of 80 participants returned for a second session. We tested two reminders.'),
        },
        allowed,
      ),
    );
    const state = await snap(store);
    const newerRevisionId = state.pieces.find((piece) => piece.id === pieceId)!.revisionId;
    expect(newerRevisionId).not.toBe(publishedRevisionId);

    const operationId = randomUUID();
    const setId = value(
      await store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId,
          operationId,
          origin: fromPublication(publicationId, pieceId, publishedRevisionId),
          value: draft(
            'Method thread',
            thread(
              'Setup: 41 of 80 participants returned.',
              'Observation: we tested a reminder.',
              'Open question: why they returned.',
            ),
          ),
        },
        allowed,
      ),
    ).id!;
    const created = await snap(store);
    expect(sets(created)).toHaveLength(1);
    const only = sets(created)[0]!;
    expect(only).toMatchObject({
      id: setId,
      projectId,
      operationId,
      version: 1,
      dismissed: false,
      receipt: null,
      origin: { kind: 'publication', publicationId, pieceId, revisionId: publishedRevisionId, range: null },
    });
    expect(typeof only.creationDigest).toBe('string');
    expect(only.creationDigest.length).toBeGreaterThan(0);
    expect(Number.isFinite(Date.parse(only.createdAt))).toBe(true);
    expect(only.context).toEqual({
      briefRevisionId: created.projects.find((project) => project.id === projectId)!.briefRevisionId,
      sourceRevisionIds: [],
    });

    const original = s.repurposeOriginal(created, only.origin)!;
    expect(original).not.toBeNull();
    expect(original.channel).toBe('linkedin');
    expect(original.segments).toEqual([recordedBody]);
    expect(original.segments.join(' ')).not.toContain('39 of 80');
    expect(created.publications.find((publication) => publication.id === publicationId)!.body).toEqual(
      linkedin(recordedBody),
    );
    expect(created.publications.find((publication) => publication.id === publicationId)!.revisionId).toBe(
      publishedRevisionId,
    );
    expect(created.pieces.find((piece) => piece.id === pieceId)!.revisionId).toBe(newerRevisionId);
    expect(s.repurposeStale(created, only)).toBe('');
    expect(s.repurposeDuplicates(created, only)).toEqual([]);

    const acceptOperationId = randomUUID();
    const accepted = value(
      await store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: created.revision,
          projectId,
          setId,
          expectedVersion: 1,
          operationId: acceptOperationId,
          duplicateIds: [],
        },
        allowed,
      ),
    );
    const after = await snap(store);
    const child = after.pieces.find((piece) => piece.id === accepted.id)!;
    expect(child.projectId).toBe(projectId);
    const childRevision = after.pieceRevisions.find((revision) => revision.id === child.revisionId)!;
    expect(childRevision.body).toEqual(
      thread(
        'Setup: 41 of 80 participants returned.',
        'Observation: we tested a reminder.',
        'Open question: why they returned.',
      ),
    );
    expect(childRevision.context).toEqual({
      briefRevisionId: after.projects.find((project) => project.id === projectId)!.briefRevisionId,
      sourceRevisionIds: [],
    });
    expect(after.reviews.filter((review) => review.pieceId === child.id)).toHaveLength(0);
    expect(after.approvals.filter((approval) => approval.pieceId === child.id)).toHaveLength(0);
    expect(after.publications.filter((publication) => publication.pieceId === child.id)).toHaveLength(0);
    expect(after.deliveries).toHaveLength(0);
    expect(sets(after)[0]!.receipt).toMatchObject({
      operationId: acceptOperationId,
      pieceId: child.id,
      revisionId: child.revisionId,
      duplicateIds: [],
      version: 1,
    });
    expect(after.pieces.find((piece) => piece.id === pieceId)!.revisionId).toBe(newerRevisionId);
    expect(after.publications.find((publication) => publication.id === publicationId)!.body).toEqual(
      linkedin(recordedBody),
    );

    await store.dispose();
    const reopened = await createStore(f.freshHandle(), () => {}, f.services);
    try {
      const restored = await snap(reopened);
      expect(restored.repurposeSets).toEqual(after.repurposeSets);
      expect(s.repurposeOriginal(restored, sets(restored)[0]!.origin)!.segments).toEqual([recordedBody]);
      expect(restored.pieces.find((piece) => piece.id === accepted.id)!.revisionId).toBe(child.revisionId);
    } finally {
      await reopened.dispose();
    }
  });

  it('converts a thread to LinkedIn offline and keeps the exact manual wording', async () => {
    const w = await work(),
      generate = vi.fn(w.f.services.generate);
    w.f.services.generate = generate;
    let state = await snap(w.store);
    value(
      await w.store.savePiece(
        {
          expectedRevision: state.revision,
          pieceId: w.pieceId,
          body: thread('First: the reminder.', 'Second: 41 of 80 returned.'),
        },
        allowed,
      ),
    );
    state = await snap(w.store);
    const revisionId = state.pieces.find((piece) => piece.id === w.pieceId)!.revisionId;
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, revisionId),
          value: draft('Joined post', linkedin('First: the reminder.\n\nSecond: 41 of 80 returned.'), 'explain'),
        },
        allowed,
      ),
    ).id!;
    const edited = value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 1,
          action: {
            kind: 'edit',
            value: draft(
              'Joined post',
              linkedin('  First: the reminder.\n\nSecond: 41 of 80 returned.  '),
              'explain',
              'keep the denominator',
            ),
          },
        },
        allowed,
      ),
    );
    expect(edited.id).toBe(setId);
    const afterEdit = await snap(w.store);
    expect(sets(afterEdit)[0]!.value.body.segments).toEqual([
      '  First: the reminder.\n\nSecond: 41 of 80 returned.  ',
    ]);
    expect(sets(afterEdit)[0]!.value.direction).toBe('keep the denominator');
    const accepted = value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: afterEdit.revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 2,
          operationId: randomUUID(),
          duplicateIds: [],
        },
        allowed,
      ),
    );
    const after = await snap(w.store);
    const child = after.pieceRevisions.find(
      (revision) => revision.id === after.pieces.find((piece) => piece.id === accepted.id)!.revisionId,
    )!;
    expect(child.body).toEqual(linkedin('  First: the reminder.\n\nSecond: 41 of 80 returned.  '));
    expect(generate).not.toHaveBeenCalled();
    expect(after.requests).toHaveLength(0);
    expect(after.proposals).toHaveLength(0);
    expect(after.messages).toHaveLength(0);
    await w.store.dispose();
  });

  it('preserves segment order when adapting a LinkedIn post into a thread', async () => {
    const w = await work(),
      generate = vi.fn(w.f.services.generate);
    w.f.services.generate = generate;
    const state = await snap(w.store);
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Thread', thread(w.pieceText, 'What would you test next?'), 'followUp'),
        },
        allowed,
      ),
    ).id!;
    const saved = await w.store.saveRepurposeOutput(
      {
        expectedAccountEpoch: 0,
        expectedRevision: (await snap(w.store)).revision,
        projectId: w.projectId,
        setId,
        expectedVersion: 1,
        action: {
          kind: 'edit',
          value: draft(
            'Thread',
            thread('Setup: 41 of 80 returned.', 'Observation: we tested a reminder.', 'What would you test next?'),
            'followUp',
          ),
        },
      },
      allowed,
    );
    expect(saved.ok).toBe(true);
    const accepted = value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 2,
          operationId: randomUUID(),
          duplicateIds: [],
        },
        allowed,
      ),
    );
    const after = await snap(w.store);
    const body = after.pieceRevisions.find(
      (revision) => revision.id === after.pieces.find((piece) => piece.id === accepted.id)!.revisionId,
    )!.body;
    expect(body.channel).toBe('x');
    expect(body.segments).toEqual([
      'Setup: 41 of 80 returned.',
      'Observation: we tested a reminder.',
      'What would you test next?',
    ]);
    expect(generate).not.toHaveBeenCalled();
    await w.store.dispose();
  });

  async function refusal(origin: (w: Work) => RepurposeOrigin, codes?: string[], submitted?: RepurposeValue) {
    const w = await work();
    const state = await snap(w.store);
    const result = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin: origin(w),
        value: submitted ?? draft('Manual draft', linkedin('A manual draft')),
      },
      allowed,
    );
    const after = await snap(w.store);
    expect(result.ok).toBe(false);
    if (codes) expect(codes).toContain(code(result));
    expect(sets(after)).toHaveLength(0);
    expect(after.revision).toBe(state.revision);
    expect(after.pieces).toHaveLength(state.pieces.length);
    await w.store.dispose();
  }

  it('refuses unknown, foreign and mixed-project origins', async () => {
    await refusal((w) => fromPiece(w.pieceId, randomUUID()), ['INVALID_INPUT', 'NOT_FOUND', 'CONFLICT']);
    await refusal((w) => fromSource(w.sourceId, randomUUID()), ['INVALID_INPUT', 'NOT_FOUND', 'CONFLICT']);
    await refusal(
      (w) => fromPublication(randomUUID(), w.otherPieceId, w.otherRevisionId),
      ['INVALID_INPUT', 'NOT_FOUND', 'CONFLICT'],
    );
    await refusal(
      (w) => fromPublication(w.otherPublicationId, w.otherPieceId, w.otherRevisionId),
      ['NOT_FOUND', 'CONFLICT', 'INVALID_INPUT'],
    );
    await refusal((w) => fromPiece(w.otherPieceId, w.otherRevisionId), ['NOT_FOUND', 'CONFLICT', 'INVALID_INPUT']);
    await refusal(
      (w) => fromSource(w.foreignSourceId, w.foreignRevisionId),
      ['NOT_FOUND', 'CONFLICT', 'INVALID_INPUT'],
    );
  });

  it('refuses pending sources, archived projects and malformed ranges without committing', async () => {
    const w = await work();
    let state = await snap(w.store);
    const importId = randomUUID();
    value(
      await w.store.beginImport(
        {
          expectedRevision: state.revision,
          importId,
          projectId: null,
          title: 'Pending upload',
          filename: 'notes.txt',
          format: 'txt',
          byteLength: 10,
        },
        allowed,
      ),
    );
    state = await snap(w.store);
    expect(state.sources.find((source) => source.id === importId)!.revisionId).toBeNull();
    const pendingSource = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin: fromSource(importId, randomUUID()),
        value: draft('From pending', linkedin('Text')),
      },
      allowed,
    );
    expect(pendingSource.ok).toBe(false);
    expect(['INVALID_INPUT', 'NOT_FOUND', 'CONFLICT']).toContain(code(pendingSource));

    value(
      await w.store.archiveProject(
        { expectedRevision: (await snap(w.store)).revision, projectId: w.projectId },
        allowed,
      ),
    );
    state = await snap(w.store);
    const archived = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin: fromPiece(w.pieceId, w.pieceRevisionId),
        value: draft('From archived', linkedin('Text')),
      },
      allowed,
    );
    expect(archived.ok).toBe(false);
    expect(['CONFLICT', 'NOT_FOUND', 'FORBIDDEN', 'INVALID_INPUT']).toContain(code(archived));
    expect(sets(await snap(w.store))).toHaveLength(0);
    await w.store.dispose();

    await refusal(
      (w) => fromPiece(w.pieceId, w.pieceRevisionId, { start: 5, end: 2, segment: 0 }),
      ['INVALID_INPUT'],
    );
    await refusal(
      (w) => fromPiece(w.pieceId, w.pieceRevisionId, { start: 0, end: 5000, segment: 0 }),
      ['INVALID_INPUT', 'CONFLICT'],
    );
    await refusal(
      (w) => fromPiece(w.pieceId, w.pieceRevisionId, { start: 0, end: 3, segment: 4 }),
      ['INVALID_INPUT', 'CONFLICT'],
    );
    await refusal(
      (w) => fromSource(w.sourceId, w.sourceRevisionId, { start: 0, end: 4, segment: 1 }),
      ['INVALID_INPUT', 'CONFLICT'],
    );
    await refusal(
      (w) => fromSource(w.sourceId, w.sourceRevisionId, { start: 19, end: 20, segment: 0 }),
      ['INVALID_INPUT', 'CONFLICT'],
    );
  });

  it('refuses a range that splits a surrogate pair and keeps exact code units otherwise', async () => {
    const w = await work();
    let state = await snap(w.store);
    const emojiText = '😀 The team tested a reminder.';
    const emojiSource = value(
      await w.store.saveSource(
        {
          expectedRevision: state.revision,
          sourceId: null,
          title: 'Emoji report',
          kind: 'notes',
          text: emojiText,
          reference: '',
          tags: [],
        },
        allowed,
      ),
    ).id!;
    value(
      await w.store.linkSource(
        {
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          sourceId: emojiSource,
          linked: true,
        },
        allowed,
      ),
    );
    state = await snap(w.store);
    const emojiRevision = state.sources.find((source) => source.id === emojiSource)!.revisionId!;
    const split = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin: fromSource(emojiSource, emojiRevision, { start: 1, end: 3, segment: 0 }),
        value: draft('Split', linkedin('Split.')),
      },
      allowed,
    );
    expect(split.ok).toBe(false);
    expect(['INVALID_INPUT', 'CONFLICT']).toContain(code(split));
    expect(sets(await snap(w.store))).toHaveLength(0);
    const wholeSet = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromSource(emojiSource, emojiRevision),
          value: draft('Whole', linkedin('Whole.')),
        },
        allowed,
      ),
    ).id!;
    const created = await snap(w.store);
    expect(
      s.repurposeOriginal(created, sets(created).find((set) => set.id === wholeSet)!.origin)!.segments,
    ).toEqual([emojiText]);
    await w.store.dispose();
  });

  it('resolves the exact second source occurrence and keeps it after the head is replaced', async () => {
    const w = await work();
    const phrase = 'The team tested a reminder.';
    const first = w.sourceText.indexOf(phrase);
    const second = w.sourceText.indexOf(phrase, first + 1);
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    let state = await snap(w.store);
    const range = { start: second, end: second + phrase.length, segment: 0 };
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromSource(w.sourceId, w.sourceRevisionId, range),
          value: draft('Second mention', linkedin(phrase)),
        },
        allowed,
      ),
    ).id!;
    const wholeSetId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromSource(w.sourceId, w.sourceRevisionId),
          value: draft('Whole report', linkedin('Adapted report')),
        },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const ranged = sets(state).find((set) => set.id === setId)!;
    expect(ranged.origin.range).toEqual({ start: second, end: second + phrase.length, segment: 0 });
    expect(ranged.origin.kind === 'source' && ranged.origin.revisionId).toBe(w.sourceRevisionId);
    const original = s.repurposeOriginal(state, ranged.origin)!;
    expect(original.channel).toBe('linkedin');
    expect(original.segments).toEqual([w.sourceText.slice(second, second + phrase.length)]);
    expect(original.segments[0]).toBe(phrase);
    expect(s.repurposeOriginal(state, sets(state).find((set) => set.id === wholeSetId)!.origin)!.segments).toEqual(
      [w.sourceText],
    );

    value(
      await w.store.saveSource(
        {
          expectedRevision: state.revision,
          sourceId: w.sourceId,
          title: 'Report',
          kind: 'notes',
          text: 'Rewritten report without the phrase.',
          reference: '',
          tags: [],
        },
        allowed,
      ),
    );
    const changed = await snap(w.store);
    const pinned = sets(changed).find((set) => set.id === setId)!;
    expect(s.repurposeOriginal(changed, pinned.origin)!.segments).toEqual([phrase]);
    expect(s.repurposeStale(changed, pinned).length).toBeGreaterThan(0);
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: changed.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 1,
            operationId: randomUUID(),
            duplicateIds: [],
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    await w.store.dispose();
  });

  it('clips one thread segment for a piece origin and keeps whitespace', async () => {
    const w = await work();
    let state = await snap(w.store);
    value(
      await w.store.savePiece(
        {
          expectedRevision: state.revision,
          pieceId: w.pieceId,
          body: thread('  Leading space kept.', 'Second line.\n'),
        },
        allowed,
      ),
    );
    state = await snap(w.store);
    const revisionId = state.pieces.find((piece) => piece.id === w.pieceId)!.revisionId;
    const text = 'Second line.\n';
    const start = 2,
      end = 2 + 6;
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, revisionId, { start, end, segment: 1 }),
          value: draft('Clipped', thread(text.slice(start, end))),
        },
        allowed,
      ),
    ).id!;
    const after = await snap(w.store);
    const set = sets(after).find((candidate) => candidate.id === setId)!;
    expect(set.origin.range).toEqual({ start, end, segment: 1 });
    const original = s.repurposeOriginal(after, set.origin)!;
    expect(original.segments).toEqual(['cond l']);
    expect(original.segments[0]).toBe(text.slice(start, end));
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: after.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 1,
            operationId: randomUUID(),
            duplicateIds: [revisionId],
          },
          allowed,
        ),
      ),
    ).toBe('OK');
    const accepted = await snap(w.store);
    expect(
      accepted.pieceRevisions.find(
        (revision) =>
          revision.id ===
          accepted.pieces.find((piece) => piece.id === sets(accepted)[0]!.receipt!.pieceId)!.revisionId,
      )!.body,
    ).toEqual(thread('cond l'));
    await w.store.dispose();
  });

  it('stales a piece origin when its head or brief moves and blocks acceptance', async () => {
    const w = await work();
    let state = await snap(w.store);
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Thread', thread('Only: 41 of 80 returned.')),
        },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    expect(s.repurposeStale(state, sets(state).find((set) => set.id === setId)!)).toBe('');

    value(
      await w.store.savePiece(
        { expectedRevision: state.revision, pieceId: w.pieceId, body: linkedin('Changed body') },
        allowed,
      ),
    );
    state = await snap(w.store);
    const stale = sets(state).find((set) => set.id === setId)!;
    expect(s.repurposeStale(state, stale).length).toBeGreaterThan(0);
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: state.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 1,
            operationId: randomUUID(),
            duplicateIds: [],
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    const rejected = await snap(w.store);
    expect(rejected.pieces).toHaveLength(state.pieces.length);
    expect(sets(rejected).find((set) => set.id === setId)!.receipt).toBeNull();
    const dismissed = value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: rejected.revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 1,
          action: { kind: 'dismiss' },
        },
        allowed,
      ),
    );
    expect(dismissed.id).toBe(setId);
    expect(sets(await snap(w.store)).find((set) => set.id === setId)!.dismissed).toBe(true);
    await w.store.dispose();

    const second = await work();
    let briefState = await snap(second.store);
    const briefSet = value(
      await second.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: briefState.revision,
          projectId: second.projectId,
          operationId: randomUUID(),
          origin: fromPiece(second.pieceId, second.pieceRevisionId),
          value: draft('Thread', thread('Only: 41 of 80 returned.')),
        },
        allowed,
      ),
    ).id!;
    briefState = await snap(second.store);
    const project = briefState.projects.find((candidate) => candidate.id === second.projectId)!;
    const briefValue = briefState.briefs.find((brief) => brief.id === project.briefRevisionId)!.value;
    value(
      await second.store.saveBrief(
        {
          expectedRevision: briefState.revision,
          projectId: second.projectId,
          value: { ...briefValue, takeaway: 'A newer takeaway' },
        },
        allowed,
      ),
    );
    const briefChanged = await snap(second.store);
    expect(
      s.repurposeStale(briefChanged, sets(briefChanged).find((set) => set.id === briefSet)!).length,
    ).toBeGreaterThan(0);
    expect(
      code(
        await second.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: briefChanged.revision,
            projectId: second.projectId,
            setId: briefSet,
            expectedVersion: 1,
            operationId: randomUUID(),
            duplicateIds: [],
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    await second.store.dispose();
  });

  it('keeps a publication origin current when only its piece draft changes', async () => {
    const w = await work();
    let state = await snap(w.store);
    const publicationId = value(
      await w.store.recordPublication(
        {
          expectedRevision: state.revision,
          pieceId: w.pieceId,
          revisionId: w.pieceRevisionId,
          publishedAt: '2026-11-19',
          reference: '',
          notes: '',
        },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPublication(publicationId, w.pieceId, w.pieceRevisionId),
          value: draft('Follow-up', linkedin('What would you test next?'), 'followUp'),
        },
        allowed,
      ),
    ).id!;
    value(
      await w.store.savePiece(
        {
          expectedRevision: (await snap(w.store)).revision,
          pieceId: w.pieceId,
          body: linkedin('Edited after publishing'),
        },
        allowed,
      ),
    );
    const after = await snap(w.store);
    const set = sets(after).find((candidate) => candidate.id === setId)!;
    expect(s.repurposeStale(after, set)).toBe('');
    expect(s.repurposeOriginal(after, set.origin)!.segments).toEqual([w.pieceText]);
    const accepted = value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: after.revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 1,
          operationId: randomUUID(),
          duplicateIds: [],
        },
        allowed,
      ),
    );
    expect(accepted.id).not.toBe(w.pieceId);
    const final = await snap(w.store);
    expect(final.pieces).toHaveLength(after.pieces.length + 1);
    expect(final.pieces.find((piece) => piece.id === w.pieceId)!.revisionId).not.toBe(w.pieceRevisionId);
    await w.store.dispose();
  });

  it('creates one set for a replayed creation operation and conflicts on a changed payload', async () => {
    const w = await work();
    const state = await snap(w.store);
    const operationId = randomUUID();
    const input = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      operationId,
      origin: fromPiece(w.pieceId, w.pieceRevisionId),
      value: draft('Thread', thread('Only: 41 of 80 returned.')),
    };
    const first = value(await w.store.createRepurposeSet(input, allowed));
    const created = await snap(w.store);
    const replay = value(await w.store.createRepurposeSet(input, allowed));
    expect(replay.id).toBe(first.id);
    expect(
      code(await w.store.createRepurposeSet({ ...input, value: draft('Other', thread('Other text')) }, allowed)),
    ).toBe('CONFLICT');
    const after = await snap(w.store);
    expect(after.revision).toBe(state.revision + 1);
    expect(sets(after)).toEqual(sets(created));
    expect(sets(after)[0]!.creationDigest).toBe(sets(created)[0]!.creationDigest);
    await w.store.dispose();
  });

  it('creates one set when two windows race the same revision', async () => {
    const w = await work();
    const state = await snap(w.store);
    const shared = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      origin: fromPiece(w.pieceId, w.pieceRevisionId),
    };
    const results = await Promise.all([
      w.store.createRepurposeSet(
        { ...shared, operationId: randomUUID(), value: draft('A', thread('Text A')) },
        allowed,
      ),
      w.store.createRepurposeSet(
        { ...shared, operationId: randomUUID(), value: draft('B', thread('Text B')) },
        allowed,
      ),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => code(result) === 'CONFLICT')).toHaveLength(1);
    expect(sets(await snap(w.store))).toHaveLength(1);
    await w.store.dispose();
  });

  it('accepts once, replays the recorded mapping and never reverts an edited child', async () => {
    const w = await work();
    let state = await snap(w.store);
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Accepted', thread('Only: 41 of 80 returned.')),
        },
        allowed,
      ),
    ).id!;
    const before = await snap(w.store);
    const operationId = randomUUID();
    const accept = {
      expectedAccountEpoch: 0,
      expectedRevision: before.revision,
      projectId: w.projectId,
      setId,
      expectedVersion: 1,
      operationId,
      duplicateIds: [],
    };
    const [first, second] = await Promise.all([
      w.store.acceptRepurposeOutputs(accept, allowed),
      w.store.acceptRepurposeOutputs(accept, allowed),
    ]);
    const childId = value(first).id!;
    expect(value(second).id).toBe(childId);
    const after = await snap(w.store);
    expect(after.pieces).toHaveLength(before.pieces.length + 1);
    expect(after.pieceRevisions.filter((revision) => revision.pieceId === childId)).toHaveLength(1);

    state = await snap(w.store);
    value(await w.store.createProject({ expectedRevision: state.revision, name: 'Later work' }, allowed));
    const advanced = await snap(w.store);
    const replay = value(
      await w.store.acceptRepurposeOutputs({ ...accept, expectedRevision: advanced.revision }, allowed),
    );
    expect(replay.id).toBe(childId);
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          { ...accept, expectedRevision: (await snap(w.store)).revision, duplicateIds: [randomUUID()] },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    const otherOperation = value(
      await w.store.acceptRepurposeOutputs(
        { ...accept, operationId: randomUUID(), expectedRevision: (await snap(w.store)).revision },
        allowed,
      ),
    );
    expect(otherOperation.id).toBe(childId);
    expect((await snap(w.store)).pieces).toHaveLength(before.pieces.length + 1);

    value(
      await w.store.savePiece(
        { expectedRevision: (await snap(w.store)).revision, pieceId: childId, body: thread('Edited child.') },
        allowed,
      ),
    );
    await w.store.dispose();
    const reopened = await createStore(w.f.freshHandle(), () => {}, w.f.services);
    try {
      const restored = await snap(reopened);
      const again = value(
        await reopened.acceptRepurposeOutputs({ ...accept, expectedRevision: restored.revision }, allowed),
      );
      expect(again.id).toBe(childId);
      const final = await snap(reopened);
      expect(final.pieces).toHaveLength(before.pieces.length + 1);
      expect(final.repurposeSets).toEqual(restored.repurposeSets);
      const child = final.pieces.find((piece) => piece.id === childId)!;
      expect(final.pieceRevisions.find((revision) => revision.id === child.revisionId)!.body).toEqual(
        thread('Edited child.'),
      );
      expect(final.pieceRevisions.filter((revision) => revision.pieceId === childId)).toHaveLength(2);
      expect(final.repurposeSets![0]!.receipt!.pieceId).toBe(childId);
    } finally {
      await reopened.dispose();
    }
  });

  it('reconciles acceptance after an uncertain replacement', async () => {
    for (const committed of [false, true]) {
      const w = await work();
      const state = await snap(w.store);
      const setId = value(
        await w.store.createRepurposeSet(
          {
            expectedAccountEpoch: 0,
            expectedRevision: state.revision,
            projectId: w.projectId,
            operationId: randomUUID(),
            origin: fromPiece(w.pieceId, w.pieceRevisionId),
            value: draft('Uncertain', thread('Only: 41 of 80 returned.')),
          },
          allowed,
        ),
      ).id!;
      const before = await snap(w.store);
      const replace = w.f.handle.replace;
      w.f.handle.replace = async (text) => {
        if (committed) await replace(text);
        throw new ResourceWriteError(committed);
      };
      const operationId = randomUUID();
      const input = {
        expectedAccountEpoch: 0,
        expectedRevision: before.revision,
        projectId: w.projectId,
        setId,
        expectedVersion: 1,
        operationId,
        duplicateIds: [],
      };
      expect(code(await w.store.acceptRepurposeOutputs(input, allowed))).toBe('STORE_UNAVAILABLE');
      w.f.handle.replace = replace;
      await w.store.dispose();
      const reopened = await createStore(w.f.freshHandle(), () => {}, w.f.services);
      try {
        const observed = await snap(reopened);
        expect(observed.pieces).toHaveLength(committed ? before.pieces.length + 1 : before.pieces.length);
        const record = value(
          await reopened.acceptRepurposeOutputs({ ...input, expectedRevision: observed.revision }, allowed),
        );
        const final = await snap(reopened);
        expect(final.pieces).toHaveLength(before.pieces.length + 1);
        expect(final.repurposeSets![0]!.receipt!.pieceId).toBe(record.id);
        if (committed) expect(final.pieces.some((piece) => piece.id === record.id)).toBe(true);
      } finally {
        await reopened.dispose();
      }
    }
  });

  it('requires acknowledgement of duplicate revisions before creating a piece', async () => {
    const w = await work();
    let state = await snap(w.store);
    const body = thread('Same body.', 'Second segment.');
    const twinA = value(
      await w.store.createPiece(
        { expectedRevision: state.revision, projectId: w.projectId, name: 'Twin A', channel: 'x' },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    value(await w.store.savePiece({ expectedRevision: state.revision, pieceId: twinA, body }, allowed));
    state = await snap(w.store);
    const twinB = value(
      await w.store.createPiece(
        { expectedRevision: state.revision, projectId: w.projectId, name: 'Twin B', channel: 'x' },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    value(
      await w.store.savePiece(
        { expectedRevision: state.revision, pieceId: twinB, body: thread('Same body.\r\n', 'Second segment.  ') },
        allowed,
      ),
    );
    state = await snap(w.store);
    const twinARevision = state.pieces.find((piece) => piece.id === twinA)!.revisionId;
    const twinBRevision = state.pieces.find((piece) => piece.id === twinB)!.revisionId;
    const otherChannel = value(
      await w.store.createPiece(
        { expectedRevision: state.revision, projectId: w.projectId, name: 'LinkedIn twin', channel: 'linkedin' },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    value(
      await w.store.savePiece(
        { expectedRevision: state.revision, pieceId: otherChannel, body: linkedin('Same body.') },
        allowed,
      ),
    );
    state = await snap(w.store);
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Copy', body),
        },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const set = sets(state).find((candidate) => candidate.id === setId)!;
    const expected = [twinARevision, twinBRevision].sort();
    expect(s.repurposeDuplicates(state, set)).toEqual(expected);
    expect(new Set(s.repurposeDuplicates(state, set)).size).toBe(expected.length);
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: state.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 1,
            operationId: randomUUID(),
            duplicateIds: [],
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: state.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 1,
            operationId: randomUUID(),
            duplicateIds: [twinARevision],
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    const accepted = value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 1,
          operationId: randomUUID(),
          duplicateIds: expected,
        },
        allowed,
      ),
    );
    expect(accepted.id).not.toBeNull();
    expect(sets(await snap(w.store))[0]!.receipt!.duplicateIds).toEqual(expected);

    const damaged = await snap(w.store);
    sets(damaged)[0]!.receipt!.duplicateIds = [];
    expect(validRepurpose(damaged)).toBe(false);
    const publicationState = await snap(w.store);
    const publicationId = value(
      await w.store.recordPublication(
        {
          expectedRevision: publicationState.revision,
          pieceId: w.pieceId,
          revisionId: publicationState.pieces.find((piece) => piece.id === w.pieceId)!.revisionId,
          publishedAt: '2026-11-21',
          reference: '',
          notes: '',
        },
        allowed,
      ),
    ).id!;
    const recordedRevision = (await snap(w.store)).pieces.find((piece) => piece.id === w.pieceId)!.revisionId;
    const secondSet = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPublication(publicationId, w.pieceId, recordedRevision),
          value: draft('Origin copy', linkedin(w.pieceText)),
        },
        allowed,
      ),
    ).id!;
    const originState = await snap(w.store);
    expect(
      s.repurposeDuplicates(originState, sets(originState).find((candidate) => candidate.id === secondSet)!),
    ).toContain(recordedRevision);
    await w.store.dispose();
  });

  it('checks a whole source copied to X and still opens receipts from before source checks', async () => {
    const w = await work();
    const common = { expectedAccountEpoch: 0, projectId: w.projectId };
    const created = value(await w.store.createRepurposeSet({
      ...common,
      expectedRevision: (await snap(w.store)).revision,
      operationId: randomUUID(),
      origin: fromSource(w.sourceId, w.sourceRevisionId),
      value: draft('Report copy', thread(w.sourceText.replaceAll('\n', '\r\n'))),
    }, allowed));
    const state = await snap(w.store);
    const row = sets(state)[0]!;
    expect(s.repurposeDuplicates(state, row)).toEqual([w.sourceRevisionId]);
    const split = { ...row, value: draft('Thread', thread(...w.sourceText.split('\n'))) };
    expect(s.repurposeDuplicates(state, split)).toEqual([]);
    const accept = {
      ...common,
      expectedRevision: created.revision,
      operationId: randomUUID(),
      setId: created.id!,
      expectedVersion: row.version,
      duplicateIds: [],
    };
    expect(code(await w.store.acceptRepurposeOutputs(accept, allowed))).toBe('CONFLICT');
    value(await w.store.acceptRepurposeOutputs({ ...accept, duplicateIds: [w.sourceRevisionId] }, allowed));
    const legacy = await snap(w.store);
    await w.store.dispose();
    // A pre-fix single-output receipt did not include the source revision ID.
    sets(legacy)[0]!.receipt!.duplicateIds = [];
    w.f.setRaw(JSON.stringify(legacy));
    const reopened = await createStore(w.f.freshHandle(), () => {}, w.f.services);
    try {
      expect(await snap(reopened)).toEqual(legacy);
    } finally {
      await reopened.dispose();
    }
  });

  it('reads legacy workspaces and fails closed on an invalid repurpose graph', async () => {
    const w = await work();
    let state = await snap(w.store);
    expect(sets(state)).toHaveLength(0);
    const legacy = structuredClone(state) as Record<string, unknown>;
    delete legacy.repurposeSets;
    w.f.setRaw(JSON.stringify(legacy));
    await w.store.dispose();
    const reopened = await createStore(w.f.freshHandle(), () => {}, w.f.services);
    try {
      const restored = await snap(reopened);
      expect(restored.revision).toBe(state.revision);
      expect(sets(restored)).toHaveLength(0);
      expect(s.workspace.safeParse(restored).success).toBe(true);
      const created = await reopened.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: restored.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('First set', thread('Only segment.')),
        },
        allowed,
      );
      expect(created.ok).toBe(true);
      state = await snap(reopened);
      expect(sets(state)).toHaveLength(1);
    } finally {
      await reopened.dispose();
    }

    const corruptions: ((next: Workspace) => void)[] = [
      (next) => {
        next.repurposeSets![0]!.projectId = randomUUID();
      },
      (next) => {
        const origin = next.repurposeSets![0]!.origin;
        if (origin.kind === 'piece') origin.pieceId = randomUUID();
      },
      (next) => {
        const origin = next.repurposeSets![0]!.origin;
        if (origin.kind === 'piece') origin.revisionId = randomUUID();
      },
      (next) => {
        next.repurposeSets![0]!.receipt = {
          operationId: randomUUID(),
          pieceId: randomUUID(),
          revisionId: randomUUID(),
          duplicateIds: [],
          version: 1,
        };
      },
      (next) => {
        next.repurposeSets = Array.from({ length: 251 }, () => ({
          ...structuredClone(next.repurposeSets![0]!),
          id: randomUUID(),
        }));
      },
    ];
    for (const corrupt of corruptions) {
      const next = structuredClone(state);
      corrupt(next);
      const raw = JSON.stringify(next);
      w.f.setRaw(raw);
      const loaded = await createStore(w.f.freshHandle(), () => {}, w.f.services);
      try {
        expect(code(await loaded.readWorkspace(null, allowed))).toBe('STORE_UNAVAILABLE');
        expect(
          code(
            await loaded.createRepurposeSet(
              {
                expectedAccountEpoch: 0,
                expectedRevision: 1,
                projectId: w.projectId,
                operationId: randomUUID(),
                origin: fromPiece(w.pieceId, w.pieceRevisionId),
                value: draft('Blocked', thread('Blocked')),
              },
              allowed,
            ),
          ),
        ).toBe('STORE_UNAVAILABLE');
        expect(w.f.bytes()).toBe(raw);
      } finally {
        await loaded.dispose();
      }
    }
  });

  it('caps the workspace at 250 sets and rejects the overflow atomically', async () => {
    const w = await work();
    const state = await snap(w.store);
    const create = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      operationId: randomUUID(),
      origin: fromPiece(w.pieceId, w.pieceRevisionId),
      value: draft('Set', thread('Segment')),
    };
    value(await w.store.createRepurposeSet(create, allowed));
    const seeded = await snap(w.store);
    await w.store.dispose();
    const first = sets(seeded)[0]!;
    seeded.repurposeSets = Array.from({ length: 249 }, () => ({
      ...first,
      id: randomUUID(),
      operationId: randomUUID(),
    }));
    w.f.setRaw(JSON.stringify(seeded));
    w.store = await createStore(w.f.freshHandle(), () => {}, w.f.services);
    value(await w.store.createRepurposeSet({ ...create, expectedRevision: seeded.revision }, allowed));
    const full = await snap(w.store);
    expect(full.revision).toBe(seeded.revision + 1);
    expect(sets(full)).toHaveLength(250);
    expect(s.workspace.safeParse(full).success).toBe(true);
    const overflow = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: full.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin: fromPiece(w.pieceId, w.pieceRevisionId),
        value: draft('Overflow', thread('Overflow.')),
      },
      allowed,
    );
    expect(overflow.ok).toBe(false);
    expect(code(overflow)).toBe('LIMIT_EXCEEDED');
    const after = await snap(w.store);
    expect(after.revision).toBe(full.revision);
    expect(sets(after)).toHaveLength(250);
    await w.store.dispose();
    const reopened = await createStore(w.f.freshHandle(), () => {}, w.f.services);
    try {
      expect(sets(await snap(reopened))).toHaveLength(250);
    } finally {
      await reopened.dispose();
    }
  });

  it('accepts a value at the segment bound and rejects oversized or blank values', async () => {
    const w = await work();
    let state = await snap(w.store);
    const origin = fromPiece(w.pieceId, w.pieceRevisionId);
    const long = 'a'.repeat(16000);
    const created = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin,
        value: draft('Long', linkedin(long)),
      },
      allowed,
    );
    expect(created.ok).toBe(true);
    state = await snap(w.store);
    expect(sets(state)).toHaveLength(1);
    expect(sets(state)[0]!.value.body.segments[0]).toHaveLength(16000);

    const tooLong = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin,
        value: draft('Too long', linkedin('a'.repeat(16001))),
      },
      allowed,
    );
    expect(tooLong.ok).toBe(false);
    expect(['INVALID_INPUT', 'LIMIT_EXCEEDED']).toContain(code(tooLong));
    const blank = await w.store.createRepurposeSet(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        operationId: randomUUID(),
        origin,
        value: draft('Blank', linkedin('   ')),
      },
      allowed,
    );
    expect(blank.ok).toBe(false);
    const final = await snap(w.store);
    expect(sets(final)).toHaveLength(1);
    expect(final.revision).toBe(state.revision);
    await w.store.dispose();
  });

  it('increments the set version per acknowledged edit and refuses stale or dismissed edits', async () => {
    const w = await work();
    let state = await snap(w.store);
    const setId = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('First', thread('Only.')),
        },
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const original = sets(state)[0]!;
    expect(original.version).toBe(1);
    const edited = value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 1,
          action: { kind: 'edit', value: draft('Second', linkedin('Edited body.'), 'angle', 'For operators') },
        },
        allowed,
      ),
    );
    expect(edited.id).toBe(setId);
    const afterEdit = await snap(w.store);
    const set = sets(afterEdit)[0]!;
    expect(set.version).toBe(2);
    expect(set.dismissed).toBe(false);
    expect(set.value).toEqual({
      name: 'Second',
      body: { channel: 'linkedin', segments: ['Edited body.'] },
      treatment: 'angle',
      direction: 'For operators',
    });
    expect(set.origin).toEqual(original.origin);
    expect(set.createdAt).toBe(original.createdAt);
    expect(set.context).toEqual(original.context);
    expect(Date.parse(set.updatedAt)).toBeGreaterThanOrEqual(Date.parse(original.updatedAt));

    expect(
      code(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterEdit.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 1,
            action: { kind: 'edit', value: draft('Stale', linkedin('Stale.')) },
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    expect(
      code(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterEdit.revision,
            projectId: w.projectId,
            setId: randomUUID(),
            expectedVersion: 2,
            action: { kind: 'dismiss' },
          },
          allowed,
        ),
      ),
    ).toBe('NOT_FOUND');
    expect(
      code(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 1,
            expectedRevision: afterEdit.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 2,
            action: { kind: 'dismiss' },
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    expect(
      code(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: 0,
            projectId: w.projectId,
            setId,
            expectedVersion: 2,
            action: { kind: 'dismiss' },
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');

    const dismissed = value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          setId,
          expectedVersion: 2,
          action: { kind: 'dismiss' },
        },
        allowed,
      ),
    );
    expect(dismissed.id).toBe(setId);
    const afterDismiss = await snap(w.store);
    expect(sets(afterDismiss)[0]!.dismissed).toBe(true);
    expect(sets(afterDismiss)[0]!.version).toBe(3);
    expect(
      code(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterDismiss.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 3,
            action: { kind: 'edit', value: draft('Reopened', linkedin('Reopened.')) },
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    expect(
      code(
        await w.store.acceptRepurposeOutputs(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterDismiss.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 3,
            operationId: randomUUID(),
            duplicateIds: [],
          },
          allowed,
        ),
      ),
    ).toBe('CONFLICT');
    expect((await snap(w.store)).pieces).toHaveLength(afterDismiss.pieces.length);
    expect(
      code(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterDismiss.revision,
            projectId: w.projectId,
            setId,
            expectedVersion: 3,
            action: { kind: 'dismiss' },
          },
          { isAuthorized: () => false },
        ),
      ),
    ).toBe('FORBIDDEN');
    await w.store.dispose();
  });

  it('returns null for an origin that cannot be resolved', async () => {
    const w = await work();
    const state = await snap(w.store);
    expect(s.repurposeOriginal(state, fromPiece(randomUUID(), randomUUID()))).toBeNull();
    expect(s.repurposeOriginal(state, fromSource(randomUUID(), randomUUID()))).toBeNull();
    expect(s.repurposeOriginal(state, fromPublication(randomUUID(), randomUUID(), randomUUID()))).toBeNull();
    expect(
      s.repurposeOriginal(state, fromPiece(w.pieceId, w.pieceRevisionId, { start: 0, end: 5000, segment: 0 })),
    ).toBeNull();
    expect(
      s.repurposeOriginal(state, fromSource(w.sourceId, w.sourceRevisionId, { start: 30, end: 10, segment: 0 })),
    ).toBeNull();
    await w.store.dispose();
  });

  it('freezes the strict wire shape of the three repurpose commands', () => {
    const projectId = randomUUID();
    const baseValue = {
      name: 'Set',
      body: { channel: 'x', segments: ['One.'] },
      treatment: 'adapt',
      direction: '',
    };
    const origin = { kind: 'piece', pieceId: randomUUID(), revisionId: randomUUID(), range: null };
    const create = {
      expectedAccountEpoch: 0,
      expectedRevision: 1,
      projectId,
      operationId: randomUUID(),
      origin,
      value: baseValue,
    };
    expect(s.createRepurposeSetInput.safeParse(create).success).toBe(true);
    expect(
      s.createRepurposeSetInput.safeParse({
        ...create,
        origin: { kind: 'piece', pieceId: origin.pieceId, revisionId: origin.revisionId },
      }).success,
    ).toBe(false);
    expect(
      s.createRepurposeSetInput.safeParse({
        ...create,
        origin: {
          kind: 'publication',
          publicationId: randomUUID(),
          pieceId: randomUUID(),
          revisionId: randomUUID(),
          range: { start: 0, end: 3, segment: 0 },
        },
      }).success,
    ).toBe(true);
    expect(
      s.createRepurposeSetInput.safeParse({
        ...create,
        origin: {
          kind: 'source',
          sourceId: randomUUID(),
          revisionId: randomUUID(),
          range: { start: 0, end: 3, segment: 0 },
        },
      }).success,
    ).toBe(true);
    expect(s.createRepurposeSetInput.safeParse({ ...create, origin: { ...origin, extra: true } }).success).toBe(
      false,
    );
    expect(s.createRepurposeSetInput.safeParse({ ...create, operationId: 'not-a-uuid' }).success).toBe(false);
    for (const treatment of ['adapt', 'angle', 'explain', 'followUp']) {
      expect(s.createRepurposeSetInput.safeParse({ ...create, value: { ...baseValue, treatment } }).success).toBe(
        true,
      );
    }
    expect(
      s.createRepurposeSetInput.safeParse({ ...create, value: { ...baseValue, treatment: 'Adapt' } }).success,
    ).toBe(false);
    expect(
      s.createRepurposeSetInput.safeParse({
        ...create,
        value: { ...baseValue, body: { channel: 'linkedin', segments: ['A', 'B'] } },
      }).success,
    ).toBe(false);

    const save = {
      expectedAccountEpoch: 0,
      expectedRevision: 3,
      projectId,
      setId: randomUUID(),
      expectedVersion: 1,
    };
    expect(s.saveRepurposeOutputInput.safeParse({ ...save, action: { kind: 'dismiss' } }).success).toBe(true);
    expect(
      s.saveRepurposeOutputInput.safeParse({ ...save, action: { kind: 'edit', value: baseValue } }).success,
    ).toBe(true);
    expect(s.saveRepurposeOutputInput.safeParse({ ...save, action: { kind: 'accept' } }).success).toBe(false);
    expect(s.saveRepurposeOutputInput.safeParse({ ...save }).success).toBe(false);

    const accept = {
      expectedAccountEpoch: 0,
      expectedRevision: 4,
      projectId,
      setId: randomUUID(),
      expectedVersion: 2,
      operationId: randomUUID(),
      duplicateIds: [randomUUID(), randomUUID()].sort(),
    };
    expect(s.acceptRepurposeOutputsInput.safeParse(accept).success).toBe(true);
    expect(s.acceptRepurposeOutputsInput.safeParse({ ...accept, operationId: 'not-a-uuid' }).success).toBe(false);
    expect(s.acceptRepurposeOutputsInput.safeParse({ ...accept, duplicateIds: 'none' }).success).toBe(false);
    expect(
      s.acceptRepurposeOutputsInput.safeParse({
        expectedAccountEpoch: 0,
        expectedRevision: 4,
        projectId,
        setId: accept.setId,
        operationId: accept.operationId,
        duplicateIds: accept.duplicateIds,
      }).success,
    ).toBe(false);
  });
});

it('preserves source history after unlink and refuses stale acceptance and wrong epochs', async () => {
  const w = await work();
  const state = await snap(w.store);
  const common = { expectedAccountEpoch: 0, projectId: w.projectId };
  const create = {
    ...common,
    expectedRevision: state.revision,
    operationId: randomUUID(),
    origin: fromSource(w.sourceId, w.sourceRevisionId),
    value: draft('Interview', thread('A new question')),
  };
  const setId = value(await w.store.createRepurposeSet(create, allowed)).id!;
  expect(code(await w.store.createRepurposeSet({ ...create, expectedAccountEpoch: 1 }, allowed))).toBe('CONFLICT');
  const unlinked = value(
    await w.store.linkSource(
      { expectedRevision: state.revision + 1, projectId: w.projectId, sourceId: w.sourceId, linked: false },
      allowed,
    ),
  );
  const before = await snap(w.store);
  const accept = {
    ...common,
    expectedRevision: unlinked.revision,
    operationId: randomUUID(),
    setId,
    expectedVersion: 1,
    duplicateIds: [],
  };
  expect(code(await w.store.acceptRepurposeOutputs(accept, allowed))).toBe('CONFLICT');
  expect(s.repurposeOriginal(before, sets(before)[0]!.origin)?.segments).toEqual([w.sourceText]);
  expect(await snap(w.store)).toEqual(before);
  await w.store.dispose();
});

it('keeps approved adaptations independent of later parent restores and plans', async () => {
  const sent: string[] = [];
  const w = await work(async (method, text, performExport) => {
    if (method === 'export')
      await performExport!(async () => {
        sent.push(text);
      });
    else sent.push(text);
    return true;
  });
  const state = await snap(w.store);
  const common = { expectedAccountEpoch: 0, projectId: w.projectId };
  const set = value(
    await w.store.createRepurposeSet(
      {
        ...common,
        expectedRevision: state.revision,
        operationId: randomUUID(),
        origin: fromPiece(w.pieceId, w.pieceRevisionId),
        value: draft('Method', thread('Only public wording')),
      },
      allowed,
    ),
  );
  const child = value(
    await w.store.acceptRepurposeOutputs(
      {
        ...common,
        expectedRevision: set.revision,
        operationId: randomUUID(),
        setId: set.id!,
        expectedVersion: 1,
        duplicateIds: [],
      },
      allowed,
    ),
  );
  const checks = {
    accuracy: true,
    support: true,
    clarity: true,
    voice: true,
    takeaway: true,
    action: true,
    format: true,
  };
  const reviewed = value(
    await w.store.saveReview(
      { expectedRevision: child.revision, pieceId: child.id!, checks, questions: [], notes: 'Private' },
      allowed,
    ),
  );
  const approved = value(
    await w.store.approvePiece({ expectedRevision: reviewed.revision, pieceId: child.id! }, allowed),
  );
  const plan = value(
    await w.store.savePlan(
      {
        expectedRevision: approved.revision,
        pieceId: w.pieceId,
        expectedPlanVersionId: null,
        details: { kind: 'date', date: '2026-12-22', preparationDate: null },
      },
      allowed,
    ),
  );
  value(
    await w.store.restorePiece(
      { expectedRevision: plan.revision, pieceId: w.pieceId, revisionId: w.pieceRevisionId },
      allowed,
    ),
  );
  const after = await snap(w.store);
  expect(after.calendar?.plans.map((p) => p.pieceId)).toEqual([w.pieceId]);
  const revisionId = sets(after)[0]!.receipt!.revisionId;
  expect(after.approvals[0]).toMatchObject({ pieceId: child.id, revisionId });
  const selection = { projectId: null, pieceId: child.id! };
  expect(value(await w.store.copyDelivery(selection, allowed)).count).toBe(1);
  const exportId = randomUUID();
  value(await w.store.exportDelivery({ ...selection, exportId }, allowed));
  await vi.waitFor(async () => {
    expect(value(await w.store.getExportStatus({ exportId }, allowed)).status).toBe('completed');
  });
  expect(sent[0]).toBe('Only public wording');
  expect(JSON.parse(sent[1]!)).toEqual({ pieces: [thread('Only public wording')] });
  expect((await snap(w.store)).deliveries).toHaveLength(2);
  value(
    await w.store.recordPublication(
      {
        expectedRevision: (await snap(w.store)).revision,
        pieceId: child.id!,
        revisionId,
        reference: '',
        publishedAt: '2026-12-23',
        notes: '',
      },
      allowed,
    ),
  );
  const final = await snap(w.store);
  expect(final.calendar).toEqual(after.calendar);
  expect(final.publications.at(-1)?.body).toEqual(thread('Only public wording'));
  await w.store.dispose();
});

it.each(['pieces', 'bytes', 'reservation'] as const)(
  'rejects the whole acceptance at the %s limit',
  async (limit) => {
    const w = await work();
    const original = await snap(w.store);
    const common = { expectedAccountEpoch: 0, projectId: w.projectId };
    const set = value(
      await w.store.createRepurposeSet(
        {
          ...common,
          expectedRevision: original.revision,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Long draft', thread(...Array(7).fill('a'.repeat(16000)))),
        },
        allowed,
      ),
    );
    if (limit === 'reservation')
      value(
        await w.store.beginImport(
          {
            expectedRevision: set.revision,
            importId: randomUUID(),
            projectId: null,
            title: 'Pending',
            filename: 'a.txt',
            format: 'txt',
            byteLength: 1024 * 1024,
          },
          allowed,
        ),
      );
    const state = await snap(w.store);
    await w.store.dispose();
    if (limit === 'pieces') {
      while (state.pieces.length < 1000) {
        const id = randomUUID(),
          revisionId = randomUUID();
        state.pieces.push({ projectId: w.projectId, id, revisionId, name: 'Existing' });
        state.pieceRevisions.push({ ...state.pieceRevisions[0]!, pieceId: id, id: revisionId });
      }
    } else {
      const target = 4194304 - (limit === 'reservation' ? 640 * 1024 + Math.ceil(1048576 / 3) * 4 : 0);
      while (Buffer.byteLength(JSON.stringify(state)) < target - 60000)
        state.sourceRevisions.push({ ...state.sourceRevisions[0]!, id: randomUUID(), text: 'a'.repeat(48000) });
    }
    const raw = JSON.stringify(state);
    w.f.setRaw(raw);
    const loaded = await createStore(w.f.freshHandle(), () => {}, w.f.services);
    expect((await snap(loaded)).revision).toBe(state.revision);
    const result = await loaded.acceptRepurposeOutputs(
      {
        ...common,
        expectedRevision: state.revision,
        operationId: randomUUID(),
        setId: set.id!,
        expectedVersion: 1,
        duplicateIds: [],
      },
      allowed,
    );
    expect(code(result)).toBe('LIMIT_EXCEEDED');
    expect(w.f.bytes()).toBe(raw);
    expect((await snap(loaded)).repurposeSets?.[0]?.receipt).toBeNull();
    await loaded.dispose();
  },
);

it('serializes two account clients through compare-and-set, then drops the previous epoch', async () => {
  const w = await work();
  const state = await snap(w.store);
  const common = { expectedAccountEpoch: 0, projectId: w.projectId };
  const created = value(
    await w.store.createRepurposeSet(
      {
        ...common,
        expectedRevision: state.revision,
        operationId: randomUUID(),
        origin: fromPiece(w.pieceId, w.pieceRevisionId),
        value: draft('Shared', thread('One child only')),
      },
      allowed,
    ),
  );
  let cloud = await snap(w.store);
  await w.store.dispose();
  let epoch = 0;
  const device = fixture();
  const services: ContentServices = {
    ...device.services,
    repurposeAccountEnabled: false,
    getAccount: () => ({
      epoch,
      mode: 'account',
      email: 'test@example.com',
      configured: true,
      aiAvailable: false,
    }),
    loadWorkspace: async () => ({ ok: true, value: epoch ? null : structuredClone(cloud) }),
    saveWorkspace: async (next, expected) => {
      if (cloud.revision !== expected)
        return { ok: false, error: { code: 'CONFLICT', message: 'Conflict', requestId: 'fixture' } };
      cloud = structuredClone(next);
      return { ok: true, value: null };
    },
  };
  const a = await createStore(device.handle, () => {}, services);
  const b = await createStore(device.freshHandle(), () => {}, services);
  const input = {
    ...common,
    expectedRevision: created.revision,
    operationId: randomUUID(),
    setId: created.id!,
    expectedVersion: 1,
    duplicateIds: [],
  };
  expect(code(await a.acceptRepurposeOutputs(input, allowed))).toBe('FORBIDDEN');
  expect(cloud.revision).toBe(created.revision);
  services.repurposeAccountEnabled = true;
  const results = await Promise.all([
    a.acceptRepurposeOutputs(input, allowed),
    b.acceptRepurposeOutputs(input, allowed),
  ]);
  expect(results.map(code).sort()).toEqual(['CONFLICT', 'OK']);
  expect(cloud.pieces).toHaveLength(state.pieces.length + 1);
  const winner = sets(await snap(b))[0]!.receipt!;
  expect(value(await b.acceptRepurposeOutputs(input, allowed)).id).toBe(winner.pieceId);
  expect(code(await b.acceptRepurposeOutputs(input, { isAuthorized: () => false }))).toBe('FORBIDDEN');
  // A save can finish on the old account after the session changed. No ID or
  // private snapshot from that completion may appear in the new account.
  let markEntered!: () => void;
  let finishSave!: () => void;
  const entered = new Promise<void>((resolve) => {
    markEntered = resolve;
  });
  const release = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  services.saveWorkspace = async (next) => {
    markEntered();
    await release;
    cloud = structuredClone(next);
    return { ok: true, value: null };
  };
  const late = b.createRepurposeSet(
    {
      ...common,
      expectedRevision: cloud.revision,
      operationId: randomUUID(),
      origin: fromPiece(w.pieceId, w.pieceRevisionId),
      value: draft('Private note', thread('Old account only')),
    },
    allowed,
  );
  await entered;
  epoch++;
  finishSave();
  expect(code(await late)).toBe('FORBIDDEN');
  expect(sets(cloud)).toHaveLength(2);
  expect(code(await b.acceptRepurposeOutputs(input, allowed))).toBe('CONFLICT');
  expect(sets(await snap(b))).toEqual([]);
  expect(device.bytes()).toBeNull();
  await Promise.all([a.dispose(), b.dispose()]);
});

it('reopens selected imported, converted Idea and web passages with Chat, Calendar and ordinary review rules', async () => {
  const f = fixture();
  const importId = randomUUID(),
    captureId = randomUUID();
  const passages = [0, 1].map((index) => ({
    id: randomUUID(),
    text: '😀 repeated',
    page: index + 1,
    startSeconds: index * 5,
    endSeconds: index * 5 + 4,
    uncertain: index === 1,
    speaker: 'Interview',
  }));
  const services: ContentServices = {
    ...f.services,
    processImport: async () => ({
      passages,
      coverage: 'partial',
      limitations: 'Noisy audio',
      durationSeconds: 12,
    }),
  };
  const store = await createStore(f.handle, () => {}, services);
  value(
    await store.beginImport(
      {
        expectedRevision: 0,
        importId,
        projectId: null,
        filename: 'clip.wav',
        format: 'wav',
        title: 'Clip',
        byteLength: 3,
      },
      allowed,
    ),
  );
  value(await store.uploadImportChunk({ expectedRevision: 1, importId, offset: 0, base64: 'YWJj' }, allowed));
  value(await store.processImport({ expectedRevision: 2, importId }, allowed));
  await vi.waitFor(async () => expect((await snap(store)).sources[0]?.import?.status).toBe('partial'));
  const imported = await snap(store);
  const sourceRevisionId = imported.sources[0]!.revisionId!;
  const idea = value(
    await store.captureIdea(
      { expectedRevision: imported.revision, expectedAccountEpoch: 0, captureId, text: 'Method', title: '' },
      allowed,
    ),
  );
  const ref = value(
    await store.linkIdeaSource(
      {
        expectedRevision: idea.revision,
        expectedAccountEpoch: 0,
        ideaId: idea.id!,
        expectedIdeaVersion: 0,
        sourceId: importId,
        sourceRevisionId,
        excerpt: '',
      },
      allowed,
    ),
  );
  const converted = value(
    await store.convertIdea(
      {
        expectedRevision: ref.revision,
        expectedAccountEpoch: 0,
        ideaId: idea.id!,
        expectedIdeaVersion: 1,
        name: 'Study',
        fields: [],
        sourceSelections: [{ referenceId: ref.id!, observedHeadRevisionId: sourceRevisionId }],
      },
      allowed,
    ),
  );
  const projectId = converted.id!;
  const link = value(
    await store.linkSource(
      { expectedRevision: converted.revision, projectId, sourceId: importId, linked: true },
      allowed,
    ),
  );
  const web = value(
    await store.saveWebCapture(
      {
        expectedRevision: link.revision,
        expectedAccountEpoch: 0,
        projectId,
        captureId: randomUUID(),
        title: 'Report',
        tags: [],
        material: {
          url: 'https://example.com/report',
          text: '😀 repeated\n\n😀 repeated',
          byline: null,
          date: null,
        },
      },
      allowed,
    ),
  );
  const chat = value(
    await store.createChatThread(
      { expectedRevision: web.revision, projectId, folderId: null, name: 'Questions' },
      allowed,
    ),
  );
  let revision = chat.revision;
  const linked = await snap(store);
  expect(linked.projects[0]?.sourceIds).toHaveLength(3);
  for (const source of linked.sourceRevisions) {
    const start = source.text.lastIndexOf('repeated');
    const origin = fromSource(source.sourceId, source.id, { segment: 0, start, end: start + 8 });
    expect(s.repurposeOriginal(linked, origin)?.segments).toEqual(['repeated']);
    const set = value(
      await store.createRepurposeSet(
        {
          expectedRevision: revision,
          expectedAccountEpoch: 0,
          projectId,
          operationId: randomUUID(),
          origin,
          value: draft(source.title, thread('What did they observe?')),
        },
        allowed,
      ),
    );
    revision = set.revision;
  }
  const before = await snap(store);
  const set = sets(before).find((item) => item.origin.revisionId === web.revisionId)!;
  const child = value(
    await store.acceptRepurposeOutputs(
      {
        expectedRevision: revision,
        expectedAccountEpoch: 0,
        projectId,
        setId: set.id,
        operationId: randomUUID(),
        expectedVersion: 1,
        duplicateIds: [],
      },
      allowed,
    ),
  );
  const plan = value(
    await store.savePlan(
      {
        expectedRevision: child.revision,
        pieceId: child.id!,
        expectedPlanVersionId: null,
        details: { kind: 'date', date: '2026-12-25', preparationDate: null },
      },
      allowed,
    ),
  );
  const checks = {
    accuracy: true,
    support: true,
    clarity: true,
    voice: true,
    takeaway: true,
    action: true,
    format: true,
  };
  const review = value(
    await store.saveReview(
      { expectedRevision: plan.revision, pieceId: child.id!, checks, questions: [], notes: '' },
      allowed,
    ),
  );
  expect(code(await store.approvePiece({ expectedRevision: review.revision, pieceId: child.id! }, allowed))).toBe(
    'CONFLICT',
  );
  const final = await snap(store);
  expect(final.pieceRevisions[0]!.context.sourceRevisionIds).toHaveLength(3);
  expect(final.sourceRevisions.find((r) => r.provenance)?.imported?.passages[1]).toEqual(passages[1]);
  expect(sets(final).map((item) => item.origin.range?.start)).toEqual([16, 16, 16]);
  await store.dispose();
  const restored = await createStore(f.freshHandle(), () => {}, services);
  expect(await snap(restored)).toEqual(final);
  await restored.dispose();
});

it('rejects a full revision table before invoking the piece factory', async () => {
  // Exercise the domain boundary independently of the earlier wire node cap.
  const w = await work();
  const original = await snap(w.store);
  const common = { expectedAccountEpoch: 0, projectId: w.projectId };
  const set = value(
    await w.store.createRepurposeSet(
      {
        ...common,
        expectedRevision: original.revision,
        operationId: randomUUID(),
        origin: fromPiece(w.pieceId, w.pieceRevisionId),
        value: draft('New', thread('Different wording')),
      },
      allowed,
    ),
  );
  const state = await snap(w.store);
  await w.store.dispose();
  while (state.pieceRevisions.length < 4000)
    state.pieceRevisions.push({ ...state.pieceRevisions[0]!, id: randomUUID() });
  const create = vi.fn(() => randomUUID());
  expect(() =>
    acceptOutputs(
      state,
      {
        ...common,
        operationId: randomUUID(),
        expectedRevision: state.revision,
        setId: set.id!,
        expectedVersion: 1,
        duplicateIds: [],
      },
      create,
    ),
  ).toThrow('LIMIT_EXCEEDED');
  expect(create).not.toHaveBeenCalled();
  expect(state.repurposeSets?.[0]?.receipt).toBeNull();
});

it("RP11 keeps approval, plans, publication and delivery independent after batch acceptance and parent restore", async () => {
  const sent: string[] = [];
  const { store, projectId, pieceId, pieceRevisionId } = await work(async (method, text, performExport) => {
    if (method === 'export') await performExport!(async () => { sent.push(text); });
    else sent.push(text);
    return true;
  });
  const revision = async () => (await snap(store)).revision;
  const batchId = value(await store.createRepurposeBatch({
    projectId, expectedRevision: await revision(), expectedAccountEpoch: 0, operationId: randomUUID(),
    origin: fromPiece(pieceId, pieceRevisionId), evidence: [], includeBrand: false, includeBrief: false,
    outputs: [
      { mode: "manual", value: draft("Question", linkedin("What should we test next?"), "followUp", "Private direction") },
      { mode: "manual", value: draft("Method", thread("Setup", "Observation")) },
    ],
  }, allowed)).id!;
  const planned = await snap(store);
  const rows = sets(planned).map(row => ({ id: row.id, version: row.version, duplicateIds: [] }));
  value(await store.acceptRepurposeBatch({ projectId, batchId, expectedBatchVersion: 1, expectedRevision: planned.revision,
    operationId: randomUUID(), expectedAccountEpoch: 0, rows }, allowed));
  const accepted = await snap(store);
  const question = sets(accepted)[0]!.receipt!;
  const method = sets(accepted)[1]!.receipt!;
  expect(accepted.approvals).toHaveLength(0);
  expect(accepted.calendar?.plans ?? []).toHaveLength(0);
  const checks = { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true };
  value(await store.saveReview({ expectedRevision: await revision(), pieceId: question.pieceId, checks, questions: [], notes: "Private review" }, allowed));
  value(await store.approvePiece({ expectedRevision: await revision(), pieceId: question.pieceId }, allowed));
  value(await store.savePlan({ expectedRevision: await revision(), pieceId: method.pieceId, expectedPlanVersionId: null,
    details: { kind: "date", date: "2027-03-20", preparationDate: null } }, allowed));
  const delivery = value(await store.getDelivery({ projectId, pieceId: null }, allowed));
  expect(delivery.pieces.map(piece => piece.text)).toEqual(["What should we test next?"]);
  const exportId = randomUUID();
  value(await store.exportDelivery({ projectId, pieceId: null, exportId }, allowed));
  await vi.waitFor(async () => {
    expect(value(await store.getExportStatus({ exportId }, allowed)).status).toBe('completed');
  });
  expect(JSON.parse(sent[0]!)).toEqual({ pieces: [linkedin("What should we test next?")] });
  value(await store.recordPublication({ expectedRevision: await revision(), pieceId: question.pieceId,
    revisionId: question.revisionId, publishedAt: "2026-12-15", reference: "", notes: "" }, allowed));
  const before = await snap(store);
  value(await store.savePiece({ expectedRevision: before.revision, pieceId, body: linkedin("Parent edit") }, allowed));
  value(await store.restorePiece({ expectedRevision: await revision(), pieceId, revisionId: pieceRevisionId }, allowed));
  const after = await snap(store);
  expect(after.approvals).toEqual(before.approvals);
  expect(after.calendar).toEqual(before.calendar);
  expect(after.publications).toEqual(before.publications);
  expect(after.repurposeSets).toEqual(accepted.repurposeSets);
  await store.dispose();
});
