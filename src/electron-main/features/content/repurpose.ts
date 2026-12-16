import type { ContentHandlers } from './handlers';
import { createHash, randomUUID } from 'node:crypto';
import {
  repurposeBodyKey,
  repurposeDuplicates,
  repurposeOriginal,
  repurposeStale,
} from '../../../shared/schemas/content';
import type {
  Body,
  Context,
  RepurposeBatch,
  RepurposeOrigin,
  RepurposeSet,
  RepurposeValue,
  Workspace,
} from '../../../shared/schemas/content';
import { currentContext, same, validFormat } from './editorial';
import { acceptNeedsWritingAck, admitAttemptWriting } from './writing-memory';

// E15 repurposing sets. A set records one immutable origin, one pinned evidence
// selection and exactly one output. E15-A saves a manual output; E15-B asks the
// provider for one reviewed suggestion per attempt. E15-C groups one to four rows
// under a batch that owns their shared basis; every row stays an ordinary set.
// Origin, range, evidence, attempt, duplicate, stale, receipt and group rules live
// here. Queueing, account authority, provider dispatch, commits, quota accounting
// for bytes and entity creation stay in the owner.

export function batchAcceptDigest(
  projectId: string,
  batchId: string,
  batchVersion: number,
  rows: Parameters<ContentHandlers['acceptRepurposeBatch']>[0]['rows'],
): string {
  return digestOf(
    JSON.stringify([
      'accept',
      projectId,
      batchId,
      batchVersion,
      rows.map((row) => [row.id, row.version, row.duplicateIds]),
    ]),
  );
}

const maxSets = 250;
const maxPieces = 1000;
const maxAttempts = 1000;
const now = () => new Date().toISOString();
const conflict = (condition: boolean) => {
  if (condition) throw new Error('CONFLICT');
};
const digestOf = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

// A batch retry is one command recorded by one attempt: the attempt keeps its own
// internal UUID and carries this command identity for replay.
const retryDigest = (input: {
  projectId: string;
  setId: string;
  attemptId: string;
  operationId: string;
  expectedBatchVersion?: number | undefined;
}) =>
  digestOf(
    JSON.stringify([
      'retry',
      input.projectId,
      input.setId,
      input.attemptId,
      input.operationId,
      input.expectedBatchVersion,
    ]),
  );

type Evidence = NonNullable<RepurposeSet['assistance']>['evidence'];
type Attempt = NonNullable<RepurposeSet['attempts']>[number];

// Queued work is active: a row whose attempt has been admitted is owned by that
// attempt until it stops or settles.
export const activeAttempt = (set: RepurposeSet): Attempt | undefined =>
  (set.attempts ?? []).find((item) => item.status === 'running' || item.status === 'queued');

function ascending(ids: string[]): boolean {
  return ids.every((id, index) => index === 0 || ids[index - 1]! < id);
}

// The digest binds the whole creation request, so an operation UUID replays only its
// own payload. Value edits after creation keep the original digest.
export function creationDigest(projectId: string, origin: RepurposeOrigin, value: RepurposeValue): string {
  return digestOf(
    JSON.stringify({
      projectId,
      origin: {
        kind: origin.kind,
        ...(origin.kind === 'publication' ? { publicationId: origin.publicationId } : {}),
        ...(origin.kind === 'source' ? { sourceId: origin.sourceId } : { pieceId: origin.pieceId }),
        revisionId: origin.revisionId,
        range: origin.range ? [origin.range.start, origin.range.end, origin.range.segment] : null,
      },
      value: {
        name: value.name,
        body: { channel: value.body.channel, segments: value.body.segments },
        treatment: value.treatment,
        direction: value.direction,
      },
    }),
  );
}

// An assisted start also binds the pinned evidence and the context opt-ins, so a
// replay with other selectors or flags conflicts instead of reusing the set.
export function assistedDigest(
  projectId: string,
  origin: RepurposeOrigin,
  value: RepurposeValue,
  evidence: Evidence,
  includeBrief: boolean,
  includeBrand: boolean,
): string {
  return digestOf(
    JSON.stringify({
      creation: creationDigest(projectId, origin, value),
      evidence: evidence.map((item) => [
        item.sourceId,
        item.revisionId,
        item.range ? [item.range.start, item.range.end, item.range.segment] : null,
      ]),
      includeBrief,
      includeBrand,
    }),
  );
}

export function validValue(value: RepurposeValue): boolean {
  return !!value.name.trim() && value.body.segments.every((segment) => !!segment.trim());
}

// An assisted row opens with a blank editor, so only its working name must be
// present before the first suggestion arrives.
export function validDraft(value: RepurposeValue): boolean {
  return (
    validValue(value) || (!!value.name.trim() && value.body.segments.length === 1 && value.body.segments[0] === '')
  );
}

