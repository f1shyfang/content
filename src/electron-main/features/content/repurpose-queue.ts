import { randomUUID } from 'node:crypto';
import { repurposeStale } from '../../../shared/schemas/content';
import type { RepurposeAttempt, RepurposeSet, Workspace, WritingRef } from '../../../shared/schemas/content';
import { checkReplayedMemory, generateDigest } from './repurpose';
import { requireBatch, usedOperation } from './repurpose-batch';
import { admitAttemptWriting } from './writing-memory';
import type { ContentHandlers } from './handlers';

// E15-C batch queueing. A batch holds the shared basis and an ordered row list;
// every row stays an ordinary repurpose set, so legacy single outputs keep their
// own shape. Batch rows are generated serially, one attempt at a time per batch.
// This module owns queue admission, replay identity, queue selection and the
// queued attempt record. The owner store commits, dispatches, settles and stops
// work; reads never reach this module's mutating path.

const maxAttempts = 1000;
const now = () => new Date().toISOString();
const conflict = (condition: boolean) => {
  if (condition) throw new Error('CONFLICT');
};

export type GenerateBatchInput = Parameters<ContentHandlers['generateRepurposeBatch']>[0];
export type QueuedAttempt = { setId: string; attemptId: string };

function totalAttempts(w: Workspace): number {
  return (w.repurposeSets ?? []).reduce((total, row) => total + (row.attempts?.length ?? 0), 0);
}

// Queued and running attempts are the two unresolved states. Anything else has
// already reached a terminal record the creator can act on.
export function unfinished(attempt: RepurposeAttempt | undefined): boolean {
  return !!attempt && (attempt.status === 'queued' || attempt.status === 'running');
}

// A stalled or replayed generate returns the batch without dispatching anything.
export function replayGenerateBatch(w: Workspace, input: GenerateBatchInput): { id: string } | undefined {
  const digest = generateDigest(input);
  let replayed = false;
  for (const set of w.repurposeSets ?? [])
    for (const attempt of set.attempts ?? []) {
      if (attempt.batchOperationId !== input.operationId) continue;
      conflict(attempt.batchDigest !== digest || set.batchId !== input.batchId);
      const choice = input.rows.find(row => row.id === set.id);
      if (!choice) throw new Error('CONFLICT');
      checkReplayedMemory(set, attempt, choice.writingSelection);
      replayed = true;
    }
  if (replayed) return { id: input.batchId };
  // Operation identities are unique across every repurpose record, so a generate
  // cannot reuse an acknowledged set, attempt or receipt identity.
  conflict(usedOperation(w, input.operationId));
  return undefined;
}

// Batch attempts enter the queue as queued. Only the serial dispatcher marks one
// running, so a readback or a second client can never make queued work look
// started.
function queuedAttempt(input: {
  version: number;
  predecessorId: string | null;
  operationId: string;
  batchOperationId: string;
  batchDigest: string;
  batchVersion: number;
  ordinal: number;
  writingRefs: WritingRef[];
}): RepurposeAttempt {
  return {
    id: randomUUID(),
    operationId: input.operationId,
    predecessorId: input.predecessorId,
    version: input.version,
    batchOperationId: input.batchOperationId,
    batchDigest: input.batchDigest,
    batchVersion: input.batchVersion,
    ordinal: input.ordinal,
    startedAt: now(),
    finishedAt: null,
    status: 'queued',
    failure: null,
    suggestion: null,
    explanation: '',
    ...(input.writingRefs.length ? { writingRefs: input.writingRefs } : {}),
  };
}

