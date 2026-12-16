import type { Workspace, WebMetadata } from '../../../shared/schemas/content';
import { selectImportedMaterial } from './imported-snapshot';
import { clipped } from './web-material';

export type Revision = Workspace['sourceRevisions'][number];
export type Selection = { start: number; end: number };
export type SelectedMaterial = { text: string; selection: Selection; imported?: Revision['imported']; web?: WebMetadata };

export function splitsSurrogate(text: string, start: number, end: number): boolean {
  return [start, end].some(offset => offset > 0 && offset < text.length &&
    /[\uD800-\uDBFF]/.test(text.charAt(offset - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(offset)));
}

function copyPassages(web: WebMetadata, revision: Revision, range: Selection): WebMetadata {
  const { digest, passages } = clipped(revision.text, web.passages, range);
  const copy = { ...web, digest, passages, parent: {
    sourceId: revision.sourceId, sourceRevisionId: revision.id, start: range.start, end: range.end, parentDigest: web.digest,
  } };
  delete copy.receipt;
  return copy;
}

// Clip every dependent metadata set of a saved revision to one exact range.
export function selectedRange(revision: Revision, range: Selection): SelectedMaterial {
  if (!Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end)) throw new Error('INVALID_INPUT');
  if (range.start < 0 || range.end <= range.start || range.end > revision.text.length) throw new Error('INVALID_INPUT');
  const text = revision.text.slice(range.start, range.end);
  if (!text.trim() || splitsSurrogate(revision.text, range.start, range.end)) throw new Error('INVALID_INPUT');
  const imported = revision.imported ? selectImportedMaterial(revision, text, range).imported : undefined;
  const web = revision.web ? copyPassages(revision.web, revision, range) : undefined;
  return { text, selection: { start: range.start, end: range.end }, ...(imported ? { imported } : {}), ...(web ? { web } : {}) };
}

// Resolve one exact passage in a saved revision and clip every dependent metadata set to it.
export function selectedMaterial(revision: Revision, excerpt: string, selection?: Selection): SelectedMaterial {
  const text = revision.text;
  let range: Selection;
  if (excerpt) {
    const start = selection?.start ?? text.indexOf(excerpt);
    const end = selection?.end ?? start + excerpt.length;
    if (!excerpt.trim() || start < 0 || end <= start || end > text.length || text.slice(start, end) !== excerpt || (!selection && text.lastIndexOf(excerpt) !== start)) throw new Error('INVALID_INPUT');
    range = { start, end };
  } else {
    range = { start: 0, end: text.length };
    if (!text.trim() || (selection && (selection.start !== 0 || selection.end !== text.length))) throw new Error('INVALID_INPUT');
  }
  return selectedRange(revision, range);
}

