import { expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { isWire } from '../../../src/shared/contracts/wire';
import { repurposeAttempt } from '../../../src/shared/schemas/content';

const projectId = '00000000-0000-4000-8000-000000000001';
const sourceProjectId = '00000000-0000-4000-8000-000000000002';
const preference = { id: '00000000-0000-4000-8000-000000000003', version: 1 };

it('permits only the reviewed identity and destination scope on import', () => {
  const input = { projectId, sourceProjectId, expectedAccountEpoch: 0, expectedRevision: 2, preference, scope: 'x' };
  const schema = contract.commands.importWritingPreference.input;
  expect(schema.parse(input)).toEqual(input);
  for (const extra of [{ active: true }, { example: {} }, { category: 'words' }, { instruction: 'Injected' },
    { preference: { ...preference, instruction: 'Injected' } }, { expectedAccountEpoch: undefined }])
    expect(schema.safeParse({ ...input, ...extra }).success).toBe(false);
});

it('keeps attempt references inside the existing workspace envelope depth', () => {
  const attempt = { id: projectId, operationId: sourceProjectId, predecessorId: null, version: 1,
    startedAt: '2026-12-10T00:00:00.000Z', finishedAt: null, status: 'running', failure: null,
    suggestion: null, explanation: '', writingRefs: [preference] };
  expect(repurposeAttempt.parse(attempt)).toEqual(attempt);
  expect(isWire({ ok: true, value: { repurposeSets: [{ attempts: [attempt] }] } })).toBe(true);
  for (const writingRefs of [[], [preference, preference], [{ ...preference, instruction: 'Hidden' }]])
    expect(repurposeAttempt.safeParse({ ...attempt, writingRefs }).success).toBe(false);
});
