import { describe, expect, it } from 'vitest';
import type { ResearchEntry, ResearchFilters } from '../../../src/electron-renderer/features/content/research-model';
import {
  blankFilters,
  captureReceipt,
  checkRange,
  clampRange,
  citedAnswers,
  claimLabel,
  collectionNameProblem,
  collectionsOfSource,
  entryOf,
  evidenceFor,
  evidenceKey,
  filtersActive,
  findTerm,
  hostsOf,
  highlightQuote,
  highlightsFor,
  linkSummary,
  mergeEvidence,
  mergeRanges,
  newerRevisionAvailable,
  normalizeCollectionName,
  normalizeMembership,
  passesFilters,
  projectItems,
  referenceHost,
  researchEntries,
  researchEditIsCurrent,
  searchEntries,
  segmentText,
  sourceHead,
  staleEvidence,
  tagsOf,
} from '../../../src/electron-renderer/features/content/research-model';
import type { ResearchWorkspace } from '../../../src/electron-renderer/features/content/research-contract';

const entry = (patch: Partial<ResearchEntry>): ResearchEntry => ({
  sourceId: 'source-a', revisionId: 'revision-a', title: '', text: '', reference: '', tags: [],
  createdAt: '2026-11-01T00:00:00.000Z', method: 'none', coverage: null, host: null,
  byline: '', publisherDate: '', limitations: '', projectIds: [], ...patch,
});

const filters = (patch: Partial<ResearchFilters>): ResearchFilters => ({ ...blankFilters, ...patch });

describe('local search', () => {
  it('matches every whitespace-separated term case-insensitively across title, text, tags, byline and host', () => {
    const entries = [entry({ title: 'Field REPORT', text: '41 of 80 participants returned.', tags: ['Study'], byline: 'A. Writer', host: 'example.org' })];
    expect(searchEntries(entries, 'field participants', blankFilters)).toHaveLength(1);
    expect(searchEntries(entries, 'report WRITER example.org', blankFilters)).toHaveLength(1);
    expect(searchEntries(entries, 'study participants', blankFilters)).toHaveLength(1);
    expect(searchEntries(entries, 'field missing', blankFilters)).toHaveLength(0);
  });

  it('ranks title matches first, then the most recently saved revision, then the source ID', () => {
    const entries = [
      entry({ sourceId: 'b-source', revisionId: 'b', title: 'Notes', text: 'participants returned', createdAt: '2026-11-05T00:00:00.000Z' }),
      entry({ sourceId: 'a-source', revisionId: 'a', title: 'Participants report', text: 'intro', createdAt: '2026-11-01T00:00:00.000Z' }),
      entry({ sourceId: 'c-source', revisionId: 'c', title: 'Appendix', text: 'participants returned', createdAt: '2026-11-09T00:00:00.000Z' }),
      entry({ sourceId: 'a-source-2', revisionId: 'd', title: 'Notes two', text: 'participants returned', createdAt: '2026-11-05T00:00:00.000Z' }),
    ];
    const hits = searchEntries(entries, 'participants', blankFilters);
    expect(hits.map(hit => hit.entry.sourceId)).toEqual(['a-source', 'c-source', 'a-source-2', 'b-source']);
  });

  it('reports the exact occurrence of a text hit in the original text', () => {
    const text = '😀 Intro\n\n41 of 80 participants returned.';
    const hits = searchEntries([entry({ text })], 'participants', blankFilters);
    const match = hits[0]?.match;
    expect(match).not.toBeNull();
    expect(text.slice(match!.start, match!.end)).toBe('participants');
    expect(hits[0]?.snippet).toContain('participants');
  });

  it('combines filters with AND and fails the host filter when web fields are missing', () => {
    const web = entry({ sourceId: 'web', revisionId: 'web', host: 'example.org', method: 'retrieved', coverage: 'partial', tags: ['study'], projectIds: ['project'] });
    const note = entry({ sourceId: 'note', revisionId: 'note', tags: ['study'] });
    const entries = [web, note];
    expect(searchEntries(entries, '', filters({ host: 'example.org' })).map(hit => hit.entry.sourceId)).toEqual(['web']);
    expect(searchEntries(entries, '', filters({ project: 'library' })).map(hit => hit.entry.sourceId)).toEqual(['note']);
    expect(searchEntries(entries, '', filters({ project: 'project' })).map(hit => hit.entry.sourceId)).toEqual(['web']);
    expect(searchEntries(entries, '', filters({ method: 'retrieved' })).map(hit => hit.entry.sourceId)).toEqual(['web']);
    expect(searchEntries(entries, '', filters({ tag: 'STUDY' }))).toHaveLength(2);
    expect(searchEntries(entries, '', filters({ from: '2026-11-02' }))).toHaveLength(0);
    expect(filtersActive(blankFilters)).toBe(false);
    expect(filtersActive(filters({ host: 'example.org' }))).toBe(true);
    expect(passesFilters(note, blankFilters)).toBe(true);
  });

  it('lists hosts and tags from the saved material only', () => {
    const entries = [entry({ host: 'example.org', tags: ['study', 'interview'] }), entry({ tags: ['alpha'] })];
    expect(hostsOf(entries)).toEqual(['example.org']);
    expect(tagsOf(entries)).toEqual(['alpha', 'interview', 'study']);
  });
});

