import { describe, expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { body, reference, sourceRevision, startAssistanceInput } from '../../../src/shared/schemas/content';
import { isWire } from '../../../src/shared/contracts/wire';
const id = '00000000-0000-4000-8000-000000000001';
describe('Content public contract', () => {
  it('exposes named business operations and rejects arbitrary dispatch', () => {
    expect(Object.keys(contract.commands)).toContain('approvePiece');
    for (const forbidden of ['invoke', 'execute', 'writeFile', 'sql']) expect(Object.keys(contract.commands)).not.toContain(forbidden);
    expect(contract.commands.savePiece.input.safeParse({ expectedRevision: 0, pieceId: id, body: { channel: 'linkedin', segments: ['hello'] }, path: '/tmp/x' }).success).toBe(false);
  });
  it('preserves ordered thread boundaries and rejects malformed single posts', () => {
    expect(body.parse({ channel: 'x', segments: ['second', 'first'] }).segments).toEqual(['second', 'first']);
    expect(body.safeParse({ channel: 'linkedin', segments: ['one', 'two'] }).success).toBe(false);
    expect(body.safeParse({ channel: 'x', segments: [] }).success).toBe(false);
  });
  it('rejects oversized source material instead of truncating it', () => {
    const input = { id, sourceId: id, title: 'notes', kind: 'notes', text: 'x'.repeat(48001), reference: '', tags: [], createdAt: '2026-11-15T00:00:00.000Z' };
    expect(sourceRevision.safeParse(input).success).toBe(false);
    expect(reference.safeParse('javascript:alert(1)').success).toBe(false);
    expect(reference.parse('https://example.com/reference')).toBe('https://example.com/reference');
  });
  it('requires explicit context controls and finite wire data', () => {
    expect(startAssistanceInput.safeParse({ expectedRevision: 0, projectId: id, pieceId: null, prompt: 'Help' }).success).toBe(false);
    expect(isWire({ expectedRevision: Infinity })).toBe(false);
    expect(contract.commands.approvePiece.input.safeParse({ expectedRevision: '0', pieceId: id }).success).toBe(false);
  });
  it('bounds export operations to named IDs and safe status values', () => {
    const start = contract.commands.exportDelivery.input;
    expect(start.safeParse({ exportId: id, projectId: id, pieceId: null }).success).toBe(true);
    expect(start.safeParse({ projectId: id, pieceId: null }).success).toBe(false);
    expect(start.safeParse({ exportId: id, projectId: id, pieceId: id }).success).toBe(false);
    expect(start.safeParse({ exportId: id, projectId: null, pieceId: null }).success).toBe(false);
    expect(start.safeParse({ exportId: id, projectId: id, pieceId: null, path: '/tmp/export.json' }).success).toBe(false);
    expect(contract.commands.getExportStatus.input.safeParse({ exportId: 'invalid' }).success).toBe(false);
    const status = contract.commands.getExportStatus.output;
    expect(status.safeParse({ status: 'pending' }).success).toBe(true);
    expect(status.safeParse({ status: 'failed', code: 'INTERNAL', fileSaved: true }).success).toBe(true);
    expect(status.safeParse({ status: 'failed', code: 'ENOENT', fileSaved: false }).success).toBe(false);
    expect(status.safeParse({ status: 'pending', path: '/tmp/export.json' }).success).toBe(false);
  });
});

describe('exact delivery contracts', () => {
  const { getDelivery, copyDelivery, exportDelivery } = contract.commands;
  const selector = { projectId: id, pieceId: null };
  const expectation = { projectId: id, expectedRevision: 2, expectedAccountEpoch: 0 };
  it('binds a complete expectation to its exclusive project selector', () => {
    for (const [schema, extra] of [[copyDelivery.input, {}], [exportDelivery.input, { exportId: id }]] as const) {
      const input = { ...selector, ...extra };
      expect(schema.safeParse(input).success).toBe(true);
      expect(schema.safeParse({ ...input, expectation }).success).toBe(true);
      expect(schema.safeParse({ ...extra, projectId: null, pieceId: id, expectation }).success).toBe(false);
      for (const invalid of [{ projectId: id }, { ...expectation, expectedRevision: -1 }, { ...expectation, expectedAccountEpoch: -1 }, { ...expectation, projectId: 'invalid' }, { ...expectation, projectId: id.replace(/1$/, '2') }, { ...expectation, path: 'x' }])
        expect(schema.safeParse({ ...input, expectation: invalid }).success).toBe(false);
    }
    expect(getDelivery.input.safeParse({ ...selector, expectation }).success).toBe(false);
    expect(getDelivery.output.safeParse({ pieces: [], excluded: [] }).success).toBe(false);
    expect(getDelivery.output.safeParse({ pieces: [], excluded: [], revision: 1, accountEpoch: 0 }).success).toBe(true);
  });
  it('accepts only consistent native outcomes', () => {
    for (const outcome of ['empty', 'cancelled', 'copied', 'historyUnconfirmed']) {
      for (const cancelled of [true, false]) for (const count of [0, 1]) {
        const valid = cancelled === (outcome === 'cancelled') && (count > 0) === ['copied', 'historyUnconfirmed'].includes(outcome);
        expect(copyDelivery.output.safeParse({ outcome, cancelled, count, excluded: [] }).success).toBe(valid);
      }
    }
  });
});
