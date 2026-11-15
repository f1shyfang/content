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
});
