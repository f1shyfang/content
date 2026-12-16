import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import { ResourceWriteError } from '../../../src/electron-main/persistence/public';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { Result } from '../../../src/shared/types/ipc';
import * as s from '../../../src/shared/schemas/content';
import type {
  Body,
  RepurposeBatch,
  RepurposeOrigin,
  RepurposeSet,
  RepurposeValue,
  Workspace,
} from '../../../src/shared/schemas/content';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { ContentHandlers } from '../../../src/electron-main/features/content/handlers';
vi.mock('../../../src/electron-main/startup/delivery', () => ({
  deliverApprovedText: async () => true,
}));
import { batchAcceptDigest } from '../../../src/electron-main/features/content/repurpose';
import { acceptBatch, createBatch } from '../../../src/electron-main/features/content/repurpose-batch';
import { isWire } from '../../../src/shared/contracts/wire';
import { createStore } from '../../../src/electron-main/features/content/store';

// E15-C repurpose batches: one starting version, one evidence selection and up to
// four independently editable outputs. These tests drive the real Main workspace
// owner through the four literal batch commands frozen in
// shared/contracts/content and assert only what the shared schemas and the
// coordination rules state:
//
// - a batch holds the shared basis and an ordered rowIds list pointing at
//   ordinary repurposeSets rows with the same immutable origin and context;
// - batch.version is structural and moves only on add or order;
// - rows, attempts and receipts carry distinct internal operationIds, and
//   attempts/receipts also carry the shared batchOperationId and batchDigest;
// - saved batch row edits, stops and retries require expectedBatchVersion;
// - duplicates are computed for the whole selected subset, including siblings;
// - acceptance of a selected subset is atomic, replayed by operation UUID, and
//   never creates a second piece for one row.
//
// Every refusal assertion therefore checks the observable workspace, not a
// private code path.

const allowed = { isAuthorized: () => true };
const value = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
};
const code = (result: Result<unknown>): string => (result.ok ? 'OK' : result.error.code);
// An unsafe batch mutation may be refused as a conflict, an invalid edit, a
// missing record or an exhausted limit. All four are safe refusals.
const refusal = ['CONFLICT', 'INVALID_INPUT', 'NOT_FOUND', 'LIMIT_EXCEEDED'] as const;
function expectRefused(result: Result<unknown>, label: string, codes: readonly string[] = refusal): void {
  expect(result.ok, `${label} must not be acknowledged`).toBe(false);
  if (!result.ok) expect(codes, `${label} was refused as ${result.error.code}`).toContain(result.error.code);
}

async function until(check: () => boolean | Promise<boolean>, label: string): Promise<void> {
  for (let attempt = 0; attempt < 2000; attempt++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`Timed out waiting for ${label}`);
}
const tick = async (times = 5): Promise<void> => {
  for (let index = 0; index < times; index++) await new Promise((resolve) => setTimeout(resolve, 1));
};

type Store = Awaited<ReturnType<typeof createStore>>;
// The batch surface is frozen in shared/contracts/content and mapped in the
// Content handlers; naming it once here states the required owner API.
type BatchCommand =
  'createRepurposeBatch' | 'changeRepurposeBatch' | 'generateRepurposeBatch' | 'acceptRepurposeBatch';
type BatchApi = Pick<ContentHandlers, BatchCommand>;
const api = (store: Store): BatchApi => store satisfies BatchApi;

const snap = async (store: Store): Promise<Workspace> => value(await store.readWorkspace(null, allowed));
const batchesOf = (w: Workspace): RepurposeBatch[] => w.repurposeBatches ?? [];
const setsOf = (w: Workspace): RepurposeSet[] => w.repurposeSets ?? [];
const findBatch = (w: Workspace, batchId: string): RepurposeBatch | undefined =>
  batchesOf(w).find((batch) => batch.id === batchId);
function batchRows(w: Workspace, batchId: string): RepurposeSet[] {
  const batch = findBatch(w, batchId);
  if (!batch) return [];
  return batch.rowIds.flatMap((id) => setsOf(w).filter((row) => row.id === id));
}
const SHA256 = /^[a-f0-9]{64}$/;

const linkedin = (text: string): Body => ({ channel: 'linkedin', segments: [text] });
const thread = (...segments: string[]): Body => ({ channel: 'x', segments });
const blank = (channel: 'linkedin' | 'x'): Body => ({ channel, segments: [''] });
const draft = (
  name: string,
  body: Body,
  treatment: RepurposeValue['treatment'] = 'adapt',
  direction = '',
): RepurposeValue => ({ name, body, treatment, direction });
type Definition = { mode: 'manual' | 'assisted'; value: RepurposeValue };
const manual = (
  name: string,
  body: Body,
  treatment: RepurposeValue['treatment'] = 'adapt',
  direction = '',
): Definition => ({ mode: 'manual', value: draft(name, body, treatment, direction) });
const assisted = (
  name: string,
  body: Body,
  treatment: RepurposeValue['treatment'] = 'adapt',
  direction = '',
): Definition => ({ mode: 'assisted', value: draft(name, body, treatment, direction) });

type Range = { segment: number; start: number; end: number };
const fromPiece = (pieceId: string, revisionId: string, range: Range | null = null): RepurposeOrigin => ({
  kind: 'piece',
  pieceId,
  revisionId,
  range,
});
const fromPublication = (
  publicationId: string,
  pieceId: string,
  revisionId: string,
  range: Range | null = null,
): RepurposeOrigin => ({ kind: 'publication', publicationId, pieceId, revisionId, range });
const fromSource = (sourceId: string, revisionId: string, range: Range | null = null): RepurposeOrigin => ({
  kind: 'source',
  sourceId,
  revisionId,
  range,
});
type Evidence = { sourceId: string; revisionId: string; range: Range | null };

// The owner reaches the provider through the existing services port only. Calls
// stay open until the test decides their outcome, and a call never rejects on
// abort: an explicit stop must be enforced by the owner, not by the fixture.
type Suggestion = { body: Body; explanation: string };
type ProviderCall = {
  row: RepurposeSet;
  state: Workspace;
  signal: AbortSignal;
  settled: boolean;
  resolve: (suggestion: Suggestion) => void;
  reject: (error: Error) => void;
};
function provider() {
  const calls: ProviderCall[] = [];
  const generateRepurpose = vi.fn(
    (row: RepurposeSet, state: Workspace, signal: AbortSignal): Promise<Suggestion> =>
      new Promise<Suggestion>((resolve, reject) => {
        const call: ProviderCall = {
          row,
          state,
          signal,
          settled: false,
          resolve: (suggestion) => {
            if (call.settled) return;
            call.settled = true;
            resolve(suggestion);
          },
          reject: (error) => {
            if (call.settled) return;
            call.settled = true;
            reject(error);
          },
        };
        calls.push(call);
      }),
  );
  const callsFor = (rowId: string): ProviderCall[] => calls.filter((call) => call.row.id === rowId);
  const callFor = async (rowId: string, index = 0): Promise<ProviderCall> => {
    await until(() => callsFor(rowId).length > index, `provider call ${index} for row ${rowId}`);
    return callsFor(rowId)[index]!;
  };
  return { calls, callsFor, callFor, generateRepurpose };
}
type Port = ReturnType<typeof provider>;
const suggestionFor = (
  row: RepurposeSet,
  segments: string[],
  explanation = 'Uses only the selected material.',
): Suggestion => ({ body: { channel: row.value.body.channel, segments }, explanation });

type Fault = 'none' | 'committed' | 'uncommitted';
type AccountMode = 'device' | 'signedOut' | 'account';

function device(port: Port = provider()) {
  let raw: string | null = null;
  let fault: Fault = 'none';
  let account: { mode: AccountMode; epoch: number } = { mode: 'device', epoch: 0 };
  const handle = (): ResourceHandle<'content.workspace'> => ({
    [resourceHandleBrand]: { resource: 'content.workspace', invariant: (candidate) => candidate },
    read: async () => raw,
    replace: async (text) => {
      if (fault === 'none') {
        raw = text;
        return;
      }
      const mode = fault;
      fault = 'none';
      if (mode === 'committed') raw = text;
      throw new ResourceWriteError(mode === 'committed');
    },
  });
  const services: ContentServices = {
    repurposeAccountEnabled: true,
    generateRepurpose: port.generateRepurpose,
    getAccount: () => ({
      epoch: account.epoch,
      configured: false,
      mode: account.mode,
      email: '',
      aiAvailable: true,
    }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }),
    signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
    recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    loadWorkspace: async () => ({ ok: true, value: null }),
    saveWorkspace: async () => ({ ok: true, value: null }),
    generate: async () => {
      throw new Error('AI_UNAVAILABLE');
    },
    dispose: () => {},
  };
  const open = async (): Promise<Store> => createStore(handle(), () => {}, services);
  return {
    port,
    services,
    open,
    bytes: () => raw,
    setRaw: (text: string) => {
      raw = text;
    },
    setAccount: (mode: AccountMode, epoch: number) => {
      account = { mode, epoch };
    },
    failNextWrite: (mode: Fault) => {
      fault = mode;
    },
  };
}
type Device = ReturnType<typeof device>;

// Two authenticated clients over one compare-and-set workspace exercise window
// races without pretending a device file is a multi-writer store.
function cloud() {
  let remote: Workspace | null = null;
  const client = (options: { mode?: AccountMode; epoch?: number } = {}) => {
    const port = provider();
    let account: { mode: AccountMode; epoch: number } = {
      mode: options.mode ?? 'account',
      epoch: options.epoch ?? 0,
    };
    const services: ContentServices = {
      repurposeAccountEnabled: true,
      generateRepurpose: port.generateRepurpose,
      getAccount: () => ({
        epoch: account.epoch,
        configured: true,
        mode: account.mode,
        email: account.mode === 'account' ? 'synthetic@example.com' : '',
        aiAvailable: true,
      }),
      signIn: async () => {
        account = { mode: 'account', epoch: account.epoch + 1 };
        return { ok: true, value: { status: 'signedIn' } };
      },
      signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      signOut: async () => {
        account = { mode: 'signedOut', epoch: account.epoch + 1 };
        return { ok: true, value: { status: 'signedOut' } };
      },
      recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
      loadWorkspace: async () => ({ ok: true, value: structuredClone(remote) }),
      saveWorkspace: async (workspace, expectedRevision) => {
        if (expectedRevision !== (remote?.revision ?? 0))
          return { ok: false, error: { code: 'CONFLICT', message: 'Workspace changed', requestId: '' } };
        remote = structuredClone(workspace);
        return { ok: true, value: null };
      },
      generate: async () => {
        throw new Error('AI_UNAVAILABLE');
      },
      dispose: () => {},
    };
    const handle = (): ResourceHandle<'content.workspace'> => ({
      [resourceHandleBrand]: { resource: 'content.workspace', invariant: (candidate) => candidate },
      read: async () => {
        throw new Error('Account content must not read device storage');
      },
      replace: async () => {
        throw new Error('Account content must not write device storage');
      },
    });
    const open = async (): Promise<Store> => createStore(handle(), () => {}, services);
    return {
      port,
      services,
      open,
      setAccount: (mode: AccountMode, epoch: number) => {
        account = { mode, epoch };
      },
    };
  };
  return { client, remote: () => remote };
}

// One active project with one linked report and one saved post; a second project
// holds material that must never enter the first project's batch.
async function work(d: Device = device()) {
  const store = await d.open();
  const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Experiment' }, allowed)).id!;
  const otherProjectId = value(
    await store.createProject({ expectedRevision: 1, name: 'Other project' }, allowed),
  ).id!;
  const sourceText = 'The team tested a reminder.\n41 of 80 participants returned for a second session.';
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
        text: 'Foreign material only',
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
  const pieceText = '41 of 80 participants returned for a second session. We tested a reminder.';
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
  const state = await snap(store);
  return {
    d,
    store,
    projectId,
    otherProjectId,
    sourceId,
    sourceText,
    foreignSourceId,
    pieceId,
    pieceText,
    otherPieceId,
    pieceRevisionId: state.pieces.find((piece) => piece.id === pieceId)!.revisionId,
    sourceRevisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!,
    foreignRevisionId: state.sources.find((source) => source.id === foreignSourceId)!.revisionId!,
    otherRevisionId: state.pieces.find((piece) => piece.id === otherPieceId)!.revisionId,
    revision: state.revision,
  };
}
type Work = Awaited<ReturnType<typeof work>>;

