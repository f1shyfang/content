import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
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
  WritingRef,
  WritingSelection,
} from '../../../src/shared/schemas/content';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { ContentHandlers } from '../../../src/electron-main/features/content/handlers';
vi.mock('../../../src/electron-main/startup/delivery', () => ({
  deliverApprovedText: async () => true,
}));
import { createStore } from '../../../src/electron-main/features/content/store';

// E16-C1 writing memory in repurposing. A reviewed preview is resolved for each
// assisted output's destination channel and stored on that row's attempt; omitting
// the selection means no memory, including on retry. Manual rows never carry it.
// Pausing or changing a preference revokes only the affected attempts, and an
// already selected suggestion needs explicit acknowledgement before acceptance.
// These tests drive the real Main owner through the frozen contracts, so every
// assertion is about the observable workspace and the provider port.

const allowed = { isAuthorized: () => true };
const value = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
};
const refusal = ['CONFLICT', 'INVALID_INPUT', 'NOT_FOUND', 'FORBIDDEN'] as const;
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
const tick = async (times = 10): Promise<void> => {
  for (let index = 0; index < times; index++) await new Promise((resolve) => setTimeout(resolve, 1));
};

type Store = Awaited<ReturnType<typeof createStore>>;
type BatchCommand =
  | 'createRepurposeBatch'
  | 'generateRepurposeBatch'
  | 'acceptRepurposeBatch'
  | 'retryRepurposeOutput';
type BatchApi = Pick<ContentHandlers, BatchCommand>;
const api = (store: Store): BatchApi => store satisfies BatchApi;

const snap = async (store: Store): Promise<Workspace> => value(await store.readWorkspace(null, allowed));
const setsOf = (w: Workspace): RepurposeSet[] => w.repurposeSets ?? [];
const findBatch = (w: Workspace, batchId: string): RepurposeBatch | undefined =>
  (w.repurposeBatches ?? []).find((batch) => batch.id === batchId);
function batchRows(w: Workspace, batchId: string): RepurposeSet[] {
  const batch = findBatch(w, batchId);
  if (!batch) return [];
  return batch.rowIds.flatMap((id) => setsOf(w).filter((row) => row.id === id));
}
const rowOf = async (store: Store, setId: string): Promise<RepurposeSet> => {
  const row = setsOf(await snap(store)).find((item) => item.id === setId);
  if (!row) throw new Error('repurpose row is missing');
  return row;
};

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
const assisted = (
  name: string,
  body: Body,
  treatment: RepurposeValue['treatment'] = 'adapt',
  direction = '',
): Definition => ({ mode: 'assisted', value: draft(name, body, treatment, direction) });
const manual = (name: string, body: Body, treatment: RepurposeValue['treatment'] = 'adapt'): Definition => ({
  mode: 'manual',
  value: draft(name, body, treatment),
});
const fromPiece = (pieceId: string, revisionId: string): RepurposeOrigin => ({
  kind: 'piece',
  pieceId,
  revisionId,
  range: null,
});
const fromSource = (sourceId: string, revisionId: string): RepurposeOrigin => ({
  kind: 'source',
  sourceId,
  revisionId,
  range: null,
});
type Evidence = { sourceId: string; revisionId: string; range: RepurposeOrigin['range'] };

