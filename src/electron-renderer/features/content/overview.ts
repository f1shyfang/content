import type { Workspace } from '../../../shared/schemas/content';
import { readyPieces, sameContext } from './model';
import type { SuggestionTarget } from './project-navigation';

type Project = Workspace['projects'][number];
export type Suggestion = { status:string; action:string; target:SuggestionTarget };

export function projectNextAction(workspace: Workspace, project: Project): Suggestion {
  if (project.archived) return { status:'Archived', action:'Restore to continue', target:{ section:'Brief', focus:'restore' } };
  if (project.sourceIds.length === 0) return { status:'Getting started', action:'Add source material', target:{ section:'Sources', focus:'source' } };
  const brief = workspace.briefs.find(item => item.id === project.briefRevisionId);
  if (!brief?.value.angle.trim() || !brief.value.takeaway.trim()) return {
    status:'Finding direction', action:'Choose an angle and main takeaway',
    target:{ section:'Brief', focus:!brief?.value.angle.trim() ? 'angle' : 'takeaway' },
  };
  const pieces = workspace.pieces.filter(item => item.projectId === project.id);
  if (!pieces.length) return { status:'Brief in progress', action:'Add a piece to write', target:{ section:'Write', focus:'add' } };
  const ready = readyPieces(workspace).find(item => item.projectId === project.id);
  if (ready) return {
    status:'Ready to share', action:'Copy or export approved content',
    target:{ section:'Delivery', focus:'publication', pieceId:ready.id, revisionId:ready.revisionId },
  };
  const unpublished = pieces.filter(piece => !workspace.publications.some(item => item.pieceId === piece.id && item.revisionId === piece.revisionId));
  const first = unpublished[0];
  if (!first) {
    const publications = workspace.publications.filter(item => pieces.some(piece => piece.id === item.pieceId));
    const missing = publications.find(item => !workspace.learnings.some(learning => learning.publicationId === item.id));
    // At least one piece has a publication on its current revision.
    const publication = missing ?? publications[0]!;
    return {
      status:'Published', action:missing ? 'Add observations and a lesson' : 'Review your learning',
      target:{ section:'Delivery', focus:'history', pieceId:publication.pieceId, publicationId:publication.id },
    };
  }
  const blocking = unpublished.find(piece => {
    const review = workspace.reviews.slice().reverse().find(item => item.pieceId === piece.id);
    return review?.revisionId === piece.revisionId && review.questions.some(item => item.blocking && !item.resolved);
  });
  if (blocking) return {
    status:'Review blocked', action:'Resolve a blocking question',
    target:{ section:'Review', focus:'blocker', pieceId:blocking.id, revisionId:blocking.revisionId },
  };
  const unfinished = unpublished.find(piece => {
    const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId);
    return !revision || revision.body.segments.every(segment => !segment.trim());
  });
  if (unfinished) return {
    status:'Drafting', action:'Finish a draft',
    target:{ section:'Write', focus:'draft', pieceId:unfinished.id, revisionId:unfinished.revisionId },
  };
  const sourceRevisionIds = project.sourceIds.map(id => workspace.sources.find(item => item.id === id)?.revisionId);
  const current = { briefRevisionId:project.briefRevisionId, sourceRevisionIds:sourceRevisionIds.filter((id): id is string => id !== undefined) };
  const changed = unpublished.find(piece => {
    const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId);
    return sourceRevisionIds.some(id => id === undefined) || (revision && !sameContext(revision.context, current));
  });
  if (changed) return {
    status:'Context changed', action:'Review changed material',
    target:{ section:'Review', focus:'evidence', pieceId:changed.id, revisionId:changed.revisionId },
  };
  return {
    status:'Draft ready for review', action:'Review and approve a piece',
    target:{ section:'Review', focus:'review', pieceId:first.id, revisionId:first.revisionId },
  };
}