// A create request as the Renderer sends it: the origin, the evidence selection
// and every output definition are fixed together, so the rows never disagree.
function createInput(
  w: Work,
  origin: RepurposeOrigin,
  outputs: Definition[],
  options: {
    operationId?: string;
    revision?: number;
    epoch?: number;
    projectId?: string;
    evidence?: Evidence[];
    includeBrief?: boolean;
    includeBrand?: boolean;
  } = {},
) {
  return {
    expectedAccountEpoch: options.epoch ?? 0,
    expectedRevision: options.revision ?? w.revision,
    projectId: options.projectId ?? w.projectId,
    operationId: options.operationId ?? randomUUID(),
    origin,
    evidence: options.evidence ?? [],
    includeBrief: options.includeBrief ?? false,
    includeBrand: options.includeBrand ?? false,
    outputs,
  };
}

describe('E15-C repurpose batches: several outputs on one basis', () => {
  it('creates one batch whose rows share the frozen origin, evidence and context', async () => {
    const w = await work();
    const state = await snap(w.store);
    const outputs: Definition[] = [
      manual(
        'Method thread',
        thread('Setup: 41 of 80 returned.', 'Observation: we tested a reminder.'),
        'explain',
      ),
      assisted('Follow-up', blank('linkedin'), 'followUp', 'Ask what to test next'),
      manual(
        'Alt opening',
        linkedin('41 of 80 participants returned for a second session.'),
        'angle',
        'For operators',
      ),
    ];
    const evidence: Evidence[] = [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }];
    const operationId = randomUUID();
    const input = createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), outputs, {
      operationId,
      revision: state.revision,
      evidence,
      includeBrief: true,
    });

    const created = value(await api(w.store).createRepurposeBatch(input, allowed));
    const after = await snap(w.store);
    // The command returns the batch identity, and one commit persisted the batch
    // and all of its rows: no piece is created and nothing is generated.
    expect(created.id).not.toBeNull();
    const batchId = created.id!;
    expect(after.revision).toBe(state.revision + 1);
    expect(after.pieces).toHaveLength(state.pieces.length);
    expect(batchesOf(after)).toHaveLength(1);

    const batch = findBatch(after, batchId)!;
    expect(batch).toMatchObject({
      projectId: w.projectId,
      operationId,
      version: 1,
      includeBrief: true,
      brand: null,
    });
    expect(batch.creationDigest).toMatch(SHA256);
    expect(batch.evidence).toEqual(evidence);
    expect(batch.rowIds).toHaveLength(3);

    const rows = batchRows(after, batchId);
    expect(rows.map((row) => row.id)).toEqual(batch.rowIds);
    const project = after.projects.find((candidate) => candidate.id === w.projectId)!;
    const heads = project.sourceIds.map((id) => after.sources.find((source) => source.id === id)!.revisionId);
    for (const [index, row] of rows.entries()) {
      expect(row).toMatchObject({
        batchId,
        projectId: w.projectId,
        dismissed: false,
        receipt: null,
        mode: outputs[index]!.mode,
      });
      expect(row.value).toEqual(outputs[index]!.value);
      expect(row.origin).toEqual({
        kind: 'piece',
        pieceId: w.pieceId,
        revisionId: w.pieceRevisionId,
        range: null,
      });
      // The batch shares one basis, and it captures the whole brief revision and
      // ordered project source heads for stale checks, not only the evidence.
      expect(row.context).toEqual({ briefRevisionId: project.briefRevisionId, sourceRevisionIds: heads });
      expect((row.attempts ?? []).length).toBe(0);
    }
    expect(new Set(rows.map((row) => row.operationId)).size).toBe(3);

    // Replaying the identical creation resolves to the same batch without a commit;
    // a changed payload under the same operation UUID conflicts.
    const replay = value(
      await api(w.store).createRepurposeBatch(
        { ...input, expectedRevision: (await snap(w.store)).revision },
        allowed,
      ),
    );
    expect(replay.id).toBe(batchId);
    const replayed = await snap(w.store);
    expect(replayed.revision).toBe(after.revision);
    expect(replayed.repurposeSets).toEqual(after.repurposeSets);
    expectRefused(
      await api(w.store).createRepurposeBatch(
        {
          ...input,
          expectedRevision: replayed.revision,
          outputs: [manual('Changed', linkedin('Changed body.'))],
        },
        allowed,
      ),
      'a changed creation payload',
      ['CONFLICT'],
    );
    expect(batchesOf(await snap(w.store))).toHaveLength(1);
  });

  it('refuses unsafe batch creation without committing anything', async () => {
    const w = await work();
    const state = await snap(w.store);
    const unsafe: [string, ReturnType<typeof createInput>][] = [
      [
        'an unknown piece revision',
        createInput(w, fromPiece(w.pieceId, randomUUID()), [manual('Row', linkedin('Row body.'))], {
          revision: state.revision,
        }),
      ],
      [
        "a different project's piece",
        createInput(w, fromPiece(w.otherPieceId, w.otherRevisionId), [manual('Row', linkedin('Row body.'))], {
          revision: state.revision,
        }),
      ],
      [
        "a different project's source",
        createInput(
          w,
          fromSource(w.foreignSourceId, w.foreignRevisionId),
          [manual('Row', linkedin('Row body.'))],
          { revision: state.revision },
        ),
      ],
      [
        'an unknown project',
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('Row', linkedin('Row body.'))], {
          revision: state.revision,
          projectId: randomUUID(),
        }),
      ],
      [
        'a stale aggregate revision',
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('Row', linkedin('Row body.'))], {
          revision: state.revision - 1,
        }),
      ],
      [
        'a different account epoch',
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('Row', linkedin('Row body.'))], {
          revision: state.revision,
          epoch: 4,
        }),
      ],
      [
        'an oversized segment',
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('Row', linkedin('a'.repeat(16001)))], {
          revision: state.revision,
        }),
      ],
      [
        'a two-segment LinkedIn body',
        createInput(
          w,
          fromPiece(w.pieceId, w.pieceRevisionId),
          [manual('Row', { channel: 'linkedin', segments: ['One.', 'Two.'] })],
          { revision: state.revision },
        ),
      ],
    ];
    for (const [label, input] of unsafe) {
      expectRefused(await api(w.store).createRepurposeBatch(input, allowed), label);
      const after = await snap(w.store);
      expect(after.revision, label).toBe(state.revision);
      expect(batchesOf(after), label).toHaveLength(0);
      expect(setsOf(after), label).toHaveLength(0);
    }

    const importId = randomUUID();
    const begun = value(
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
    expectRefused(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromSource(importId, randomUUID()), [manual('Row', linkedin('Row body.'))], {
          revision: begun.revision,
        }),
        allowed,
      ),
      'a pending source origin',
    );
    const state2 = await snap(w.store);
    value(await w.store.archiveProject({ expectedRevision: state2.revision, projectId: w.projectId }, allowed));
    const archived = await snap(w.store);
    expectRefused(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('Row', linkedin('Row body.'))], {
          revision: archived.revision,
        }),
        allowed,
      ),
      'an archived project',
    );
    expect(batchesOf(await snap(w.store))).toHaveLength(0);
  });

  it('adds and orders rows structurally while saved row edits leave the batch version alone', async () => {
    const w = await work();
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('First row', linkedin('First body.'))]),
        allowed,
      ),
    );
    const batchId = created.id!;
    let state = await snap(w.store);
    expect(findBatch(state, batchId)!.version).toBe(1);
    const firstId = batchRows(state, batchId)[0]!.id;

    const added = value(
      await api(w.store).changeRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: 1,
          action: { kind: 'add', output: manual('Second row', linkedin('Second body.')) },
        },
        allowed,
      ),
    );
    expect(added.id).toBe(batchId);
    state = await snap(w.store);
    let batch = findBatch(state, batchId)!;
    expect(batch.version).toBe(2);
    expect(batch.rowIds).toHaveLength(2);
    let rows = batchRows(state, batchId);
    const second = rows[1]!;
    expect(second).toMatchObject({ batchId, projectId: w.projectId, mode: 'manual' });
    expect(second.value.body).toEqual(linkedin('Second body.'));
    // A row added later shares the immutable origin and context of its siblings.
    expect(second.origin).toEqual(rows[0]!.origin);
    expect(second.context).toEqual(rows[0]!.context);
    expect(second.operationId).not.toBe(rows[0]!.operationId);

    const reordered = value(
      await api(w.store).changeRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: 2,
          action: { kind: 'order', ids: [second.id, firstId] },
        },
        allowed,
      ),
    );
    expect(reordered.id).toBe(batchId);
    state = await snap(w.store);
    batch = findBatch(state, batchId)!;
    expect(batch.version).toBe(3);
    expect(batch.rowIds).toEqual([second.id, firstId]);

    // Stale, foreign and over-capacity changes are refused without a commit.
    expectRefused(
      await api(w.store).changeRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: 2,
          action: { kind: 'order', ids: [firstId, second.id] },
        },
        allowed,
      ),
      'a stale batch version',
      ['CONFLICT'],
    );
    expectRefused(
      await api(w.store).changeRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: 3,
          action: { kind: 'order', ids: [firstId, randomUUID()] },
        },
        allowed,
      ),
      'an order naming a foreign row',
    );
    expect(findBatch(await snap(w.store), batchId)!.rowIds).toEqual([second.id, firstId]);

    let revision = (await snap(w.store)).revision;
    for (let index = 0; index < 2; index++) {
      value(
        await api(w.store).changeRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: 3 + index,
            action: { kind: 'add', output: manual(`Extra ${index}`, linkedin(`Extra body ${index}.`)) },
          },
          allowed,
        ),
      );
      revision += 1;
    }
    const full = await snap(w.store);
    expect(findBatch(full, batchId)!.rowIds).toHaveLength(4);
    expect(findBatch(full, batchId)!.version).toBe(5);
    expectRefused(
      await api(w.store).changeRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: full.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: 5,
          action: { kind: 'add', output: manual('Fifth', linkedin('Fifth body.')) },
        },
        allowed,
      ),
      'a fifth row',
    );
    const capped = await snap(w.store);
    expect(findBatch(capped, batchId)!.rowIds).toHaveLength(4);
    expect(capped.revision).toBe(full.revision);

    // A saved row edit needs both versions: the row version and, for a row that
    // belongs to a saved batch, the structural batch version.
    const target = batchRows(capped, batchId)[0]!;
    expectRefused(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: capped.revision,
          projectId: w.projectId,
          setId: target.id,
          expectedVersion: target.version,
          action: { kind: 'edit', value: { ...target.value, body: linkedin('Edited without a batch version.') } },
        },
        allowed,
      ),
      'a batch row edit without expectedBatchVersion',
      ['CONFLICT'],
    );
    const edited = value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: capped.revision,
          projectId: w.projectId,
          setId: target.id,
          expectedVersion: target.version,
          expectedBatchVersion: 5,
          action: { kind: 'edit', value: { ...target.value, body: linkedin('Edited with a batch version.') } },
        },
        allowed,
      ),
    );
    expect(edited.id).toBe(target.id);
    const afterEdit = await snap(w.store);
    expect(batchRows(afterEdit, batchId)[0]!.value.body).toEqual(linkedin('Edited with a batch version.'));
    // Editing a row is not a structural change, so the batch version stays put.
    expect(findBatch(afterEdit, batchId)!.version).toBe(5);

    // The single-output acceptance command is not the batch path.
    expectRefused(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: afterEdit.revision,
          projectId: w.projectId,
          setId: target.id,
          expectedVersion: batchRows(afterEdit, batchId)[0]!.version,
          operationId: randomUUID(),
          duplicateIds: [],
        },
        allowed,
      ),
      'legacy acceptance of a batch row',
    );
    expect((await snap(w.store)).pieces).toHaveLength(afterEdit.pieces.length);

    // Legacy single sets stay independent of batch bookkeeping.
    const legacy = value(
      await w.store.createRepurposeSet(
        {
          expectedAccountEpoch: 0,
          expectedRevision: (await snap(w.store)).revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Legacy', linkedin('Legacy body.')),
        },
        allowed,
      ),
    );
    const legacyState = await snap(w.store);
    const legacyRow = setsOf(legacyState).find((row) => row.id === legacy.id!)!;
    expect(legacyRow.batchId).toBeUndefined();
    value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: legacyState.revision,
          projectId: w.projectId,
          setId: legacyRow.id,
          expectedVersion: legacyRow.version,
          operationId: randomUUID(),
          duplicateIds: [],
        },
        allowed,
      ),
    );
    const accepted = await snap(w.store);
    const receipt = setsOf(accepted).find((row) => row.id === legacyRow.id)!.receipt!;
    expect(receipt.batchOperationId).toBeUndefined();
    expect(receipt.batchDigest).toBeUndefined();
    expect(findBatch(accepted, batchId)!.version).toBe(5);
  });

  it('queues one attempt per selected row under a shared batch operation and digest', async () => {
    const w = await work();
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(
          w,
          fromSource(w.sourceId, w.sourceRevisionId),
          [
            assisted('Method thread', blank('x'), 'explain', 'Audience: new creators'),
            assisted('Follow-up', blank('linkedin'), 'followUp'),
          ],
          { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }] },
        ),
        allowed,
      ),
    );
    const batchId = created.id!;
    let state = await snap(w.store);
    const [firstRow, secondRow] = batchRows(state, batchId);
    const operationId = randomUUID();
    const generate = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      batchId,
      expectedBatchVersion: findBatch(state, batchId)!.version,
      operationId,
      confirmed: true as const,
      rows: [
        { id: firstRow!.id, version: firstRow!.version },
        { id: secondRow!.id, version: secondRow!.version },
      ],
    };
    const generated = value(await api(w.store).generateRepurposeBatch(generate, allowed));
    expect(generated.id).toBe(batchId);

    const queued = await snap(w.store);
    expect(generated.revision).toBe(state.revision + 1);
    const attempts = batchRows(queued, batchId).flatMap((row) =>
      (row.attempts ?? []).map((attempt) => ({ row, attempt })),
    );
    expect(attempts).toHaveLength(2);
    for (const { attempt } of attempts) {
      expect(['queued', 'running']).toContain(attempt.status);
      expect(attempt.predecessorId).toBeNull();
      expect(attempt.suggestion).toBeNull();
      expect(attempt.batchOperationId).toBe(operationId);
      expect(attempt.batchDigest).toMatch(SHA256);
    }
    // Attempts are individually identified but share one replayable batch identity.
    expect(new Set(attempts.map((entry) => entry.attempt.operationId)).size).toBe(2);
    expect(new Set(attempts.map((entry) => entry.attempt.batchDigest)).size).toBe(1);

    // One provider call per selected row, and none for the rows not selected.
    const first = await w.d.port.callFor(firstRow!.id);
    expect(w.d.port.calls).toHaveLength(1);
    first.resolve(suggestionFor(first.row, ['Reviewed.']));
    await w.d.port.callFor(secondRow!.id);
    expect(w.d.port.calls).toHaveLength(2);

    const replay = value(
      await api(w.store).generateRepurposeBatch(
        { ...generate, expectedRevision: (await snap(w.store)).revision },
        allowed,
      ),
    );
    expect(replay.id).toBe(batchId);
    expect(replay.attempts).toEqual(generated.attempts);
    expect(replay.attempts.map((item) => item.setId)).toEqual(generate.rows.map((row) => row.id));
    const replayed = await snap(w.store);
    expect(batchRows(replayed, batchId).flatMap((row) => row.attempts ?? [])).toHaveLength(2);
    expect(w.d.port.calls).toHaveLength(2);

    const other = value(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [manual('Foreign row', linkedin('Unrelated'))], {
          revision: replayed.revision,
        }),
        allowed,
      ),
    );
    const latest = await snap(w.store);
    expectRefused(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: latest.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: findBatch(latest, batchId)!.version,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: batchRows(latest, other.id!)[0]!.id, version: 1 }],
        },
        allowed,
      ),
      'a row from another batch',
    );
    expectRefused(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: latest.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: findBatch(latest, batchId)!.version,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: firstRow!.id, version: 99 }],
        },
        allowed,
      ),
      'a stale row version',
      ['CONFLICT'],
    );
    expect(w.d.port.calls).toHaveLength(2);
  });

  it.each([false, true])(
    'preserves sibling edits across failure, stop and retry (four sends %s)',
    async (four) => {
      const w = await work();
      const created = value(
        await api(w.store).createRepurposeBatch(
          createInput(
            w,
            fromSource(w.sourceId, w.sourceRevisionId),
            [
              assisted('Completed row', blank('x')),
              assisted('Failing row', blank('linkedin')),
              assisted('Stopped row', blank('x'), 'explain'),
              four
                ? assisted('Editable sibling', blank('linkedin'), 'angle')
                : manual('Manual row', linkedin('Manual draft text.')),
            ],
            { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }] },
          ),
          allowed,
        ),
      );
      const batchId = created.id!;
      let state = await snap(w.store);
      const [completed, failing, stopped, manualRow] = batchRows(state, batchId);
      const batchVersion = findBatch(state, batchId)!.version;
      value(
        await api(w.store).generateRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: state.revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: batchVersion,
            operationId: randomUUID(),
            confirmed: true,
            rows: [completed!, failing!, stopped!, ...(four ? [manualRow!] : [])].map((row) => ({
              id: row!.id,
              version: row!.version,
            })),
          },
          allowed,
        ),
      );

      // Row one completes.
      const firstCall = await w.d.port.callFor(completed!.id);
      firstCall.resolve(
        suggestionFor(completed!, ['Setup: the team tested a reminder.', 'Open question: why they returned.']),
      );
      await until(async () => {
        const row = batchRows(await snap(w.store), batchId).find((item) => item.id === completed!.id)!;
        return (row.attempts ?? []).at(-1)?.status === 'ready';
      }, 'the first completion');
      // Row two fails; a safe reason is stored and no candidate exists.
      const failingCall = await w.d.port.callFor(failing!.id);
      failingCall.reject(new Error('AI_GROUNDING_UNCERTAIN'));
      await until(async () => {
        const row = batchRows(await snap(w.store), batchId).find((item) => item.id === failing!.id)!;
        return (row.attempts ?? []).at(-1)?.status === 'failed';
      }, 'the failed row');

      // The stopped row keeps its call open while its manual sibling is edited.
      const stoppedCall = await w.d.port.callFor(stopped!.id);
      let current = await snap(w.store);
      const liveManual = batchRows(current, batchId).find(
        (item) => item.id === (four ? completed : manualRow)!.id,
      )!;
      value(
        await w.store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: current.revision,
            projectId: w.projectId,
            setId: liveManual.id,
            expectedVersion: liveManual.version,
            expectedBatchVersion: batchVersion,
            action: {
              kind: 'edit',
              value: {
                ...liveManual.value,
                body: four
                  ? thread('Edited while a sibling was generating.')
                  : linkedin('Edited while a sibling was generating.'),
              },
            },
          },
          allowed,
        ),
      );

      // Stopping a saved batch row needs the structural batch version.
      current = await snap(w.store);
      const liveStopped = batchRows(current, batchId).find((item) => item.id === stopped!.id)!;
      const liveAttempt = (liveStopped.attempts ?? []).at(-1)!;
      expectRefused(
        await w.store.stopRepurposeGeneration(
          {
            expectedAccountEpoch: 0,
            expectedRevision: current.revision,
            projectId: w.projectId,
            setId: liveStopped.id,
            expectedVersion: liveStopped.version,
            attemptId: liveAttempt.id,
          },
          allowed,
        ),
        'a stop without expectedBatchVersion',
        ['CONFLICT'],
      );
      value(
        await w.store.stopRepurposeGeneration(
          {
            expectedAccountEpoch: 0,
            expectedRevision: current.revision,
            projectId: w.projectId,
            setId: liveStopped.id,
            expectedVersion: liveStopped.version,
            expectedBatchVersion: batchVersion,
            attemptId: liveAttempt.id,
          },
          allowed,
        ),
      );

      // A late provider result for the stopped attempt cannot become selectable.
      stoppedCall.resolve(suggestionFor(stopped!, ['Late text that must not return.']));
      if (four) {
        const last = await w.d.port.callFor(manualRow!.id);
        last.resolve(suggestionFor(last.row, ['Fourth reviewed output.']));
        await until(
          async () => batchRows(await snap(w.store), batchId)[3]?.attempts?.[0]?.status === 'ready',
          'fourth output',
        );
      }
      await tick(20);
      const afterStop = await snap(w.store);
      const stoppedRow = batchRows(afterStop, batchId).find((item) => item.id === stopped!.id)!;
      expect((stoppedRow.attempts ?? []).at(-1)!.status).toBe('stopped');
      expect((stoppedRow.attempts ?? []).at(-1)!.suggestion).toBeNull();
      expect(stoppedRow.value.body).toEqual(blank('x'));

      // One explicit retry runs the stopped row again, in the same batch.
      expectRefused(
        await w.store.retryRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterStop.revision,
            projectId: w.projectId,
            setId: stoppedRow.id,
            expectedVersion: stoppedRow.version,
            attemptId: liveAttempt.id,
            operationId: randomUUID(),
            confirmed: true,
          },
          allowed,
        ),
        'a retry without expectedBatchVersion',
        ['CONFLICT'],
      );
      value(
        await w.store.retryRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterStop.revision,
            projectId: w.projectId,
            setId: stoppedRow.id,
            expectedVersion: stoppedRow.version,
            expectedBatchVersion: batchVersion,
            attemptId: liveAttempt.id,
            operationId: randomUUID(),
            confirmed: true,
          },
          allowed,
        ),
      );
      const retried = await snap(w.store);
      const retriedRow = batchRows(retried, batchId).find((item) => item.id === stopped!.id)!;
      const retryAttempt = (retriedRow.attempts ?? []).at(-1)!;
      expect(retryAttempt.predecessorId).toBe(liveAttempt.id);
      expect(['queued', 'running']).toContain(retryAttempt.status);
      expect(retryAttempt.suggestion).toBeNull();
      await w.d.port.callFor(stopped!.id, 1);
      expect(w.d.port.callsFor(stopped!.id)).toHaveLength(2);

      const retryCall = w.d.port.callsFor(stopped!.id)[1]!;
      retryCall.resolve(suggestionFor(stopped!, ['Retried segment one.', 'Retried segment two.']));
      await until(async () => {
        const row = batchRows(await snap(w.store), batchId).find((item) => item.id === stopped!.id)!;
        return (row.attempts ?? []).at(-1)?.status === 'ready';
      }, 'the retried suggestion');

      // Completed siblings and manual edits survive the failure, the stop and the retry.
      const final = await snap(w.store);
      const finalCompleted = batchRows(final, batchId).find((item) => item.id === completed!.id)!;
      const finalFailing = batchRows(final, batchId).find((item) => item.id === failing!.id)!;
      const finalManual = batchRows(final, batchId).find((item) => item.id === manualRow!.id)!;
      expect((finalCompleted.attempts ?? []).at(-1)!.status).toBe('ready');
      expect(finalCompleted.value.body.segments).toEqual(
        four
          ? ['Edited while a sibling was generating.']
          : ['Setup: the team tested a reminder.', 'Open question: why they returned.'],
      );
      expect((finalFailing.attempts ?? []).at(-1)!.status).toBe('failed');
      expect((finalFailing.attempts ?? []).at(-1)!.suggestion).toBeNull();
      expect(finalManual.value.body).toEqual(
        linkedin(four ? 'Fourth reviewed output.' : 'Edited while a sibling was generating.'),
      );
      expect(w.d.port.calls).toHaveLength(four ? 5 : 4);
      expect(final.pieces).toHaveLength(state.pieces.length);
      expect(findBatch(final, batchId)!.version).toBe(batchVersion);
    },
  );

  it('dismisses one ready row and creates only the checked rows of a compared set', async () => {
    const w = await work();
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(
          w,
          fromSource(w.sourceId, w.sourceRevisionId),
          [
            assisted('Kept thread', blank('x')),
            assisted('Dismissed post', blank('linkedin')),
            assisted('Unchecked post', blank('linkedin'), 'angle'),
          ],
          { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }] },
        ),
        allowed,
      ),
    );
    const batchId = created.id!;
    let state = await snap(w.store);
    const [kept, dismissed, unchecked] = batchRows(state, batchId);
    const batchVersion = findBatch(state, batchId)!.version;
    value(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          confirmed: true,
          rows: [kept!, dismissed!, unchecked!].map((row) => ({ id: row!.id, version: row!.version })),
        },
        allowed,
      ),
    );
    for (const [index, row] of [kept!, dismissed!, unchecked!].entries()) {
      const call = await w.d.port.callFor(row.id);
      call.resolve(suggestionFor(row, [`Reviewed segment for row ${index}.`]));
    }
    await until(
      async () =>
        batchRows(await snap(w.store), batchId).every((row) => (row.attempts ?? []).at(-1)?.status === 'ready'),
      'three reviewed suggestions',
    );

    state = await snap(w.store);
    const [readyKept, readyDismissed] = batchRows(state, batchId);
    const acceptedText = thread('Accepted opening.', 'Accepted close.');
    value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: readyKept!.id,
          expectedVersion: readyKept!.version,
          expectedBatchVersion: batchVersion,
          action: { kind: 'edit', value: { ...readyKept!.value, name: 'Kept thread v2', body: acceptedText } },
        },
        allowed,
      ),
    );
    state = await snap(w.store);
    const liveDismissed = batchRows(state, batchId).find((row) => row.id === dismissed!.id)!;
    value(
      await w.store.saveRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: liveDismissed.id,
          expectedVersion: liveDismissed.version,
          expectedBatchVersion: batchVersion,
          action: { kind: 'dismiss' },
        },
        allowed,
      ),
    );

    state = await snap(w.store);
    const rows = batchRows(state, batchId);
    const keptRow = rows.find((row) => row.id === kept!.id)!;
    const dismissedRow = rows.find((row) => row.id === dismissed!.id)!;
    const uncheckedRow = rows.find((row) => row.id === unchecked!.id)!;
    expect(dismissedRow.dismissed).toBe(true);
    expect(dismissedRow.attempts!.at(-1)!.suggestion).toEqual({
      channel: 'linkedin',
      segments: ['Reviewed segment for row 1.'],
    });
    const expectedDuplicates = s.repurposeDuplicates(state, keptRow, rows);
    expect(expectedDuplicates).toEqual([]);

    const operationId = randomUUID();
    const accepted = value(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId,
          rows: [{ id: keptRow.id, version: keptRow.version, duplicateIds: expectedDuplicates }],
        },
        allowed,
      ),
    );
    expect(accepted.id).toBe(batchId);

    const after = await snap(w.store);
    expect(after.pieces).toHaveLength(state.pieces.length + 1);
    const acceptedRow = batchRows(after, batchId).find((row) => row.id === keptRow.id)!;
    const child = after.pieces.find((piece) => piece.id === acceptedRow.receipt!.pieceId)!;
    expect(child.projectId).toBe(w.projectId);
    expect(child.name).toBe('Kept thread v2');
    const childRevision = after.pieceRevisions.find((revision) => revision.id === child.revisionId)!;
    expect(childRevision.body).toEqual(acceptedText);
    expect(acceptedRow.receipt!.batchOperationId).toBe(operationId);
    expect(acceptedRow.receipt!.batchDigest).toMatch(SHA256);
    expect(acceptedRow.receipt!.ordinal).toBe(0);
    expect(acceptedRow.receipt!.version).toBe(keptRow.version);
    // The provider suggestion, the accepted edit and the origin stay separate.
    expect(acceptedRow.attempts!.at(-1)!.suggestion).toEqual(thread('Reviewed segment for row 0.'));
    expect(s.repurposeOriginal(after, acceptedRow.origin)!.segments).toEqual([w.sourceText]);
    // Dismissed and unchecked rows create nothing and keep their own results.
    expect(batchRows(after, batchId).find((row) => row.id === dismissedRow.id)!.receipt).toBeNull();
    expect(batchRows(after, batchId).find((row) => row.id === uncheckedRow.id)!.receipt).toBeNull();
    expect(batchRows(after, batchId).find((row) => row.id === uncheckedRow.id)!.dismissed).toBe(false);
    expect(after.approvals).toHaveLength(0);
    expect(after.publications).toHaveLength(0);
    expect(findBatch(after, batchId)!.version).toBe(batchVersion);

    // A dismissed row cannot be accepted later.
    const latest = await snap(w.store);
    const liveDismissedRow = batchRows(latest, batchId).find((row) => row.id === dismissedRow.id)!;
    expectRefused(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: latest.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [{ id: liveDismissedRow.id, version: liveDismissedRow.version, duplicateIds: [] }],
        },
        allowed,
      ),
      'accepting a dismissed row',
    );
    expect((await snap(w.store)).pieces).toHaveLength(after.pieces.length);

    // Restart keeps the acknowledged batch, edits, suggestion and mapping.
    await w.store.dispose();
    const reopened = await w.d.open();
    try {
      const restored = await snap(reopened);
      expect(findBatch(restored, batchId)).toEqual(findBatch(after, batchId));
      expect(batchRows(restored, batchId)).toEqual(batchRows(after, batchId));
      const row = batchRows(restored, batchId).find((item) => item.id === keptRow.id)!;
      const piece = restored.pieces.find((item) => item.id === row.receipt!.pieceId)!;
      expect(piece.revisionId).toBe(row.receipt!.revisionId);
      expect(restored.pieceRevisions.find((revision) => revision.id === piece.revisionId)!.body).toEqual(
        acceptedText,
      );
    } finally {
      await reopened.dispose();
    }
  });

  it('requires the selected source revision for a verbatim excerpt before accepting any sibling', async () => {
    const w = await work();
    const excerpt = 'The team tested a reminder.';
    const range = { segment: 0, start: 0, end: excerpt.length };
    const origin = fromSource(w.sourceId, w.sourceRevisionId, range);
    const input = createInput(w, origin, [
      manual('Quote', linkedin('  ' + excerpt + '\r\n')),
      manual('Question', thread('What next?')),
    ], { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range }] });
    const batchId = value(await api(w.store).createRepurposeBatch(input, allowed)).id!;
    const before = await snap(w.store);
    const [quote, question] = batchRows(before, batchId);
    const accept = (duplicateIds: string[]) => api(w.store).acceptRepurposeBatch({
      expectedAccountEpoch: 0,
      expectedRevision: before.revision,
      projectId: w.projectId,
      batchId,
      expectedBatchVersion: findBatch(before, batchId)!.version,
      operationId: randomUUID(),
      rows: [
        { id: quote!.id, version: quote!.version, duplicateIds },
        { id: question!.id, version: question!.version, duplicateIds: [] },
      ],
    }, allowed);
    expectRefused(await accept([]), 'missing source acknowledgement', ['CONFLICT']);
    expectRefused(await accept([w.sourceId]), 'source ID instead of revision', ['CONFLICT']);
    expect(await snap(w.store)).toEqual(before);
    value(await accept([w.sourceRevisionId]));
    await w.store.dispose();
    const reopened = await w.d.open();
    try {
      const restored = await snap(reopened);
      expect(batchRows(restored, batchId)[0]?.receipt?.duplicateIds).toEqual([w.sourceRevisionId]);
      expect(restored.pieces).toHaveLength(before.pieces.length + 2);
    } finally {
      await reopened.dispose();
    }
  });

  it('requires exact duplicate acknowledgements for the selected subset, including siblings', async () => {
    const w = await work();
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [
          manual('Twin one', thread('Same body.', 'Second segment.')),
          manual('Twin two', thread('Same body.\r\n', 'Second segment.  ')),
          manual('Different', linkedin('A different body.')),
        ]),
        allowed,
      ),
    );
    const batchId = created.id!;
    let state = await snap(w.store);
    const [twinOne, twinTwo, different] = batchRows(state, batchId);
    const batchVersion = findBatch(state, batchId)!.version;
    const selected = batchRows(state, batchId);
    const expectedForTwinOne = s.repurposeDuplicates(state, twinOne!, selected);
    const expectedForTwinTwo = s.repurposeDuplicates(state, twinTwo!, selected);
    // Each twin sees the other sibling, and neither is a project piece yet.
    expect(expectedForTwinOne).toContain(twinTwo!.id);
    expect(expectedForTwinTwo).toContain(twinOne!.id);
    expect(expectedForTwinOne).not.toContain(twinOne!.id);

    expectRefused(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [
            { id: twinOne!.id, version: twinOne!.version, duplicateIds: [] },
            { id: twinTwo!.id, version: twinTwo!.version, duplicateIds: expectedForTwinTwo },
          ],
        },
        allowed,
      ),
      'a missing sibling acknowledgement',
      ['CONFLICT'],
    );
    expectRefused(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [
            {
              id: twinOne!.id,
              version: twinOne!.version,
              duplicateIds: [...expectedForTwinOne, randomUUID()].sort(),
            },
          ],
        },
        allowed,
      ),
      'an invented duplicate acknowledgement',
      ['CONFLICT'],
    );
    expect((await snap(w.store)).pieces).toHaveLength(state.pieces.length);

    const accepted = value(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [
            { id: twinOne!.id, version: twinOne!.version, duplicateIds: expectedForTwinOne },
            { id: twinTwo!.id, version: twinTwo!.version, duplicateIds: expectedForTwinTwo },
          ],
        },
        allowed,
      ),
    );
    expect(accepted.id).toBe(batchId);
    const after = await snap(w.store);
    expect(after.pieces).toHaveLength(state.pieces.length + 2);
    const rows = batchRows(after, batchId);
    const firstReceipt = rows.find((row) => row.id === twinOne!.id)!.receipt!;
    const secondReceipt = rows.find((row) => row.id === twinTwo!.id)!.receipt!;
    expect(firstReceipt.duplicateIds).toEqual(expectedForTwinOne);
    expect(secondReceipt.duplicateIds).toEqual(expectedForTwinTwo);
    expect(rows.find((row) => row.id === different!.id)!.receipt).toBeNull();
    // Both twins exist, with the normalized-equal bodies kept separately.
    expect(firstReceipt.pieceId).not.toBe(secondReceipt.pieceId);
    expect(
      after.pieceRevisions.find((revision) => revision.id === firstReceipt.revisionId)!.body.segments,
    ).toEqual(['Same body.', 'Second segment.']);
    expect(
      after.pieceRevisions.find((revision) => revision.id === secondReceipt.revisionId)!.body.segments,
    ).toEqual(['Same body.\r\n', 'Second segment.  ']);
    await w.store.dispose();
    // A recomputed digest cannot make an omitted sibling acknowledgement valid.
    const members = rows.filter((row) => row.receipt);
    const tampered = batchAcceptDigest(
      w.projectId,
      batchId,
      batchVersion,
      members.map((row) => ({ id: row.id, version: row.receipt!.version, duplicateIds: [] })),
    );
    for (const row of members) {
      row.receipt!.duplicateIds = [];
      row.receipt!.batchDigest = tampered;
    }
    w.d.setRaw(JSON.stringify(after));
    const damaged = await w.d.open();
    expect(code(await damaged.readWorkspace(null, allowed))).toBe('STORE_UNAVAILABLE');
    await damaged.dispose();
  });

  it('replays a lost acceptance acknowledgement after restart and never reverts an edited child', async () => {
    const w = await work();
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [
          manual('First child', linkedin('First child body.')),
          manual('Second child', linkedin('Second child body.')),
          manual('Third child', linkedin('Third child body.')),
        ]),
        allowed,
      ),
    );
    const batchId = created.id!;
    let state = await snap(w.store);
    const [first, second, third] = batchRows(state, batchId);
    const batchVersion = findBatch(state, batchId)!.version;
    const operationId = randomUUID();
    const accept = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      batchId,
      expectedBatchVersion: batchVersion,
      operationId,
      rows: [
        { id: first!.id, version: first!.version, duplicateIds: [] as string[] },
        { id: second!.id, version: second!.version, duplicateIds: [] as string[] },
      ],
    };
    // The write lands but its acknowledgement is lost, so the caller only sees an
    // unavailable store and must reconcile by reading again.
    w.d.failNextWrite('committed');
    expect(code(await api(w.store).acceptRepurposeBatch(accept, allowed))).toBe('STORE_UNAVAILABLE');
    await w.store.dispose();

    const reopened = await w.d.open();
    try {
      const restored = await snap(reopened);
      expect(restored.revision).toBe(state.revision + 1);
      expect(batchRows(restored, batchId).filter((row) => row.receipt !== null)).toHaveLength(2);
      const firstChildId = batchRows(restored, batchId).find((row) => row.id === first!.id)!.receipt!.pieceId;
      const secondChildId = batchRows(restored, batchId).find((row) => row.id === second!.id)!.receipt!.pieceId;
      expect(firstChildId).not.toBe(secondChildId);

      // The creator edits one child, then replays the original operation.
      value(
        await reopened.savePiece(
          {
            expectedRevision: restored.revision,
            pieceId: firstChildId,
            body: linkedin('Child edited after acceptance.'),
          },
          allowed,
        ),
      );
      const edited = await snap(reopened);
      const replay = value(
        await api(reopened).acceptRepurposeBatch({ ...accept, expectedRevision: edited.revision }, allowed),
      );
      expect(replay.id).toBe(batchId);
      expect(replay.mappings).toEqual(
        [first!, second!].map(({ id: setId }) => {
          const receipt = restored.repurposeSets!.find((row) => row.id === setId)!.receipt!;
          return { setId, pieceId: receipt.pieceId, revisionId: receipt.revisionId };
        }),
      );
      expect(
        code(await reopened.acceptRepurposeBatch({ ...accept, expectedBatchVersion: batchVersion + 1 }, allowed)),
      ).toBe('CONFLICT');
      const afterReplay = await snap(reopened);
      expect(afterReplay.pieces).toHaveLength(edited.pieces.length);
      expect(afterReplay.revision).toBe(edited.revision);
      expect(
        afterReplay.pieceRevisions.find(
          (revision) => revision.id === afterReplay.pieces.find((piece) => piece.id === firstChildId)!.revisionId,
        )!.body,
      ).toEqual(linkedin('Child edited after acceptance.'));
      expect(batchRows(afterReplay, batchId).find((row) => row.id === first!.id)!.receipt!.pieceId).toBe(
        firstChildId,
      );

      // A changed payload under the same operation UUID is not a replay.
      expectRefused(
        await api(reopened).acceptRepurposeBatch(
          {
            ...accept,
            expectedRevision: afterReplay.revision,
            operationId,
            rows: [{ id: first!.id, version: first!.version, duplicateIds: [randomUUID()] }],
          },
          allowed,
        ),
        'a changed acceptance payload with the same UUID',
        ['CONFLICT'],
      );

      // A second operation containing an accepted row reveals the mapping and
      // commits none of the remaining rows; a fresh selection creates them.
      const live = batchRows(afterReplay, batchId);
      expectRefused(
        await api(reopened).acceptRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterReplay.revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: batchVersion,
            operationId: randomUUID(),
            rows: [
              { id: first!.id, version: live.find((row) => row.id === first!.id)!.version, duplicateIds: [] },
              { id: third!.id, version: live.find((row) => row.id === third!.id)!.version, duplicateIds: [] },
            ],
          },
          allowed,
        ),
        'an overlapping subset that reuses an accepted row',
      );
      const refused = await snap(reopened);
      expect(refused.pieces).toHaveLength(afterReplay.pieces.length);
      expect(batchRows(refused, batchId).find((row) => row.id === third!.id)!.receipt).toBeNull();

      const fresh = value(
        await api(reopened).acceptRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: refused.revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: batchVersion,
            operationId: randomUUID(),
            rows: [
              {
                id: third!.id,
                version: batchRows(refused, batchId).find((row) => row.id === third!.id)!.version,
                duplicateIds: [],
              },
            ],
          },
          allowed,
        ),
      );
      expect(fresh.id).toBe(batchId);
      const final = await snap(reopened);
      expect(final.pieces).toHaveLength(refused.pieces.length + 1);
      expect(batchRows(final, batchId).every((row) => row.receipt !== null)).toBe(true);
      expect(new Set(batchRows(final, batchId).map((row) => row.receipt!.pieceId)).size).toBe(3);
    } finally {
      await reopened.dispose();
    }
  });

  it('stales unfinished and unaccepted work when the shared basis changes', async () => {
    const w = await work();
    // (a) A piece origin: the parent draft moves while the attempt is in flight.
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [assisted('Stale thread', blank('x'))], {
          evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }],
        }),
        allowed,
      ),
    );
    const batchId = created.id!;
    let state = await snap(w.store);
    const row = batchRows(state, batchId)[0]!;
    const batchVersion = findBatch(state, batchId)!.version;
    value(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: row.id, version: row.version }],
        },
        allowed,
      ),
    );
    const call = await w.d.port.callFor(row.id);
    value(
      await w.store.savePiece(
        {
          expectedRevision: (await snap(w.store)).revision,
          pieceId: w.pieceId,
          body: linkedin('Parent draft moved on.'),
        },
        allowed,
      ),
    );
    call.resolve(suggestionFor(row, ['Late segment.']));
    await until(
      async () => (batchRows(await snap(w.store), batchId)[0]!.attempts ?? []).at(-1)!.status !== 'running',
      'the stale completion',
    );
    const stale = await snap(w.store);
    const staleRow = batchRows(stale, batchId)[0]!;
    expect((staleRow.attempts ?? []).at(-1)!.status).toBe('stale');
    expect((staleRow.attempts ?? []).at(-1)!.suggestion).toBeNull();
    expectRefused(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: stale.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [{ id: staleRow.id, version: staleRow.version, duplicateIds: [] }],
        },
        allowed,
      ),
      'acceptance on a stale basis',
      ['CONFLICT'],
    );
    expect((await snap(w.store)).pieces).toHaveLength(stale.pieces.length);
    await w.store.dispose();

    // (b) A recorded publication tolerates a newer parent draft on its own.
    const publication = await work();
    let published = await snap(publication.store);
    const publicationId = value(
      await publication.store.recordPublication(
        {
          expectedRevision: published.revision,
          pieceId: publication.pieceId,
          revisionId: publication.pieceRevisionId,
          publishedAt: '2026-11-21',
          reference: '',
          notes: 'private note',
        },
        allowed,
      ),
    ).id!;
    published = await snap(publication.store);
    const recordedRevision = published.publications.find((item) => item.id === publicationId)!.revisionId;
    const publishedBatch = value(
      await api(publication.store).createRepurposeBatch(
        createInput(
          publication,
          fromPublication(publicationId, publication.pieceId, recordedRevision),
          [assisted('Follow-up', blank('linkedin'))],
          {
            revision: published.revision,
            evidence: [{ sourceId: publication.sourceId, revisionId: publication.sourceRevisionId, range: null }],
          },
        ),
        allowed,
      ),
    ).id!;
    published = await snap(publication.store);
    const publishedRow = batchRows(published, publishedBatch)[0]!;
    const publishedVersion = findBatch(published, publishedBatch)!.version;
    value(
      await publication.store.savePiece(
        {
          expectedRevision: published.revision,
          pieceId: publication.pieceId,
          body: linkedin('39 of 80 participants returned for a second session.'),
        },
        allowed,
      ),
    );
    const movedOn = await snap(publication.store);
    value(
      await api(publication.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: movedOn.revision,
          projectId: publication.projectId,
          batchId: publishedBatch,
          expectedBatchVersion: publishedVersion,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: publishedRow.id, version: publishedRow.version }],
        },
        allowed,
      ),
    );
    const publishedCall = await publication.d.port.callFor(publishedRow.id);
    publishedCall.resolve(suggestionFor(publishedRow, ['What would you test next?']));
    await until(
      async () =>
        (batchRows(await snap(publication.store), publishedBatch)[0]!.attempts ?? []).at(-1)!.status === 'ready',
      'the recorded publication suggestion',
    );
    const current = await snap(publication.store);
    const currentRow = batchRows(current, publishedBatch)[0]!;
    const acceptedPublication = value(
      await api(publication.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: current.revision,
          projectId: publication.projectId,
          batchId: publishedBatch,
          expectedBatchVersion: publishedVersion,
          operationId: randomUUID(),
          rows: [{ id: currentRow.id, version: currentRow.version, duplicateIds: [] }],
        },
        allowed,
      ),
    );
    expect(acceptedPublication.id).toBe(publishedBatch);
    expect((await snap(publication.store)).pieces).toHaveLength(current.pieces.length + 1);
    await publication.store.dispose();

    // (c) A brief, included brand or source change blocks the old basis.
    const basis = await work();
    value(
      await basis.store.saveBrand(
        {
          expectedRevision: (await snap(basis.store)).revision,
          value: { name: 'Studio brand', description: 'd', audience: 'a', tone: 't', examples: 'e', avoid: 'x' },
        },
        allowed,
      ),
    );
    let basisState = await snap(basis.store);
    const basisBatch = value(
      await api(basis.store).createRepurposeBatch(
        createInput(
          basis,
          fromSource(basis.sourceId, basis.sourceRevisionId),
          [assisted('Saved row', linkedin('Manual row body.'))],
          {
            revision: basisState.revision,
            evidence: [{ sourceId: basis.sourceId, revisionId: basis.sourceRevisionId, range: null }],
            includeBrief: true,
            includeBrand: true,
          },
        ),
        allowed,
      ),
    ).id!;
    basisState = await snap(basis.store);
    const basisVersion = findBatch(basisState, basisBatch)!.version;
    const basisRow = batchRows(basisState, basisBatch)[0]!;
    expect(findBatch(basisState, basisBatch)!.brand).toEqual(
      basisState.projects.find((project) => project.id === basis.projectId)!.brand ?? basisState.brand,
    );
    const acceptance = async (state: Workspace): Promise<Result<unknown>> =>
      api(basis.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: basis.projectId,
          batchId: basisBatch,
          expectedBatchVersion: basisVersion,
          operationId: randomUUID(),
          rows: [{ id: basisRow.id, version: batchRows(state, basisBatch)[0]!.version, duplicateIds: [] }],
        },
        allowed,
      );

    value(
      await basis.store.saveBrand(
        {
          expectedRevision: basisState.revision,
          value: { name: 'Renamed brand', description: 'd', audience: 'a', tone: 't', examples: 'e', avoid: 'x' },
        },
        allowed,
      ),
    );
    let changed = await snap(basis.store);
    expectRefused(await acceptance(changed), 'acceptance after the included brand changed', ['CONFLICT']);
    expect((await snap(basis.store)).pieces).toHaveLength(changed.pieces.length);

    const project = changed.projects.find((candidate) => candidate.id === basis.projectId)!;
    const briefValue = changed.briefs.find((brief) => brief.id === project.briefRevisionId)!.value;
    value(
      await basis.store.saveBrief(
        {
          expectedRevision: changed.revision,
          projectId: basis.projectId,
          value: { ...briefValue, takeaway: 'A newer takeaway' },
        },
        allowed,
      ),
    );
    changed = await snap(basis.store);
    expectRefused(await acceptance(changed), 'acceptance after the brief changed', ['CONFLICT']);
    expect((await snap(basis.store)).pieces).toHaveLength(changed.pieces.length);

    value(
      await basis.store.saveSource(
        {
          expectedRevision: changed.revision,
          sourceId: basis.sourceId,
          title: 'Report',
          kind: 'notes',
          text: 'Rewritten report without the phrase.',
          reference: '',
          tags: [],
        },
        allowed,
      ),
    );
    changed = await snap(basis.store);
    expectRefused(await acceptance(changed), 'acceptance after a project source changed', ['CONFLICT']);
    // A changed source also blocks new generation on the old basis.
    expectRefused(
      await api(basis.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: changed.revision,
          projectId: basis.projectId,
          batchId: basisBatch,
          expectedBatchVersion: basisVersion,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: basisRow.id, version: batchRows(changed, basisBatch)[0]!.version }],
        },
        allowed,
      ),
      'generation on a stale basis',
      ['CONFLICT'],
    );
    expect((await snap(basis.store)).pieces).toHaveLength(changed.pieces.length);
    await basis.store.dispose();
  });

  it('rejects an atomic quota overflow and keeps prior import reservations intact', async () => {
    const w = await work();
    // An active import reserves workspace bytes; a batch must never disturb it.
    const importId = randomUUID();
    const begun = value(
      await w.store.beginImport(
        {
          expectedRevision: (await snap(w.store)).revision,
          importId,
          projectId: null,
          title: 'Recording',
          filename: 'recording.wav',
          format: 'wav',
          byteLength: 300000,
        },
        allowed,
      ),
    );
    value(
      await w.store.uploadImportChunk(
        { expectedRevision: begun.revision, importId, offset: 0, base64: 'YWJj' },
        allowed,
      ),
    );

    // Seed a workspace one piece below the 1000-piece capacity.
    const seeded = structuredClone(await snap(w.store));
    const context = {
      briefRevisionId: seeded.projects.find((project) => project.id === w.projectId)!.briefRevisionId,
      sourceRevisionIds: [] as string[],
    };
    const createdAt = new Date().toISOString();
    for (let index = 0; seeded.pieces.length < 999; index++) {
      const pieceId = randomUUID(),
        revisionId = randomUUID();
      seeded.pieces.push({ id: pieceId, projectId: w.projectId, name: `Seed ${index}`, revisionId });
      seeded.pieceRevisions.push({
        id: revisionId,
        pieceId,
        body: linkedin(`Seed body ${index}.`),
        context,
        createdAt,
      });
    }
    expect(s.workspace.safeParse(seeded).success).toBe(true);
    w.d.setRaw(JSON.stringify(seeded));
    await w.store.dispose();
    const store = await w.d.open();
    try {
      const state = await snap(store);
      expect(state.pieces).toHaveLength(999);
      const importBefore = state.sources.find((source) => source.id === importId)!;
      const created = value(
        await api(store).createRepurposeBatch(
          createInput(
            w,
            fromPiece(w.pieceId, w.pieceRevisionId),
            [manual('Quota one', linkedin('Quota body one.')), manual('Quota two', linkedin('Quota body two.'))],
            { revision: state.revision },
          ),
          allowed,
        ),
      );
      const batchId = created.id!;
      const rows = batchRows(await snap(store), batchId);
      const batchVersion = findBatch(await snap(store), batchId)!.version;

      // Two more pieces would exceed the capacity, so the whole subset is refused.
      const before = await snap(store);
      expectRefused(
        await api(store).acceptRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: before.revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: batchVersion,
            operationId: randomUUID(),
            rows: rows.map((row) => ({ id: row.id, version: row.version, duplicateIds: [] })),
          },
          allowed,
        ),
        'an acceptance that overflows the piece capacity',
        ['LIMIT_EXCEEDED'],
      );
      const afterOverflow = await snap(store);
      expect(afterOverflow.revision).toBe(before.revision);
      expect(afterOverflow.pieces).toHaveLength(999);
      expect(batchRows(afterOverflow, batchId).every((row) => row.receipt === null)).toBe(true);
      // The prior reservation is untouched, and no edit was lost.
      expect(afterOverflow.sources.find((source) => source.id === importId)).toEqual(importBefore);
      expect(batchRows(afterOverflow, batchId).every((row) => row.dismissed === false)).toBe(true);

      // One row fits exactly at the capacity.
      const fittedRow = batchRows(afterOverflow, batchId)[0]!;
      const fitted = value(
        await api(store).acceptRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: afterOverflow.revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: batchVersion,
            operationId: randomUUID(),
            rows: [{ id: fittedRow.id, version: fittedRow.version, duplicateIds: [] }],
          },
          allowed,
        ),
      );
      expect(fitted.id).toBe(batchId);
      const full = await snap(store);
      expect(full.pieces).toHaveLength(1000);
      expect(batchRows(full, batchId).filter((row) => row.receipt !== null)).toHaveLength(1);
      expect(full.sources.find((source) => source.id === importId)).toEqual(importBefore);
      // The remaining row can no longer fit, and its edit is still recoverable.
      const remainingRow = batchRows(full, batchId)[1]!;
      expectRefused(
        await api(store).acceptRepurposeBatch(
          {
            expectedAccountEpoch: 0,
            expectedRevision: full.revision,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: batchVersion,
            operationId: randomUUID(),
            rows: [{ id: remainingRow.id, version: remainingRow.version, duplicateIds: [] }],
          },
          allowed,
        ),
        'the row that no longer fits',
        ['LIMIT_EXCEEDED'],
      );
      const blocked = await snap(store);
      expect(blocked.pieces).toHaveLength(1000);
      value(
        await store.saveRepurposeOutput(
          {
            expectedAccountEpoch: 0,
            expectedRevision: blocked.revision,
            projectId: w.projectId,
            setId: remainingRow.id,
            expectedVersion: batchRows(blocked, batchId)[1]!.version,
            expectedBatchVersion: batchVersion,
            action: {
              kind: 'edit',
              value: { ...remainingRow.value, body: linkedin('Recoverable edit below the limit.') },
            },
          },
          allowed,
        ),
      );
      expect(batchRows(await snap(store), batchId)[1]!.value.body).toEqual(
        linkedin('Recoverable edit below the limit.'),
      );
    } finally {
      await store.dispose();
    }

    // The batch cap itself is a separate, atomic quota.
    const capped = await work();
    const snapshot = await snap(capped.store);
    await capped.store.dispose();
    for (let index = 0; index < 250; index++) {
      createBatch(
        snapshot,
        createInput(capped, fromPiece(capped.pieceId, capped.pieceRevisionId), [
          manual(`Batch ${index}`, linkedin(`Body ${index}`)),
        ]),
      );
    }
    capped.d.setRaw(JSON.stringify(snapshot));
    capped.store = await capped.d.open();
    const full = await snap(capped.store);
    expect(batchesOf(full)).toHaveLength(250);
    expectRefused(
      await api(capped.store).createRepurposeBatch(
        createInput(
          capped,
          fromPiece(capped.pieceId, capped.pieceRevisionId),
          [manual('Overflow', linkedin('Overflow body.'))],
          { revision: full.revision },
        ),
        allowed,
      ),
      'a batch beyond the workspace cap',
      ['LIMIT_EXCEEDED'],
    );
    const refused = await snap(capped.store);
    expect(refused.revision).toBe(full.revision);
    expect(batchesOf(refused)).toHaveLength(250);
    await capped.store.dispose();
    const reopened = await capped.d.open();
    try {
      expect(batchesOf(await snap(reopened))).toHaveLength(250);
    } finally {
      await reopened.dispose();
    }
  });

  it('freezes the strict wire shape of the four batch commands', () => {
    const projectId = randomUUID();
    const origin = { kind: 'piece', pieceId: randomUUID(), revisionId: randomUUID(), range: null };
    const definition = {
      mode: 'manual',
      value: { name: 'Row', body: { channel: 'x', segments: ['One.'] }, treatment: 'adapt', direction: '' },
    };
    const create = {
      expectedAccountEpoch: 0,
      expectedRevision: 1,
      projectId,
      operationId: randomUUID(),
      origin,
      evidence: [],
      includeBrief: false,
      includeBrand: false,
      outputs: [definition],
    };
    expect(s.createRepurposeBatchInput.safeParse(create).success).toBe(true);
    expect(s.createRepurposeBatchInput.safeParse({ ...create, outputs: [] }).success).toBe(false);
    expect(
      s.createRepurposeBatchInput.safeParse({ ...create, outputs: Array.from({ length: 5 }, () => definition) })
        .success,
    ).toBe(false);
    expect(
      s.createRepurposeBatchInput.safeParse({
        ...create,
        outputs: [{ mode: 'generated', value: definition.value }],
      }).success,
    ).toBe(false);
    expect(s.createRepurposeBatchInput.safeParse({ ...create, operationId: 'not-a-uuid' }).success).toBe(false);
    expect(s.createRepurposeBatchInput.safeParse({ ...create, unexpected: true }).success).toBe(false);
    expect(s.createRepurposeBatchInput.safeParse({ ...create, origin: { ...origin, extra: true } }).success).toBe(
      false,
    );
    expect(
      s.createRepurposeBatchInput.safeParse({
        ...create,
        evidence: [{ sourceId: randomUUID(), revisionId: randomUUID(), range: null }],
      }).success,
    ).toBe(true);
    expect(
      s.createRepurposeBatchInput.safeParse({
        ...create,
        evidence: [{ sourceId: randomUUID(), revisionId: randomUUID(), range: null, extra: 1 }],
      }).success,
    ).toBe(false);
    expect(
      s.createRepurposeBatchInput.safeParse({
        ...create,
        evidence: [{ sourceId: randomUUID(), revisionId: randomUUID(), range: { start: 3, end: 3, segment: 0 } }],
      }).success,
    ).toBe(false);

    const batchId = randomUUID();
    const change = {
      expectedAccountEpoch: 0,
      expectedRevision: 2,
      projectId,
      batchId,
      expectedBatchVersion: 1,
      action: { kind: 'add', output: definition },
    };
    expect(s.changeRepurposeBatchInput.safeParse(change).success).toBe(true);
    expect(s.changeRepurposeBatchInput.safeParse({ ...change, expectedBatchVersion: undefined }).success).toBe(
      false,
    );
    expect(s.changeRepurposeBatchInput.safeParse({ ...change, expectedBatchVersion: 0 }).success).toBe(false);
    expect(
      s.changeRepurposeBatchInput.safeParse({ ...change, action: { kind: 'remove', id: randomUUID() } }).success,
    ).toBe(false);
    expect(s.changeRepurposeBatchInput.safeParse({ ...change, action: { kind: 'order', ids: [] } }).success).toBe(
      false,
    );
    expect(
      s.changeRepurposeBatchInput.safeParse({
        ...change,
        action: { kind: 'order', ids: Array.from({ length: 5 }, () => randomUUID()) },
      }).success,
    ).toBe(false);
    expect(
      s.changeRepurposeBatchInput.safeParse({ ...change, action: { kind: 'order', ids: [randomUUID()] } }).success,
    ).toBe(true);

    const row = { id: randomUUID(), version: 1 };
    const generate = {
      expectedAccountEpoch: 0,
      expectedRevision: 3,
      projectId,
      batchId,
      expectedBatchVersion: 2,
      operationId: randomUUID(),
      confirmed: true,
      rows: [row],
    };
    expect(s.generateRepurposeBatchInput.safeParse(generate).success).toBe(true);
    expect(s.generateRepurposeBatchInput.safeParse({ ...generate, confirmed: false }).success).toBe(false);
    expect(s.generateRepurposeBatchInput.safeParse({ ...generate, confirmed: undefined }).success).toBe(false);
    expect(s.generateRepurposeBatchInput.safeParse({ ...generate, rows: [] }).success).toBe(false);
    expect(
      s.generateRepurposeBatchInput.safeParse({ ...generate, rows: Array.from({ length: 5 }, () => row) }).success,
    ).toBe(false);
    expect(s.generateRepurposeBatchInput.safeParse({ ...generate, rows: [{ id: row.id }] }).success).toBe(false);
    expect(s.generateRepurposeBatchInput.safeParse({ ...generate, expectedBatchVersion: undefined }).success).toBe(
      false,
    );
    expect(s.generateRepurposeBatchInput.safeParse({ ...generate, projectId: 'not-a-uuid' }).success).toBe(false);

    const accept = {
      expectedAccountEpoch: 0,
      expectedRevision: 4,
      projectId,
      batchId,
      expectedBatchVersion: 3,
      operationId: randomUUID(),
      rows: [{ ...row, duplicateIds: [] as string[] }],
    };
    expect(s.acceptRepurposeBatchInput.safeParse(accept).success).toBe(true);
    expect(s.acceptRepurposeBatchInput.safeParse({ ...accept, rows: [{ ...row }] }).success).toBe(false);
    expect(s.acceptRepurposeBatchInput.safeParse({ ...accept, rows: [] }).success).toBe(false);
    expect(
      s.acceptRepurposeBatchInput.safeParse({ ...accept, rows: [{ ...row, duplicateIds: 'none' }] }).success,
    ).toBe(false);
    expect(s.acceptRepurposeBatchInput.safeParse({ ...accept, expectedBatchVersion: undefined }).success).toBe(
      false,
    );
    expect(
      s.acceptRepurposeBatchInput.safeParse({
        ...accept,
        rows: [{ ...row, duplicateIds: [randomUUID(), randomUUID()] }],
      }).success,
    ).toBe(true);

    // The persisted batch record keeps the shared basis and the ordered rows only.
    expect(
      s.repurposeBatch.safeParse({
        id: batchId,
        projectId,
        operationId: randomUUID(),
        creationDigest: 'a'.repeat(64),
        version: 1,
        rowIds: [randomUUID()],
        evidence: [],
        includeBrief: false,
        brand: null,
      }).success,
    ).toBe(true);
    expect(
      s.repurposeBatch.safeParse({
        id: batchId,
        projectId,
        operationId: randomUUID(),
        creationDigest: 'a'.repeat(64),
        version: 1,
        rowIds: [randomUUID()],
        evidence: [],
        includeBrief: false,
        brand: null,
        origin,
      }).success,
    ).toBe(false);
  });

  it('keeps one piece per row when two authenticated windows accept overlapping subsets', async () => {
    const space = cloud();
    const owner = space.client();
    const store = await owner.open();
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Experiment' }, allowed)).id!;
    const sourceId = value(
      await store.saveSource(
        {
          expectedRevision: 1,
          sourceId: null,
          title: 'Report',
          kind: 'notes',
          text: 'The team tested a reminder.',
          reference: '',
          tags: [],
        },
        allowed,
      ),
    ).id!;
    value(await store.linkSource({ expectedRevision: 2, projectId, sourceId, linked: true }, allowed));
    const shared = await snap(store);
    const sourceRevisionId = shared.sources.find((source) => source.id === sourceId)!.revisionId!;
    const created = value(
      await api(store).createRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: shared.revision,
          projectId,
          operationId: randomUUID(),
          origin: fromSource(sourceId, sourceRevisionId),
          evidence: [{ sourceId, revisionId: sourceRevisionId, range: null }],
          includeBrief: false,
          includeBrand: false,
          outputs: [
            manual('Row one', linkedin('Row one body.')),
            manual('Row two', linkedin('Row two body.')),
            manual('Row three', linkedin('Row three body.')),
          ],
        },
        allowed,
      ),
    ).id!;
    const afterCreate = await snap(store);
    const batchVersion = findBatch(afterCreate, created)!.version;
    const rows = batchRows(afterCreate, created);

    // A second authenticated window holds the same workspace.
    const observer = space.client();
    const other = await observer.open();
    const seen = await snap(other);
    expect(batchRows(seen, created).map((row) => row.id)).toEqual(rows.map((row) => row.id));

    // A double click on the same operation admits one commit and one piece per row.
    const operationId = randomUUID();
    const accept = {
      expectedAccountEpoch: 0,
      expectedRevision: afterCreate.revision,
      projectId,
      batchId: created,
      expectedBatchVersion: batchVersion,
      operationId,
      rows: [
        { id: rows[0]!.id, version: rows[0]!.version, duplicateIds: [] as string[] },
        { id: rows[1]!.id, version: rows[1]!.version, duplicateIds: [] as string[] },
      ],
    };
    const [first, second, loser] = await Promise.all([
      api(store).acceptRepurposeBatch(accept, allowed),
      api(store).acceptRepurposeBatch(accept, allowed),
      api(other).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: seen.revision,
          projectId,
          batchId: created,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [
            { id: rows[1]!.id, version: rows[1]!.version, duplicateIds: [] },
            { id: rows[2]!.id, version: rows[2]!.version, duplicateIds: [] },
          ],
        },
        allowed,
      ),
    ]);
    expect(value(first).id).toBe(created);
    expect(value(second).id).toBe(created);
    const committed = await snap(store);
    expect(committed.pieces).toHaveLength(afterCreate.pieces.length + 2);
    expect(
      new Set(batchRows(committed, created).flatMap((row) => (row.receipt ? [row.receipt.pieceId] : []))).size,
    ).toBe(2);
    expect(space.remote()!.pieces).toHaveLength(afterCreate.pieces.length + 2);

    expectRefused(loser, 'a losing overlapping subset', ['CONFLICT']);
    expect(space.remote()!.pieces).toHaveLength(afterCreate.pieces.length + 2);
    expect(
      space.remote()!.pieceRevisions.filter((revision) => revision.body.segments[0] === 'Row three body.'),
    ).toHaveLength(0);

    // Reopening the window and selecting only the remaining row creates it once.
    const reopened = space.client();
    const fresh = await reopened.open();
    const latest = await snap(fresh);
    const remaining = batchRows(latest, created)[2]!;
    expect(remaining.receipt).toBeNull();
    value(
      await api(fresh).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: latest.revision,
          projectId,
          batchId: created,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: [{ id: remaining.id, version: remaining.version, duplicateIds: [] }],
        },
        allowed,
      ),
    );
    const final = space.remote()!;
    expect(final.pieces).toHaveLength(afterCreate.pieces.length + 3);
    const finalRows = findBatch(final, created)!.rowIds.map((id) =>
      final.repurposeSets!.find((row) => row.id === id)!,
    );
    expect(finalRows.every((row) => row.receipt !== null)).toBe(true);
    expect(new Set(finalRows.map((row) => row.receipt!.pieceId)).size).toBe(3);
    await store.dispose();
    await other.dispose();
    await fresh.dispose();
  });

  it('clears the batch on an account change and never writes a late completion anywhere', async () => {
    const w = await work();
    const created = value(
      await api(w.store).createRepurposeBatch(
        createInput(w, fromSource(w.sourceId, w.sourceRevisionId), [assisted('Account row', blank('linkedin'))], {
          evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }],
        }),
        allowed,
      ),
    );
    const batchId = created.id!;
    const state = await snap(w.store);
    const row = batchRows(state, batchId)[0]!;
    value(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: findBatch(state, batchId)!.version,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: row.id, version: row.version }],
        },
        allowed,
      ),
    );
    const call = await w.d.port.callFor(row.id);
    const recorded = w.d.bytes()!;

    // The account switches while the provider call is still open.
    w.d.setAccount('signedOut', 1);
    expect(code(await w.store.readWorkspace(null, allowed))).toBe('FORBIDDEN');
    expect(call.signal.aborted).toBe(true);
    call.resolve(suggestionFor(row, ['Cross-account text.']));
    await tick(20);
    expect(code(await w.store.readWorkspace(null, allowed))).toBe('FORBIDDEN');
    w.d.setAccount('account', 2);
    const nextAccount = await snap(w.store);
    expect(nextAccount.repurposeSets ?? []).toHaveLength(0);
    expect(nextAccount.pieces).toHaveLength(0);
    // The previous account's workspace was not rewritten by the late completion.
    const bytes = w.d.bytes()!;
    expect(bytes).toBe(recorded);
    expect(bytes).not.toContain('Cross-account text.');
    await w.store.dispose();
  });

  it('lets a second authenticated client stop a running attempt and refuses the late result', async () => {
    const space = cloud();
    const owner = space.client();
    const store = await owner.open();
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Experiment' }, allowed)).id!;
    const sourceId = value(
      await store.saveSource(
        {
          expectedRevision: 1,
          sourceId: null,
          title: 'Report',
          kind: 'notes',
          text: 'The team tested a reminder.',
          reference: '',
          tags: [],
        },
        allowed,
      ),
    ).id!;
    value(await store.linkSource({ expectedRevision: 2, projectId, sourceId, linked: true }, allowed));
    const shared = await snap(store);
    const sourceRevisionId = shared.sources.find((source) => source.id === sourceId)!.revisionId!;
    const batchId = value(
      await api(store).createRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: shared.revision,
          projectId,
          operationId: randomUUID(),
          origin: fromSource(sourceId, sourceRevisionId),
          evidence: [{ sourceId, revisionId: sourceRevisionId, range: null }],
          includeBrief: false,
          includeBrand: false,
          outputs: [assisted('Running row', blank('x'))],
        },
        allowed,
      ),
    ).id!;
    const ownerState = await snap(store);
    const row = batchRows(ownerState, batchId)[0]!;
    const batchVersion = findBatch(ownerState, batchId)!.version;
    value(
      await api(store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: ownerState.revision,
          projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: row.id, version: row.version }],
        },
        allowed,
      ),
    );
    const call = await owner.port.callFor(row.id);
    const before = space.remote()!;
    const stoppedRevision = before.revision;

    // A second client resumes from the same workspace, reads the running attempt
    // and stops it explicitly. It never replays the provider request.
    const observer = space.client();
    const other = await observer.open();
    const seen = await snap(other);
    expect(observer.port.calls).toHaveLength(0);
    const seenRow = batchRows(seen, batchId)[0]!;
    const seenAttempt = (seenRow.attempts ?? []).at(-1)!;
    expect(['queued', 'running']).toContain(seenAttempt.status);
    value(
      await other.stopRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: seen.revision,
          projectId,
          setId: seenRow.id,
          expectedVersion: seenRow.version,
          expectedBatchVersion: batchVersion,
          attemptId: seenAttempt.id,
        },
        allowed,
      ),
    );
    expect(space.remote()!.revision).toBe(stoppedRevision + 1);

    // The late result cannot replace the recorded stop.
    call.resolve(suggestionFor(row, ['Late text after an explicit stop.']));
    await tick(20);
    const remote = space.remote()!;
    const remoteRow = remote.repurposeSets!.find((item) => item.id === row.id)!;
    expect(remoteRow.attempts!.at(-1)!.status).toBe('stopped');
    expect(remoteRow.attempts!.at(-1)!.suggestion).toBeNull();
    expect(remoteRow.receipt).toBeNull();
    expect(remoteRow.value.body).toEqual(blank('x'));
    expect(remote.revision).toBe(stoppedRevision + 1);
    expect(remote.pieces).toHaveLength(before.pieces.length);
    expect(observer.port.calls).toHaveLength(0);
    expect(owner.port.calls).toHaveLength(1);
    await store.dispose();
    await other.dispose();
  });
});

