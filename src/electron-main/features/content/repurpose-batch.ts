import { createHash, randomUUID } from 'node:crypto';
import { repurposeDuplicates, repurposeStale } from '../../../shared/schemas/content';
import type {
  Body,
  Context,
  RepurposeBatch,
  RepurposeOrigin,
  RepurposeSet,
  Workspace,
} from '../../../shared/schemas/content';
import type { ContentHandlers } from './handlers';
import {
  batchAcceptDigest,
  creationDigest,
  activeAttempt,
  pinnedEvidence,
  validDraft,
  validOrigin,
  validValue,
} from './repurpose';
import { currentContext, same } from './editorial';
import { acceptNeedsWritingAck } from './writing-memory';

// E15-C repurposing batches. A batch records one immutable origin, one shared
// evidence and context opt-in set, and the ordered rows that share that basis.
// Each row is an ordinary repurpose set referenced by `rowIds`; batch membership
// never changes a row's identity, version or acceptance receipt. The batch version
// is structural only: adding a row or reordering rows increments it, and every
// saved row edit, stop and retry names the version it observed. Generation,
// provider dispatch and commits stay in the owner and its queue worker.

const maxBatches = 250;
const maxRows = 4;
const maxSets = 1000;
const maxPieces = 1000;
const maxPieceRevisions = 4000;
const now = () => new Date().toISOString();
const digestOf = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const conflict = (condition: boolean) => {
  if (condition) throw new Error('CONFLICT');
};

type CreateBatchInput = Parameters<ContentHandlers['createRepurposeBatch']>[0];
type ChangeBatchInput = Parameters<ContentHandlers['changeRepurposeBatch']>[0];
type AcceptBatchInput = Parameters<ContentHandlers['acceptRepurposeBatch']>[0];
type Definition = CreateBatchInput['outputs'][number];
type Evidence = RepurposeBatch['evidence'];
type Brand = RepurposeBatch['brand'];
type Basis = { evidence: Evidence; includeBrief: boolean; brand: Brand };

