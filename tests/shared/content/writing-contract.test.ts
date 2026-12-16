import { expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { writingSelection } from '../../../src/shared/schemas/content';

const projectId = '00000000-0000-4000-8000-000000000001';
const input = {
  expectedAccountEpoch: 0, expectedRevision: 1, projectId, existing: null,
  scope: 'x', category: 'opening', instruction: 'Start with the observation.',
};

it('accepts one trimmed paragraph of at most 240 UTF-16 units and rejects hidden fields', () => {
  const schema = contract.commands.saveWritingPreference.input;
  expect(schema.safeParse({ ...input, instruction: '😀'.repeat(120) }).success).toBe(true);
  for (const instruction of ['', '  ', ' leading', 'trailing ', 'a\nb', 'a\u2028b', 'a\u0000b', 'a\u007fb', '\ud800', '😀'.repeat(121)]) {
    expect(schema.safeParse({ ...input, instruction }).success).toBe(false);
  }
  for (const extra of [{ active: true }, { origin: 'edit' }, { enabled: true }, { scope: 'all' }, { category: 'facts' }]) {
    expect(schema.safeParse({ ...input, ...extra }).success).toBe(false);
  }
});

it('takes an explicit task, scope and version references without any historical wording', () => {
  const empty = { purpose: 'draft', channel: 'x', settingsVersion: 0, projectId, refs: [] };
  expect(writingSelection.parse(empty)).toEqual(empty);
  const ref = { id: projectId, version: 1 };
  for (const extra of [{ refs: [input.instruction] }, { refs: [{ ...ref, instruction: input.instruction }] },
    { refs: Array(7).fill(ref) }, { purpose: 'chat' }, { purpose: 'angles' }, { channel: 'both' }]) {
    expect(writingSelection.safeParse({ ...empty, ...extra }).success).toBe(false);
  }
});