function validSelection(
  w: Workspace,
  context: Context,
  origin: RepurposeOrigin,
  evidence: Evidence,
  current: boolean,
): boolean {
  if (!evidence.length || new Set(evidence.map((item) => item.sourceId)).size !== evidence.length) return false;
  for (const item of evidence) {
    if (!context.sourceRevisionIds.includes(item.revisionId) || !repurposeOriginal(w, { kind: 'source', ...item }))
      return false;
    if (current && w.sources.find((source) => source.id === item.sourceId)?.revisionId !== item.revisionId)
      return false;
  }
  return (
    origin.kind !== 'source' ||
    evidence.some(
      (item) =>
        item.sourceId === origin.sourceId &&
        item.revisionId === origin.revisionId &&
        same(item.range, origin.range),
    )
  );
}

// Creation pins every selector to the current project head. Saved sets keep those
// immutable revisions readable after the head moves.
export function pinnedEvidence(
  w: Workspace,
  projectId: string,
  context: Context,
  origin: RepurposeOrigin,
  evidence: Evidence,
): boolean {
  const project = w.projects.find((item) => item.id === projectId);
  if (!project || evidence.some((item) => !project.sourceIds.includes(item.sourceId))) return false;
  return validSelection(w, context, origin, evidence, true);
}

function savedEvidence(w: Workspace, context: Context, origin: RepurposeOrigin, evidence: Evidence): boolean {
  return validSelection(w, context, origin, evidence, false);
}

// Historical selections must remain readable after an unlink. Current membership
// and head identity are checked separately at creation, edit and acceptance.
export function validOrigin(w: Workspace, projectId: string, origin: RepurposeOrigin): boolean {
  if (origin.kind !== 'source' && !w.pieces.some((p) => p.id === origin.pieceId && p.projectId === projectId))
    return false;
  return repurposeOriginal(w, origin) !== null;
}

export function requireSet(w: Workspace, projectId: string, setId: string): RepurposeSet {
  const set = (w.repurposeSets ?? []).find((item) => item.id === setId);
  if (!set || set.projectId !== projectId) throw new Error('NOT_FOUND');
  return set;
}

function totalAttempts(w: Workspace): number {
  return (w.repurposeSets ?? []).reduce((total, set) => total + (set.attempts?.length ?? 0), 0);
}

// A batch row edits, stops and retries against the batch version it observed. The
// batch version changes only when a row is added or the order changes, so a saved
// row operation must name the structural version it started from.
function savedBatch(w: Workspace, set: RepurposeSet, expected: number | undefined): void {
  if (set.batchId === undefined) return;
  const batch = (w.repurposeBatches ?? []).find((item) => item.id === set.batchId);
  conflict(!batch || batch.version !== expected);
}

// One owner queue serializes provider work. A row may not retry while a sibling in
// the same batch still has queued or running work.
function siblingActivity(w: Workspace, set: RepurposeSet): boolean {
  if (set.batchId === undefined) return false;
  return (w.repurposeSets ?? []).some(
    (row) => row.id !== set.id && row.batchId === set.batchId && activeAttempt(row) !== undefined,
  );
}

// A suggestion is selectable only as a recorded, schema-valid body from a
// reviewed attempt.
function selectable(attempt: Attempt | undefined): boolean {
  return !!attempt && attempt.status === 'ready' && !!attempt.suggestion;
}

// Workspace-wide operation identities. Every row, attempt and receipt owns one
// distinct internal operation UUID; the records a batch command wrote also share
// that command's UUID and digest so a replay is unambiguous. Reusing an identity
// in another role makes the graph invalid.
type Graph = {
  operations: Set<string>;
  shared: Map<string, string>;
  attempts: Set<string>;
  children: Set<string>;
};

function uniqueOperation(graph: Graph, operationId: string): boolean {
  if (graph.operations.has(operationId) || graph.shared.has(operationId)) return false;
  graph.operations.add(operationId);
  return true;
}

function sharedOperation(graph: Graph, operationId: string, digest: string): boolean {
  const seen = graph.shared.get(operationId);
  if (seen !== undefined) return seen === digest;
  if (graph.operations.has(operationId)) return false;
  graph.shared.set(operationId, digest);
  return true;
}