type Suggestion = { body: Body; explanation: string };
type ProviderCall = {
  row: RepurposeSet;
  state: Workspace;
  signal: AbortSignal;
  current: (() => Promise<boolean>) | undefined;
  settled: boolean;
  resolve: (suggestion: Suggestion) => void;
};
// The owner reaches the provider through the existing services port only. Calls
// stay open until the test decides their outcome.
function provider() {
  const calls: ProviderCall[] = [];
  const generateRepurpose = vi.fn(
    (row: RepurposeSet, state: Workspace, signal: AbortSignal, current?: () => Promise<boolean>): Promise<Suggestion> =>
      new Promise<Suggestion>((resolve) => {
        const call: ProviderCall = {
          row,
          state,
          signal,
          current,
          settled: false,
          resolve: (suggestion) => {
            call.settled = true;
            resolve(suggestion);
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
const suggestionFor = (row: RepurposeSet, segments: string[]): Suggestion => ({
  body: { channel: row.value.body.channel, segments },
  explanation: 'Uses only the selected material.',
});

type AccountMode = 'device' | 'signedOut' | 'account';
function device(port: Port = provider()) {
  let raw: string | null = null;
  let account: { mode: AccountMode; epoch: number } = { mode: 'device', epoch: 0 };
  const handle = (): ResourceHandle<'content.workspace'> => ({
    [resourceHandleBrand]: { resource: 'content.workspace', invariant: (candidate) => candidate },
    read: async () => raw,
    replace: async (text) => {
      raw = text;
    },
  });
  const services: ContentServices = {
    repurposeAccountEnabled: true,
    generateRepurpose: port.generateRepurpose,
    writingAccountEnabled: false,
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
    setAccount: (mode: AccountMode, epoch: number) => {
      account = { mode, epoch };
    },
    setWritingAccountEnabled: (enabled: boolean) => {
      services.writingAccountEnabled = enabled;
    },
  };
}
type Device = ReturnType<typeof device>;

// A signed-in account client: commits use compare-and-set workspace saves and the
// device handle is never read or written.
function account(epoch = 1) {
  const port = provider();
  let remote: Workspace | null = null;
  const services: ContentServices = {
    repurposeAccountEnabled: true,
    writingAccountEnabled: true,
    generateRepurpose: port.generateRepurpose,
    getAccount: () => ({
      epoch,
      configured: true,
      mode: 'account',
      email: 'synthetic@example.com',
      aiAvailable: true,
    }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }),
    signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    signOut: async () => ({ ok: true, value: { status: 'signedOut' } }),
    recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }),
    loadWorkspace: async () => ({ ok: true, value: remote === null ? null : structuredClone(remote) }),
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
  return {
    port,
    services,
    open: async (): Promise<Store> => createStore(handle(), () => {}, services),
    remote: () => remote,
  };
}

// Two projects that share the default brand, with distinct preferences in each.
type Work = {
  d: Device;
  store: Store;
  projectId: string;
  otherProjectId: string;
  sourceId: string;
  sourceRevisionId: string;
  pieceId: string;
  pieceRevisionId: string;
  evidence: Evidence;
  linkedin: WritingRef;
  x: WritingRef;
  shared: WritingRef;
  other: WritingRef;
};
const LI_INSTRUCTION = 'LI MEMORY: open with the observation.';
const X_INSTRUCTION = 'X MEMORY: lead each segment with one point.';
const BOTH_INSTRUCTION = 'BOTH MEMORY: avoid the phrase game changer.';
const OTHER_INSTRUCTION = 'OTHER PROJECT MEMORY: never send this instruction.';

async function savePreference(
  store: Store,
  projectId: string,
  category: 'opening' | 'words',
  scope: 'linkedin' | 'x' | 'both',
  instruction: string,
  epoch = 0,
): Promise<WritingRef> {
  const state = await snap(store);
  const id = value(
    await store.saveWritingPreference(
      {
        expectedAccountEpoch: epoch,
        expectedRevision: state.revision,
        projectId,
        category,
        scope,
        instruction,
        existing: null,
      },
      allowed,
    ),
  ).id!;
  const saved = (await snap(store)).writingPreferences?.find((item) => item.id === id);
  if (!saved) throw new Error('preference is missing');
  return { id: saved.id, version: saved.version };
}

async function enableMemory(store: Store, projectId: string, epoch = 0): Promise<void> {
  const state = await snap(store);
  const setting = state.writingSettings?.find((item) => item.projectId === projectId);
  value(
    await store.setWritingMemoryEnabled(
      {
        expectedAccountEpoch: epoch,
        expectedRevision: state.revision,
        projectId,
        enabled: true,
        settingsVersion: setting?.version ?? 0,
      },
      allowed,
    ),
  );
}

async function work(port: Port = provider()): Promise<Work> {
  const d = device(port);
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
  const pieceId = value(
    await store.createPiece({ expectedRevision: 4, projectId, name: 'LinkedIn post', channel: 'linkedin' }, allowed),
  ).id!;
  value(await store.savePiece({ expectedRevision: 5, pieceId, body: linkedin(sourceText) }, allowed));
  await enableMemory(store, projectId);
  const linkedinRef = await savePreference(store, projectId, 'opening', 'linkedin', LI_INSTRUCTION);
  const xRef = await savePreference(store, projectId, 'opening', 'x', X_INSTRUCTION);
  const sharedRef = await savePreference(store, projectId, 'words', 'both', BOTH_INSTRUCTION);
  const otherRef = await savePreference(store, otherProjectId, 'words', 'both', OTHER_INSTRUCTION);
  const state = await snap(store);
  return {
    d,
    store,
    projectId,
    otherProjectId,
    sourceId,
    sourceRevisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!,
    pieceId,
    pieceRevisionId: state.pieces.find((piece) => piece.id === pieceId)!.revisionId,
    evidence: { sourceId, revisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!, range: null },
    linkedin: linkedinRef,
    x: xRef,
    shared: sharedRef,
    other: otherRef,
  };
}

async function selection(w: Work, channel: 'linkedin' | 'x'): Promise<WritingSelection> {
  return selectionFor(w.store, w.projectId, channel);
}

async function selectionFor(
  store: Store,
  projectId: string,
  channel: 'linkedin' | 'x',
  epoch = 0,
): Promise<WritingSelection> {
  const preview = value(
    await store.previewWritingMemory(
      { expectedAccountEpoch: epoch, projectId, purpose: 'draft', channel, excluded: [] },
      allowed,
    ),
  );
  return {
    purpose: 'draft',
    channel,
    projectId,
    settingsVersion: preview.settingsVersion,
    refs: preview.selected,
  };
}

async function pause(w: Work, ref: WritingRef): Promise<void> {
  const state = await snap(w.store);
  value(
    await w.store.setWritingPreferenceState(
      {
        expectedAccountEpoch: 0,
        expectedRevision: state.revision,
        projectId: w.projectId,
        preference: ref,
        active: false,
      },
      allowed,
    ),
  );
}

const refsOf = (row: RepurposeSet, index = -1): WritingRef[] =>
  row.attempts?.at(index)?.writingRefs ?? [];
const attemptOf = (row: RepurposeSet, index = -1) => row.attempts?.at(index);
const sortedRefs = (refs: WritingRef[]): WritingRef[] =>
  [...refs].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

function createBatchInput(
  w: Work,
  outputs: Definition[],
  state: Workspace,
  options: { origin?: RepurposeOrigin; withEvidence?: boolean } = {},
) {
  return {
    expectedAccountEpoch: 0,
    expectedRevision: state.revision,
    projectId: w.projectId,
    operationId: randomUUID(),
    origin: options.origin ?? fromSource(w.sourceId, w.sourceRevisionId),
    evidence: options.withEvidence === false ? [] : [w.evidence],
    includeBrief: false,
    includeBrand: false,
    outputs,
  };
}

describe('E16-C1 writing memory in repurposing', () => {
  it('stores the reviewed selection on a single assisted attempt and on acceptance', async () => {
    const w = await work();
    const chosen = await selection(w, 'linkedin');
    expect(chosen.refs).toHaveLength(2);
    expect(sortedRefs(chosen.refs)).toEqual(sortedRefs([w.linkedin, w.shared]));
    const state = await snap(w.store);
    const started = value(
      await w.store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('LinkedIn adaptation', blank('linkedin')),
          evidence: [w.evidence],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
    );
    const running = await rowOf(w.store, started.id!);
    expect(attemptOf(running)?.status).toBe('running');
    expect(refsOf(running)).toEqual(chosen.refs);
    await w.d.port.callFor(running.id);
    expect(w.d.port.calls).toHaveLength(1);
    // The provider port receives the row with its stored references; the adapter
    // resolves those into instructions rather than accepting renderer text.
    expect(refsOf(w.d.port.calls[0]!.row)).toEqual(chosen.refs);
    expect(w.d.port.calls[0]!.row.id).toBe(running.id);

    w.d.port.calls[0]!.resolve(suggestionFor(running, ['Our trial lasted six weeks.']));
    await until(async () => attemptOf(await rowOf(w.store, running.id))?.status === 'ready', 'ready suggestion');
    const ready = await rowOf(w.store, running.id);
    expect(attemptOf(ready)?.writingRevoked).toBeUndefined();
    expect(ready.assistance?.candidateId).toBe(attemptOf(ready)!.id);

    // A suggestion whose references are still current accepts without extra
    // acknowledgement, and the receipt records the reviewed version.
    const latest = await snap(w.store);
    const row = setsOf(latest).find((item) => item.id === ready.id)!;
    const accepted = value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: latest.revision,
          projectId: w.projectId,
          setId: row.id,
          expectedVersion: row.version,
          operationId: randomUUID(),
          duplicateIds: s.repurposeDuplicates(latest, row),
        },
        allowed,
      ),
    );
    const after = await snap(w.store);
    const acceptedRow = setsOf(after).find((item) => item.id === row.id)!;
    expect(acceptedRow.receipt).not.toBeNull();
    expect(accepted.id).toBe(acceptedRow.receipt!.pieceId);
    expect(acceptedRow.attempts!.at(-1)!.suggestion).toEqual(linkedin('Our trial lasted six weeks.'));
    expect(after.pieces.find((piece) => piece.id === acceptedRow.receipt!.pieceId)!.projectId).toBe(w.projectId);
  });

  it('treats an omitted selection as no memory and rejects a purpose or project mismatch', async () => {
    const w = await work();
    let state = await snap(w.store);
    const started = value(
      await w.store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('No memory', blank('linkedin')),
          evidence: [w.evidence],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
        },
        allowed,
      ),
    );
    const plain = await rowOf(w.store, started.id!);
    expect(refsOf(plain)).toEqual([]);
    await w.d.port.callFor(plain.id);
    expect(w.d.port.calls).toHaveLength(1);

    const chosen = await selection(w, 'linkedin');
    const revise: WritingSelection = { ...chosen, purpose: 'revise' };
    const foreign: WritingSelection = { ...chosen, projectId: w.otherProjectId };
    const stale: WritingSelection = { ...chosen, settingsVersion: chosen.settingsVersion + 7 };
    for (const [label, writingSelection] of [
      ['a revise task', revise],
      ['another project', foreign],
      ['a stale preview version', stale],
    ] as const) {
      state = await snap(w.store);
      expectRefused(
        await w.store.startRepurposeGeneration(
          {
            expectedAccountEpoch: 0,
            expectedRevision: state.revision,
            projectId: w.projectId,
            operationId: randomUUID(),
            origin: fromPiece(w.pieceId, w.pieceRevisionId),
            value: draft(`Refused ${label}`, blank('linkedin')),
            evidence: [w.evidence],
            includeBrief: false,
            includeBrand: false,
            confirmed: true,
            writingSelection,
          },
          allowed,
        ),
        label,
        label === 'a stale preview version' ? ['CONFLICT'] : ['INVALID_INPUT', 'CONFLICT'],
      );
      expect(w.d.port.calls, `${label} must not reach a provider`).toHaveLength(1);
    }
    expect(setsOf(await snap(w.store))).toHaveLength(1);
  });

  it('uses the destination of each assisted row and rejects memory on manual rows', async () => {
    const w = await work();
    let state = await snap(w.store);
    const created = value(
      await api(w.store).createRepurposeBatch(
        createBatchInput(
          w,
          [
            assisted('LI row', blank('linkedin')),
            assisted('X row', blank('x'), 'explain'),
            manual('Manual row', linkedin('Manual draft text.')),
          ],
          state,
        ),
        allowed,
      ),
    );
    const batchId = created.id!;
    state = await snap(w.store);
    const [liRow, xRow, manualRow] = batchRows(state, batchId);
    const liSelection = await selection(w, 'linkedin');
    const xSelection = await selection(w, 'x');
    expect(sortedRefs(liSelection.refs)).toEqual(sortedRefs([w.linkedin, w.shared]));
    expect(sortedRefs(xSelection.refs)).toEqual(sortedRefs([w.x, w.shared]));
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
          rows: [
            { id: liRow!.id, version: liRow!.version, writingSelection: liSelection },
            { id: xRow!.id, version: xRow!.version, writingSelection: xSelection },
          ],
        },
        allowed,
      ),
    );
    const queued = await snap(w.store);
    const [queuedLi, queuedX, queuedManual] = batchRows(queued, batchId);
    expect(refsOf(queuedLi!)).toEqual(liSelection.refs);
    expect(refsOf(queuedX!)).toEqual(xSelection.refs);
    expect(attemptOf(queuedManual!)).toBeUndefined();
    expect(queuedManual!.mode).toBe('manual');

    const liCall = await w.d.port.callFor(queuedLi!.id);
    expect(w.d.port.calls).toHaveLength(1);
    liCall.resolve(suggestionFor(liCall.row, ['LinkedIn result.']));
    const xCall = await w.d.port.callFor(queuedX!.id);
    expect(w.d.port.calls).toHaveLength(2);
    expect(attemptOf(await rowOf(w.store, queuedLi!.id))?.status).toBe('ready');
    xCall.resolve(suggestionFor(xCall.row, ['X result.']));
    await until(async () => attemptOf(await rowOf(w.store, queuedX!.id))?.status === 'ready', 'X result saved');

    // A row may not borrow a sibling's channel selection, and a manual row may not
    // carry one at all. Both refusals leave the candidate workspace untouched.
    state = await snap(w.store);
    const second = value(
      await api(w.store).createRepurposeBatch(
        createBatchInput(
          w,
          [assisted('Second LI row', blank('linkedin'), 'angle'), assisted('Second X row', blank('x'))],
          state,
        ),
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const [secondLi, secondX] = batchRows(state, second);
    expectRefused(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId: second,
          expectedBatchVersion: findBatch(state, second)!.version,
          operationId: randomUUID(),
          confirmed: true,
          rows: [
            { id: secondLi!.id, version: secondLi!.version, writingSelection: liSelection },
            { id: secondX!.id, version: secondX!.version, writingSelection: liSelection },
          ],
        },
        allowed,
      ),
      'a LinkedIn selection on an X row',
      ['INVALID_INPUT', 'CONFLICT'],
    );
    expect(attemptOf((await snap(w.store)).repurposeSets!.find((row) => row.id === secondLi!.id)!)).toBeUndefined();
    expect(w.d.port.calls).toHaveLength(2);

    state = await snap(w.store);
    const third = value(
      await api(w.store).createRepurposeBatch(
        createBatchInput(w, [manual('Third manual row', linkedin('Manual only.'))], state, {
          withEvidence: false,
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
        }),
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const [thirdManual] = batchRows(state, third);
    expectRefused(
      await api(w.store).generateRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId: third,
          expectedBatchVersion: findBatch(state, third)!.version,
          operationId: randomUUID(),
          confirmed: true,
          rows: [{ id: thirdManual!.id, version: thirdManual!.version, writingSelection: liSelection }],
        },
        allowed,
      ),
      'a selection on a manual row',
      ['INVALID_INPUT', 'CONFLICT'],
    );
    expect(w.d.port.calls).toHaveLength(2);
  });

  it('revokes only the affected queued and running rows when one channel rule is paused (WM12)', async () => {
    const w = await work();
    let state = await snap(w.store);
    const created = value(
      await api(w.store).createRepurposeBatch(
        createBatchInput(
          w,
          [
            assisted('LI running row', blank('linkedin')),
            assisted('LI queued row', blank('linkedin'), 'explain'),
            assisted('X sibling row', blank('x'), 'angle'),
            manual('Manual sibling', linkedin('Manual sibling text.')),
          ],
          state,
        ),
        allowed,
      ),
    );
    const batchId = created.id!;
    state = await snap(w.store);
    const [liRunning, liQueued, xSibling, manualRow] = batchRows(state, batchId);
    const liSelection = await selection(w, 'linkedin');
    const xSelection = await selection(w, 'x');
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
          rows: [
            { id: liRunning!.id, version: liRunning!.version, writingSelection: liSelection },
            { id: liQueued!.id, version: liQueued!.version, writingSelection: liSelection },
            { id: xSibling!.id, version: xSibling!.version, writingSelection: xSelection },
          ],
        },
        allowed,
      ),
    );
    const runningCall = await w.d.port.callFor(liRunning!.id);
    expect(w.d.port.calls).toHaveLength(1);

    // Pausing the LinkedIn rule while the first row is running revokes its attempt
    // and the queued LinkedIn sibling, but not the X row or the manual row.
    await pause(w, w.linkedin);
    await until(
      async () => {
        const rows = batchRows(await snap(w.store), batchId);
        return rows.find((row) => row.id === liRunning!.id)?.attempts?.at(-1)?.writingRevoked === true;
      },
      'the running LinkedIn attempt to be revoked',
    );
    const revoked = await snap(w.store);
    const revokedRows = batchRows(revoked, batchId);
    const revokedRunning = revokedRows.find((row) => row.id === liRunning!.id)!;
    const revokedQueued = revokedRows.find((row) => row.id === liQueued!.id)!;
    const untouchedX = revokedRows.find((row) => row.id === xSibling!.id)!;
    const untouchedManual = revokedRows.find((row) => row.id === manualRow!.id)!;
    expect(attemptOf(revokedRunning)?.writingRevoked).toBe(true);
    expect(attemptOf(revokedQueued)?.writingRevoked).toBe(true);
    expect(attemptOf(untouchedX)?.writingRevoked).toBeUndefined();
    expect(attemptOf(untouchedManual)).toBeUndefined();
    expect(untouchedManual.dismissed).toBe(false);
    expect(untouchedManual.receipt).toBeNull();

    // The late result of the revoked running row never becomes selectable.
    runningCall.resolve(suggestionFor(runningCall.row, ['Revoked late result.']));
    await until(async () => attemptOf(await rowOf(w.store, liRunning!.id))?.status !== 'running', 'late settle');
    const settled = await rowOf(w.store, liRunning!.id);
    expect(attemptOf(settled)?.status).not.toBe('ready');
    expect(attemptOf(settled)?.suggestion).toBeNull();
    expect(settled.assistance?.candidateId).toBeNull();

    // The revoked queued row never dispatches, while the unaffected X sibling does.
    const xCall = await w.d.port.callFor(xSibling!.id);
    expect(w.d.port.callsFor(liQueued!.id)).toHaveLength(0);
    xCall.resolve(suggestionFor(xCall.row, ['X sibling result.']));
    await until(async () => attemptOf(await rowOf(w.store, xSibling!.id))?.status === 'ready', 'X sibling ready');
    await tick();
    expect(w.d.port.callsFor(liQueued!.id)).toHaveLength(0);
    const readyX = await rowOf(w.store, xSibling!.id);
    expect(attemptOf(readyX)?.writingRevoked).toBeUndefined();

    // Only affected rows need refreshed consent: the X suggestion and the manual
    // row accept together without acknowledgement, and both launch no new work.
    state = await snap(w.store);
    const rows = batchRows(state, batchId);
    const selectedIds = [xSibling!.id, manualRow!.id];
    const selected = rows.filter((row) => selectedIds.includes(row.id));
    const accepted = value(
      await api(w.store).acceptRepurposeBatch(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          batchId,
          expectedBatchVersion: batchVersion,
          operationId: randomUUID(),
          rows: selected.map((row) => ({
            id: row.id,
            version: row.version,
            duplicateIds: s.repurposeDuplicates(state, row, selected),
          })),
        },
        allowed,
      ),
    );
    expect(accepted.mappings).toHaveLength(2);
    const after = await snap(w.store);
    for (const id of selectedIds) {
      const row = batchRows(after, batchId).find((item) => item.id === id)!;
      expect(row.receipt, id).not.toBeNull();
    }
    for (const id of [liRunning!.id, liQueued!.id]) {
      expect(batchRows(after, batchId).find((row) => row.id === id)!.receipt, id).toBeNull();
    }
    expect(after.pieces).toHaveLength(state.pieces.length + 2);
    expect(w.d.port.callsFor(liQueued!.id)).toHaveLength(0);

    // Forgetting a rule after partial acceptance leaves receipts and drafts
    // unchanged. Reopening never resumes either revoked row on its own.
    value(await w.store.forgetWritingPreference({
      expectedAccountEpoch: 0, expectedRevision: after.revision, projectId: w.projectId, preference: w.shared,
    }, allowed));
    await w.store.dispose();
    const reopened = await w.d.open();
    const recovered = await snap(reopened);
    expect(recovered.repurposeSets).toEqual(after.repurposeSets);
    expect(recovered.pieces).toEqual(after.pieces);
    expect(recovered.pieceRevisions).toEqual(after.pieceRevisions);
    expect(w.d.port.callsFor(liQueued!.id)).toHaveLength(0);
    const retry = batchRows(recovered, batchId).find(item => item.id === liQueued!.id)!;
    const input = {
      expectedAccountEpoch: 0, expectedRevision: recovered.revision, projectId: w.projectId,
      setId: retry.id, expectedVersion: retry.version, expectedBatchVersion: findBatch(recovered, batchId)!.version,
      attemptId: attemptOf(retry)!.id, operationId: randomUUID(), confirmed: true as const,
    };
    expectRefused(await reopened.retryRepurposeOutput({ ...input, writingSelection: liSelection }, allowed), 'revoked retry');
    expect(w.d.port.callsFor(retry.id)).toHaveLength(0);
    value(await reopened.retryRepurposeOutput(input, allowed));
    const retried = await w.d.port.callFor(retry.id);
    expect(refsOf(retried.row)).toEqual([]);
    retried.resolve(suggestionFor(retried.row, ['New wording without memory.']));
    await until(async () => attemptOf(await rowOf(reopened, retry.id))?.status === 'ready', 'partial recovery');
    const finished = await snap(reopened);
    expect(finished.pieceRevisions).toEqual(after.pieceRevisions);
    expect(batchRows(finished, batchId).filter(item => item.id !== retry.id))
      .toEqual(batchRows(after, batchId).filter(item => item.id !== retry.id));
    await reopened.dispose();
  });

  it('requires acknowledgeWritingChange for a suggestion whose preferences changed', async () => {
    const w = await work();
    const chosen = await selection(w, 'linkedin');
    let state = await snap(w.store);
    const started = value(
      await w.store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Stale suggestion', blank('linkedin')),
          evidence: [w.evidence],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
    );
    const call = await w.d.port.callFor(started.id!);
    call.resolve(suggestionFor(call.row, ['Selected suggestion text.']));
    await until(async () => attemptOf(await rowOf(w.store, started.id!))?.status === 'ready', 'ready suggestion');

    // The reviewed selection changes after the suggestion was selected. The saved
    // suggestion stays visible but needs explicit acknowledgement to become a draft.
    await pause(w, w.linkedin);
    state = await snap(w.store);
    const current = setsOf(state).find((row) => row.id === started.id!)!;
    expect(current.value.body).toEqual(linkedin('Selected suggestion text.'));
    expectRefused(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: current.id,
          expectedVersion: current.version,
          operationId: randomUUID(),
          duplicateIds: s.repurposeDuplicates(state, current),
        },
        allowed,
      ),
      'accepting a stale selected suggestion',
      ['CONFLICT'],
    );
    expect((await snap(w.store)).pieces).toHaveLength(state.pieces.length);

    state = await snap(w.store);
    const live = setsOf(state).find((row) => row.id === started.id!)!;
    value(
      await w.store.acceptRepurposeOutputs(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: live.id,
          expectedVersion: live.version,
          operationId: randomUUID(),
          duplicateIds: s.repurposeDuplicates(state, live),
          acknowledgeWritingChange: true,
        },
        allowed,
      ),
    );
    const after = await snap(w.store);
    const accepted = setsOf(after).find((row) => row.id === started.id!)!;
    const child = after.pieces.find((piece) => piece.id === accepted.receipt!.pieceId)!;
    expect(after.pieceRevisions.find((revision) => revision.id === child.revisionId)!.body).toEqual(
      linkedin('Selected suggestion text.'),
    );
    // The original suggestion and the recorded references are preserved as review
    // history; acceptance did not rewrite either.
    expect(accepted.attempts!.at(-1)!.suggestion).toEqual(linkedin('Selected suggestion text.'));
    expect(accepted.attempts!.at(-1)!.writingRefs).toEqual(chosen.refs);
  });

  it('never inherits memory on retry and accepts an explicitly updated preview', async () => {
    const w = await work();
    const chosen = await selection(w, 'linkedin');
    let state = await snap(w.store);
    const started = value(
      await w.store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Retry row', blank('linkedin')),
          evidence: [w.evidence],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
    );
    const first = await w.d.port.callFor(started.id!);
    first.resolve(suggestionFor(first.row, ['First suggestion.']));
    await until(async () => attemptOf(await rowOf(w.store, started.id!))?.status === 'ready', 'first ready');
    const ready = await rowOf(w.store, started.id!);

    // Omitting the selection on retry sends no memory. The predecessor keeps its
    // own references for historical display.
    state = await snap(w.store);
    value(
      await w.store.retryRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: started.id!,
          expectedVersion: ready.version,
          attemptId: ready.attempts!.at(-1)!.id,
          operationId: randomUUID(),
          confirmed: true,
        },
        allowed,
      ),
    );
    const plainRetry = await rowOf(w.store, started.id!);
    expect(refsOf(plainRetry)).toEqual([]);
    expect(refsOf(plainRetry, 0)).toEqual(chosen.refs);
    const plainCall = await w.d.port.callFor(started.id!, 1);
    plainCall.resolve(suggestionFor(plainCall.row, ['Retry without memory.']));
    await until(async () => attemptOf(await rowOf(w.store, started.id!))?.status === 'ready', 'plain retry ready');

    {
      const snapshot = await snap(w.store);
      const pending = setsOf(snapshot).find(row => row.id === started.id)!;
      value(await w.store.saveRepurposeOutput({
        projectId: w.projectId, expectedRevision: snapshot.revision, expectedAccountEpoch: 0,
        setId: pending.id, expectedVersion: pending.version,
        action: { kind: 'choose', attemptId: pending.assistance!.pendingId!, useSuggestion: false },
      }, allowed));
    }
    // A preference edit invalidates the earlier preview; the creator takes a fresh
    // preview and retries with the updated references explicitly.
    state = await snap(w.store);
    const existing = state.writingPreferences!.find((item) => item.id === w.linkedin.id)!;
    value(
      await w.store.saveWritingPreference(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          category: 'opening',
          scope: 'linkedin',
          instruction: 'LI MEMORY UPDATED: lead with the result.',
          existing: { id: existing.id, version: existing.version },
        },
        allowed,
      ),
    );
    const updated = await selection(w, 'linkedin');
    expect(updated.settingsVersion).toBeGreaterThan(chosen.settingsVersion);
    const updatedRef = updated.refs.find((ref) => ref.id === w.linkedin.id)!;
    expect(updatedRef.version).toBeGreaterThan(w.linkedin.version);
    state = await snap(w.store);
    const retryReady = setsOf(state).find((row) => row.id === started.id!)!;
    value(
      await w.store.retryRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: started.id!,
          expectedVersion: retryReady.version,
          attemptId: retryReady.attempts!.at(-1)!.id,
          operationId: randomUUID(),
          confirmed: true,
          writingSelection: updated,
        },
        allowed,
      ),
    );
    const refreshed = await rowOf(w.store, started.id!);
    expect(refsOf(refreshed)).toEqual(updated.refs);
    expect(attemptOf(refreshed, 0)?.writingRefs).toEqual(chosen.refs);
    const refreshedCall = await w.d.port.callFor(started.id!, 2);
    refreshedCall.resolve(suggestionFor(refreshedCall.row, ['Updated preview suggestion.']));
    await until(
      async () => attemptOf(await rowOf(w.store, started.id!))?.status === 'ready',
      'updated retry ready',
    );

    {
      const snapshot = await snap(w.store);
      const pending = setsOf(snapshot).find(row => row.id === started.id)!;
      value(await w.store.saveRepurposeOutput({
        projectId: w.projectId, expectedRevision: snapshot.revision, expectedAccountEpoch: 0,
        setId: pending.id, expectedVersion: pending.version,
        action: { kind: 'choose', attemptId: pending.assistance!.pendingId!, useSuggestion: false },
      }, allowed));
    }
    // A stale preview cannot be used on retry.
    state = await snap(w.store);
    const staged = setsOf(state).find((row) => row.id === started.id!)!;
    expectRefused(
      await w.store.retryRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: started.id!,
          expectedVersion: staged.version,
          attemptId: staged.attempts!.at(-1)!.id,
          operationId: randomUUID(),
          confirmed: true,
          writingSelection: { ...chosen, settingsVersion: chosen.settingsVersion },
        },
        allowed,
      ),
      'a retry with a stale preview',
      ['CONFLICT'],
    );
  });

  it('retries a batch row against its batch version with the selection it was given', async () => {
    const w = await work();
    let state = await snap(w.store);
    const batchId = value(
      await api(w.store).createRepurposeBatch(
        createBatchInput(w, [assisted('Batch retry row', blank('linkedin'))], state),
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const [row] = batchRows(state, batchId);
    const batchVersion = findBatch(state, batchId)!.version;
    const chosen = await selection(w, 'linkedin');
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
          rows: [{ id: row!.id, version: row!.version, writingSelection: chosen }],
        },
        allowed,
      ),
    );
    const first = await w.d.port.callFor(row!.id);
    first.resolve(suggestionFor(first.row, ['Batch suggestion.']));
    await until(async () => attemptOf(await rowOf(w.store, row!.id))?.status === 'ready', 'batch ready');
    const ready = await rowOf(w.store, row!.id);

    // Omitting the selection on the queued retry stores no references.
    state = await snap(w.store);
    value(
      await w.store.retryRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: row!.id,
          expectedVersion: ready.version,
          expectedBatchVersion: batchVersion,
          attemptId: ready.attempts!.at(-1)!.id,
          operationId: randomUUID(),
          confirmed: true,
        },
        allowed,
      ),
    );
    const retried = await rowOf(w.store, row!.id);
    expect(refsOf(retried)).toEqual([]);
    expect(refsOf(retried, 0)).toEqual(chosen.refs);
    const retryCall = await w.d.port.callFor(row!.id, 1);
    retryCall.resolve(suggestionFor(retryCall.row, ['Batch retry suggestion.']));
    await until(async () => attemptOf(await rowOf(w.store, row!.id))?.status === 'ready', 'batch retry ready');

    state = await snap(w.store);
    const comparison = await rowOf(w.store, row!.id);
    value(await w.store.saveRepurposeOutput({
      projectId: w.projectId, expectedRevision: state.revision, expectedAccountEpoch: 0,
      setId: comparison.id, expectedVersion: comparison.version, expectedBatchVersion: batchVersion,
      action: { kind: 'choose', attemptId: comparison.assistance!.pendingId!, useSuggestion: false },
    }, allowed));
    // A following retry with an explicit preview stores exactly that selection.
    state = await snap(w.store);
    const second = await rowOf(w.store, row!.id);
    value(
      await w.store.retryRepurposeOutput(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          setId: row!.id,
          expectedVersion: second.version,
          expectedBatchVersion: batchVersion,
          attemptId: second.attempts!.at(-1)!.id,
          operationId: randomUUID(),
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
    );
    const explicit = await rowOf(w.store, row!.id);
    expect(refsOf(explicit)).toEqual(chosen.refs);
    await w.d.port.callFor(row!.id, 2);
  });

  it('replays an acknowledged single or batch request without a second dispatch', async () => {
    const w = await work();
    const chosen = await selection(w, 'linkedin');
    const operationId = randomUUID();
    let state = await snap(w.store);
    const startInput = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      operationId,
      origin: fromPiece(w.pieceId, w.pieceRevisionId),
      value: draft('Replayed start', blank('linkedin')),
      evidence: [w.evidence],
      includeBrief: false,
      includeBrand: false,
      confirmed: true as const,
      writingSelection: chosen,
    };
    const started = value(await w.store.startRepurposeGeneration(startInput, allowed));
    await w.d.port.callFor(started.id!);
    expect(w.d.port.calls).toHaveLength(1);
    const replay = value(
      await w.store.startRepurposeGeneration(
        { ...startInput, expectedRevision: (await snap(w.store)).revision },
        allowed,
      ),
    );
    expect(replay.id).toBe(started.id);
    expect(w.d.port.calls).toHaveLength(1);
    expect(setsOf(await snap(w.store))).toHaveLength(1);
    // The same operation identity with another payload conflicts instead of
    // silently returning a request the creator did not send.
    state = await snap(w.store);
    expectRefused(
      await w.store.startRepurposeGeneration(
        { ...startInput, expectedRevision: state.revision, writingSelection: { ...chosen, refs: [] } },
        allowed,
      ),
      'a changed replay payload',
      ['CONFLICT'],
    );

    state = await snap(w.store);
    const batch = value(
      await api(w.store).createRepurposeBatch(
        createBatchInput(w, [assisted('Replay LI', blank('linkedin'), 'angle'), assisted('Replay X', blank('x'))], state),
        allowed,
      ),
    ).id!;
    state = await snap(w.store);
    const [liRow, xRow] = batchRows(state, batch);
    const batchOperation = randomUUID();
    const generateInput = {
      expectedAccountEpoch: 0,
      expectedRevision: state.revision,
      projectId: w.projectId,
      batchId: batch,
      expectedBatchVersion: findBatch(state, batch)!.version,
      operationId: batchOperation,
      confirmed: true as const,
      rows: [
        { id: liRow!.id, version: liRow!.version, writingSelection: chosen },
        { id: xRow!.id, version: xRow!.version, writingSelection: await selection(w, 'x') },
      ],
    };
    const generated = value(await api(w.store).generateRepurposeBatch(generateInput, allowed));
    await w.d.port.callFor(liRow!.id);
    const calls = w.d.port.calls.length;
    const batchReplay = value(
      await api(w.store).generateRepurposeBatch(
        { ...generateInput, expectedRevision: (await snap(w.store)).revision },
        allowed,
      ),
    );
    expect(batchReplay.attempts).toEqual(generated.attempts);
    expect(w.d.port.calls).toHaveLength(calls);
    const changedRows = generateInput.rows.map((row, index) =>
      index === 0 ? { ...row, writingSelection: { ...chosen, refs: [] } } : row,
    );
    state = await snap(w.store);
    expectRefused(
      await api(w.store).generateRepurposeBatch(
        {
          ...generateInput,
          expectedRevision: state.revision,
          rows: changedRows,
        },
        allowed,
      ),
      'a changed batch replay payload',
      ['CONFLICT'],
    );
  });

  it('keeps selections inside the active project', async () => {
    const w = await work();
    const chosen = await selection(w, 'linkedin');
    const foreign: WritingSelection = { ...chosen, refs: [w.other] };
    const state = await snap(w.store);
    expectRefused(
      await w.store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId: w.projectId,
          operationId: randomUUID(),
          origin: fromPiece(w.pieceId, w.pieceRevisionId),
          value: draft('Foreign preference', blank('linkedin')),
          evidence: [w.evidence],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: foreign,
        },
        allowed,
      ),
      'another project preference',
      ['INVALID_INPUT', 'CONFLICT', 'NOT_FOUND'],
    );
    expect(w.d.port.calls).toHaveLength(0);
    expect(setsOf(await snap(w.store))).toHaveLength(0);
  });

  it('requires the account memory flag and the current epoch for repurpose selections', async () => {
    const a = account();
    const store = await a.open();
    let state = await snap(store);
    const projectId = value(await store.createProject({ expectedRevision: state.revision, name: 'Account project' }, allowed)).id!;
    state = await snap(store);
    const sourceId = value(
      await store.saveSource(
        {
          expectedRevision: state.revision,
          sourceId: null,
          title: 'Synthetic report',
          kind: 'notes',
          text: 'Synthetic account source text.',
          reference: '',
          tags: [],
        },
        allowed,
      ),
    ).id!;
    state = await snap(store);
    value(await store.linkSource({ expectedRevision: state.revision, projectId, sourceId, linked: true }, allowed));
    state = await snap(store);
    const pieceId = value(
      await store.createPiece({ expectedRevision: state.revision, projectId, name: 'Account post', channel: 'linkedin' }, allowed),
    ).id!;
    state = await snap(store);
    value(await store.savePiece({ expectedRevision: state.revision, pieceId, body: linkedin('Account body.') }, allowed));
    await enableMemory(store, projectId, 1);
    await savePreference(store, projectId, 'opening', 'linkedin', LI_INSTRUCTION, 1);
    const chosen = await selectionFor(store, projectId, 'linkedin', 1);
    expect(chosen.refs).toHaveLength(1);
    state = await snap(store);
    const current = state.pieces.find((piece) => piece.id === pieceId)!;

    a.services.writingAccountEnabled = false;
    expectRefused(
      await store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 1,
          expectedRevision: state.revision,
          projectId,
          operationId: randomUUID(),
          origin: fromPiece(pieceId, current.revisionId),
          value: draft('Account without flag', blank('linkedin')),
          evidence: [{ sourceId, revisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!, range: null }],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
      'an account selection without the memory flag',
      ['FORBIDDEN', 'CONFLICT'],
    );
    expect(a.port.calls).toHaveLength(0);

    a.services.writingAccountEnabled = true;
    state = await snap(store);
    expectRefused(
      await store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 0,
          expectedRevision: state.revision,
          projectId,
          operationId: randomUUID(),
          origin: fromPiece(pieceId, current.revisionId),
          value: draft('Wrong epoch', blank('linkedin')),
          evidence: [{ sourceId, revisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!, range: null }],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
      'a stale account epoch',
      ['CONFLICT'],
    );
    expect(a.port.calls).toHaveLength(0);
    state = await snap(store);
    const started = value(
      await store.startRepurposeGeneration(
        {
          expectedAccountEpoch: 1,
          expectedRevision: state.revision,
          projectId,
          operationId: randomUUID(),
          origin: fromPiece(pieceId, current.revisionId),
          value: draft('Account selection', blank('linkedin')),
          evidence: [{ sourceId, revisionId: state.sources.find((source) => source.id === sourceId)!.revisionId!, range: null }],
          includeBrief: false,
          includeBrand: false,
          confirmed: true,
          writingSelection: chosen,
        },
        allowed,
      ),
    );
    const row = setsOf(await snap(store)).find((item) => item.id === started.id!)!;
    expect(refsOf(row)).toEqual(chosen.refs);
    const call = await a.port.callFor(row.id);
    expect(await call.current?.()).toBe(true);
    const otherDevice = await a.open();
    const remote = await snap(otherDevice);
    value(await otherDevice.forgetWritingPreference({
      projectId, expectedRevision: remote.revision, expectedAccountEpoch: 1, preference: chosen.refs[0]!,
    }, allowed));
    expect(await call.current?.()).toBe(false);
    expect(call.signal.aborted).toBe(true);
    call.resolve(suggestionFor(row, ['Late result.']));
    await tick();
    const after = await snap(store);
    expect(after.writingPreferences).toEqual([]);
    expect(setsOf(after)[0]?.attempts?.[0]).toMatchObject({ status: 'stale', writingRevoked: true, suggestion: null });
    expect(a.port.calls).toHaveLength(1);
    await otherDevice.dispose();
    await store.dispose();
  });
});
