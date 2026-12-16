import { expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { isWire } from '../../../src/shared/contracts/wire';
import { repurposeSet } from '../../../src/shared/schemas/content';

const id = () => crypto.randomUUID();
const createdAt = '2026-12-01T00:00:00.000Z';
const selection = { sourceId: id(), revisionId: id(), range: { start: 3, end: 9, segment: 0 } };
const request = {
  projectId: id(),
  operationId: id(),
  expectedRevision: 15,
  expectedAccountEpoch: 4,
  origin: { kind: 'source', ...selection },
  evidence: [structuredClone(selection)],
  includeBrand: false,
  includeBrief: false,
  confirmed: true,
  value: { name: 'Second session', treatment: 'explain', direction: '', body: { channel: 'x', segments: [''] } },
};

it('requires a confirmed, bounded single output without extra context or provider instructions', () => {
  const schema = contract.commands.startRepurposeGeneration.input;
  expect(isWire(request)).toBe(true);
  expect(schema.safeParse(request).success).toBe(true);
  for (const invalid of [
    { confirmed: false },
    { confirmed: undefined },
    { includeBrand: undefined },
    { includeBrief: undefined },
    { evidence: [] },
    { evidence: Array(101).fill(selection) },
    { evidence: [{ ...selection, text: 'Unverified' }] },
    { expectedAccountEpoch: -1 },
    { prompt: 'extra' },
    { outputs: [request.value] },
    { value: { ...request.value, direction: 'x'.repeat(2001) } },
  ]) {
    expect(schema.safeParse({ ...request, ...invalid }).success).toBe(false);
  }
});

it('fits a reviewed thread, brand and ranged evidence inside the actual response depth', () => {
  const attemptId = id();
  const suggestion = { channel: 'x', segments: ['One', 'Two'] };
  const set = repurposeSet.parse({
    id: id(),
    projectId: request.projectId,
    operationId: request.operationId,
    creationDigest: 'a'.repeat(64),
    origin: request.origin,
    context: { briefRevisionId: id(), sourceRevisionIds: [selection.revisionId] },
    version: 2,
    createdAt,
    updatedAt: createdAt,
    value: { ...request.value, body: suggestion },
    dismissed: false,
    receipt: null,
    assistance: {
      evidence: [selection],
      includeBrief: true,
      candidateId: attemptId,
      pendingId: null,
      brand: { name: 'Synthetic', description: '', audience: '', tone: '', examples: '', avoid: '' },
    },
    attempts: [
      {
        id: attemptId,
        operationId: request.operationId,
        predecessorId: null,
        version: 1,
        startedAt: createdAt,
        finishedAt: createdAt,
        status: 'ready',
        failure: null,
        suggestion,
        support: [{ revisionId: selection.revisionId, start: 3, end: 9 }],
        explanation: 'Two questions.',
      },
    ],
  });
  expect(isWire({ ok: true, value: { repurposeSets: [set] } })).toBe(true);
});