it.each(['unavailable', 'restart'] as const)(
  'ends queued siblings on %s without provider replay',
  async (cause) => {
    const w = await work();
    const batchId = value(
      await w.store.createRepurposeBatch(
        createInput(
          w,
          fromSource(w.sourceId, w.sourceRevisionId),
          [assisted('First', blank('x')), assisted('Next', blank('linkedin'))],
          { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }] },
        ),
        allowed,
      ),
    ).id!;
    const state = await snap(w.store);
    const rows = batchRows(state, batchId).map(({ id, version }) => ({ id, version }));
    const input = {
      expectedRevision: state.revision,
      expectedAccountEpoch: 0,
      projectId: w.projectId,
      batchId,
      expectedBatchVersion: 1,
      operationId: randomUUID(),
      confirmed: true as const,
      rows,
    };
    value(await w.store.generateRepurposeBatch(input, allowed));
    const first = await w.d.port.callFor(rows[0]!.id);
    expect(w.d.port.calls).toHaveLength(1);
    if (cause === 'unavailable') {
      first.reject(new Error('AI_UNAVAILABLE'));
      await until(
        async () => setsOf(await snap(w.store)).every((row) => row.attempts?.[0]?.failure === 'unavailable'),
        'outage cleanup',
      );
    }
    await w.store.dispose();
    const reopened = await w.d.open();
    const after = await snap(reopened);
    expect(setsOf(after).map((row) => row.attempts?.[0]?.status)).toEqual(
      Array(2).fill(cause === 'restart' ? 'interrupted' : 'failed'),
    );
    value(await reopened.generateRepurposeBatch(input, allowed));
    expect(w.d.port.calls).toHaveLength(1);
    expect((await snap(reopened)).revision).toBe(after.revision);
    await reopened.dispose();
  },
);