// Consent is the explicit confirmed row list with the versions the creator saw.
// One attempt per selected row is committed together, so a replay finds the whole
// set already queued instead of enqueueing a second job.
export function queueBatch(w: Workspace, input: GenerateBatchInput): QueuedAttempt[] {
  const batch = requireBatch(w, input.projectId, input.batchId);
  conflict(batch.version !== input.expectedBatchVersion);
  conflict(!input.confirmed);
  const project = w.projects.find((item) => item.id === input.projectId);
  if (!project || project.archived) throw new Error('CONFLICT');
  if (
    new Set(input.rows.map((row) => row.id)).size !== input.rows.length ||
    input.rows.length > batch.rowIds.length
  )
    throw new Error('INVALID_INPUT');
  if (totalAttempts(w) + input.rows.length > maxAttempts) throw new Error('LIMIT_EXCEEDED');
  const order = batch.rowIds.filter((id) => input.rows.some((row) => row.id === id));
  conflict(input.rows.some((row, index) => order[index] !== row.id));
  conflict(!!w.repurposeSets?.some((row) => row.batchId === batch.id && unfinished(row.attempts?.at(-1))));
  const digest = generateDigest(input);
  const rows = (w.repurposeSets ??= []);
  const queued: QueuedAttempt[] = [];
  for (const row of input.rows) {
    if (!batch.rowIds.includes(row.id)) throw new Error('INVALID_INPUT');
    const set = rows.find((item) => item.id === row.id && item.batchId === batch.id);
    if (!set || set.projectId !== input.projectId) throw new Error('NOT_FOUND');
    // Only an assisted row with a captured basis can be generated.
    if (set.mode !== 'assisted' || !set.assistance) throw new Error('INVALID_INPUT');
    conflict(set.dismissed || set.receipt !== null);
    conflict(set.version !== row.version);
    conflict(!!set.attempts?.length || !!set.assistance.pendingId);
    conflict(repurposeStale(w, set) !== '');
    // Each row names its own reviewed selection for the row's destination channel.
    // An omitted selection queues the row without memory.
    const writingRefs = admitAttemptWriting(w, input.projectId, set.value.body.channel, row.writingSelection);
    const operationId = randomUUID();
    const attempt = queuedAttempt({
      version: set.version + 1,
      predecessorId: set.attempts?.at(-1)?.id ?? null,
      operationId,
      batchOperationId: input.operationId,
      batchDigest: digest,
      batchVersion: batch.version,
      ordinal: queued.length,
      writingRefs,
    });
    (set.attempts ??= []).push(attempt);
    set.version = attempt.version;
    set.updatedAt = now();
    queued.push({ setId: set.id, attemptId: attempt.id });
  }
  return queued;
}

// The next row for the batch's single dispatcher, in the batch's displayed order.
// A running attempt anywhere in the batch keeps every sibling queued, and a queued
// row this instance did not admit (another client's work) blocks dispatch instead
// of being executed here.
export function nextQueued(
  w: Workspace,
  batchId: string,
  owned: (attemptId: string) => boolean,
): QueuedAttempt | null {
  const batch = (w.repurposeBatches ?? []).find((item) => item.id === batchId);
  if (!batch) return null;
  const rows = w.repurposeSets ?? [];
  const running = rows.some(
    (row) => row.batchId === batchId && (row.attempts ?? []).some((attempt) => attempt.status === 'running'),
  );
  if (running) return null;
  for (const rowId of batch.rowIds) {
    const set: RepurposeSet | undefined = rows.find((item) => item.id === rowId && item.batchId === batchId);
    const attempt = set?.attempts?.at(-1);
    if (set && !set.dismissed && set.receipt === null && attempt?.status === 'queued')
      return owned(attempt.id) ? { setId: set.id, attemptId: attempt.id } : null;
  }
  return null;
}

// A stop, row deadline, rejected grounding review or changed selection concerns one
// row, so its siblings continue. Anything else, including provider loss and an
// account-wide usage limit, ends the batch rather than spending more calls.
export function providerWideFailure(error: unknown): boolean {
  const code = error instanceof Error ? error.message : '';
  return (
    code !== 'AI_STOPPED' &&
    code !== 'AI_TIMEOUT' &&
    code !== 'AI_GROUNDING_UNCERTAIN' &&
    code !== 'AI_INVALID_SELECTION' &&
    code !== 'AI_WRITING_CHANGED'
  );
}