function validAttempt(w: Workspace, set: RepurposeSet, batch: RepurposeBatch | undefined, graph: Graph): boolean {
  const attempts = set.attempts;
  if (!set.assistance) return attempts === undefined;
  // An assisted batch row records its pinned evidence before its first send.
  if (!attempts || attempts.length === 0)
    return !!batch && !!attempts && set.assistance.pendingId === null && set.assistance.candidateId === null;

  for (const [index, attempt] of attempts.entries()) {
    if (graph.attempts.has(attempt.id) || attempt.version > set.version) return false;
    const previous = attempts[index - 1];
    if (previous) {
      if (attempt.predecessorId !== previous.id || attempt.version <= previous.version + 1) return false;
    } else if (batch) {
      // A batch row's first attempt follows setup edits, so it binds neither the
      // row's creation operation nor a fixed version.
      if (attempt.predecessorId !== null || attempt.version < 2) return false;
    } else if (attempt.version !== 1 || attempt.predecessorId !== null || attempt.operationId !== set.operationId)
      return false;
    if ((previous || batch) && !uniqueOperation(graph, attempt.operationId)) return false;
    if (batch) {
      if (
        !attempt.batchOperationId ||
        !attempt.batchDigest ||
        !attempt.batchVersion ||
        attempt.batchVersion > batch.version ||
        attempt.ordinal === undefined ||
        !sharedOperation(graph, attempt.batchOperationId, attempt.batchDigest)
      )
        return false;
    } else if (
      attempt.batchOperationId !== undefined ||
      attempt.batchDigest !== undefined ||
      attempt.ordinal !== undefined ||
      attempt.batchVersion !== undefined
    )
      return false;
    graph.attempts.add(attempt.id);
    // Queued work is active: it owns its row exactly like a running attempt.
    if (attempt.status === 'queued' && !batch) return false;
    // A revoked selection can never still be in flight.
    if (attempt.writingRevoked && (attempt.status !== 'stale' || !attempt.writingRefs?.length)) return false;
    if (attempt.status !== 'ready' && attempt.support !== undefined) return false;
    for (const { revisionId, start, end } of attempt.support ?? []) {
      const item = set.assistance.evidence.find((entry) => entry.revisionId === revisionId);
      if (
        !item ||
        (item.range && (start < item.range.start || end > item.range.end)) ||
        !repurposeOriginal(w, { ...item, kind: 'source', range: { segment: 0, start, end } })
      )
        return false;
    }
    if (attempt.status === 'running' || attempt.status === 'queued') {
      if (
        set.dismissed ||
        attempt.version !== set.version ||
        index !== attempts.length - 1 ||
        attempt.finishedAt !== null ||
        attempt.suggestion !== null ||
        attempt.failure !== null ||
        attempt.explanation !== ''
      )
        return false;
      continue;
    }
    if (attempt.version >= set.version || attempt.finishedAt === null) return false;
    if (attempt.status === 'ready') {
      if (
        !attempt.suggestion ||
        !validFormat(attempt.suggestion) ||
        attempt.suggestion.channel !== set.value.body.channel ||
        !attempt.explanation.trim() ||
        attempt.failure !== null
      )
        return false;
    } else if (
      attempt.suggestion !== null ||
      attempt.explanation !== '' ||
      (attempt.status === 'failed') !== (attempt.failure !== null)
    )
      return false;
  }
  if (activeAttempt(set)) {
    if (set.assistance.pendingId !== null) return false;
  }
  const { candidateId, pendingId } = set.assistance;
  if (pendingId !== null && (pendingId !== attempts.at(-1)?.id || candidateId === pendingId || set.dismissed))
    return false;
  for (const selected of [candidateId, pendingId])
    if (selected !== null && !selectable(attempts.find((attempt) => attempt.id === selected))) return false;
  // A batch row holds its evidence selection before the first send; legacy
  // assisted rows always carry one.
  if (!set.assistance.evidence.length) return batch !== undefined;
  return savedEvidence(w, set.context, set.origin, set.assistance.evidence);
}

// A batch pins its evidence once; its rows copy it, so the shared basis is checked
// against the captured context a single time.
function validBasis(w: Workspace, batch: RepurposeBatch, row: RepurposeSet): boolean {
  return (
    (!batch.evidence.length && row.origin.kind !== 'source') ||
    savedEvidence(w, row.context, row.origin, batch.evidence)
  );
}

export function generateDigest(
  input: Pick<
    Parameters<ContentHandlers['generateRepurposeBatch']>[0],
    'projectId' | 'batchId' | 'expectedBatchVersion' | 'confirmed' | 'rows'
  >,
): string {
  return digestOf(
    JSON.stringify([
      'generate',
      input.projectId,
      input.batchId,
      input.expectedBatchVersion,
      input.confirmed,
      input.rows.map((row) => [row.id, row.version]),
    ]),
  );
}

// Rebuild command digests in the original display order, even after later reordering.
function validDispatches(sets: RepurposeSet[]): boolean {
  const groups = new Map<string, { row: RepurposeSet; attempt: Attempt }[]>();
  for (const row of sets)
    for (const attempt of row.attempts ?? []) {
      if (!row.batchId || !attempt.batchOperationId) continue;
      const group = groups.get(attempt.batchOperationId) ?? [];
      group.push({ row, attempt });
      groups.set(attempt.batchOperationId, group);
    }
  for (const [operationId, group] of groups) {
    group.sort((a, b) => a.attempt.ordinal! - b.attempt.ordinal!);
    const { row, attempt } = group[0]!;
    if (attempt.predecessorId && group.length !== 1) return false;
    const projectId = row.projectId;
    const expectedBatchVersion = attempt.batchVersion!;
    const digest = attempt.predecessorId
      ? retryDigest({
          projectId,
          setId: row.id,
          attemptId: attempt.predecessorId,
          operationId,
          expectedBatchVersion,
        })
      : generateDigest({
          projectId,
          batchId: row.batchId!,
          expectedBatchVersion,
          confirmed: true,
          rows: group.map((item) => ({ id: item.row.id, version: item.attempt.version - 1 })),
        });
    if (
      group.some(
        (item, index) =>
          item.row.batchId !== row.batchId ||
          item.attempt.ordinal !== index ||
          item.attempt.batchVersion !== expectedBatchVersion ||
          item.attempt.batchDigest !== digest ||
          (group.length > 1 && item.attempt.predecessorId !== null),
      )
    )
      return false;
  }
  return true;
}