it.each(['revisions', 'reserved bytes'] as const)(
  'refuses both selected outputs at the limit for %s',
  async (limit) => {
    const w = await work();
    const importId = randomUUID();
    const started = value(
      await w.store.beginImport(
        {
          expectedRevision: w.revision,
          importId,
          projectId: null,
          title: 'Research',
          filename: 'notes.txt',
          format: 'txt',
          byteLength: 300000,
        },
        allowed,
      ),
    );
    const text = 'X'.repeat(15500);
    const batchId = value(
      await w.store.createRepurposeBatch(
        createInput(
          w,
          fromPiece(w.pieceId, w.pieceRevisionId),
          [manual('One', linkedin(text)), manual('Two', linkedin('Y' + text))],
          { revision: started.revision },
        ),
        allowed,
      ),
    ).id!;
    const snapshot = await snap(w.store);
    await w.store.dispose();
    const prior = snapshot.pieceRevisions[0]!;
    if (limit === 'revisions') {
      while (snapshot.pieceRevisions.length < 3999) snapshot.pieceRevisions.push({ ...prior, id: randomUUID() });
      // The wire node budget runs out before a workspace can load 3,999 revisions.
      // Exercise the independent revision cap directly on the production transition.
      expect(isWire({ ok: true, value: snapshot }, 4194304)).toBe(false);
      const create = vi.fn(() => randomUUID());
      const rows = batchRows(snapshot, batchId).map(({ id, version }) => ({ id, version, duplicateIds: [] }));
      expect(() =>
        acceptBatch(
          snapshot,
          {
            expectedRevision: snapshot.revision,
            expectedAccountEpoch: 0,
            projectId: w.projectId,
            batchId,
            expectedBatchVersion: 1,
            operationId: randomUUID(),
            rows,
          },
          create,
        ),
      ).toThrow('LIMIT_EXCEEDED');
      expect(create).not.toHaveBeenCalled();
      return;
    } else {
      const ceiling = 4194304 - 128 * 1024 - 512 * 1024 - 400000;
      const count = Math.floor((ceiling - Buffer.byteLength(JSON.stringify(snapshot)) - 20000) / 15500);
      // Keep the saved parent head last, as it would be after real edits.
      const padding = Array.from({ length: count }, () => text);
      while (padding.length)
        snapshot.pieceRevisions.splice(1, 0, {
          ...prior,
          id: randomUUID(),
          body: thread(...padding.splice(0, 95)),
        });
      const space = ceiling - Buffer.byteLength(JSON.stringify(snapshot));
      if (space > 26000)
        snapshot.pieceRevisions.splice(1, 0, { ...prior, id: randomUUID(), body: linkedin(text) });
    }
    w.d.setRaw(JSON.stringify(snapshot));
    const reopened = await w.d.open();
    const before = await snap(reopened);
    const rows = batchRows(before, batchId).map(({ id, version }) => ({ id, version, duplicateIds: [] }));
    const result = await reopened.acceptRepurposeBatch(
      {
        expectedRevision: before.revision,
        expectedAccountEpoch: 0,
        projectId: w.projectId,
        batchId,
        expectedBatchVersion: 1,
        operationId: randomUUID(),
        rows,
      },
      allowed,
    );
    expect(code(result)).toBe('LIMIT_EXCEEDED');
    expect(w.d.bytes()).toBe(JSON.stringify(snapshot));
    expect(isWire({ action: { kind: 'edit', value: draft('Oversize', thread(...Array(10).fill(text))) } })).toBe(
      false,
    );
    await reopened.dispose();
  },
  30000,
);

