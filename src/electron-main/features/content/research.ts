import { randomUUID } from 'node:crypto';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentHandlers } from './handlers';
import { selectedRange, splitsSurrogate } from './research-material';
import type { Revision, SelectedMaterial } from './research-material';

type ResearchCollection = NonNullable<Workspace["collections"]>[number];
type WebHighlight = NonNullable<Workspace["highlights"]>[number];
export const maxCollections = 100;
export const maxMembers = 500;
export const maxHighlights = 1000;
export const maxName = 100;
export const maxNote = 2000;

function requireValue<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('NOT_FOUND');
  return value;
}

export function ensureResearch(w: Workspace): { collections: ResearchCollection[]; highlights: WebHighlight[] } {
  w.collections ??= [];
  w.highlights ??= [];
  return { collections: w.collections, highlights: w.highlights };
}

export function validResearch(w: Workspace): boolean {
  const collections = w.collections ?? [], highlights = w.highlights ?? [];
  if (collections.length > maxCollections || highlights.length > maxHighlights) return false;
  if (new Set(collections.map((item) => item.id)).size !== collections.length) return false;
  if (new Set(highlights.map((item) => item.id)).size !== highlights.length) return false;
  const sources = new Set(w.sources.map((source) => source.id));
  const names = new Set<string>();
  for (const collection of collections) {
    if (!collection.name.trim() || collection.name !== collection.name.trim() || collection.name.length > maxName) return false;
    const folded = collection.name.toLowerCase();
    if (names.has(folded)) return false;
    names.add(folded);
    if (collection.sourceIds.length > maxMembers || new Set(collection.sourceIds).size !== collection.sourceIds.length) return false;
    if (collection.sourceIds.some((id) => !sources.has(id))) return false;
  }
  const revisions = new Map(w.sourceRevisions.map((revision) => [revision.id, revision]));
  const earlier = new Set<string>();
  for (const revision of w.sourceRevisions) {
    earlier.add(revision.id);
    const parent = revision.excerptOf;
    if (!parent) continue;
    const original = revisions.get(parent.sourceRevisionId);
    if (revision.web || revision.provenance || !original || original.web || !earlier.has(original.id) || original.sourceId !== parent.sourceId ||
      original.sourceId === revision.sourceId || !validRange(original.text, parent.start, parent.end) ||
      original.text.slice(parent.start, parent.end) !== revision.text || original.reference !== revision.reference ||
      original.kind !== revision.kind || !!original.imported !== !!revision.imported) return false;
  }
  for (const idea of w.ideas ?? []) {
    for (const ref of idea.sources) {
      const revision = revisions.get(ref.sourceRevisionId);
      if (ref.selection) {
        const { start, end } = ref.selection;
        if (!validRange(ref.sourceText, start, end) || ref.sourceText.slice(start, end) !== (ref.excerpt || ref.sourceText)) return false;
      }
      if (revision?.web && (!ref.selection || revision.sourceId !== ref.sourceId || revision.text !== ref.sourceText ||
          revision.reference !== ref.reference || revision.title !== ref.title || revision.kind !== ref.kind)) return false;
    }
  }
  for (const highlight of highlights) {
    const revision = revisions.get(highlight.sourceRevisionId);
    if (!revision || revision.sourceId !== highlight.sourceId) return false;
    if (!validRange(revision.text, highlight.start, highlight.end)) return false;
    if (highlight.note.length > maxNote) return false;

  }
  return true;
}

function validRange(text: string, start: number, end: number): boolean {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return false;
  if (start < 0 || end <= start || end > text.length) return false;
  if (!text.slice(start, end).trim()) return false;
  // A highlight range may not begin or end inside a surrogate pair.
  return !splitsSurrogate(text, start, end);
}

function requireRevision(w: Workspace, sourceId: string, revisionId: string): Revision {
  const revision = w.sourceRevisions.find((item) => item.id === revisionId && item.sourceId === sourceId);
  if (!revision) throw new Error('NOT_FOUND');
  return revision;
}

export function saveCollection(w: Workspace, i: Parameters<ContentHandlers["saveResearchCollection"]>[0]): string {
  const name = i.name.trim();
  if (!name || name.length > maxName) throw new Error('INVALID_INPUT');
  if (i.sourceIds.length > maxMembers) throw new Error('LIMIT_EXCEEDED');
  if (new Set(i.sourceIds).size !== i.sourceIds.length) throw new Error('INVALID_INPUT');
  const sources = new Set(w.sources.map((source) => source.id));
  if (i.sourceIds.some((id) => !sources.has(id))) throw new Error('NOT_FOUND');
  const { collections } = ensureResearch(w);
  const folded = name.toLowerCase();
  if (collections.some((collection) => collection.id !== i.collectionId && collection.name.toLowerCase() === folded)) throw new Error('CONFLICT');
  if (i.collectionId === null) {
    if (collections.length >= maxCollections) throw new Error('LIMIT_EXCEEDED');
    const id = randomUUID();
    collections.push({ id, name, sourceIds: [...i.sourceIds] });
    return id;
  }
  const collection = requireValue(collections.find((item) => item.id === i.collectionId));
  collection.name = name;
  collection.sourceIds = [...i.sourceIds];
  return collection.id;
}