export function validRepurpose(w: Workspace): boolean {
  const sets = w.repurposeSets ?? [];
  const batches = w.repurposeBatches ?? [];
  if (!sets.length) return batches.length === 0;
  const graph: Graph = { operations: new Set(), shared: new Map(), attempts: new Set(), children: new Set() };
  const sources = new Map(w.sourceRevisions.map((r) => [r.id, r.sourceId]));
  const pieces = new Map(w.pieces.map((p) => [p.id, p]));
  const keys = new Map<string, string>();
  const positions = new Map(w.pieceRevisions.map((r, index) => [r.id, index]));
  const first = new Map<string, string>();
  for (const r of w.pieceRevisions) if (!first.has(r.pieceId)) first.set(r.pieceId, r.id);
  if (totalAttempts(w) > maxAttempts || batches.length + sets.filter((row) => !row.batchId).length > maxSets)
    return false;

  // A batch owns one creation operation and one shared basis. Every referenced row
  // must be listed exactly once and point back at it.
  const batchById = new Map<string, RepurposeBatch>();
  for (const batch of batches) {
    if (batchById.has(batch.id) || !uniqueOperation(graph, batch.operationId)) return false;
    if (!w.projects.some((p) => p.id === batch.projectId)) return false;
    batchById.set(batch.id, batch);
  }
  const members = new Map<string, RepurposeSet[]>();
  for (const row of sets) {
    if (row.batchId === undefined) {
      if (row.mode !== undefined) return false;
      continue;
    }
    const batch = batchById.get(row.batchId);
    if (!batch || row.mode === undefined || row.projectId !== batch.projectId || !batch.rowIds.includes(row.id))
      return false;
    const list = members.get(batch.id) ?? [];
    list.push(row);
    members.set(batch.id, list);
  }
  for (const batch of batches) {
    const rows = members.get(batch.id) ?? [];
    if (rows.length !== batch.rowIds.length || new Set(batch.rowIds).size !== batch.rowIds.length) return false;
    const sample = rows[0];
    if (rows.filter((row) => activeAttempt(row)?.status === 'running').length > 1) return false;
    const requests = rows
      .filter((row) => row.mode === 'assisted')
      .map((row) => JSON.stringify([row.value.body.channel, row.value.treatment, row.value.direction.trim()]));
    if (new Set(requests).size !== requests.length || (requests.length && !batch.evidence.length)) return false;
    if (!sample || !validBasis(w, batch, sample)) return false;
    for (const row of rows) {
      if (!same(row.origin, sample.origin) || !same(row.context, sample.context)) return false;
      if (row.mode === 'assisted') {
        const assistance = row.assistance;
        if (
          !assistance ||
          !same(assistance.evidence, batch.evidence) ||
          assistance.includeBrief !== batch.includeBrief ||
          !same(assistance.brand, batch.brand)
        )
          return false;
      } else if (row.assistance !== undefined) return false;
    }
  }

  for (const set of sets) {
    const batch = set.batchId === undefined ? undefined : batchById.get(set.batchId);
    if (set.batchId !== undefined && !batch) return false;
    if (!uniqueOperation(graph, set.operationId)) return false;
    // A batch row may start blank in either mode; a legacy manual row must be complete.
    if (batch !== undefined || set.assistance !== undefined ? !validDraft(set.value) : !validValue(set.value))
      return false;
    if (batch !== undefined && set.receipt !== null && !validValue(set.value)) return false;
    if (!validOrigin(w, set.projectId, set.origin)) return false;
    const expected =
      batch !== undefined || !set.assistance
        ? creationDigest(set.projectId, set.origin, set.value)
        : assistedDigest(
            set.projectId,
            set.origin,
            set.value,
            set.assistance.evidence,
            set.assistance.includeBrief,
            set.assistance.brand !== null,
          );
    if (set.version === 1 && (set.dismissed || set.creationDigest !== expected)) return false;
    if (
      !w.projects.some((p) => p.id === set.projectId) ||
      !w.briefs.some((b) => b.id === set.context.briefRevisionId && b.projectId === set.projectId)
    )
      return false;
    const ids = set.context.sourceRevisionIds;
    const captured = new Set(ids.map((id) => sources.get(id)));
    if (captured.has(undefined) || captured.size !== ids.length) return false;
    if (set.origin.kind === 'source' && !ids.includes(set.origin.revisionId)) return false;
    if (!validAttempt(w, set, batch, graph)) return false;
    const receipt = set.receipt;
    if (!receipt) continue;
    if (
      set.dismissed ||
      !validValue(set.value) ||
      activeAttempt(set) ||
      (set.assistance?.pendingId ?? null) !== null ||
      receipt.version + 1 !== set.version ||
      !uniqueOperation(graph, receipt.operationId) ||
      graph.children.has(receipt.pieceId) ||
      first.get(receipt.pieceId) !== receipt.revisionId ||
      pieces.get(receipt.pieceId)?.projectId !== set.projectId
    )
      return false;
    // One accept command writes its receipts together: shared command UUID and
    // digest, a distinct internal UUID and the row's fixed display ordinal.
    if (batch !== undefined) {
      if (
        !receipt.batchOperationId ||
        !receipt.batchDigest ||
        !receipt.batchVersion ||
        receipt.batchVersion > batch.version ||
        receipt.ordinal === undefined ||
        !sharedOperation(graph, receipt.batchOperationId, receipt.batchDigest)
      )
        return false;
    } else if (
      receipt.batchOperationId !== undefined ||
      receipt.batchDigest !== undefined ||
      receipt.batchVersion !== undefined ||
      receipt.ordinal !== undefined
    )
      return false;
    graph.children.add(receipt.pieceId);
    const index = positions.get(receipt.revisionId);
    if (index === undefined) return false;
    const initial = w.pieceRevisions[index];
    if (!initial || !same(initial.context, set.context) || !same(initial.body, set.value.body)) return false;
    // Append order gives a strict ancestry order even when timestamps coincide.
    if (set.origin.kind !== 'source' && (positions.get(set.origin.revisionId) ?? index) >= index) return false;
    if (!keys.size) {
      for (const r of w.pieceRevisions) keys.set(r.id, repurposeBodyKey(r.body));
    }
    if (!batch && !same(receipt.duplicateIds, repurposeDuplicates(w, set, [], { before: index, keys })))
      return false;
  }
  if (!validDispatches(sets)) return false;
  const receipts = new Map<string, RepurposeSet[]>();
  for (const row of sets) {
    const key = row.receipt?.batchOperationId;
    if (!key) continue;
    const group = receipts.get(key) ?? [];
    group.push(row);
    receipts.set(key, group);
  }
  for (const group of receipts.values()) {
    group.sort((a, b) => a.receipt!.ordinal! - b.receipt!.ordinal!);
    const firstRow = group[0]!;
    // All children of one commit saw the same project heads. Earlier siblings
    // in this commit count by output ID, never as pre-existing pieces.
    const before = positions.get(firstRow.receipt!.revisionId)!;
    const digest = batchAcceptDigest(
      firstRow.projectId,
      firstRow.batchId!,
      firstRow.receipt!.batchVersion!,
      group.map((row) => ({
        id: row.id,
        version: row.receipt!.version,
        duplicateIds: row.receipt!.duplicateIds,
      })),
    );
    if (
      group.some(
        (row, index) =>
          row.batchId !== firstRow.batchId ||
          positions.get(row.receipt!.revisionId) !== before + index ||
          !same(row.receipt!.duplicateIds, repurposeDuplicates(w, row, group, { before, keys })) ||
          row.receipt!.ordinal !== index ||
          row.receipt!.batchVersion !== firstRow.receipt!.batchVersion ||
          row.receipt!.batchDigest !== digest,
      )
    )
      return false;
  }
  return true;
}

