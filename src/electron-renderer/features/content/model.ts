import type { Workspace } from '../../../shared/schemas/content';

type Context = Workspace['approvals'][number]['context'];
export function sameContext(left: Context, right: Context): boolean {
  return left.briefRevisionId === right.briefRevisionId && left.sourceRevisionIds.length === right.sourceRevisionIds.length && left.sourceRevisionIds.every((id, index) => id === right.sourceRevisionIds[index]);
}
export function currentApproval(workspace: Workspace, piece: Workspace['pieces'][number]): boolean {
    const project = workspace.projects.find(item => item.id === piece.projectId);
    if (!project || project.archived) return false;
    const body = workspace.pieceRevisions.find(item => item.id === piece.revisionId)?.body;
    if (!body || body.segments.some(segment => !segment.trim() || [...segment].length > (body.channel === 'x' ? 280 : 3000))) return false;
    const sourceRevisionIds = project.sourceIds.map(id => workspace.sources.find(source => source.id === id)?.revisionId);
    if (sourceRevisionIds.some(id => id === undefined)) return false;
    const current = { briefRevisionId: project.briefRevisionId, sourceRevisionIds: sourceRevisionIds.filter((id): id is string => id !== undefined) };
    const latestReview = workspace.reviews.slice().reverse().find(item => item.pieceId === piece.id);
    return workspace.approvals.some(approval => {
      if (approval.pieceId !== piece.id || approval.revisionId !== piece.revisionId || !sameContext(approval.context, current)) return false;
      const review = latestReview?.id === approval.reviewId ? latestReview : undefined;
      const selected = review?.supportingPassages ?? [];
      for (const id of current.sourceRevisionIds) {
        const revision = workspace.sourceRevisions.find(item => item.id === id);
        const evidence = revision?.imported ?? revision?.web;
        if (evidence && !selected.some(item => item.sourceRevisionId === id && item.fidelity && item.suitability &&
          evidence.passages.some(passage => passage.id === item.passageId))) return false;
      }
      return !!review && review.pieceId === piece.id && review.revisionId === piece.revisionId && sameContext(review.context, current) && Object.values(review.checks).every(Boolean) && !review.questions.some(item => item.blocking && !item.resolved);
    });
}
export function readyPieces(workspace: Workspace) {
  return workspace.pieces.filter(piece => currentApproval(workspace, piece) && !workspace.publications.some(item => item.pieceId === piece.id && item.revisionId === piece.revisionId));
}
export type Draft<T> = { value: T; dirty: boolean; saving: boolean };
export function editDraft<T>(draft: Draft<T>, value: T): Draft<T> { return { ...draft, value, dirty: true }; }
export function acknowledgeDraft<T>(draft: Draft<T>, submitted: T): Draft<T> {
  return { ...draft, saving: false, dirty: JSON.stringify(draft.value) !== JSON.stringify(submitted) };
}
export function acceptsSnapshot(currentEpoch: number | null, readEpoch: number, minimumRevision: number, snapshotRevision: number): boolean {
  return currentEpoch === readEpoch && snapshotRevision >= minimumRevision;
}
export function nextEpoch(current: number | null, incoming: number): number | null {
  return current === null || incoming > current ? incoming : current;
}

export function matchesUploadPrefix(bytes: Uint8Array, saved: string): boolean {
  if (saved.length > bytes.length) return false;
  for (let index = 0; index < saved.length; index++) if (saved.charCodeAt(index) !== bytes[index]) return false;
  return true;
}
export function importedSupportComplete(revisions: { id: string }[], selected: { sourceRevisionId: string; fidelity: boolean; suitability: boolean }[]): boolean {
  return revisions.every(revision => selected.some(item => item.sourceRevisionId === revision.id && item.fidelity && item.suitability)) && selected.every(item => item.fidelity && item.suitability);
}
