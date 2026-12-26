import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { Session, ContentApi } from './session';
import { activePlan } from './calendar-model';
import { readyPieces } from './model';
import {
  applyTarget, beginSubmission, editDraft, finishSubmission, matchingPublications, newPublication,
  planChanged, possibleMatches, revisionLabel, submissionIssue, updatePiece,
} from './publication-model';
import type { PublicationDraft } from './publication-model';

type Props = {
  workspace: Workspace;
  project: Workspace['projects'][number];
  piece: Workspace['pieces'][number] | undefined;
  api: ContentApi;
  session: Session;
  deliveryTarget: { pieceId: string; revisionId: string; token: number } | null;
};

function SavedBody({ revision }: { revision: Workspace['pieceRevisions'][number] }) {
  return <div className="history-row">
    <strong>{revision.body.channel === 'x' ? 'X' : 'LinkedIn'} · {revisionLabel(revision)}</strong>
    {revision.body.segments.map((segment, index) =>
      <div key={index}>
        {revision.body.channel === 'x' && <small>Post {index + 1}</small>}
        <p className="preserve">{segment}</p>
      </div>
    )}
  </div>;
}

// The parent keys this form by account epoch and project. Keep the same map across piece and tab switches.
export function PublicationForm({ workspace, project, piece, api, session, deliveryTarget }: Props) {
  const [entries, setEntries] = useState(new Map<string, PublicationDraft>());
  const pending = useRef(new Set<string>());
  const activation = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!deliveryTarget || piece?.id !== deliveryTarget.pieceId || activation.current === deliveryTarget.token) return;
    activation.current = deliveryTarget.token;
    setEntries(current => updatePiece(current, deliveryTarget.pieceId, item => applyTarget(item, deliveryTarget.revisionId)));
  }, [deliveryTarget, piece?.id]);
  useEffect(() => {
    const members = new Set(workspace.pieces.filter(item => item.projectId === project.id).map(item => item.id));
    setEntries(current => {
      if (Array.from(current.keys()).every(id => members.has(id))) return current;
      return new Map([...current].filter(([id]) => members.has(id)));
    });
  }, [project.id, workspace.pieces]);

  if (!piece || piece.projectId !== project.id) return null;
  const pieceId = piece.id;
  const draft = entries.get(pieceId) ?? newPublication();
  const update = (change: (item: PublicationDraft) => PublicationDraft) => {
    setEntries(current => updatePiece(current, pieceId, change));
  };
  const { fields, status, requestedRevisionId } = draft;
  const heading = <h3 className="delivery-section" data-publication-heading tabIndex={-1}>Record publication for {piece.name}</h3>;
  if (status.kind === 'saved') {
    return <>{heading}
      <p role="status">Publication recorded. Record ID {status.id}</p>
      <button onClick={() => update(() => requestedRevisionId ? applyTarget(newPublication(), requestedRevisionId) : newPublication())}>
        Record another
      </button>
    </>;
  }

  const edit = (changes: Partial<typeof fields>) => update(item => editDraft(item, changes));
  const revisions = workspace.pieceRevisions.filter(item => item.pieceId === pieceId).reverse();
  const selected = revisions.find(item => item.id === fields.revisionId);
  const observed = revisions.find(item => item.id === requestedRevisionId);
  const differentSelection = !!requestedRevisionId && requestedRevisionId !== fields.revisionId;
  const staleTarget = requestedRevisionId && (piece.revisionId !== requestedRevisionId ||
    !readyPieces(workspace).some(item => item.id === pieceId));
  const needsReview = staleTarget && draft.reviewedAt !== workspace.revision;
  const plan = activePlan(workspace, pieceId);
  const association = plan ? { planId: plan.plan.id, expectedPlanVersionId: plan.version.id } : null;
  const stalePlan = planChanged(fields.plan, association);
  const issue = submissionIssue(fields, revisions.map(item => item.id), association);
  const duplicateIds = matchingPublications(workspace.publications, pieceId, fields).map(item => item.id).join(',');
  const repost = draft.repostConfirmed === duplicateIds;
  const matches = possibleMatches(draft, workspace.publications, pieceId, session.acceptedRead, session.blocked);
  const locked = status.kind !== 'editing';
  const disabled = locked || session.blocked || !!issue || differentSelection || !!needsReview || (!!duplicateIds && !repost);
  const submit = async () => {
    if (disabled || pending.current.has(pieceId)) return;
    const submitted = beginSubmission(draft, workspace.publications, session.acceptedRead);
    if (!submitted) return;
    pending.current.add(pieceId);
    update(() => submitted);
    const result = await session.mutateDetailed(() => api.recordPublication({ expectedRevision: workspace.revision, pieceId, ...fields }));
    update(current => {
      if (result.kind === 'acknowledged') {
        const id = result.receipt.id;
        return finishSubmission(current, submitted, id ? { kind: 'saved', id } : { kind: 'unknown', afterRead: session.acceptedRead });
      }
      return finishSubmission(current, submitted, result.kind === 'unknown'
        ? { kind: 'unknown', afterRead: result.afterRead }
        : { kind: 'editing', message: result.message });
    });
    pending.current.delete(pieceId);
  };

  return <>{heading}
    <p>This manual record saves the revision shown below. It does not verify or publish a live post.</p>
    {differentSelection && <div role="alert">
      <p>Ready opened a different revision. Your publication draft is unchanged.</p>
      {observed ? <SavedBody revision={observed} /> : <p>The requested revision is unavailable.</p>}
      <div className="button-row">
        <button disabled={locked || !observed} onClick={() => update(item => ({
          ...item, fields: { ...item.fields, revisionId: observed!.id }, dirty: true, repostConfirmed: null,
        }))}>Use requested revision</button>
        <button disabled={locked} onClick={() => update(item => ({ ...item, requestedRevisionId: null }))}>Keep my selection</button>
      </div>
    </div>}
    <label>Published revision<select disabled={locked || differentSelection} value={fields.revisionId}
      onChange={event => edit({ revisionId: event.target.value })}>
      <option value="">Choose revision</option>
      {revisions.map(item => <option key={item.id} value={item.id}>{revisionLabel(item)}</option>)}
    </select></label>
    {selected && <SavedBody revision={selected} />}
    {needsReview && !differentSelection && <div role="alert">
      <p>This revision is no longer ready. Check its saved wording and publication history before recording it.</p>
      <button disabled={!selected || locked} onClick={() => update(item => ({ ...item, reviewedAt: workspace.revision }))}>
        I reviewed this revision
      </button>
    </div>}
    <label>Publication date<input disabled={locked} type="date" value={fields.publishedAt}
      onChange={event => edit({ publishedAt: event.target.value })} /></label>
    <label>Publication URL<input disabled={locked} maxLength={2000} value={fields.reference}
      onChange={event => edit({ reference: event.target.value })} /></label>
    <label>Publication notes<textarea disabled={locked} maxLength={48000} value={fields.notes}
      onChange={event => edit({ notes: event.target.value })} /></label>
    {(association || fields.plan) && <label className="check">
      <input type="checkbox" disabled={locked} checked={!!fields.plan}
        onChange={event => edit({ plan: event.target.checked ? association : null })} />
      Associate with intended plan{plan && !stalePlan ? ` for ${plan.version.details.date}` : ''}
    </label>}
    {status.kind === 'editing' && <>
      {status.message && <p role="alert">{status.message}</p>}
      {issue && <p role={stalePlan ? 'alert' : 'status'}>{issue}</p>}
      {duplicateIds && <label className="check">
        <input type="checkbox" checked={repost} onChange={event => {
          const checked = event.currentTarget.checked;
          update(item => ({ ...item, repostConfirmed: checked ? duplicateIds : null }));
        }} /> A record already matches this revision, date and URL. Record an intentional repost.
      </label>}
    </>}
    {status.kind === 'pending' && <p role="status">Recording publication…</p>}
    {status.kind === 'unknown' && <div role="alert">
      <p>Publication outcome unknown. Your draft is retained. Check the history before deciding what to do.</p>
      {matches && <>
        {matches.length ? <><p>Possible new records</p>{matches.map(item =>
          <p key={item.id}>{item.publishedAt} · {item.reference} · {item.notes} · Record ID {item.id}</p>
        )}</> : <p>No matching new record appeared in the refreshed history.</p>}
        <div className="button-row">
          <button onClick={() => update(item => ({ ...item, repostConfirmed: null, status: { kind: 'editing', message: '' } }))}>Keep draft for review</button>
          <button onClick={() => update(newPublication)}>Discard draft after checking history</button>
        </div>
      </>}
    </div>}
    {status.kind !== 'pending' && (session.blocked || (status.kind === 'unknown' && !matches)) &&
      <button onClick={() => void session.refresh()}>Refresh publication history</button>}
    <button className="primary" disabled={disabled} onClick={() => void submit()}>Record publication</button>
  </>;
}