describe('exact Unicode offsets', () => {
  it('finds a term after an astral character without shifting offsets', () => {
    const text = '😀 first note\n\nsecond note';
    expect(findTerm(text, 'note')).toEqual({ start: 9, end: 13 });
    expect(findTerm('Report on 41 returned', 'REPORT')).toEqual({ start: 0, end: 6 });
  });

  it('rejects a range that splits a surrogate pair or selects only whitespace', () => {
    const text = '😀 first note';
    expect(checkRange(text, 1, 3).ok).toBe(false);
    expect(checkRange('a   b', 1, 4).ok).toBe(false);
    expect(checkRange('a b', 3, 9).ok).toBe(false);
    expect(checkRange('a b', 2, 2).ok).toBe(false);
    const accepted = checkRange(text, 9, 13);
    expect(accepted.ok && accepted.quote).toBe('note');
  });

  it('clips ranges to boundaries and merges overlapping passages', () => {
    expect(clampRange('😀x', 1, 3)).toEqual({ start: 2, end: 3 });
    expect(clampRange('abc', 2, 2)).toBeNull();
    expect(mergeRanges('abcdef', [{ start: 2, end: 4 }, { start: 3, end: 6 }, { start: -3, end: 1 }]))
      .toEqual([{ start: 0, end: 1 }, { start: 2, end: 6 }]);
    expect(segmentText('abcdef', [{ start: 2, end: 4 }])).toEqual([
      { text: 'ab', marked: false }, { text: 'cd', marked: true }, { text: 'ef', marked: false },
    ]);
    expect(segmentText('abc', []).map(part => part.text).join('')).toBe('abc');
  });
});

describe('capture replay identity', () => {
  const submitted = { id: 'capture-one', text: 'Ask why the others left.', title: '' };
  it('keeps the identity when the thought is unchanged so a retry replays instead of duplicating', () => {
    expect(captureReceipt(submitted, submitted, 'fresh')).toEqual(submitted);
  });
  it('takes a fresh identity once the creator edits the thought or title', () => {
    expect(captureReceipt({ ...submitted, text: 'Different thought' }, submitted, 'fresh').id).toBe('fresh');
    expect(captureReceipt({ ...submitted, title: 'Title' }, submitted, 'fresh').id).toBe('fresh');
    expect(captureReceipt({ ...submitted, text: 'Different thought' }, submitted, 'fresh').text).toBe('Different thought');
  });
});

describe('collections', () => {
  const collections = [{ id: 'c1', name: 'Reading list', sourceIds: ['source-a'] }];

  it('trims names and rejects empty, duplicate and over-long names', () => {
    expect(normalizeCollectionName('  Reading   list ')).toBe('Reading   list');
    expect(collectionNameProblem('   ', collections, null)).toBe('Give the collection a name.');
    expect(collectionNameProblem(' reading LIST ', collections, null)).toBe('Another collection already uses that name.');
    expect(collectionNameProblem(' reading LIST ', collections, 'c1')).toBeNull();
    expect(collectionNameProblem('x'.repeat(101), collections, null)).toBe('Collection names are limited to 100 characters.');
  });

  it('keeps distinct existing members and never re-adds a removed source', () => {
    const exists = (id: string) => id === 'source-a' || id === 'source-b';
    expect(normalizeMembership(['source-b', 'source-a', 'source-b', 'gone'], exists)).toEqual(['source-b', 'source-a']);
    const many = Array.from({ length: 520 }, (_, index) => `source-${index}`);
    expect(normalizeMembership(many, () => true)).toHaveLength(500);
    expect(collectionsOfSource(collections, 'source-a').map(item => item.id)).toEqual(['c1']);
    expect(collectionsOfSource(collections, 'source-b')).toEqual([]);
  });
});

