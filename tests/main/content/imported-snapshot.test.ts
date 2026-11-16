import { describe, expect, it } from 'vitest';
import { selectImportedMaterial } from '../../../src/electron-main/features/content/imported-snapshot';
import type { ImportedRevision } from '../../../src/shared/schemas/content';

const imported: ImportedRevision = { runId: '00000000-0000-4000-8000-000000000001', origin: 'automatic', coverage: 'partial', limitations: 'An unclear recording', passages: [
  { id: '00000000-0000-4000-8000-000000000002', text: 'before 😀 words', startSeconds: 1, endSeconds: 4, page: 1, speaker: 'A', uncertain: true },
  { id: '00000000-0000-4000-8000-000000000003', text: 'other words after', startSeconds: 5, endSeconds: 9, page: 2, speaker: '', uncertain: false },
] };
const revision = { text: imported.passages.map(item => item.text).join('\n\n'), imported };

describe('imported excerpt snapshots', () => {
  it('preserves exact text and enclosing locators across separator and Unicode boundaries', () => {
    for (let start = 0; start < revision.text.length; start++) for (let end = start + 1; end <= revision.text.length; end++) {
      const excerpt = revision.text.slice(start, end);
      if (!excerpt.trim()) continue;
      const result = selectImportedMaterial(revision, excerpt, { start, end });
      expect(result.text).toBe(excerpt);
      expect(result.imported.passages.map(item => item.text).join('\n\n')).toBe(excerpt);
      expect(result.imported.coverage).toBe('partial');
      expect(result.imported.limitations).toBe(imported.limitations);
      for (const passage of result.imported.passages) expect(passage).toEqual(expect.objectContaining({ ...imported.passages.find(item => item.id === passage.id)!, text: passage.text }));
    }
  });
  it('clips a derived snapshot again without changing separator text or passage identity', () => {
    const start = revision.text.indexOf('\n\n');
    const first = selectImportedMaterial(revision, revision.text.slice(start, start + 10), { start, end: start + 10 });
    const second = selectImportedMaterial(first, first.text.slice(1, 8), { start: 1, end: 8 });
    expect(second.text).toBe(first.text.slice(1, 8));
    expect(second.imported.passages[0]!.id).toBe(imported.passages[1]!.id);
  });
  it('requires a location for repeated text and rejects invalid or empty evidence selections', () => {
    expect(() => selectImportedMaterial(revision, 'words')).toThrow('INVALID_INPUT');
    const start = revision.text.lastIndexOf('words');
    expect(selectImportedMaterial(revision, 'words', { start, end: start + 5 }).imported.passages[0]!.page).toBe(2);
    expect(() => selectImportedMaterial(revision, '\n\n')).toThrow('INVALID_INPUT');
    expect(() => selectImportedMaterial(revision, 'words', { start: 0, end: 5 })).toThrow('INVALID_INPUT');
  });
});
