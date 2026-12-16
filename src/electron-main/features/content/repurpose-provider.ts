import { evidenceExcerpts } from './research-citations';
import { repurposeOriginal, repurposeStale } from '../../../shared/schemas/content';
import type { RepurposeSet, Workspace } from '../../../shared/schemas/content';
import { selectImportedMaterial } from './imported-snapshot';

type Revision = Workspace['sourceRevisions'][number];
type Selection = NonNullable<RepurposeSet['assistance']>['evidence'][number];

// Keep passage coordinates relative to the excerpt. Never send a capture URL,
// receipt, historical Idea excerpt, or the text outside the confirmed range.
function provenance(revision: Revision, range: Selection['range'], text: string) {
  const start = range?.start ?? 0,
    end = range?.end ?? revision.text.length;
  const { imported, web } = revision;
  const parent = web?.parent ?? revision.excerptOf ?? revision.provenance?.selection;
  const metadata = imported ? selectImportedMaterial(revision, range ? text : '', { start, end }).imported : null;
  let offset = 0;
  return {
    ...(metadata
      ? {
          imported: {
            origin: metadata.origin,
            coverage: metadata.coverage,
            limitations: metadata.limitations,
            passages: metadata.passages.map((p) => {
              const from = offset;
              offset += p.text.length + 2;
              return {
                id: p.id,
                start: from,
                end: from + p.text.length,
                page: p.page,
                startSeconds: p.startSeconds,
                endSeconds: p.endSeconds,
                speaker: p.speaker,
                uncertain: p.uncertain,
              };
            }),
          },
        }
      : {}),
    ...(web
      ? {
          web: {
            method: web.method,
            coverage: web.coverage,
            metadataOrigin: web.metadataOrigin,
            byline: web.byline,
            date: web.date,
            limitations: web.method === 'retrieved' ? web.limitations :
              web.method === 'browser' ? 'Browser selection only. Unverified page metadata.' : 'Creator supplied',
            passages: web.passages
              .filter((p) => p.start < end && p.end > start)
              .map((p) => ({
                ordinal: p.ordinal,
                start: Math.max(start, p.start) - start,
                end: Math.min(end, p.end) - start,
              })),
          },
        }
      : {}),
    ...(revision.provenance ? { ideaSnapshot: true } : {}),
    ...(parent ? { parentRange: { start: parent.start + start, end: parent.start + end } } : {}),
    selection: { start, end, excerpt: range !== null },
  };
}

export function repurposeInput(set: RepurposeSet, state: Workspace) {
  const assistance = set.assistance;
  const writing = repurposeOriginal(state, set.origin);
  if (!assistance || !writing || repurposeStale(state, set)) throw new Error('AI_UNAVAILABLE');
  const brief =
    assistance.includeBrief && set.context.briefRevisionId
      ? state.briefs.find((item) => item.id === set.context.briefRevisionId && item.projectId === set.projectId)
          ?.value
      : null;
  if (brief === undefined) throw new Error('AI_UNAVAILABLE');
  const evidence = assistance.evidence.map((item) => {
    const revision = state.sourceRevisions.find(
      (value) => value.id === item.revisionId && value.sourceId === item.sourceId,
    );
    const selected = repurposeOriginal(state, { kind: 'source', ...item })?.segments[0];
    if (!revision || !selected || !set.context.sourceRevisionIds.includes(revision.id))
      throw new Error('AI_UNAVAILABLE');
    return { revision, text: selected, metadata: provenance(revision, item.range, selected) };
  });
  const evidenceIndex = evidence.findIndex((item) => item.revision.id === set.origin.revisionId);
  if (set.origin.kind === 'source' && evidenceIndex < 0) throw new Error('AI_UNAVAILABLE');
  return {
    payload: {
      channel: set.value.body.channel,
      treatment: set.value.treatment,
      direction: set.value.direction,
      writing: set.origin.kind === 'source' ? { evidenceIndex } : writing,
      evidence: evidence.map(({ revision, text, metadata }) => ({
        title: revision.title,
        kind: revision.kind,
        text,
        ...metadata,
      })),
      brief,
      brand: assistance.brand,
    },
    sources: evidence.map(({ revision, text, metadata }) => ({
      sourceRevisionId: revision.id,
      excerpts: evidenceExcerpts(text),
      ...metadata,
    })),
    labels: evidence.map(({ revision }) => ({
      sourceRevisionId: revision.id,
      title: revision.title,
      kind: revision.kind,
    })),
  };
}
