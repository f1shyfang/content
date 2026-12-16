import type { Workspace, Context, Body } from "../../../shared/schemas/content";
export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export function currentContext(w: Workspace, projectId: string): Context {
  const project = w.projects.find((p) => p.id === projectId);
  if (!project) throw new Error("NOT_FOUND");
  return {
    briefRevisionId: project.briefRevisionId,
    sourceRevisionIds: project.sourceIds.map((id) => {
      const source = w.sources.find((s) => s.id === id);
      if (!source || !source.revisionId) throw new Error("NOT_FOUND");
      return source.revisionId;
    }),
  };
}
export function validFormat(body: Body): boolean {
  return (
    body.segments.length > 0 &&
    body.segments.every(
      (segment) =>
        segment.trim().length > 0 &&
        [...segment].length <= (body.channel === "x" ? 280 : 3000),
    )
  );
}
export function passageReviewValid(w: Workspace, context: Context, review: Workspace["reviews"][number]): boolean {
  const selected = review.supportingPassages ?? [];
  const keys = selected.map(item => `${item.sourceRevisionId}:${item.passageId}`);
  if (new Set(keys).size !== keys.length) return false;
  if (selected.some(item => !context.sourceRevisionIds.includes(item.sourceRevisionId) || !item.fidelity || !item.suitability || !w.sourceRevisions.some(rev => rev.id === item.sourceRevisionId && (rev.imported ?? rev.web)?.passages.some(p => p.id === item.passageId)))) return false;
  return context.sourceRevisionIds.every(id => !w.sourceRevisions.some(rev => rev.id === id && (rev.imported || rev.web)) || selected.some(item => item.sourceRevisionId === id));
}
export function approved(w: Workspace, pieceId: string): boolean {
  const piece = w.pieces.find((p) => p.id === pieceId);
  if (!piece || !w.projects.some((project) => project.id === piece.projectId && !project.archived)) return false;
  const revision = w.pieceRevisions.find(
    (r) => r.id === piece.revisionId && r.pieceId === piece.id,
  );
  if (!revision || !validFormat(revision.body)) return false;
  const context = currentContext(w, piece.projectId);
  const latest = [...w.reviews].reverse().find((r) => r.pieceId === piece.id);
  return (
    w.approvals.some(
      (a) =>
        a.pieceId === piece.id &&
        a.revisionId === piece.revisionId &&
        same(a.context, context) &&
        latest?.id === a.reviewId &&
        latest.revisionId === piece.revisionId &&
        same(latest.context, context) && passageReviewValid(w, context, latest),
    )
  );
}
export function ready(w: Workspace, pieceId: string): boolean {
  return approved(w, pieceId) && !w.publications.some(
    publication => publication.pieceId === pieceId && w.pieces.some(piece => piece.id === pieceId && piece.revisionId === publication.revisionId),
  );
}
