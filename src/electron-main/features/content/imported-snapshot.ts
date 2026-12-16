import type { ImportedRevision, Workspace } from '../../../shared/schemas/content';

type Revision = Workspace['sourceRevisions'][number];
type Selection = { start: number; end: number };

export function selectImportedMaterial(revision: Pick<Revision, 'text' | 'imported'>, excerpt: string, selection?: Selection): { text: string; imported: ImportedRevision; selection: Selection } {
  const imported = revision.imported;
  if (!imported || revision.text !== imported.passages.map(passage => passage.text).join('\n\n')) throw new Error('INVALID_INPUT');
  let start = 0, end = revision.text.length;
  if (excerpt) {
    start = selection?.start ?? revision.text.indexOf(excerpt);
    end = selection?.end ?? start + excerpt.length;
    if (!excerpt.trim() || start < 0 || end <= start || end > revision.text.length || revision.text.slice(start, end) !== excerpt || (!selection && revision.text.lastIndexOf(excerpt) !== start)) throw new Error('INVALID_INPUT');
  } else if (selection && (selection.start !== 0 || selection.end !== end)) throw new Error('INVALID_INPUT');
  const passages: ImportedRevision['passages'] = [];
  let offset = 0, first = -1, last = -1;
  for (const passage of imported.passages) {
    const from = Math.max(start, offset), to = Math.min(end, offset + passage.text.length);
    if (from < to) {
      if (first < 0) first = from;
      last = to;
      passages.push({ ...passage, text: revision.text.slice(from, to) });
    }
    offset += passage.text.length + 2;
  }
  const head = passages[0], tail = passages[passages.length - 1];
  if (!head || !tail) throw new Error('INVALID_INPUT');
  head.text = revision.text.slice(start, first) + head.text;
  tail.text += revision.text.slice(last, end);
  const text = revision.text.slice(start, end);
  if (passages.map(passage => passage.text).join('\n\n') !== text) throw new Error('INVALID_INPUT');
  return { text, imported: { ...imported, passages }, selection: { start, end } };
}

export function validImportedSources(workspace: Workspace): boolean {
  const sources = new Map(workspace.sources.map(source => [source.id, source]));
  const revisions = new Map(workspace.sourceRevisions.map(revision => [revision.id, revision]));
  const checked = new Set<string>();
  for (const revision of workspace.sourceRevisions) {
    const source = sources.get(revision.sourceId), imported = revision.imported;
    if (!source || (!imported && source.import)) return false;
    if (!imported) continue;
    if (new Set(imported.passages.map(passage => passage.id)).size !== imported.passages.length || revision.text !== imported.passages.map(passage => passage.text).join('\n\n')) return false;
    if (source.import) continue;
    const provenance = revision.provenance ?? (revision.excerptOf ? { ...revision.excerptOf, excerpt: revision.text, selection: revision.excerptOf } : undefined);
    if (!provenance || provenance.sourceRevisionId === revision.id) return false;
    const original = revisions.get(provenance.sourceRevisionId);
    // Materialized evidence remains usable when its historical original is unavailable.
    if (original) {
      if (original.sourceId !== provenance.sourceId || !original.imported) return false;
      try {
        const expected = selectImportedMaterial(original, provenance.excerpt, provenance.selection).imported;
        if (imported.runId !== expected.runId || imported.coverage !== expected.coverage || imported.limitations !== expected.limitations || imported.passages.length !== expected.passages.length || imported.passages.some((passage, index) => {
          const prior = expected.passages[index];
          return !prior || passage.id !== prior.id || passage.startSeconds !== prior.startSeconds || passage.endSeconds !== prior.endSeconds || passage.page !== prior.page || (imported.origin !== 'correction' && (passage.text !== prior.text || passage.speaker !== prior.speaker || passage.uncertain !== prior.uncertain));
        })) return false;
      } catch { return false; }
    }
    const path = new Set<string>();
    let current: Revision | undefined = revision;
    while (current?.provenance && !checked.has(current.id)) {
      if (path.has(current.id)) return false;
      path.add(current.id);
      current = revisions.get(current.provenance.sourceRevisionId);
    }
    for (const id of path) checked.add(id);
  }
  return true;
}