export function removeCollection(w: Workspace, i: Parameters<ContentHandlers["removeResearchCollection"]>[0]): string {
  const { collections } = ensureResearch(w);
  const collection = requireValue(collections.find((item) => item.id === i.collectionId));
  w.collections = collections.filter((item) => item.id !== collection.id);
  return collection.id;
}

export function saveHighlight(w: Workspace, i: Parameters<ContentHandlers["saveWebHighlight"]>[0], at: string): string {
  const revision = requireRevision(w, i.sourceId, i.sourceRevisionId);
  if (!validRange(revision.text, i.start, i.end) || i.note.length > maxNote) throw new Error('INVALID_INPUT');
  const { highlights } = ensureResearch(w);
  if (i.highlightId === null) {
    if (highlights.length >= maxHighlights) throw new Error('LIMIT_EXCEEDED');
    const id = randomUUID();
    highlights.push({ id, sourceId: revision.sourceId, sourceRevisionId: revision.id, start: i.start, end: i.end, note: i.note, createdAt: at });
    return id;
  }
  const highlight = requireValue(highlights.find((item) => item.id === i.highlightId));
  // An existing highlight keeps its revision; only its private note may change.
  if (highlight.sourceId !== revision.sourceId || highlight.sourceRevisionId !== revision.id) throw new Error('CONFLICT');
  if (highlight.start !== i.start || highlight.end !== i.end) throw new Error('CONFLICT');
  highlight.note = i.note;
  return highlight.id;
}

export function removeHighlight(w: Workspace, i: Parameters<ContentHandlers["removeWebHighlight"]>[0]): string {
  const { highlights } = ensureResearch(w);
  const highlight = requireValue(highlights.find((item) => item.id === i.highlightId));
  w.highlights = highlights.filter((item) => item.id !== highlight.id);
  return highlight.id;
}

type Planned = { sourceRevisionId: string; sourceId: string; material: SelectedMaterial | undefined; kind: Revision['kind']; title: string; reference: string; tags: string[] };

export function addSelectionToProject(w: Workspace, i: Parameters<ContentHandlers["addResearchToProject"]>[0], at: string): { projectId: string; sourceIds: string[]; changed: boolean } {
  const project = w.projects.find((item) => item.id === i.projectId);
  if (!project) throw new Error('NOT_FOUND');
  if (project.archived) throw new Error('CONFLICT');
  if (!i.items.length || i.items.length > 100) throw new Error('INVALID_INPUT');
  if (new Set(i.items.map(item => JSON.stringify([item.sourceRevisionId, item.selection?.start, item.selection?.end]))).size !== i.items.length) throw new Error('INVALID_INPUT');
  const planned: Planned[] = i.items.map((item) => {
    const source = w.sources.find((candidate) => candidate.id === item.sourceId);
    if (!source) throw new Error('NOT_FOUND');
    if (source.revisionId === null || source.revisionId !== item.expectedHeadId) throw new Error('CONFLICT');
    const revision = requireRevision(w, item.sourceId, item.sourceRevisionId);
    const selection = item.selection;
    const whole = selection === null;
    if (selection === null && item.sourceRevisionId !== item.expectedHeadId) throw new Error('CONFLICT');
    return {
      sourceId: source.id, sourceRevisionId: revision.id,
      material: whole ? undefined : selectedRange(revision, selection),
      kind: revision.kind,
      title: revision.title,
      reference: revision.reference,
      tags: revision.tags,
    };
  });
  const linked = new Set(project.sourceIds);
  const sourceIds: string[] = [];
  for (const item of planned) {
    const material = item.material;
    if (!material) {
      linked.add(item.sourceId);
      sourceIds.push(item.sourceId);
      continue;
    }
    const existing = w.sourceRevisions.find(revision => {
      const parent = revision.web?.parent ?? revision.excerptOf;
      return parent?.sourceRevisionId === item.sourceRevisionId && parent.start === material.selection.start &&
        parent.end === material.selection.end && linked.has(revision.sourceId) &&
        w.sources.some(source => source.id === revision.sourceId && source.revisionId === revision.id);
    });
    if (existing) {
      sourceIds.push(existing.sourceId);
      continue;
    }
    const id = randomUUID(), revisionId = randomUUID();
    const revision: Revision = {
      id: revisionId,
      sourceId: id,
      title: ("Excerpt · " + item.title).slice(0, 500),
      kind: item.kind,
      text: material.text,
      reference: item.reference,
      tags: item.tags,
      createdAt: at,
      ...(material.imported ? { imported: material.imported } : {}),
      ...(material.web ? { web: material.web } : { excerptOf: { sourceId: item.sourceId, sourceRevisionId: item.sourceRevisionId, ...material.selection } }),
    };
    w.sources.push({ id, revisionId });
    w.sourceRevisions.push(revision);
    linked.add(id);
    sourceIds.push(id);
  }
  if (linked.size > 100) throw new Error('LIMIT_EXCEEDED');
  const changed = linked.size !== project.sourceIds.length;
  if (changed) {
    project.sourceIds = [...linked];
    project.updatedAt = at;
  }
  return { projectId: project.id, sourceIds, changed };
}