type CreateSetInput = Parameters<ContentHandlers['createRepurposeSet']>[0];
type SaveOutputInput = Parameters<ContentHandlers['saveRepurposeOutput']>[0];
type AcceptOutputsInput = Parameters<ContentHandlers['acceptRepurposeOutputs']>[0];
type StartInput = Parameters<ContentHandlers['startRepurposeGeneration']>[0];
type StopInput = Parameters<ContentHandlers['stopRepurposeGeneration']>[0];
type RetryInput = Parameters<ContentHandlers['retryRepurposeOutput']>[0];

export function replayCreate(w: Workspace, input: CreateSetInput): { id: string } | undefined {
  conflict(
    !!w.repurposeSets?.some(
      (item) =>
        item.receipt?.operationId === input.operationId ||
        item.attempts?.some((a) => a.operationId === input.operationId),
    ),
  );
  const set = (w.repurposeSets ?? []).find((item) => item.operationId === input.operationId);
  if (!set) return undefined;
  conflict(
    !!set.batchId ||
      set.projectId !== input.projectId ||
      set.creationDigest !== creationDigest(input.projectId, input.origin, input.value),
  );
  return { id: set.id };
}

export function createSet(w: Workspace, input: CreateSetInput): string {
  const project = w.projects.find((item) => item.id === input.projectId);
  if (!project || project.archived) throw new Error('NOT_FOUND');
  const sets = (w.repurposeSets ??= []);
  if (sets.filter((row) => !row.batchId).length + (w.repurposeBatches?.length ?? 0) >= maxSets)
    throw new Error('LIMIT_EXCEEDED');
  if (sets.some((item) => item.operationId === input.operationId)) throw new Error('CONFLICT');
  if (!validValue(input.value)) throw new Error('INVALID_INPUT');
  if (!validOrigin(w, input.projectId, input.origin)) throw new Error('INVALID_INPUT');
  const at = now();
  const set: RepurposeSet = {
    id: randomUUID(),
    projectId: input.projectId,
    operationId: input.operationId,
    creationDigest: creationDigest(input.projectId, input.origin, input.value),
    origin: structuredClone(input.origin),
    context: currentContext(w, input.projectId),
    version: 1,
    createdAt: at,
    updatedAt: at,
    value: structuredClone(input.value),
    dismissed: false,
    receipt: null,
  };
  // A set created from material that is already stale (an older piece revision, a
  // replaced source head, an unlinked source) would be blocked from the start.
  if (repurposeStale(w, set) !== '') throw new Error('CONFLICT');
  sets.push(set);
  return set.id;
}