it('round-trips imports, web capture, ideas, calendar, chat and adaptations in one owner workspace', async () => {
  const w = await work();
  const { store, projectId } = w;
  const web = value(
    await store.saveWebCapture(
      {
        expectedRevision: w.revision,
        expectedAccountEpoch: 0,
        captureId: randomUUID(),
        projectId,
        title: 'Report',
        tags: [],
        material: { url: 'https://example.com/study', text: 'Synthetic findings.', byline: null, date: null },
      },
      allowed,
    ),
  );
  const collection = value(
    await store.saveResearchCollection(
      {
        expectedRevision: web.revision,
        expectedAccountEpoch: 0,
        collectionId: null,
        name: 'Study',
        sourceIds: [web.id],
      },
      allowed,
    ),
  );
  const highlight = value(
    await store.saveWebHighlight(
      {
        expectedRevision: collection.revision,
        expectedAccountEpoch: 0,
        highlightId: null,
        sourceId: web.id,
        sourceRevisionId: web.revisionId,
        start: 0,
        end: 9,
        note: 'Private note',
      },
      allowed,
    ),
  );
  const idea = value(
    await store.captureIdea(
      {
        expectedRevision: highlight.revision,
        expectedAccountEpoch: 0,
        captureId: randomUUID(),
        text: 'Compare the response rates.',
        title: 'Follow up',
      },
      allowed,
    ),
  );
  const calendar = value(
    await store.saveCalendarPreferences(
      { expectedRevision: idea.revision, displayTimeZone: 'Australia/Sydney' },
      allowed,
    ),
  );
  const folder = value(
    await store.createChatFolder(
      { expectedRevision: calendar.revision, projectId, name: 'Research', channel: null },
      allowed,
    ),
  );
  const file = value(
    await store.beginImport(
      {
        expectedRevision: folder.revision,
        importId: randomUUID(),
        projectId: null,
        title: 'Interview',
        filename: 'interview.txt',
        format: 'txt',
        byteLength: 64,
      },
      allowed,
    ),
  );
  const group = value(
    await store.createRepurposeBatch(
      createInput(
        w,
        fromSource(web.id, web.revisionId),
        [manual('Finding', linkedin('What did we learn?')), assisted('Question', blank('x'))],
        { revision: file.revision, evidence: [{ sourceId: web.id, revisionId: web.revisionId, range: null }] },
      ),
      allowed,
    ),
  );
  const saved = await snap(store);
  const first = batchRows(saved, group.id!)[0]!;
  value(
    await store.acceptRepurposeBatch(
      {
        expectedAccountEpoch: 0,
        expectedRevision: saved.revision,
        projectId,
        batchId: group.id!,
        expectedBatchVersion: 1,
        operationId: randomUUID(),
        rows: [{ id: first.id, version: first.version, duplicateIds: [] }],
      },
      allowed,
    ),
  );
  const combined = await snap(store);
  expect(combined.chat?.folders.length).toBeGreaterThan(0);
  expect(combined.ideas).toHaveLength(1);
  expect(combined.collections).toHaveLength(1);
  expect(combined.highlights).toHaveLength(1);
  expect(combined.calendar?.displayTimeZone).toBe('Australia/Sydney');
  expect(combined.sources.some((source) => source.import)).toBe(true);
  expect(combined.sourceRevisions.some((revision) => revision.web)).toBe(true);
  await store.dispose();
  const reopened = await w.d.open();
  expect(await snap(reopened)).toEqual(combined);
  await reopened.dispose();
});

