import { describe, expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { isWire } from '../../../src/shared/contracts/wire';
import { passage, source } from '../../../src/shared/schemas/content';

const id = '00000000-0000-4000-8000-000000000001';
describe('import capability boundaries', () => {
  it('admits bounded JSON chunks and rejects paths, identities and oversized original declarations', () => {
    const input = { expectedRevision: 0, importId: id, projectId: null, title: 'Source', filename: 'source.txt', format: 'txt', byteLength: 1048576 };
    expect(contract.commands.beginImport.input.safeParse(input).success).toBe(true);
    for (const extra of [{ path: '/tmp/private' }, { owner: id }, { byteLength: 1048577 }, { format: 'html' }]) expect(contract.commands.beginImport.input.safeParse({ ...input, ...extra }).success).toBe(false);
    const chunk = { expectedRevision: 0, importId: id, offset: 0, base64: 'YWFh'.repeat(16384) };
    expect(contract.commands.uploadImportChunk.input.safeParse(chunk).success).toBe(true);
    expect(isWire(chunk)).toBe(true);
    expect(contract.commands.uploadImportChunk.input.safeParse({ ...chunk, base64: `${chunk.base64}YWFh` }).success).toBe(false);
    expect(contract.commands.readOriginalChunk.input.safeParse({ sourceId: id, offset: 0, path: '/etc/passwd' }).success).toBe(false);
    expect(contract.commands.readImportAudioChunk.input.safeParse({ sourceId: id, offset: 0, accountId: id }).success).toBe(false);
  });
  it('keeps imported passage snapshots inside the unchanged wire depth bound', () => {
    const value = { id, sourceId: id, title: 'Source', kind: 'transcript', text: 'Spoken material.', reference: '', tags: [], createdAt: '2026-11-16T00:00:00.000Z', imported: { runId: id, origin: 'automatic', coverage: 'complete', limitations: '', passages: [{ id, text: 'Spoken material.', startSeconds: 0, endSeconds: 1, speaker: 'Speaker 1', uncertain: true, page: null }] } };
    expect(isWire({ ok: true, value: { sourceRevisions: [value] } }, 4194304)).toBe(true);
    expect(passage.safeParse({ ...value.imported.passages[0], startSeconds: Infinity }).success).toBe(false);
    expect(source.safeParse({ id, revisionId: id, path: '/tmp/original' }).success).toBe(false);
  });
});