// A replay returns the original receipt even after preferences have changed.
// Compare the reviewed identities, never resolve the request against new defaults.
export function checkReplayedMemory(
  set: RepurposeSet, attempt: Attempt | undefined, selection: StartInput['writingSelection'],
) {
  conflict(!!selection && (selection.projectId !== set.projectId ||
    selection.channel !== set.value.body.channel || selection.purpose !== 'draft'));
  conflict(!same(attempt?.writingRefs ?? [], selection?.refs ?? []));
}

// E15-B assisted start. One set, one output, one attempt, committed together, so a
// replay can never enqueue a second job.
export function replayStart(w: Workspace, input: StartInput): { id: string } | undefined {
  conflict((w.repurposeSets ?? []).some((item) => item.receipt?.operationId === input.operationId));
  const set = (w.repurposeSets ?? []).find((item) => item.operationId === input.operationId);
  if (!set) {
    conflict(
      (w.repurposeSets ?? []).some((item) =>
        (item.attempts ?? []).some((attempt) => attempt.operationId === input.operationId),
      ),
    );
    return undefined;
  }
  if (!input.confirmed || !same(input.value.body.segments, [''])) throw new Error('INVALID_INPUT');
  checkReplayedMemory(set, set.attempts?.[0], input.writingSelection);
  const value = structuredClone(input.value);
  conflict(
    set.projectId !== input.projectId ||
      !set.assistance ||
      set.creationDigest !==
        assistedDigest(
          input.projectId,
          input.origin,
          value,
          input.evidence,
          input.includeBrief,
          input.includeBrand,
        ) ||
      !same(set.origin, input.origin),
  );
  return { id: set.id };
}

export function startSet(w: Workspace, input: StartInput): { setId: string; attemptId: string } {
  const project = w.projects.find((item) => item.id === input.projectId);
  if (!project || project.archived) throw new Error('NOT_FOUND');
  const sets = (w.repurposeSets ??= []);
  if (
    sets.filter((row) => !row.batchId).length + (w.repurposeBatches?.length ?? 0) >= maxSets ||
    totalAttempts(w) >= maxAttempts
  )
    throw new Error('LIMIT_EXCEEDED');
  if (
    sets.some((item) => item.operationId === input.operationId) ||
    sets.some((item) => (item.attempts ?? []).some((attempt) => attempt.operationId === input.operationId))
  )
    throw new Error('CONFLICT');
  if (!input.confirmed || !same(input.value.body.segments, [''])) throw new Error('INVALID_INPUT');
  const value = structuredClone(input.value);
  if (!validDraft(value)) throw new Error('INVALID_INPUT');
  if (!validOrigin(w, input.projectId, input.origin)) throw new Error('INVALID_INPUT');
  const context = currentContext(w, input.projectId);
  if (!pinnedEvidence(w, input.projectId, context, input.origin, input.evidence)) throw new Error('INVALID_INPUT');
  // The destination channel decides which writing preferences apply, so the
  // selection is admitted against this row's own output channel.
  const writingRefs = admitAttemptWriting(w, input.projectId, value.body.channel, input.writingSelection);
  const at = now();
  const attemptId = randomUUID();
  const set: RepurposeSet = {
    id: randomUUID(),
    projectId: input.projectId,
    operationId: input.operationId,
    creationDigest: assistedDigest(
      input.projectId,
      input.origin,
      value,
      input.evidence,
      input.includeBrief,
      input.includeBrand,
    ),
    origin: structuredClone(input.origin),
    context,
    version: 1,
    createdAt: at,
    updatedAt: at,
    value,
    dismissed: false,
    receipt: null,
    assistance: {
      evidence: structuredClone(input.evidence),
      includeBrief: input.includeBrief,
      brand: input.includeBrand ? structuredClone(project.brand ?? w.brand) : null,
      candidateId: null,
      pendingId: null,
    },
    attempts: [
      {
        id: attemptId,
        operationId: input.operationId,
        predecessorId: null,
        version: 1,
        startedAt: at,
        finishedAt: null,
        status: 'running',
        failure: null,
        suggestion: null,
        explanation: '',
        ...(writingRefs.length ? { writingRefs } : {}),
      },
    ],
  };
  // The captured basis is checked before any provider call, so a start cannot
  // create work that acceptance would refuse.
  if (repurposeStale(w, set) !== '') throw new Error('CONFLICT');
  sets.push(set);
  return { setId: set.id, attemptId };
}

