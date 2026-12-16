import { expect, it } from 'vitest';
import {
  bodyBlockers,
  bodyWarnings,
  convertBody,
  duplicateLabels,
  savedOffset,
  selectedPassages,
  sourceParent,
} from '../../../src/electron-renderer/features/content/repurpose-model';
import type { Workspace } from '../../../src/shared/schemas/content';

it('converts ordered segments without trimming, numbering, splitting or truncating', () => {
  const segments = ['  Report 😀  ', '  Detail.\n'];
  const thread = { channel: 'x' as const, segments };
  expect(convertBody(thread, 'x').segments).toEqual(segments);
  const post = convertBody(thread, 'linkedin');
  expect(post.segments).toEqual([segments.join('\n\n')]);
  expect(convertBody(post, 'x').segments).toEqual(post.segments);
  const oversized = convertBody({ channel: 'x', segments: ['a'.repeat(16000), 'b'] }, 'linkedin');
  expect(bodyBlockers(oversized)).toHaveLength(1);
  expect(oversized.segments[0]).toHaveLength(16003);
  expect(bodyWarnings({ channel: 'x', segments: ['😀'.repeat(281)] })[0]).toContain('1 character over');
});

it('maps textarea offsets to exact stored CRLF, transcript and Idea snapshot passages', () => {
  const original = '😀\r\nquote\rquote';
  expect(savedOffset(original, 9)).toBe(original.lastIndexOf('quote'));
  const id = crypto.randomUUID();
  const text = '😀 quote\n\nquote';
  const revision: Workspace['sourceRevisions'][number] = {
    id,
    sourceId: id,
    title: 'Interview',
    kind: 'transcript',
    text,
    reference: '',
    tags: [],
    createdAt: '2026-12-01T00:00:00Z',
    imported: {
      runId: id,
      coverage: 'partial',
      origin: 'automatic',
      limitations: 'Noise',
      passages: [
        {
          id: crypto.randomUUID(),
          text: '😀 quote',
          startSeconds: 0,
          endSeconds: 4,
          page: null,
          speaker: '',
          uncertain: false,
        },
        { id, text: 'quote', startSeconds: 4, endSeconds: 8, page: null, speaker: 'Ada', uncertain: true },
      ],
    },
    provenance: { ideaId: id, sourceId: id, sourceRevisionId: id, referenceId: id, excerpt: text },
  };
  const range = { start: text.lastIndexOf('quote'), end: text.length, segment: 0 };
  expect(selectedPassages(revision, range)).toEqual([
    { id, label: '4–8 s · Ada · Uncertain', start: 10, end: 15, text: 'quote' },
  ]);
  const web: Workspace['sourceRevisions'][number] = {
    id,
    sourceId: id,
    title: 'Report',
    kind: 'research',
    text,
    reference: '',
    tags: [],
    createdAt: revision.createdAt,
    web: {
      method: 'pasted',
      captureId: id,
      metadataOrigin: 'creator',
      coverage: 'selection',
      finalUrl: 'https://example.com/news',
      title: null,
      byline: null,
      date: null,
      digest: 'a'.repeat(64),
      savedAt: revision.createdAt,
      passages: [
        { id: crypto.randomUUID(), start: 0, end: 8, ordinal: 0 },
        { id, start: 10, end: 15, ordinal: 1 },
      ],
    },
  };
  expect(selectedPassages(web, { ...range, start: 11 })).toEqual([
    { id, label: 'Web passage 2', start: 11, end: 15, text: 'uote' },
  ]);
  const parent = { sourceId: id, sourceRevisionId: crypto.randomUUID(), start: 400, end: 415 };
  expect(
    sourceParent({ ...web, web: { ...web.web!, parent: { ...parent, parentDigest: 'b'.repeat(64) } } }, range),
  ).toEqual({
    revisionId: parent.sourceRevisionId,
    offsets: { start: 410, end: 415 },
  });
  expect(sourceParent({ ...revision, excerptOf: parent }, range)?.offsets).toEqual({ start: 410, end: 415 });
  expect(sourceParent(revision, range)?.offsets).toBeNull();
});

it('labels duplicate source revisions with the source title and version', () => {
  const id = crypto.randomUUID();
  const source = {
    id, sourceId: crypto.randomUUID(), title: 'Study results', kind: 'research' as const,
    text: 'The study ran for six weeks.', reference: '', tags: [], createdAt: '2026-12-01T00:00:00Z',
  };
  expect(duplicateLabels({ sourceRevisions: [source], pieces: [], pieceRevisions: [] }, [id]))
    .toEqual([`Source “Study results” · revision ${id.slice(0, 8)}`]);
});
