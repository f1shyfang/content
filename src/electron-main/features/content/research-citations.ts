import type { Workspace } from '../../../shared/schemas/content';

// Reviewed answer citations. Ranges are half-open UTF-16 offsets into the cited
// immutable source revision text; Main derives them from reviewer evidence only.
export type { ResearchCitation as Citation } from '../../../shared/schemas/content';
import type { ResearchCitation as Citation } from '../../../shared/schemas/content';
export type Evidence = { sourceRevisionId: string; excerptIndex: number };
type Revision = Workspace['sourceRevisions'][number];

/** Reviewer chunk size. Evidence chunking and citation ranges must stay identical. */
export const evidenceChunk = 4000;
/** Upper bound on citations attached to one saved answer. */
export const maxCitations = 300;

type Span = { start: number; end: number };

function chunks(text: string, passages?: Span[]): Span[] {
  const ranges: Span[] = [];
  for (const span of passages ?? [{ start: 0, end: text.length }]) {
    let start = span.start;
    while (start < span.end) {
      let end = Math.min(start + evidenceChunk, span.end);
      if (end < span.end && splitsPair(text, end)) end--;
      ranges.push({ start, end });
      start = end;
    }
  }
  return ranges;
}

export function evidenceExcerpts(text: string, passages?: Span[]) {
  if (!text) return [{ index: 0, text: "" }];
  return chunks(text, passages).map(({ start, end }, index) => ({ index, text: text.slice(start, end) }));
}

const lowSurrogate = (value: number) => value >= 0xdc00 && value <= 0xdfff;
// True when the offset falls between the two code units of one surrogate pair.
const splitsPair = (text: string, offset: number) => offset > 0 && offset < text.length && lowSurrogate(text.charCodeAt(offset));

function passageSpans(revision: Revision): Array<{ id: string; start: number; end: number }> {
  if (revision.web) return revision.web.passages.map(item => ({ id: item.id, start: item.start, end: item.end }));
  if (revision.imported) {
    let offset = 0;
    return revision.imported.passages.map(item => {
      const span = { id: item.id, start: offset, end: offset + item.text.length };
      offset = span.end + 2;
      return span;
    });
  }
  return [];
}

export function evidenceRange(revision: Revision, excerptIndex: number): Span | null {
  return chunks(revision.text, revision.web?.passages)[excerptIndex] ?? null;
}

export function validCitation(citation: Citation, revision: Revision): boolean {
  const { start, end } = citation;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > revision.text.length) return false;
  if (splitsPair(revision.text, start) || splitsPair(revision.text, end)) return false;
  if (citation.sourceRevisionId !== revision.id || !revision.text.slice(start, end).trim()) return false;
  if (citation.passageId === null) return !revision.imported && !revision.web;
  return passageSpans(revision).some(span => span.id === citation.passageId && span.start <= start && end <= span.end);
}

/** Keep only well-formed, unique citations in deterministic order. */
export function retainedCitations(revisions: readonly Revision[], citations: readonly Citation[]): Citation[] {
  const byId = new Map(revisions.map(item => [item.id, item]));
  const kept = new Map<string, Citation>();
  for (const citation of citations) {
    const revision = byId.get(citation.sourceRevisionId);
    if (!revision || !validCitation(citation, revision)) throw new Error("AI_UNGROUNDED");
    kept.set(citationKey(citation), citation);
  }
  if (kept.size > maxCitations) throw new Error("AI_UNGROUNDED");
  return [...kept.values()].sort(byRange);
}

/**
 * Clip each accepted reviewer excerpt to the passages it intersects. A revision
 * without passage metadata keeps the exact excerpt range and no passage ID.
 */
export function deriveCitations(revisions: readonly Revision[], evidence: readonly Evidence[]): Citation[] {
  const byId = new Map(revisions.map(item => [item.id, item]));
  const found: Citation[] = [];
  for (const entry of evidence) {
    const revision = byId.get(entry.sourceRevisionId);
    if (!revision) throw new Error("AI_UNGROUNDED");
    const range = evidenceRange(revision, entry.excerptIndex);
    if (!range) throw new Error("AI_UNGROUNDED");
    const spans = passageSpans(revision);
    if (!spans.length) {
      found.push({ sourceRevisionId: revision.id, passageId: null, start: range.start, end: range.end });
      continue;
    }
    for (const span of spans) {
      const start = Math.max(range.start, span.start), end = Math.min(range.end, span.end);
      if (start < end) found.push({ sourceRevisionId: revision.id, passageId: span.id, start, end });
    }
  }
  return retainedCitations(revisions, found);
}

/** Historical answers stay readable when a source is unlinked, never when a range is wrong. */
export function validMessageCitations(
  message: { role: 'user' | 'assistant'; text: string; citations?: Citation[] | undefined },
  revisions: readonly Revision[],
): boolean {
  const citations = message.citations;
  if (citations === undefined) return true;
  if (message.role !== 'assistant' || citations.length > maxCitations) return false;
  const byId = new Map(revisions.map(item => [item.id, item]));
  const keys = new Set<string>();
  for (const citation of citations) {
    const revision = byId.get(citation.sourceRevisionId);
    if (!revision || !validCitation(citation, revision)) return false;
    const key = citationKey(citation);
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

/**
 * Provider evidence for one selected revision. URLs, capture identifiers, digests,
 * private notes and Idea provenance stay on the device; only readable text,
 * locator metadata and coverage limits are sent.
 */
export function providerSource(revision: Revision) {
  const excerpt = !!revision.provenance || !!revision.web?.parent || (revision.web?.method === 'retrieved' && revision.web.selection !== null);
  return {
    sourceRevisionId: revision.id,
    title: revision.title,
    kind: revision.kind,
    text: revision.text,
    ...(revision.imported ? { imported: revision.imported } : {}),
    ...(revision.web ? { web: { method: revision.web.method, coverage: revision.web.coverage, limitations: revision.web.method === 'retrieved' ? revision.web.limitations : 'Creator supplied' } } : {}),
    ...(excerpt ? { selectedExcerpt: true } : {}),
  };
}

function citationKey(citation: Citation): string {
  return `${citation.sourceRevisionId}:${citation.passageId}:${citation.start}:${citation.end}`;
}

function byRange(a: Citation, b: Citation): number {
  return a.sourceRevisionId < b.sourceRevisionId ? -1 : a.sourceRevisionId > b.sourceRevisionId ? 1 : a.start - b.start || a.end - b.end;
}