export function saveOutput(w: Workspace, input: SaveOutputInput): string {
  const set = requireSet(w, input.projectId, input.setId);
  conflict(set.receipt !== null || set.dismissed);
  if (!w.projects.some((p) => p.id === set.projectId && !p.archived)) throw new Error('CONFLICT');
  conflict(set.version !== input.expectedVersion);
  savedBatch(w, set, input.expectedBatchVersion);
  const pending = set.assistance?.pendingId ?? null;
  // A queued or running attempt owns the row: the creator must wait or stop it.
  conflict(activeAttempt(set) !== undefined);
  if (input.action.kind === 'dismiss') {
    if (set.assistance) set.assistance.pendingId = null;
    set.dismissed = true;
  } else if (input.action.kind === 'choose') {
    conflict(!!repurposeStale(w, set));
    const assistance = set.assistance;
    if (!assistance) throw new Error('INVALID_INPUT');
    const { attemptId, useSuggestion } = input.action;
    if (pending !== null) conflict(attemptId !== pending);
    else conflict(!useSuggestion);
    const attempt = set.attempts?.find((item) => item.id === attemptId);
    if (!attempt?.suggestion || attempt.status !== 'ready') throw new Error('CONFLICT');
    if (useSuggestion) {
      set.value.body = structuredClone(attempt.suggestion);
      assistance.candidateId = attempt.id;
    }
    assistance.pendingId = null;
  } else {
    conflict(pending !== null);
    conflict(repurposeStale(w, set) !== '');
    const value = input.action.value;
    if (set.assistance && set.attempts?.length) {
      // Channel, treatment and direction are fixed at start; only the body text and
      // working name stay editable.
      if (
        value.treatment !== set.value.treatment ||
        value.direction !== set.value.direction ||
        value.body.channel !== set.value.body.channel ||
        !validValue(value)
      )
        throw new Error('INVALID_INPUT');
      set.value = {
        name: value.name,
        body: { channel: set.value.body.channel, segments: [...value.body.segments] },
        treatment: set.value.treatment,
        direction: set.value.direction,
      };
    } else {
      if (!validValue(value) && !(set.batchId && set.assistance && same(value.body.segments, [''])))
        throw new Error('INVALID_INPUT');
      set.value = structuredClone(value);
    }
  }
  set.version += 1;
  set.updatedAt = now();
  return set.id;
}

export function replayRetry(w: Workspace, input: RetryInput): { id: string } | undefined {
  const set = (w.repurposeSets ?? []).find((item) => item.id === input.setId);
  if (set && set.projectId !== input.projectId) throw new Error('NOT_FOUND');
  conflict(
    (w.repurposeSets ?? []).some(
      (item) =>
        item.id !== input.setId &&
        (item.operationId === input.operationId ||
          item.receipt?.operationId === input.operationId ||
          (item.attempts ?? []).some(
            (attempt) =>
              attempt.operationId === input.operationId || attempt.batchOperationId === input.operationId,
          )),
    ),
  );
  const prior = (set?.attempts ?? []).find(
    (attempt) => attempt.operationId === input.operationId || attempt.batchOperationId === input.operationId,
  );
  if (!prior) return undefined;
  if (!set) throw new Error('NOT_FOUND');
  checkReplayedMemory(set, prior, input.writingSelection);
  if (set.batchId)
    conflict(prior.batchOperationId !== input.operationId || prior.batchDigest !== retryDigest(input));
  conflict(prior.predecessorId !== input.attemptId || prior.version !== input.expectedVersion + 1);
  return { id: set!.id };
}

// One explicitly requested new attempt beside a terminal predecessor. Saved text and
// the usable candidate stay untouched until the creator chooses a replacement.
export function retryAttempt(w: Workspace, input: RetryInput): string {
  if (!input.confirmed) throw new Error('INVALID_INPUT');
  const set = requireSet(w, input.projectId, input.setId);
  conflict(set.receipt !== null || set.dismissed);
  const assistance = set.assistance;
  if (!assistance) throw new Error('INVALID_INPUT');
  conflict(set.version !== input.expectedVersion);
  savedBatch(w, set, input.expectedBatchVersion);
  const attempts = (set.attempts ??= []);
  const prior = attempts.find((attempt) => attempt.id === input.attemptId);
  if (!prior) throw new Error('NOT_FOUND');
  conflict(prior !== attempts.at(-1) || activeAttempt(set) !== undefined || assistance.pendingId !== null);
  // The queue worker dispatches one attempt at a time, so a retry never overlaps a
  // sibling row that is still queued or running.
  conflict(siblingActivity(w, set));
  conflict(repurposeStale(w, set) !== '');
  if (
    attempts.some(
      (attempt) => attempt.operationId === input.operationId || attempt.batchOperationId === input.operationId,
    )
  )
    throw new Error('CONFLICT');
  if (attempts.length >= maxAttempts || totalAttempts(w) >= maxAttempts) throw new Error('LIMIT_EXCEEDED');
  // A retry never inherits the predecessor's instructions. It sends the binding
  // preview it was given, or nothing at all when the creator chose to try without.
  const writingRefs = admitAttemptWriting(w, input.projectId, set.value.body.channel, input.writingSelection);
  const id = randomUUID();
  const version = set.version + 1;
  const at = now();
  const batch = set.batchId !== undefined;
  attempts.push({
    id,
    operationId: batch ? randomUUID() : input.operationId,
    ...(batch
      ? {
          batchOperationId: input.operationId,
          batchDigest: retryDigest(input),
          batchVersion: input.expectedBatchVersion,
          ordinal: 0,
        }
      : {}),
    predecessorId: prior.id,
    version,
    startedAt: at,
    finishedAt: null,
    status: batch ? 'queued' : 'running',
    failure: null,
    suggestion: null,
    explanation: '',
    ...(writingRefs.length ? { writingRefs } : {}),
  });
  set.version = version;
  set.updatedAt = at;
  return id;
}

