import type { Workspace } from '../../../shared/schemas/content';

type Publication = Workspace['publications'][number];
type Plan = { planId: string; expectedPlanVersionId: string };
type Fields = Pick<Publication, 'revisionId' | 'publishedAt' | 'reference' | 'notes'> & { plan: Plan | null };
type Result =
  | { kind: 'editing'; message: string }
  | { kind: 'saved'; id: string }
  | { kind: 'unknown'; afterRead: number };
type Submission = { previousIds: ReadonlySet<string>; afterRead: number };
type Status =
  | Exclude<Result, { kind: 'unknown' }>
  | ({ kind: 'pending' | 'unknown' } & Submission);
export type PublicationDraft = {
  fields: Fields;
  status: Status;
  // An explicit navigation request must not silently displace a local selection.
  requestedRevisionId: string | null;
  reviewedAt: number | null;
  repostConfirmed: string | null;
  dirty: boolean;
};

export function newPublication(): PublicationDraft {
  return {
    fields: { revisionId: '', publishedAt: '', reference: '', notes: '', plan: null },
    status: { kind: 'editing', message: '' },
    requestedRevisionId: null, reviewedAt: null, repostConfirmed: null, dirty: false,
  };
}

export function updatePiece(
  entries: Map<string, PublicationDraft>, pieceId: string, update: (previous: PublicationDraft) => PublicationDraft,
) {
  const current = entries.get(pieceId) ?? newPublication();
  const next = update(current);
  return next === current ? entries : new Map(entries).set(pieceId, next);
}

export function editDraft(draft: PublicationDraft, fields: Partial<Fields>): PublicationDraft {
  if (draft.status.kind !== 'editing') return draft;
  return {
    ...draft, fields: { ...draft.fields, ...fields }, dirty: true, repostConfirmed: null,
    status: { kind: 'editing', message: '' },
    ...(fields.revisionId === undefined ? {} : { requestedRevisionId: null, reviewedAt: null }),
  };
}

export function applyTarget(draft: PublicationDraft, revisionId: string): PublicationDraft {
  const retainSelection = draft.status.kind !== 'editing' || !!draft.fields.revisionId;
  return {
    ...draft, requestedRevisionId: revisionId, reviewedAt: null, repostConfirmed: null,
    fields: retainSelection ? draft.fields : { ...draft.fields, revisionId },
  };
}

export function revisionLabel(revision: { createdAt: string; id: string }) {
  return `${new Date(revision.createdAt).toLocaleString()} · ${revision.id.slice(-8)}`;
}

export function planChanged(selected: Plan | null, active: Plan | null) {
  return !!selected && (active?.planId !== selected.planId || active.expectedPlanVersionId !== selected.expectedPlanVersionId);
}

export function submissionIssue(fields: Fields, revisionIds: string[], active: Plan | null): string | null {
  if (planChanged(fields.plan, active)) return 'The selected plan changed. Uncheck the association, then select the current plan if you want to link it.';
  if (!revisionIds.includes(fields.revisionId)) return 'Choose a revision saved for this piece.';
  const date = new Date(fields.publishedAt);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== fields.publishedAt) return 'Enter a valid publication date.';
  if (fields.reference && !/^https?:\/\/[^\s]+$/.test(fields.reference)) return 'Use a URL starting with http:// or https://, or leave it blank.';
  return null;
}

export function matchingPublications(publications: Publication[], pieceId: string, fields: Fields) {
  return publications.filter(item => item.pieceId === pieceId && item.revisionId === fields.revisionId &&
    item.publishedAt === fields.publishedAt && item.reference === fields.reference);
}

export function beginSubmission(draft: PublicationDraft, publications: Publication[], afterRead: number): PublicationDraft | null {
  if (draft.status.kind !== 'editing') return null;
  return { ...draft, status: { kind: 'pending', previousIds: new Set(publications.map(item => item.id)), afterRead } };
}

export function finishSubmission(current: PublicationDraft, submitted: PublicationDraft, result: Result): PublicationDraft {
  if (current.status.kind !== 'pending' || current.status !== submitted.status) return current;
  if (result.kind === 'saved') return { ...newPublication(), status: result };
  if (result.kind === 'unknown') return { ...current, status: { ...current.status, ...result } };
  return { ...current, status: result };
}

// A matching record is evidence to inspect, never a substitute for an acknowledged receipt.
export function possibleMatches(
  draft: PublicationDraft, publications: Publication[], pieceId: string, acceptedRead: number, blocked: boolean,
) {
  const { status } = draft;
  if (status.kind !== 'unknown' || blocked || acceptedRead <= status.afterRead) return null;
  return matchingPublications(publications, pieceId, draft.fields).filter(item => !status.previousIds.has(item.id));
}
