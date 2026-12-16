import { useEffect, useRef, useState } from 'react';
import type { Workspace, Change, Proposal, BriefValue, Body, WritingSelection as AssistanceRequestSelection, Request as AssistanceRequest } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { sameContext } from './model';
import { ThreadPicker, useChatNavigation } from './chat-navigation';
import { WritingMemoryControl, categoryLabels, memoryOutdated, memoryRefs, scopeLabels, useWritingPreview } from './writing-context';
import { RememberProposal } from './writing-memory';
type Project = Workspace['projects'][number]; type Piece = Workspace['pieces'][number];
const briefLabels = { audience:'Audience', purpose:'Purpose', takeaway:'Main takeaway', angle:'Angle', tone:'Tone', supportingMaterial:'Supporting material', desiredAction:'Desired action', excerpt:'Source excerpt', interpretation:'Interpretation', payoff:'Audience payoff' };
function ProposalCard({ proposal, request, workspace, project, stale, archived, api, session, retryWithoutMemory }: { archived: boolean; proposal: Proposal; request?: AssistanceRequest | undefined; workspace: Workspace; project: Project; stale: boolean; api: ContentApi; session: Session; retryWithoutMemory: (requestId: string) => void }) {
 const [draft, setEdited] = useState<Change>(proposal.change); const [editingRequested, setEditing] = useState(false); const [notice, setNotice] = useState(''); const [acknowledged, setAcknowledged] = useState(false);
 const edited = proposal.status === 'applied' ? proposal.appliedChange ?? proposal.change : draft; const canManage = proposal.status === 'open' && !archived; const editing = canManage && editingRequested;
 const memoryUsed = request ? memoryRefs(workspace, request) : []; const memoryChanged = !!request && memoryOutdated(workspace, request); const blocked = memoryChanged && !acknowledged;
 const appliedRevision = proposal.status === 'applied' ? proposal.resultingRevisionId : undefined;
 const targetPiece = workspace.pieces.find(value => value.id === proposal.target.pieceId);
 const originalPiece = workspace.pieceRevisions.find(value => value.id === proposal.target.revisionId && value.pieceId === proposal.target.pieceId);
 const originalBrief = workspace.briefs.find(value => value.id === proposal.context.briefRevisionId && value.projectId === proposal.target.projectId);
 const originalMissing = edited.kind === 'piece' && !originalPiece || edited.kind === 'brief' && !originalBrief;
 const apply = (editedChange: Change | null) => { void session.mutate(expectedRevision => api.applyProposal({ expectedRevision, expectedAccountEpoch: session.accountEpoch ?? -1, proposalId:proposal.id, editedChange, ...(memoryChanged ? { acknowledgeWritingChange: acknowledged } : {}) })).then(result => setNotice(result ? 'Applied.' : 'The proposal was not applied. Your edits are retained.')); };
 const dismiss = () => { void session.mutate(expectedRevision => api.dismissProposal({ expectedRevision, proposalId:proposal.id })).then(result => { if (!result) setNotice('The proposal could not be dismissed.'); }); };
 const bodyEditor = (body: Body, update: (body: Body) => void) => <><label>Channel<select disabled={!editing} value={body.channel} onChange={event => { const channel = event.target.value === 'x' ? 'x' : 'linkedin'; update({ channel, segments:channel === 'linkedin' ? [body.segments.join('\n\n')] : body.segments }); }}><option value="linkedin">LinkedIn</option><option value="x">X thread</option></select></label>{body.segments.map((segment, index) => <label key={index}>{body.channel === 'x' ? `Segment ${index + 1}` : 'Post text'}<textarea readOnly={!editing} value={segment} onChange={event => update({ ...body, segments:body.segments.map((item, i) => i === index ? event.target.value : item) })} /></label>)}{editing && body.channel === 'x' && <button onClick={() => update({ ...body, segments:[...body.segments, ''] })}>Add segment</button>}</>;
 const briefEditor = (value: BriefValue, update: (value: BriefValue) => void) => <>{(['audience','purpose','takeaway','angle','tone','supportingMaterial','desiredAction','excerpt','interpretation','payoff'] as const).map(field => <label key={field}>{briefLabels[field]}<textarea readOnly={!editing} value={value[field]} onChange={event => update({ ...value, [field]:event.target.value })} /></label>)}</>;
 return <div className="proposal"><strong>Proposal for {targetPiece?.name ?? project.name}</strong><p>{proposal.status}{stale ? ' · Context or target has changed' : ''}</p><p>{proposal.explanation}</p>
  {request && memoryUsed.length > 0 && <div className="writing-memory-used"><strong>Context used · Writing memory</strong><p>Sent with this draft. These instructions guide wording and structure; they do not support facts.</p><ul>{memoryUsed.map(item => <li key={item.id}>{item.state === 'sent' && item.preference ? `${item.preference.instruction} · ${categoryLabels[item.preference.category]} · ${scopeLabels[item.preference.scope]}` : item.state === 'changed' ? 'Changed since request' : 'No longer available'}</li>)}</ul><p>Supporting sources: {request.sourceRevisionIds.length} selected revisions. Brand, brief and drafts remain separate choices.</p>{memoryChanged && <p role="status">Writing preferences changed. Review and send again.</p>}{!archived && <button onClick={() => retryWithoutMemory(request.id)}>Try without memory</button>}</div>}
  {edited.kind === 'replaceText' && <><strong>Before</strong><p className="preserve">{edited.before}</p><label>After<textarea readOnly={!editing} value={edited.after} onChange={event => setEdited({ ...edited, after:event.target.value })} /></label></>}
  {edited.kind === 'brief' && <><h3>Before · saved brief</h3>{originalBrief ? <dl>{(['audience','purpose','takeaway','angle','tone','supportingMaterial','desiredAction','excerpt','interpretation','payoff'] as const).map(field => <div key={field}><dt>{briefLabels[field]}</dt><dd className="preserve">{originalBrief.value[field] || 'Not set'}</dd></div>)}</dl> : <p>The original brief is unavailable.</p>}<h3>After · proposed brief</h3>{briefEditor(edited.value, value => setEdited({ kind:'brief', value }))}</>}
  {edited.kind === 'createPiece' && <><label>Piece name<input readOnly={!editing} value={edited.name} onChange={event => setEdited({ ...edited, name:event.target.value })} /></label>{bodyEditor(edited.body, body => setEdited({ ...edited, body }))}</>}
  {edited.kind === 'piece' && <><h3>Before · saved piece</h3>{originalPiece ? <div><p>{originalPiece.body.channel === 'x' ? 'X thread' : 'LinkedIn post'}</p>{originalPiece.body.segments.map((segment, index) => <div key={index}><strong>{originalPiece.body.channel === 'x' ? `Segment ${index + 1}` : 'Post text'}</strong><p className="preserve">{segment || 'Empty'}</p></div>)}</div> : <p>The original piece revision is unavailable.</p>}<h3>After · proposed piece</h3>{bodyEditor(edited.body, body => setEdited({ kind:'piece', body }))}</>}
  {edited.kind === 'discussion' && <p className="preserve">{edited.text}</p>}
  {edited.kind === 'angles' && <>{edited.angles.map((angle, index) => <div className="angle-choice" key={index}>{(['angle','benefit','support','gaps'] as const).map(field => <label key={field}>{({ angle:'Angle', benefit:'Audience benefit', support:'Support', gaps:'Gaps' })[field]}<textarea readOnly={!editing} value={angle[field]} onChange={event => setEdited({ ...edited, angles:edited.angles.map((item, i) => i === index ? { ...item, [field]:event.target.value } : item) })} /></label>)}{canManage && <button disabled={stale || blocked || !angle.angle.trim() || !workspace.briefs.some(item => item.id === project.briefRevisionId)} onClick={() => { const current = workspace.briefs.find(item => item.id === project.briefRevisionId); if (current) apply({ kind:'brief', value:{ ...current.value, angle:angle.angle, payoff:angle.benefit, supportingMaterial:[current.value.supportingMaterial, angle.support && `Support: ${angle.support}`, angle.gaps && `Gaps: ${angle.gaps}`].filter(Boolean).join('\n\n') } }); }}>Use this angle</button>}</div>)}{canManage && <button onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit angles'}</button>}</>}
  {canManage && <><div className="button-row">{edited.kind !== 'angles' && edited.kind !== 'discussion' && <><button disabled={stale || originalMissing || blocked} onClick={() => apply(edited)}>Apply</button><button onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit'}</button></>}<button onClick={dismiss}>Dismiss</button></div>{stale && <p>Request an updated suggestion before applying.</p>}{memoryChanged && <label className="check"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} /> Apply anyway. This suggestion used writing preferences that changed since the request.</label>}{edited.kind === 'discussion' && <p>Ask a follow-up to request a change.</p>}</>}<p role="status">{notice}</p>
  {appliedRevision !== undefined && <RememberProposal workspace={workspace} project={project} api={api} session={session} proposal={{ ...proposal, resultingRevisionId: appliedRevision }} />}
 </div>;
}
type ChatProps = {
  workspace: Workspace;
  project: Project;
  piece?: Piece | undefined;
  selection?: { segment: number; start: number; end: number; text: string } | null;
  dirtyByPiece: Record<string, boolean>;
  briefDirty?: boolean;
  api: ContentApi;
  session: Session;
  fullPage?: boolean;
};

export function Chat(props: ChatProps) {
  const navigation = useChatNavigation();
  const thread = navigation.threadFor(props.workspace, props.project.id);
  return <ChatConversation key={thread.id} {...props} thread={thread} />;
}

function ChatConversation({ workspace, project, piece, selection = null, dirtyByPiece, briefDirty, api, session, fullPage, thread }: ChatProps & { thread: NonNullable<Workspace['chat']>['threads'][number] }) {
  const navigation = useChatNavigation();
  const prompt = navigation.prompts[thread.id] ?? '';
  const { purpose, channelOverride, targetId, memory } = navigation.contextFor(thread.id);
  const setPurpose = (value: AssistanceRequest['purpose']) => navigation.updateContext(thread.id, () => ({ purpose: value }));
  const setTargetId = (value: string) => navigation.updateContext(thread.id, () => ({ targetId: value }));
  const setChannelOverride = (value: 'linkedin' | 'x' | null) => navigation.updateContext(thread.id, () => ({ channelOverride: value }));
  const { excludedSources, researchSources, includeBrief, includeBrand, includeHistory, includeReview, includeDrafts } = navigation.contextFor(thread.id);
  const { writingExcluded, excludeMemory } = memory;
  const selected = (id: string) => researchSources ? researchSources.includes(id) : !excludedSources.includes(id);
  const submitting = navigation.submitting.has(thread.id);
  const [notice, setNotice] = useState('');
  const history = useRef<HTMLDivElement>(null);
  const pieces = workspace.pieces.filter(item => item.projectId === project.id);
  const target = fullPage ? pieces.find(item => item.id === targetId) : piece;
  const revision = workspace.pieceRevisions.find(item => item.id === target?.revisionId);
  const folder = workspace.chat?.folders.find(item => item.id === thread.folderId);
  const defaultChannel = folder?.channel ?? project.preferredFormat ?? 'linkedin';
  const channel = revision?.body.channel ?? channelOverride ?? defaultChannel;
  const memoryPurpose = !researchSources && (purpose === 'draft' || purpose === 'revise') ? purpose : null;
  const projectMemory = workspace.writingSettings?.find(item => item.projectId === project.id) ?? null;
  const permitted = session.account?.mode !== 'account' || session.account.writingAccountEnabled === true;
  const memoryEnabled = permitted && !!projectMemory?.enabled;
  const channelAmbiguous = !revision && channelOverride === null && !folder?.channel && !project.preferredFormat;
  const writingMemory = useWritingPreview({ api, session, projectId: project.id, purpose: channelAmbiguous || !permitted ? null : memoryPurpose, channel, excluded: writingExcluded, revision: projectMemory?.version ?? 0 });
  const memoryPreview = writingMemory.preview;
  const signature = memoryPreview ? JSON.stringify([memoryPreview.enabled, excludeMemory ? [] : memoryPreview.selected]) : null;
  const reviewed = useRef<{ key: string; signature: string } | null>(null);
  const previewKey = JSON.stringify([project.id, purpose, channel, excludeMemory, writingExcluded]);
  const [reviewAgain, setReviewAgain] = useState(false);
  useEffect(() => {
    if (!signature) return;
    if (reviewed.current?.key === previewKey && reviewed.current.signature !== signature && prompt.trim()) setReviewAgain(true);
    reviewed.current = { key: previewKey, signature };
  }, [signature, previewKey, prompt]);
  const memoryStale = memoryEnabled && memoryPreview !== null && memoryPreview.settingsVersion !== (projectMemory?.version ?? 0);
  const memoryBlocking = memoryPurpose !== null && memoryEnabled && !channelAmbiguous && (writingMemory.state !== 'ready' || memoryStale);
  const memoryChoice: AssistanceRequestSelection | null = memoryPurpose !== null && memoryEnabled && !channelAmbiguous && !memoryStale && memoryPreview !== null && memoryPreview.enabled
    ? { purpose: memoryPurpose, projectId: project.id, channel, settingsVersion: memoryPreview.settingsVersion, refs: excludeMemory ? [] : memoryPreview.selected }
    : null;
  const targeted = (purpose === 'revise' || purpose === 'chat') && selection !== null && !!target;
  const dirty = !!(target && dirtyByPiece[target.id]);
  const requests = workspace.requests.filter(item => item.target.projectId === project.id &&
    (item.threadId ?? project.id) === thread.id);
  const requestIds = new Set(requests.map(item => item.id));
  const messages = workspace.messages.filter(item => item.projectId === project.id && requestIds.has(item.requestId));
  const proposals = workspace.proposals.filter(item => item.target.projectId === project.id && requestIds.has(item.requestId));
  const proposalRequestIds = new Set(proposals.filter(item => item.change.kind !== 'discussion').map(item => item.requestId));
  const transcript = [
    ...messages.map(item => ({ kind: 'message' as const, item })),
    ...requests.filter(item => item.status !== 'completed').map(item => ({ kind: 'request' as const, item })),
    ...proposals.filter(item => item.change.kind !== 'discussion').map(item => ({ kind: 'proposal' as const, item })),
  ].sort((left, right) => left.item.createdAt.localeCompare(right.item.createdAt));
  const latestStatus = requests.at(-1)?.status;
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [messages.length, proposals.length, latestStatus]);

  const send = () => {
    if (submitting || thread.archived || !prompt.trim() || (purpose === 'revise' && !target) || dirty || memoryBlocking) return;
    if (reviewAgain && memoryPurpose) {
      setReviewAgain(false);
      setNotice('Writing preferences changed. Review and send again.');
      return;
    }
    if (!navigation.beginSend(thread.id)) return;
    let tooLarge = false;
    setNotice('Sending request');
    void session.mutate(async expectedRevision => {
      const result = await api.startAssistance({
        expectedRevision, projectId: project.id, threadId: thread.id, pieceId: target?.id ?? null,
        ...(target ? { expectedPieceRevisionId: target.revisionId } : {}),
        sourceIds: project.sourceIds.filter(selected),
        ...(researchSources ? { expectedAccountEpoch: session.accountEpoch ?? -1, expectedRevision: workspace.revision } : {}),
        ...(memoryChoice && session.accountEpoch !== null ? { expectedAccountEpoch: session.accountEpoch } : {}),
        includeBrief, includeBrand, includeHistory, includeReview, includeDrafts, purpose, prompt, channel,
        ...(memoryChoice ? { writingSelection: memoryChoice } : {}),
        selection: targeted ? selection : null,
      });
      tooLarge = !result.ok && result.error.code === 'LIMIT_EXCEEDED';
      return result;
    }).then(result => {
      if (result) {
        navigation.clearSentPrompt(thread.id, prompt);
        // A follow-up may already have its own choices when this send is acknowledged.
        navigation.updateContext(thread.id, current => ({
          includeDrafts: false,
          memory: current.memory === memory ? { writingExcluded: [], excludeMemory: false } : current.memory,
        }));
        setNotice('Request sent.');
      } else {
        setNotice(tooLarge && includeDrafts
          ? 'This request exceeds the size limit. Turn off Include all drafts and try again.'
          : 'Request was not acknowledged. Your message is retained. Check the workspace status.');
      }
    }).finally(() => navigation.finishSend(thread.id));
  };
  const retry = (requestId: string) => { void session.mutate(expectedRevision => api.retryAssistance({ expectedRevision, expectedAccountEpoch: session.accountEpoch ?? -1, requestId })); };
  const retryWithoutMemory = (requestId: string) => { void session.mutate(expectedRevision => api.retryAssistance({ expectedRevision, requestId, withoutMemory: true, ...(session.accountEpoch !== null ? { expectedAccountEpoch: session.accountEpoch } : {}) })); };
  const proposalContext = {
    briefRevisionId: project.briefRevisionId,
    sourceRevisionIds: project.sourceIds.map(id => workspace.sources.find(source => source.id === id)?.revisionId ?? ''),
  };
  return <section className="chat-panel" aria-label={fullPage ? thread.name : 'Assistant'}>
    <header className="chat-heading">
      <div><h2>{fullPage ? thread.name : 'Assistant'}</h2><small>{project.name}</small></div>
      {!fullPage && <button onClick={() => navigation.openFullChat(project.id)}>Open full chat</button>}
    </header>
    {!fullPage && <ThreadPicker workspace={workspace} projectId={project.id} />}
    <div className="chat-history" ref={history} role="region" aria-label="Conversation" tabIndex={0}>
      {messages.length === 0 && <p>Ask a question, explore angles, or request a draft.</p>}
      {transcript.map(({ kind, item }) => {
        if (kind === 'message') return <div className={`chat-message ${item.role}`} key={item.id}>
          <strong>{item.role === 'user' ? 'You' : 'Assistant'}</strong><p className="preserve">{item.text}</p>
          {item.citations?.map(citation => {
            const edition = workspace.sourceRevisions.find(source => source.id === citation.sourceRevisionId);
            if (!edition) return null;
            const { start, end } = citation;
            return <details key={edition.id + ':' + start + ':' + end}>
              <summary>{edition.title} · {new Date(edition.createdAt).toLocaleString()} · Open cited passage</summary>
              <blockquote className="preserve">{edition.text.slice(start, end)}</blockquote>
              <p>{edition.web?.finalUrl} · Revision {edition.id}</p>
              <p className="preserve">{edition.text.slice(0, start)}<mark>{edition.text.slice(start, end)}</mark>{edition.text.slice(end)}</p>
            </details>;
          })}
        </div>;
        if (kind === 'request') return <div className="request-row" key={item.id}>
          <div role="status"><strong>{item.purpose}</strong> · {item.status}{item.error && <p>{item.error}</p>}</div>
          {item.writingRevoked && <p role="status">Writing preferences changed. Review and send again.</p>}
          {(item.status === 'pending' || item.status === 'running') && <button onClick={() => void session.mutate(expectedRevision => api.stopAssistance({ expectedRevision, requestId: item.id }))}>Stop</button>}
          {!thread.archived && !item.writingRevoked && (item.status === 'failed' || item.status === 'stopped') && <button onClick={() => retry(item.id)}>Retry</button>}
          {!thread.archived && (item.status === 'failed' || item.status === 'stopped') && (item.writingRefs?.length ?? 0) > 0 && !proposalRequestIds.has(item.id) && <button onClick={() => retryWithoutMemory(item.id)}>Try without memory</button>}
        </div>;
        const targetPiece = workspace.pieces.find(value => value.id === item.target.pieceId);
        const stale = !!briefDirty || !!(targetPiece && dirtyByPiece[targetPiece.id]) ||
          !!targetPiece && targetPiece.revisionId !== item.target.revisionId || !sameContext(item.context, proposalContext);
        return <ProposalCard key={item.id} proposal={item} request={requests.find(value => value.id === item.requestId)} workspace={workspace} project={project} stale={stale} archived={thread.archived} api={api} session={session} retryWithoutMemory={retryWithoutMemory} />;
      })}
    </div>
    {thread.archived ? <p>Restore this thread to send another message.</p> : <form className="chat-composer" onSubmit={event => { event.preventDefault(); send(); }}>
      {researchSources && <p role="status">Research · {project.sourceIds.filter(selected).length} selected. Review context before sending.</p>}
      <details open={researchSources !== undefined}>
        <summary>Context for this request</summary>
        <p>Project: {project.name}<br />Piece: {target?.name ?? 'None selected'}</p>
        <label className="check"><input type="checkbox" checked={includeBrief} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeBrief: checked })); }} /> Brief</label>
        <label className="check"><input type="checkbox" checked={includeBrand} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeBrand: checked })); }} /> Brand</label>
        <label className="check"><input type="checkbox" checked={includeHistory} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeHistory: checked })); }} /> Recent conversation and proposals</label>
        <label className="check"><input type="checkbox" checked={includeReview} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeReview: checked })); }} /> Review state</label>
        <label className="check"><input type="checkbox" checked={includeDrafts} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeDrafts: checked })); }} /> Include all drafts ({pieces.length})</label>
        {project.sourceIds.map(id => {
          const source = workspace.sources.find(item => item.id === id);
          const sourceRevision = workspace.sourceRevisions.find(item => item.id === source?.revisionId);
          return <div key={id}><label className="check"><input type="checkbox" checked={selected(id)} onChange={event => {
            const checked = event.target.checked;
            navigation.updateContext(thread.id, ({ excludedSources: previous, researchSources: included }) => included ? ({
              researchSources: checked ? [...included, id] : included.filter(value => value !== id),
            }) : ({
              excludedSources: checked ? previous.filter(value => value !== id) : [...previous, id],
            }));
          }} />{sourceRevision?.title}{sourceRevision?.web && <span> · {sourceRevision.web.method === 'browser' ? 'Browser selection' : sourceRevision.web.method === 'pasted' ? 'Pasted selection' : sourceRevision.web.coverage === 'partial' ? 'Partial extraction' : 'Extracted article'} {sourceRevision.web.method === 'retrieved' && sourceRevision.web.limitations}</span>}</label>
            {selected(id) && sourceRevision && (researchSources || sourceRevision.web) && <details>
              <summary>Review evidence · {new Date(sourceRevision.createdAt).toLocaleString()}</summary>
              {sourceRevision.web && <p>{sourceRevision.web.method} · {sourceRevision.web.coverage} · {sourceRevision.web.byline}
                {sourceRevision.web.method === 'retrieved' && sourceRevision.web.limitations}</p>}
              <p className="preserve">{sourceRevision.text}</p>
            </details>}
          </div>;
        })}
      </details>
      {permitted && !researchSources && <WritingMemoryControl excludeAll={excludeMemory}
        onExcludeAll={value => navigation.updateContext(thread.id, current => ({ memory: { ...current.memory, excludeMemory: value } }))} purpose={memoryPurpose} preview={memoryPreview} state={writingMemory.state}
        stale={memoryStale || reviewAgain} channelAmbiguous={channelAmbiguous} onRefresh={writingMemory.refresh}
        onToggle={category => navigation.updateContext(thread.id, current => {
          const previous = current.memory.writingExcluded;
          const next = previous.includes(category) ? previous.filter(value => value !== category) : [...previous, category];
          return { memory: { ...current.memory, writingExcluded: next } };
        })} />}
      {targeted && <p className="preserve">Selected passage: {selection.text}</p>}
      {dirty && <p>Save your draft before requesting assistance on it.</p>}
      <div className="chat-composer-options">
        <label>Request type<select value={purpose} onChange={event => {
          const value = event.target.value;
          setPurpose(value === 'angles' || value === 'draft' || value === 'revise' ? value : 'chat');
        }}><option value="chat">Discuss</option><option value="angles">Find angles</option><option value="draft">Draft</option><option value="revise" disabled={!target}>Revise</option></select></label>
        {fullPage ? <label>Draft target<select value={targetId} onChange={event => setTargetId(event.target.value)}>
          <option value="">Whole project</option>{pieces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label> : target && <small>Draft target: {target.name}</small>}
        <label>Writing channel<select value={revision ? '' : channelOverride ?? ''} disabled={!!revision} onChange={event => setChannelOverride(event.target.value === 'x' ? 'x' : event.target.value === 'linkedin' ? 'linkedin' : null)}>
          <option value="">{revision ? channel === 'x' ? 'X' : 'LinkedIn' : `Default · ${defaultChannel === 'x' ? 'X' : 'LinkedIn'}`}</option><option value="linkedin">LinkedIn</option><option value="x">X</option>
        </select></label>
      </div>
      <label>Message<textarea value={prompt} onChange={event => navigation.editPrompt(thread.id, event.target.value)} rows={3} maxLength={48000} /></label>
      <button className="primary" disabled={submitting || !prompt.trim() || dirty || purpose === 'revise' && !target || memoryBlocking}>Send request</button>
      {memoryBlocking && <p>Writing memory is not ready. Review the selection before sending.</p>}
      <p role="status">{notice}</p>
    </form>}
  </section>;
}