// The digest binds one creation request, including every row definition, so the
// operation UUID replays only its own payload. The resolved brand is replaced by
// the include opt-in, so a later brand edit cannot rewrite a recorded request.
export function batchCreationDigest(
  projectId: string,
  origin: RepurposeOrigin,
  evidence: Evidence,
  includeBrief: boolean,
  includeBrand: boolean,
  outputs: Definition[],
): string {
  return digestOf(
    JSON.stringify({
      creation: outputs.map((output) => [output.mode, creationDigest(projectId, origin, output.value)]),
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

export function requireBatch(w: Workspace, projectId: string, batchId: string): RepurposeBatch {
  const batch = (w.repurposeBatches ?? []).find((item) => item.id === batchId);
  if (!batch || batch.projectId !== projectId) throw new Error('NOT_FOUND');
  return batch;
}

// Rows are resolved from the batch's own order; the group graph validates that
// every row points back here.
export function batchRows(w: Workspace, batch: RepurposeBatch): RepurposeSet[] {
  const rows = new Map((w.repurposeSets ?? []).map((row) => [row.id, row]));
  return batch.rowIds.map((id) => {
    const row = rows.get(id);
    if (!row || row.batchId !== batch.id) throw new Error('NOT_FOUND');
    return row;
  });
}

export function usedOperation(w: Workspace, operationId: string): boolean {
  if ((w.repurposeBatches ?? []).some((batch) => batch.operationId === operationId)) return true;
  return (w.repurposeSets ?? []).some(
    (set) =>
      set.operationId === operationId ||
      (set.attempts ?? []).some(
        (attempt) => attempt.operationId === operationId || attempt.batchOperationId === operationId,
      ) ||
      (set.receipt !== null &&
        (set.receipt.operationId === operationId || set.receipt.batchOperationId === operationId)),
  );
}

// A manual or assisted row may start blank; only its working name is required.
// Otherwise identical assisted requests need a distinct treatment or direction.
function validOutputs(outputs: Definition[]): boolean {
  if (!outputs.length || outputs.length > maxRows) return false;
  if (!outputs.every((output) => validDraft(output.value))) return false;
  const assisted = outputs.filter((output) => output.mode === 'assisted');
  return assisted.every(
    (output, index) =>
      !assisted
        .slice(0, index)
        .some(
          (other) =>
            other.value.body.channel === output.value.body.channel &&
            other.value.treatment === output.value.treatment &&
            other.value.direction.trim() === output.value.direction.trim(),
        ),
  );
}

function rowFrom(
  batchId: string,
  projectId: string,
  origin: RepurposeOrigin,
  context: Context,
  basis: Basis,
  definition: Definition,
  at: string,
): RepurposeSet {
  return {
    id: randomUUID(),
    projectId,
    operationId: randomUUID(),
    creationDigest: creationDigest(projectId, origin, definition.value),
    origin: structuredClone(origin),
    context: structuredClone(context),
    version: 1,
    createdAt: at,
    updatedAt: at,
    value: structuredClone(definition.value),
    dismissed: false,
    receipt: null,
    batchId,
    mode: definition.mode,
    ...(definition.mode === 'assisted'
      ? {
          attempts: [],
          assistance: {
            evidence: structuredClone(basis.evidence),
            includeBrief: basis.includeBrief,
            brand: structuredClone(basis.brand),
            candidateId: null,
            pendingId: null,
          },
        }
      : {}),
  };
}

export function replayBatchCreate(w: Workspace, input: CreateBatchInput): { id: string } | undefined {
  conflict(
    (w.repurposeSets ?? []).some(
      (set) =>
        set.operationId === input.operationId ||
        (set.attempts ?? []).some(
          (attempt) => attempt.operationId === input.operationId || attempt.batchOperationId === input.operationId,
        ) ||
        (set.receipt !== null &&
          (set.receipt.operationId === input.operationId || set.receipt.batchOperationId === input.operationId)),
    ),
  );
  const batch = (w.repurposeBatches ?? []).find((item) => item.operationId === input.operationId);
  if (!batch) return undefined;
  conflict(
    batch.projectId !== input.projectId ||
      batch.creationDigest !==
        batchCreationDigest(
          input.projectId,
          input.origin,
          input.evidence,
          input.includeBrief,
          input.includeBrand,
          input.outputs,
        ),
  );
  return { id: batch.id };
}

export function createBatch(w: Workspace, input: CreateBatchInput): string {
  const project = w.projects.find((item) => item.id === input.projectId);
  if (!project || project.archived) throw new Error('NOT_FOUND');
  const batches = (w.repurposeBatches ??= []);
  const sets = (w.repurposeSets ??= []);
  if (
    batches.length + sets.filter((row) => !row.batchId).length >= maxBatches ||
    sets.length + input.outputs.length > maxSets
  )
    throw new Error('LIMIT_EXCEEDED');
  if (usedOperation(w, input.operationId)) throw new Error('CONFLICT');
  if (
    (!input.evidence.length && input.outputs.some((row) => row.mode === 'assisted')) ||
    !validOutputs(input.outputs)
  )
    throw new Error('INVALID_INPUT');
  if (!validOrigin(w, input.projectId, input.origin)) throw new Error('INVALID_INPUT');
  const context = currentContext(w, input.projectId);
  const evidence = structuredClone(input.evidence);
  // A source origin always carries exactly the chosen material; other origins may
  // omit evidence for a manual group.
  if (
    evidence.length
      ? !pinnedEvidence(w, input.projectId, context, input.origin, evidence)
      : input.origin.kind === 'source'
  )
    throw new Error('INVALID_INPUT');
  const basis: Basis = {
    evidence,
    includeBrief: input.includeBrief,
    brand: input.includeBrand ? structuredClone(project.brand ?? w.brand) : null,
  };
  const at = now();
  const batchId = randomUUID();
  const rows = input.outputs.map((output) =>
    rowFrom(batchId, input.projectId, input.origin, context, basis, output, at),
  );
  const batch: RepurposeBatch = {
    id: batchId,
    projectId: input.projectId,
    operationId: input.operationId,
    creationDigest: batchCreationDigest(
      input.projectId,
      input.origin,
      input.evidence,
      input.includeBrief,
      input.includeBrand,
      input.outputs,
    ),
    version: 1,
    rowIds: rows.map((row) => row.id),
    evidence: structuredClone(evidence),
    includeBrief: input.includeBrief,
    brand: structuredClone(basis.brand),
  };
  // A batch captured from material that is already stale would be blocked from the
  // first send, so it is refused before it exists.
  for (const row of rows) if (repurposeStale(w, row) !== '') throw new Error('CONFLICT');
  batches.push(batch);
  sets.push(...rows);
  return batch.id;
}

// Add or reorder one row of an unfinished batch. Both are structural edits, so the
// batch version advances and rows keep their own versions.
export function changeBatch(w: Workspace, input: ChangeBatchInput): string {
  const batch = requireBatch(w, input.projectId, input.batchId);
  if (!w.projects.some((project) => project.id === batch.projectId && !project.archived))
    throw new Error('CONFLICT');
  conflict(batch.version !== input.expectedBatchVersion);
  const rows = batchRows(w, batch);
  const first = rows[0];
  if (!first) throw new Error('NOT_FOUND');
  conflict(rows.every((row) => row.receipt || row.dismissed) || !!repurposeStale(w, first));
  conflict(rows.some((row) => activeAttempt(row) !== undefined));
  if (input.action.kind === 'add') {
    if (rows.length >= maxRows || (w.repurposeSets ?? []).length >= maxSets) throw new Error('LIMIT_EXCEEDED');
    const existing = rows.flatMap((row) => (row.mode === undefined ? [] : [{ mode: row.mode, value: row.value }]));
    if (
      (!batch.evidence.length && input.action.output.mode === 'assisted') ||
      !validOutputs([...existing, input.action.output])
    )
      throw new Error('INVALID_INPUT');
    const row = rowFrom(
      batch.id,
      batch.projectId,
      first.origin,
      first.context,
      { evidence: batch.evidence, includeBrief: batch.includeBrief, brand: batch.brand },
      input.action.output,
      now(),
    );
    if (repurposeStale(w, row) !== '') throw new Error('CONFLICT');
    (w.repurposeSets ??= []).push(row);
    batch.rowIds.push(row.id);
  } else {
    const ids = input.action.ids;
    if (
      ids.length !== batch.rowIds.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !batch.rowIds.includes(id))
    )
      throw new Error('INVALID_INPUT');
    batch.rowIds = [...ids];
  }
  batch.version += 1;
  return batch.id;
}

export function replayBatchAccept(w: Workspace, input: AcceptBatchInput): { id: string } | undefined {
  conflict(
    (w.repurposeBatches ?? []).some(
      (batch) => batch.id !== input.batchId && batch.operationId === input.operationId,
    ) ||
      (w.repurposeSets ?? []).some(
        (set) =>
          set.batchId !== input.batchId &&
          (set.operationId === input.operationId ||
            (set.attempts ?? []).some(
              (attempt) =>
                attempt.operationId === input.operationId || attempt.batchOperationId === input.operationId,
            ) ||
            (set.receipt !== null &&
              (set.receipt.operationId === input.operationId ||
                set.receipt.batchOperationId === input.operationId))),
      ),
  );
  const batch = (w.repurposeBatches ?? []).find((item) => item.id === input.batchId);
  if (!batch) return undefined;
  if (batch.projectId !== input.projectId) throw new Error('NOT_FOUND');
  const digest = batchAcceptDigest(input.projectId, batch.id, input.expectedBatchVersion, input.rows);
  const prior = (w.repurposeSets ?? []).filter((row) => row.receipt?.batchOperationId === input.operationId);
  if (!prior.length) {
    conflict(usedOperation(w, input.operationId));
    return undefined;
  }
  conflict(
    prior.length !== input.rows.length ||
      prior.some((row) => row.receipt?.batchDigest !== digest) ||
      input.rows.some((choice) => {
        const row = prior.find((item) => item.id === choice.id);
        return (
          !row || row.receipt?.version !== choice.version || !same(row.receipt?.duplicateIds, choice.duplicateIds)
        );
      }),
  );
  return { id: batch.id };
}

// Atomic subset acceptance. Every selected row is validated first; one commit then
// creates exactly one piece and one receipt per row. Accepted rows cannot be
// re-accepted by a new operation, and no partial subset is ever written.
export function acceptBatch(
  w: Workspace,
  input: AcceptBatchInput,
  create: (work: Workspace, projectId: string, name: string, body: Body) => string,
): string {
  const batch = requireBatch(w, input.projectId, input.batchId);
  if (!w.projects.some((project) => project.id === batch.projectId && !project.archived))
    throw new Error('CONFLICT');
  conflict(batch.version !== input.expectedBatchVersion);
  const rows = batchRows(w, batch);
  const selected = new Map<string, RepurposeSet>();
  for (const choice of input.rows) {
    if (selected.has(choice.id)) throw new Error('INVALID_INPUT');
    const row = rows.find((item) => item.id === choice.id);
    if (!row) throw new Error('NOT_FOUND');
    selected.set(choice.id, row);
  }
  const digest = batchAcceptDigest(input.projectId, batch.id, input.expectedBatchVersion, input.rows);
  if (usedOperation(w, input.operationId)) throw new Error('CONFLICT');
  if (
    w.pieces.length + input.rows.length > maxPieces ||
    w.pieceRevisions.length + input.rows.length > maxPieceRevisions
  )
    throw new Error('LIMIT_EXCEEDED');
  for (const choice of input.rows) {
    const row = selected.get(choice.id)!;
    conflict(row.receipt !== null || row.dismissed || row.version !== choice.version);
    // A queued or running attempt owns its row until it stops; a pending
    // replacement is waiting for the creator's decision.
    conflict(activeAttempt(row) !== undefined || (row.assistance?.pendingId ?? null) !== null);
    conflict(repurposeStale(w, row) !== '');
    // Only a row whose selected suggestion was written under changed instructions
    // needs the acknowledgement; typed rows and unaffected siblings do not.
    conflict(acceptNeedsWritingAck(w, row) && choice.acknowledgeWritingChange !== true);
    if (!validValue(row.value)) throw new Error('INVALID_INPUT');
    // Exact duplicate matches, including the selected siblings, are computed in
    // Main and must be acknowledged as-is.
    conflict(!same(choice.duplicateIds, repurposeDuplicates(w, row, [...selected.values()])));
  }
  for (const choice of input.rows) {
    const row = selected.get(choice.id)!;
    const pieceId = create(w, row.projectId, row.value.name, structuredClone(row.value.body));
    const piece = w.pieces.find((item) => item.id === pieceId);
    if (!piece) throw new Error('INTERNAL');
    row.version += 1;
    row.updatedAt = now();
    row.receipt = {
      batchOperationId: input.operationId,
      batchDigest: digest,
      batchVersion: batch.version,
      ordinal: input.rows.indexOf(choice),
      operationId: randomUUID(),
      pieceId,
      revisionId: piece.revisionId,
      duplicateIds: [...choice.duplicateIds],
      version: choice.version,
    };
  }
  return batch.id;
}
