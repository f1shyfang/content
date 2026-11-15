import type { Workspace } from '../../../shared/schemas/content';
import { readyPieces, sameContext } from './model';

type Project = Workspace['projects'][number];
export function projectNextAction(workspace: Workspace, project: Project): { status: string; action: string } {
  if (project.archived) return { status:'Archived', action:'Restore to continue' };
  if (project.sourceIds.length === 0) return { status:'Getting started', action:'Add source material' };
  const brief = workspace.briefs.find(item => item.id === project.briefRevisionId);
  if (!brief || !brief.value.angle.trim() || !brief.value.takeaway.trim()) return { status:'Finding direction', action:'Choose an angle and main takeaway' };
  const pieces = workspace.pieces.filter(item => item.projectId === project.id);
  if (!pieces.length) return { status:'Brief in progress', action:'Add a piece to write' };
  if (readyPieces(workspace).some(item => item.projectId === project.id)) return { status:'Ready to share', action:'Copy or export approved content' };
  const unpublished = pieces.filter(piece => !workspace.publications.some(item => item.pieceId === piece.id && item.revisionId === piece.revisionId));
  if (!unpublished.length) {
    const publications = workspace.publications.filter(item => pieces.some(piece => piece.id === item.pieceId));
    return publications.some(item => !workspace.learnings.some(learning => learning.publicationId === item.id)) ? { status:'Published', action:'Add observations and a lesson' } : { status:'Published', action:'Review your learning' };
  }
  const blocking = unpublished.some(piece => {
    const review = workspace.reviews.slice().reverse().find(item => item.pieceId === piece.id);
    return review?.revisionId === piece.revisionId && review.questions.some(item => item.blocking && !item.resolved);
  });
  if (blocking) return { status:'Review blocked', action:'Resolve a blocking question' };
  const unfinished = unpublished.some(piece => { const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId); return !revision || revision.body.segments.every(segment => !segment.trim()); });
  if (unfinished) return { status:'Drafting', action:'Finish a draft' };
  const sourceRevisionIds = project.sourceIds.map(id => workspace.sources.find(item => item.id === id)?.revisionId);
  const current = { briefRevisionId:project.briefRevisionId, sourceRevisionIds:sourceRevisionIds.filter((id): id is string => id !== undefined) };
  const changed = sourceRevisionIds.some(id => id === undefined) || unpublished.some(piece => { const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId); return revision && !sameContext(revision.context, current); });
  return changed ? { status:'Context changed', action:'Review changed material' } : { status:'Draft ready for review', action:'Review and approve a piece' };
}