describe('highlights and evidence', () => {
  const text = 'Intro.\n\n41 of 80 participants returned.';
  const highlight = { id: 'h1', sourceId: 'source-a', sourceRevisionId: 'revision-a', start: 8, end: 29, note: 'Ask why', createdAt: '2026-11-02T00:00:00.000Z' };

  it('keeps highlights on their own revision and quotes them from saved text', () => {
    const highlights = [highlight, { ...highlight, id: 'h2', start: 0, end: 5 }, { ...highlight, id: 'h3', sourceRevisionId: 'revision-b' }];
    expect(highlightsFor(highlights, 'source-a', 'revision-a').map(item => item.id)).toEqual(['h2', 'h1']);
    expect(highlightQuote(text, highlight)).toBe('41 of 80 participants');
    expect(newerRevisionAvailable('revision-b', 'revision-a')).toBe(true);
    expect(newerRevisionAvailable('revision-a', 'revision-a')).toBe(false);
    expect(newerRevisionAvailable(null, 'revision-a')).toBe(false);
  });

  it('builds deduplicated evidence with the observed head and the reviewed range', () => {
    const research = entry({ text, method: 'retrieved' });
    const whole = evidenceFor(research, 'revision-a', null);
    const excerpt = evidenceFor(research, 'revision-a', { start: 8, end: 29 });
    expect(excerpt).toMatchObject({ sourceId: 'source-a', sourceRevisionId: 'revision-a', observedHeadId: 'revision-a', start: 8, end: 29, excerpt: '41 of 80 participants' });
    expect(excerpt.key).toBe(evidenceKey('revision-a', { start: 8, end: 29 }));
    expect(mergeEvidence([whole], excerpt)).toHaveLength(2);
    expect(mergeEvidence([whole, excerpt], excerpt)).toHaveLength(2);
    expect(staleEvidence([whole], () => 'revision-b')).toEqual([whole]);
    expect(staleEvidence([whole], () => 'revision-a')).toEqual([]);
    expect(projectItems([whole, excerpt])).toEqual([
      { sourceId: 'source-a', sourceRevisionId: 'revision-a', expectedHeadId: 'revision-a', selection: null },
      { sourceId: 'source-a', sourceRevisionId: 'revision-a', expectedHeadId: 'revision-a', selection: { start: 8, end: 29 } },
    ]);
  });

  it('labels what the app may claim for each capture method', () => {
    expect(claimLabel({ method: 'retrieved', coverage: 'extracted', reference: 'https://example.org' })).toBe('Extracted article');
    expect(claimLabel({ method: 'retrieved', coverage: 'partial', reference: 'https://example.org' })).toBe('Partial extraction');
    expect(claimLabel({ method: 'pasted', coverage: 'selection', reference: 'https://example.org' })).toBe('Pasted selection');
    expect(claimLabel({ method: 'none', coverage: null, reference: 'https://example.org' })).toBe('Reference link');
    expect(claimLabel({ method: 'none', coverage: null, reference: '' })).toBe('Saved note');
    expect(referenceHost('https://Example.org/report?id=7')).toBe('example.org');
    expect(referenceHost('')).toBeNull();
  });
});

const digest = 'a'.repeat(64);
const passages = [{ id: 'passage', ordinal: 0, start: 0, end: 20 }];
const extraction = {
  title: 'Field report', byline: 'A. Writer', date: '2026-11-01', finalUrl: 'https://example.org/report',
  retrievedAt: '2026-11-01T10:00:00.000Z', extractorVersion: '1', coverage: 'partial' as const, limitations: 'One section was omitted.',
};
const web = {
  method: 'retrieved' as const, metadataOrigin: 'publisher' as const, captureId: 'capture', savedAt: '2026-11-01T10:00:00.000Z',
  digest, passages, requestedUrl: 'https://example.org/report', selection: null, ...extraction,
};

const workspace = (patch: Partial<ResearchWorkspace> = {}): ResearchWorkspace => ({
  schemaVersion: 1, revision: 4,
  brand: { name: 'Brand', description: '', audience: '', tone: '', examples: '', avoid: '' },
  projects: [],
  sources: [
    { id: 'source-a', revisionId: 'revision-b' },
    { id: 'source-b', revisionId: 'revision-c' },
    { id: 'source-pending', revisionId: null },
  ],
  sourceRevisions: [
    { id: 'revision-a', sourceId: 'source-a', title: 'Field report', kind: 'research', text: 'Intro.\n\n41 of 80 participants returned.', reference: 'https://example.org/report', tags: ['study'], createdAt: '2026-11-01T10:00:00.000Z', web },
    { id: 'revision-b', sourceId: 'source-a', title: 'Field report', kind: 'research', text: 'Intro.\n\n39 of 80 participants returned.', reference: 'https://example.org/report', tags: ['study'], createdAt: '2026-11-08T10:00:00.000Z' },
    { id: 'revision-c', sourceId: 'source-b', title: 'Interview notes', kind: 'notes', text: 'Ask why the others left.', reference: '', tags: ['interview'], createdAt: '2026-11-05T09:00:00.000Z' },
  ],
  briefs: [], pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [],
  requests: [], proposals: [], messages: [], deliveries: [],
  ...patch,
});

