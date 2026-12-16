import type { Idea, Workspace } from '../../../shared/schemas/content';
import type { ContentHandlers } from './handlers';
import { selectedMaterial } from './research-material';

type CaptureIdeaWithSourceInput = Parameters<ContentHandlers['captureIdeaWithSource']>[0];
type IdeaReferenceInput = CaptureIdeaWithSourceInput | Parameters<ContentHandlers['linkIdeaSource']>[0];
type IdeaCapture = Parameters<ContentHandlers['captureIdea']>[0];

export function newIdea(capture: IdeaCapture, at: string): Omit<Idea, 'id' | 'sources'> {
  return {
    captureId: capture.captureId,
    captureTitle: capture.title,
    originalThought: capture.text,
    version: 0,
    value: {
      title: capture.title,
      notes: '',
      development: { audience: '', angle: '', benefit: '', takeaway: '', preferredFormat: '' },
      triage: 'captured',
      starred: false,
      tags: [],
    },
    archived: false,
    projectId: null,
    createdAt: at,
    updatedAt: at,
  };
}

// Resolve one reviewed passage of an immutable source revision for an idea reference.
export function ideaReference(w: Workspace, i: IdeaReferenceInput) {
  const source = w.sources.find((item) => item.id === i.sourceId);
  if (!source) throw new Error('NOT_FOUND');
  const revision = w.sourceRevisions.find((item) => item.id === i.sourceRevisionId && item.sourceId === source.id);
  if (!revision) throw new Error('NOT_FOUND');
  if (i.expectedHeadId !== undefined && source.revisionId !== i.expectedHeadId) throw new Error('CONFLICT');
  const material = selectedMaterial(revision, i.excerpt, i.selection);
  return {
    sourceId: source.id,
    sourceRevisionId: revision.id,
    title: revision.title,
    kind: revision.kind,
    sourceText: revision.text,
    reference: revision.reference,
    excerpt: i.excerpt,
    selection: material.selection,
  };
}

export function replayIdeaCapture(w: Workspace, i: CaptureIdeaWithSourceInput): { id: string } | undefined {
  const idea = (w.ideas ?? []).find((item) => item.captureId === i.captureId);
  if (!idea) return undefined;
  const [reference, ...rest] = idea.sources;
  const moved = i.selection !== undefined && (reference?.selection?.start !== i.selection.start || reference?.selection?.end !== i.selection.end);
  if (idea.originalThought !== i.text || idea.captureTitle !== i.title || rest.length ||
      reference?.sourceId !== i.sourceId || reference?.sourceRevisionId !== i.sourceRevisionId ||
      reference?.excerpt !== i.excerpt || moved) throw new Error('CONFLICT');
  return { id: idea.id };
}