it('never dispatches a queue whose commit acknowledgement was lost', async () => {
  const w = await work();
  const batch = value(
    await w.store.createRepurposeBatch(
      createInput(
        w,
        fromSource(w.sourceId, w.sourceRevisionId),
        [assisted('First', blank('x')), assisted('Second', blank('linkedin'))],
        { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }] },
      ),
      allowed,
    ),
  );
  const plan = await snap(w.store);
  const rows = batchRows(plan, batch.id!).map(({ id, version }) => ({ id, version }));
  const input = {
    expectedRevision: plan.revision,
    expectedAccountEpoch: 0,
    batchId: batch.id!,
    projectId: w.projectId,
    expectedBatchVersion: 1,
    operationId: randomUUID(),
    confirmed: true as const,
    rows,
  };
  w.d.failNextWrite('committed');
  expect(code(await w.store.generateRepurposeBatch(input, allowed))).toBe('STORE_UNAVAILABLE');
  await w.store.dispose();
  const restored = await w.d.open();
  const state = await snap(restored);
  const replay = value(await restored.generateRepurposeBatch(input, allowed));
  expect(replay.attempts).toHaveLength(2);
  expect(w.d.port.calls).toHaveLength(0);
  expect(setsOf(state).map((row) => row.attempts?.[0]?.status)).toEqual(['interrupted', 'interrupted']);
  expect(code(await restored.generateRepurposeBatch({ ...input, rows: [...rows].reverse() }, allowed))).toBe(
    'CONFLICT',
  );
  await restored.dispose();
  for (const mutate of [
    (snapshot: Workspace) => {
      snapshot.repurposeSets![0]!.attempts![0]!.batchDigest = '0'.repeat(64);
    },
    (snapshot: Workspace) => {
      snapshot.repurposeSets![1]!.attempts![0]!.ordinal = 0;
    },
    (snapshot: Workspace) => {
      snapshot.repurposeBatches![0]!.rowIds.pop();
    },
    (snapshot: Workspace) => {
      snapshot.repurposeSets![1]!.origin = fromPiece(w.pieceId, w.pieceRevisionId);
    },
  ]) {
    const bad = structuredClone(state);
    mutate(bad);
    w.d.setRaw(JSON.stringify(bad));
    const invalid = await w.d.open();
    expect(code(await invalid.readWorkspace(null, allowed))).toBe('STORE_UNAVAILABLE');
    await invalid.dispose();
  }
});