export function stopAttempt(w: Workspace, input: StopInput): string {
  const set = requireSet(w, input.projectId, input.setId);
  conflict(set.version !== input.expectedVersion);
  savedBatch(w, set, input.expectedBatchVersion);
  const attempt = (set.attempts ?? []).find((item) => item.id === input.attemptId);
  if (!attempt) throw new Error('NOT_FOUND');
  // A queued attempt has not reached the provider yet; stopping it cancels that
  // work instead of waiting for a result.
  conflict(attempt.status !== 'running' && attempt.status !== 'queued');
  attempt.status = 'stopped';
  attempt.finishedAt = now();
  attempt.suggestion = null;
  attempt.failure = null;
  attempt.explanation = '';
  set.version += 1;
  set.updatedAt = now();
  return set.id;
}

export function replayAccept(w: Workspace, input: AcceptOutputsInput): { id: string } | undefined {
  conflict(
    !!w.repurposeSets?.some(
      (item) =>
        item.operationId === input.operationId ||
        item.attempts?.some(
          (a) => a.operationId === input.operationId || a.batchOperationId === input.operationId,
        ) ||
        (item.id !== input.setId && item.receipt?.operationId === input.operationId),
    ),
  );
  const set = (w.repurposeSets ?? []).find((item) => item.id === input.setId);
  if (!set) return undefined;
  if (set.projectId !== input.projectId) throw new Error('NOT_FOUND');
  // A batch row is accepted only through acceptRepurposeBatch.
  conflict(set.batchId !== undefined);
  const receipt = set.receipt;
  if (!receipt) return undefined;
  // A racing operation on this single output can only reveal the existing mapping.
  conflict(receipt.version !== input.expectedVersion || !same(receipt.duplicateIds, input.duplicateIds));
  return { id: receipt.pieceId };
}

export function acceptOutputs(
  w: Workspace,
  input: AcceptOutputsInput,
  create: (work: Workspace, projectId: string, name: string, body: Body) => string,
): string {
  const set = requireSet(w, input.projectId, input.setId);
  // A batch row is accepted as part of an ordered subset, never on its own.
  conflict(set.batchId !== undefined);
  conflict(set.receipt !== null || set.dismissed);
  if (!w.projects.some((p) => p.id === set.projectId && !p.archived)) throw new Error('CONFLICT');
  conflict(set.version !== input.expectedVersion);
  // Acceptance while a run or an unconfirmed replacement is outstanding would
  // create a piece from text the creator has not settled on.
  conflict(activeAttempt(set) !== undefined || (set.assistance?.pendingId ?? null) !== null);
  if (!ascending(input.duplicateIds)) throw new Error('INVALID_INPUT');
  conflict(repurposeStale(w, set) !== '');
  // Accepting the selected suggestion after its instructions changed needs an
  // explicit acknowledgement; the saved preference is never silently applied.
  conflict(acceptNeedsWritingAck(w, set) && input.acknowledgeWritingChange !== true);
  if (!validValue(set.value)) throw new Error('INVALID_INPUT');
  // Exact duplicate matches are computed in Main and must be acknowledged as-is.
  conflict(!same(input.duplicateIds, repurposeDuplicates(w, set)));
  if (w.pieces.length >= maxPieces || w.pieceRevisions.length >= 4000) throw new Error('LIMIT_EXCEEDED');
  const pieceId = create(w, set.projectId, set.value.name, structuredClone(set.value.body));
  const piece = w.pieces.find((item) => item.id === pieceId);
  if (!piece) throw new Error('INTERNAL');
  set.version += 1;
  set.receipt = {
    operationId: input.operationId,
    pieceId,
    revisionId: piece.revisionId,
    duplicateIds: [...input.duplicateIds],
    version: input.expectedVersion,
  };
  set.updatedAt = now();
  return pieceId;
}