describe('workspace research view', () => {
  it('lists usable current revisions and leaves pending uploads out of text results', () => {
    const entries = researchEntries(workspace());
    expect(entries.map(item => item.sourceId)).toEqual(['source-a', 'source-b']);
    expect(entries[0]?.revisionId).toBe('revision-b');
    expect(entries[0]?.method).toBe('none');
    expect(sourceHead(workspace(), 'source-a')).toBe('revision-b');
    expect(sourceHead(workspace(), 'source-pending')).toBeNull();
  });

  it('resolves an older revision as evidence without needing it to be the head', () => {
    const revision = workspace().sourceRevisions[0]!;
    const historical = entryOf(workspace(), revision);
    expect(historical).toMatchObject({ revisionId: 'revision-a', host: 'example.org', method: 'retrieved', coverage: 'partial', byline: 'A. Writer', limitations: 'One section was omitted.' });
    expect(newerRevisionAvailable(sourceHead(workspace(), 'source-a'), historical.revisionId)).toBe(true);
  });

  it('reuses a full link only when the project holds the observed head, otherwise links a snapshot', () => {
    const project = { id: 'project', name: 'Report', archived: false, sourceIds: ['source-a'], briefRevisionId: 'brief', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
    const current = workspace({ projects: [project] });
    const whole = evidenceFor(entryOf(current, current.sourceRevisions[1]!), 'revision-b', null);
    const excerpt = evidenceFor(entryOf(current, current.sourceRevisions[1]!), 'revision-b', { start: 0, end: 5 });
    const historical = evidenceFor(entryOf(current, current.sourceRevisions[0]!), 'revision-b', null);
    expect(linkSummary(current, 'project', [whole])).toEqual({ reused: 1, snapshots: 0, historical: 0 });
    expect(linkSummary(current, 'project', [excerpt])).toEqual({ reused: 0, snapshots: 1, historical: 0 });
    expect(linkSummary(current, 'project', [historical])).toEqual({ reused: 0, snapshots: 1, historical: 1 });
  });

  it('reads saved answer citations from the exact revision they cite', () => {
    const cited = workspace({
      messages: [
        { id: 'message', projectId: 'project', requestId: 'request', role: 'assistant', text: 'Compare the reports.', createdAt: '2026-11-09T00:00:00.000Z',
          citations: [{ sourceRevisionId: 'revision-a', passageId: 'passage', start: 8, end: 29 }, { sourceRevisionId: 'revision-b', passageId: null, start: 0, end: 5 }] },
      ],
    });
    const historical = citedAnswers(cited, 'source-a', 'revision-a');
    expect(historical).toHaveLength(1);
    expect(historical[0]).toMatchObject({ messageId: 'message', projectId: 'project', quote: '41 of 80 participants' });
    expect(historical[0]?.selection).toEqual({ start: 8, end: 29 });
    const current = citedAnswers(cited, 'source-a', 'revision-b');
    expect(current.map(item => item.quote)).toEqual(['Intro']);
    expect(citedAnswers(cited, 'source-b', 'revision-b')).toEqual([]);
  });
});

describe('research edit conflicts', () => {
  const collection = { id: 'c', name: 'Reports', sourceIds: ['a'] };
  const highlight = { id: 'h', sourceId: 'a', sourceRevisionId: 'r', start: 1, end: 4, note: 'Original', createdAt: '2026-10-01T00:00:00Z' };
  it('allows unrelated updates but rejects renamed, changed or deleted collections', () => {
    expect(researchEditIsCurrent(collection, { collections: [structuredClone(collection)] })).toBe(true);
    expect(researchEditIsCurrent(collection, { collections: [{ ...collection, name: 'Other' }] })).toBe(false);
    expect(researchEditIsCurrent(collection, { collections: [{ ...collection, sourceIds: ['a', 'b'] }] })).toBe(false);
    expect(researchEditIsCurrent(collection, {})).toBe(false);
  });
  it('rejects a concurrent private note edit or removal', () => {
    expect(researchEditIsCurrent(highlight, { highlights: [structuredClone(highlight)] })).toBe(true);
    expect(researchEditIsCurrent(highlight, { highlights: [{ ...highlight, note: 'Remote' }] })).toBe(false);
    expect(researchEditIsCurrent(highlight, { highlights: [] })).toBe(false);
  });
});