it('removes a stopped queued row without contacting the provider or skipping later rows', async () => {
  const w = await work();
  const batch = value(
    await w.store.createRepurposeBatch(
      createInput(
        w,
        fromSource(w.sourceId, w.sourceRevisionId),
        [
          assisted('First', blank('x')),
          assisted('Skip', blank('linkedin')),
          assisted('Last', blank('x'), 'angle'),
        ],
        { evidence: [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null }] },
      ),
      allowed,
    ),
  );
  const plan = await snap(w.store);
  const rows = batchRows(plan, batch.id!).map(({ id, version }) => ({ id, version }));
  const generated = value(
    await w.store.generateRepurposeBatch(
      {
        expectedRevision: plan.revision,
        expectedAccountEpoch: 0,
        batchId: batch.id!,
        projectId: w.projectId,
        expectedBatchVersion: 1,
        operationId: randomUUID(),
        confirmed: true,
        rows,
      },
      allowed,
    ),
  );
  const live = await w.d.port.callFor(rows[0]!.id);
  const before = await snap(w.store);
  const skip = batchRows(before, batch.id!)[1]!;
  value(
    await w.store.stopRepurposeGeneration(
      {
        expectedRevision: before.revision,
        expectedAccountEpoch: 0,
        projectId: w.projectId,
        setId: skip.id,
        expectedBatchVersion: 1,
        expectedVersion: skip.version,
        attemptId: generated.attempts[1]!.attemptId,
      },
      allowed,
    ),
  );
  live.resolve(suggestionFor(live.row, ['First answer.']));
  const last = await w.d.port.callFor(rows[2]!.id);
  last.resolve(suggestionFor(last.row, ['Last answer.']));
  await until(async () => setsOf(await snap(w.store))[2]?.attempts?.[0]?.status === 'ready', 'last row');
  expect(w.d.port.calls.map((call) => call.row.id)).toEqual([rows[0]!.id, rows[2]!.id]);
  expect(setsOf(await snap(w.store))[1]!.attempts![0]!.status).toBe('stopped');
  await w.store.dispose();
});
