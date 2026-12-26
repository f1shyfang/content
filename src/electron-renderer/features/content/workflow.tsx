import { useEffect, useRef, useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { importedSupportComplete, sameContext } from './model';
import { DeliveryPackage } from './delivery-package';
import { PublicationForm } from './publication-form';
type Piece = Workspace['pieces'][number]; type Project = Workspace['projects'][number];
const emptyChecks = { accuracy:false, support:false, clarity:false, voice:false, takeaway:false, action:false, format:false };
export function ReviewPanel({ workspace, piece, api, session, dirty }: { workspace: Workspace; piece: Piece; api: ContentApi; session: Session; dirty: boolean }) {
 const prior = workspace.reviews.slice().reverse().find(item => item.pieceId === piece.id && item.revisionId === piece.revisionId);
 const [reviewDirty, setReviewDirty] = useState(false); const [reviewSaving, setReviewSaving] = useState(false); const version = useRef(0); const changed = () => { version.current++; setReviewDirty(true); };
 const [checks, setChecks] = useState(prior?.checks ?? emptyChecks); const [notes, setNotes] = useState(prior?.notes ?? ''); const [questions, setQuestions] = useState(prior?.questions ?? []); const [question, setQuestion] = useState(''); const [blocking, setBlocking] = useState(true);
 const [supportingPassages, setSupportingPassages] = useState((prior?.supportingPassages ?? []).filter(item => workspace.sources.some(source => source.revisionId === item.sourceRevisionId)));
 const project = workspace.projects.find(item => item.id === piece.projectId);
 const importedSources = (project?.sourceIds ?? []).map(id => workspace.sources.find(source => source.id === id)).map(source => workspace.sourceRevisions.find(revision => revision.id === source?.revisionId)).filter((revision): revision is NonNullable<typeof revision> => !!revision?.imported);
 const validPassages = new Set(importedSources.flatMap(revision => revision.imported!.passages.map(passage => `${revision.id}:${passage.id}`)));
 const supportKey = [...validPassages].join('|');
 useEffect(() => { const retained = supportingPassages.filter(item => validPassages.has(`${item.sourceRevisionId}:${item.passageId}`)); if (retained.length !== supportingPassages.length) { setSupportingPassages(retained); version.current++; setReviewDirty(true); } }, [supportKey]);
 const supportComplete = importedSupportComplete(importedSources, supportingPassages);
 const sourceRevisionIds = project?.sourceIds.map(id => workspace.sources.find(source => source.id === id)?.revisionId);
 const stale = !prior || !project || !sourceRevisionIds || !sameContext(prior.context, {
   briefRevisionId: project.briefRevisionId,
   sourceRevisionIds: sourceRevisionIds.filter((id): id is string => !!id),
 });
 const blockers = [
   dirty && 'Save the draft and brief before approval.',
   !Object.values(checks).every(Boolean) && 'Complete every review check.',
   questions.some(item => item.blocking && !item.resolved) && 'Resolve the blocking questions.',
   !supportComplete && 'Check fidelity and suitability for each selected passage and cover every imported source.',
   reviewDirty ? 'Save your review changes.' : stale && 'Save a review for the current revision and sources.',
 ].filter(Boolean);
 const approval = workspace.approvals.slice().reverse().find(item => item.pieceId === piece.id && item.revisionId === piece.revisionId);
 return <section className="writing-area"><h2 data-review-focus="review" tabIndex={-1}>Review {piece.name}</h2><p data-review-focus="evidence" tabIndex={-1}>Check the current wording against its sources. Internal notes stay out of delivery.</p><div className="review-checks">{(['accuracy','support','clarity','voice','takeaway','action','format'] as const).map(field => { const key = field; return <label className="review-check" key={key}><input type="checkbox" checked={checks[field]} onChange={event => (setChecks({ ...checks, [field]: event.target.checked }), changed())} />{({accuracy:'Accuracy',support:'Source support',clarity:'Clarity',voice:'Voice',takeaway:'Main takeaway',action:'Desired action',format:'Format'})[field]}</label>; })}</div>{importedSources.length > 0 && <><h3>Supporting imported passages</h3><p>Select at least one supporting passage for each linked imported source. Check fidelity against the original and whether it supports this piece. A statement in a source is not proof of its truth.</p>{importedSources.map(revision => <div key={revision.id}><strong>{revision.title}</strong><p>{revision.imported?.coverage} coverage. {revision.imported?.limitations}</p>{revision.imported?.passages.map((passage, index) => { const selected = supportingPassages.find(item => item.sourceRevisionId === revision.id && item.passageId === passage.id); const change = (field: 'fidelity' | 'suitability', checked: boolean) => { setSupportingPassages(previous => previous.map(item => item === selected ? { ...item, [field]:checked } : item)); changed(); }; return <div className="history-row" key={passage.id}><label className="check"><input type="checkbox" aria-label={`Use passage ${index + 1} from ${revision.title}`} checked={!!selected} onChange={event => { const checked = event.currentTarget.checked; setSupportingPassages(previous => checked ? [...previous, { sourceRevisionId:revision.id, passageId:passage.id, fidelity:false, suitability:false }] : previous.filter(item => item !== selected)); changed(); }} />{passage.startSeconds !== null ? `${passage.startSeconds}s · ` : ''}{passage.page !== null ? `Page ${passage.page} · ` : ''}{passage.speaker}{passage.uncertain ? ' · uncertain' : ''}</label><p className="preserve">{passage.text}</p>{selected && <><label className="check"><input type="checkbox" checked={selected.fidelity} onChange={event => change('fidelity', event.target.checked)} />Faithful to original</label><label className="check"><input type="checkbox" checked={selected.suitability} onChange={event => change('suitability', event.target.checked)} />Suitable support for this piece</label></>}</div>; })}</div>)}</>}<h3>Open questions</h3>{questions.map(item => <label className="review-check" key={item.id}><input type="checkbox" data-review-focus={item.blocking && !item.resolved ? "blocker" : undefined} checked={item.resolved} onChange={event => (setQuestions(questions.map(value => value.id === item.id ? { ...value, resolved: event.target.checked } : value)), changed())} />{item.text} <small>{item.blocking ? 'Blocking' : 'Optional'}</small></label>)}<label>Question<input value={question} onChange={event => setQuestion(event.target.value)} /></label><label className="check"><input type="checkbox" checked={blocking} onChange={event => setBlocking(event.target.checked)} /> Blocks approval</label><button onClick={() => { if (question.trim()) { setQuestions([...questions, { id: crypto.randomUUID(), text: question, blocking, resolved: false }]); changed(); setQuestion(''); } }}>Add question</button><label>Internal notes<textarea rows={4} value={notes} onChange={event => { setNotes(event.target.value); changed(); }} /></label>
 <div className="approval-actions">
   {blockers.length > 0 && <p className="approval-note">{blockers.join(' ')}</p>}
   <div className="button-row"><button disabled={reviewSaving} onClick={() => { const submitted = version.current; setReviewSaving(true); void session.mutate(expectedRevision => api.saveReview({ expectedRevision, pieceId: piece.id, checks, questions, notes, supportingPassages })).then(result => { setReviewSaving(false); if (result && version.current === submitted) setReviewDirty(false); }); }}>Save review</button><span>{reviewSaving ? 'Saving review' : reviewDirty ? 'Unsaved review' : stale ? 'Review needed' : 'Review saved'}</span><button className="primary" disabled={dirty || reviewDirty || reviewSaving || !supportComplete} onClick={() => void session.mutate(expectedRevision => api.approvePiece({ expectedRevision, pieceId: piece.id }))}>Approve revision</button></div></div><p>{approval ? `An approval exists for this revision from ${new Date(approval.createdAt).toLocaleString()}. Current context is checked when delivering.` : 'Approval applies to the exact saved revision and its reviewed context.'}</p></section>;
}
type DeliveryProps = {
  workspace: Workspace;
  project: Project;
  piece: Piece | undefined;
  api: ContentApi;
  session: Session;
  deliveryTarget: { pieceId: string; revisionId: string; token: number } | null;
};

export function DeliveryPanel(props: DeliveryProps) {
  const { workspace, project, api, session } = props;
  const scope = `${session.accountEpoch}:${project.id}`;
  return <section className="writing-area delivery">
    <DeliveryPackage key={`package:${scope}`} workspace={workspace} projectId={project.id} api={api} session={session} />
    <PublicationForm key={`form:${scope}`} {...props} />
    <PublicationHistory key={`history:${scope}`} workspace={workspace} project={project} api={api} session={session} />
  </section>;
}

function PublicationHistory({ workspace, project, api, session }: Pick<DeliveryProps, 'workspace' | 'project' | 'api' | 'session'>) {
 const [publicationId, setPublicationId] = useState('');
 const [learning, setLearning] = useState({ audienceQuestions:'', observations:'', results:'', interpretation:'', lesson:'', nextExperiment:'' });
 return <>
 <h3 className="delivery-section">Publication history & learning</h3>{workspace.publications.filter(item => workspace.pieces.some(value => value.projectId === project.id && value.id === item.pieceId)).map(item => <details key={item.id} data-publication-id={item.id}><summary>{item.publishedAt} · {workspace.pieces.find(value => value.id === item.pieceId)?.name}</summary><p className="preserve">{item.body.segments.join('\n\n')}</p><p>{item.reference}</p><button onClick={() => { setPublicationId(item.id); const previous = workspace.learnings.find(value => value.publicationId === item.id); setLearning(previous ?? { audienceQuestions:'', observations:'', results:'', interpretation:'', lesson:'', nextExperiment:'' }); }}>Add or edit learning</button></details>)}{publicationId && <><h3>Learning</h3><p>Separate what you observed from your interpretation.</p>{(['audienceQuestions','observations','results','interpretation','lesson','nextExperiment'] as const).map(field => <label key={field}>{({audienceQuestions:'Audience questions',observations:'Observations',results:'Results',interpretation:'Interpretation',lesson:'Lesson',nextExperiment:'Next experiment'})[field]}<textarea value={learning[field]} onChange={event => setLearning({ ...learning, [field]: event.target.value })} /></label>)}<button className="primary" onClick={() => void session.mutate(expectedRevision => api.saveLearning({ expectedRevision, value: { ...learning, publicationId } }))}>Save learning</button></>}</>;
}
