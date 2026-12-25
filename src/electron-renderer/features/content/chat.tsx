import { useRef, useState } from 'react';
import { ChatIcon } from './chat-icon';
import { ChatMessage, Transcript, useChatScroll } from './chat-transcript';
import type { Workspace, Change, Proposal, BriefValue, Body } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { sameContext } from './model';
import { ThreadPicker, useChatNavigation } from './chat-navigation';
type Project = Workspace['projects'][number]; type Piece = Workspace['pieces'][number];
const briefLabels = { audience:'Audience', purpose:'Purpose', takeaway:'Main takeaway', angle:'Angle', tone:'Tone', supportingMaterial:'Supporting material', desiredAction:'Desired action', excerpt:'Source excerpt', interpretation:'Interpretation', payoff:'Audience payoff' };
function ProposalCard({ proposal, reply, workspace, project, stale, archived, api, session }: { reply: string | undefined; archived: boolean; proposal: Proposal; workspace: Workspace; project: Project; stale: boolean; api: ContentApi; session: Session }) {
 const [draft, setEdited] = useState<Change>(proposal.change); const [editingRequested, setEditing] = useState(false); const [notice, setNotice] = useState('');
 const edited = proposal.status === 'applied' ? proposal.appliedChange ?? proposal.change : draft; const canManage = proposal.status === 'open' && !archived; const editing = canManage && editingRequested;
 const targetPiece = workspace.pieces.find(value => value.id === proposal.target.pieceId);
 const originalPiece = workspace.pieceRevisions.find(value => value.id === proposal.target.revisionId && value.pieceId === proposal.target.pieceId);
 const originalBrief = workspace.briefs.find(value => value.id === proposal.context.briefRevisionId && value.projectId === proposal.target.projectId);
 const originalMissing = edited.kind === 'piece' && !originalPiece || edited.kind === 'brief' && !originalBrief;
 const apply = (editedChange: Change | null) => { void session.mutate(expectedRevision => api.applyProposal({ expectedRevision, proposalId:proposal.id, editedChange })).then(result => setNotice(result ? 'Applied.' : 'The proposal was not applied. Your edits are retained.')); };
 const dismiss = () => { void session.mutate(expectedRevision => api.dismissProposal({ expectedRevision, proposalId:proposal.id })).then(result => { if (!result) setNotice('The proposal could not be dismissed.'); }); };
 const bodyEditor = (body: Body, update: (body: Body) => void) => <><label>Channel<select disabled={!editing} value={body.channel} onChange={event => { const channel = event.target.value === 'x' ? 'x' : 'linkedin'; update({ channel, segments:channel === 'linkedin' ? [body.segments.join('\n\n')] : body.segments }); }}><option value="linkedin">LinkedIn</option><option value="x">X thread</option></select></label>{body.segments.map((segment, index) => <label key={index}>{body.channel === 'x' ? `Segment ${index + 1}` : 'Post text'}<textarea readOnly={!editing} value={segment} onChange={event => update({ ...body, segments:body.segments.map((item, i) => i === index ? event.target.value : item) })} /></label>)}{editing && body.channel === 'x' && <button onClick={() => update({ ...body, segments:[...body.segments, ''] })}>Add segment</button>}</>;
 const briefEditor = (value: BriefValue, update: (value: BriefValue) => void) => <>{(['audience','purpose','takeaway','angle','tone','supportingMaterial','desiredAction','excerpt','interpretation','payoff'] as const).map(field => <label key={field}>{briefLabels[field]}<textarea readOnly={!editing} value={value[field]} onChange={event => update({ ...value, [field]:event.target.value })} /></label>)}</>;
 return <div className="proposal"><strong>Proposal for {targetPiece?.name ?? project.name}</strong><p>{proposal.status}{stale ? ' · Context or target has changed' : ''}</p>
  {proposal.explanation && proposal.explanation !== reply && <p>{proposal.explanation}</p>}
  {edited.kind === 'replaceText' && <><strong>Before</strong><p className="preserve">{edited.before}</p><label>After<textarea readOnly={!editing} value={edited.after} onChange={event => setEdited({ ...edited, after:event.target.value })} /></label></>}
  {edited.kind === 'brief' && <><h3>Before · saved brief</h3>{originalBrief ? <dl>{(['audience','purpose','takeaway','angle','tone','supportingMaterial','desiredAction','excerpt','interpretation','payoff'] as const).map(field => <div key={field}><dt>{briefLabels[field]}</dt><dd className="preserve">{originalBrief.value[field] || 'Not set'}</dd></div>)}</dl> : <p>The original brief is unavailable.</p>}<h3>After · proposed brief</h3>{briefEditor(edited.value, value => setEdited({ kind:'brief', value }))}</>}
  {edited.kind === 'createPiece' && <><label>Piece name<input readOnly={!editing} value={edited.name} onChange={event => setEdited({ ...edited, name:event.target.value })} /></label>{bodyEditor(edited.body, body => setEdited({ ...edited, body }))}</>}
  {edited.kind === 'piece' && <><h3>Before · saved piece</h3>{originalPiece ? <div><p>{originalPiece.body.channel === 'x' ? 'X thread' : 'LinkedIn post'}</p>{originalPiece.body.segments.map((segment, index) => <div key={index}><strong>{originalPiece.body.channel === 'x' ? `Segment ${index + 1}` : 'Post text'}</strong><p className="preserve">{segment || 'Empty'}</p></div>)}</div> : <p>The original piece revision is unavailable.</p>}<h3>After · proposed piece</h3>{bodyEditor(edited.body, body => setEdited({ kind:'piece', body }))}</>}
  {edited.kind === 'discussion' && <p className="preserve">{edited.text}</p>}
  {edited.kind === 'angles' && <>{edited.angles.map((angle, index) => <div className="angle-choice" key={index}>{(['angle','benefit','support','gaps'] as const).map(field => <label key={field}>{({ angle:'Angle', benefit:'Audience benefit', support:'Support', gaps:'Gaps' })[field]}<textarea readOnly={!editing} value={angle[field]} onChange={event => setEdited({ ...edited, angles:edited.angles.map((item, i) => i === index ? { ...item, [field]:event.target.value } : item) })} /></label>)}{canManage && <button disabled={stale || !angle.angle.trim() || !workspace.briefs.some(item => item.id === project.briefRevisionId)} onClick={() => { const current = workspace.briefs.find(item => item.id === project.briefRevisionId); if (current) apply({ kind:'brief', value:{ ...current.value, angle:angle.angle, payoff:angle.benefit, supportingMaterial:[current.value.supportingMaterial, angle.support && `Support: ${angle.support}`, angle.gaps && `Gaps: ${angle.gaps}`].filter(Boolean).join('\n\n') } }); }}>Use this angle</button>}</div>)}{canManage && <button onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit angles'}</button>}</>}
  {canManage && <><div className="button-row">{edited.kind !== 'angles' && edited.kind !== 'discussion' && <><button disabled={stale || originalMissing} onClick={() => apply(edited)}>Apply</button><button onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit'}</button></>}<button onClick={dismiss}>Dismiss</button></div>{stale && <p>Request an updated suggestion before applying.</p>}{edited.kind === 'discussion' && <p>Ask a follow-up to request a change.</p>}</>}<p role="status">{notice}</p>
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

const suggestions = [
  { icon: 'discuss', label: 'Explore the brief', purpose: 'chat', text: 'What questions should I answer to strengthen this brief?' },
  { icon: 'angles', label: 'Find angles', purpose: 'angles', text: 'Suggest three distinct angles based on the selected sources.' },
  { icon: 'write', label: 'Start a draft', purpose: 'draft', text: 'Write a first draft using the brief and selected sources.' },
] as const;

export function sendKey(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode' | 'repeat'>) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && !event.repeat;
}

export function Chat(props: ChatProps) {
  const navigation = useChatNavigation();
  const thread = navigation.threadFor(props.workspace, props.project.id);
  return <ChatConversation key={thread.id} {...props} thread={thread} />;
}

function ChatConversation({ workspace, project, piece, selection = null, dirtyByPiece, briefDirty, api, session, fullPage, thread }: ChatProps & { thread: NonNullable<Workspace['chat']>['threads'][number] }) {
  const navigation = useChatNavigation();
  const prompt = navigation.prompts[thread.id] ?? '';
  const context = navigation.contextFor(thread.id);
  const { purpose, targetId, channelOverride, excludedSources, includeBrief, includeBrand, includeHistory, includeReview, includeDrafts } = context;
  const submitting = navigation.submitting.has(thread.id);
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const scroll = useChatScroll();
  const pieces = workspace.pieces.filter(item => item.projectId === project.id);
  const target = fullPage ? pieces.find(item => item.id === targetId) : piece;
  const revision = workspace.pieceRevisions.find(item => item.id === target?.revisionId);
  const folder = workspace.chat?.folders.find(item => item.id === thread.folderId);
  const defaultChannel = folder?.channel ?? project.preferredFormat ?? 'linkedin';
  const channel = revision?.body.channel ?? channelOverride ?? defaultChannel;
  const targeted = (purpose === 'revise' || purpose === 'chat') && selection !== null && !!target;
  const dirty = !!(target && dirtyByPiece[target.id]);
  const requests = workspace.requests.filter(item => item.target.projectId === project.id &&
    (item.threadId ?? project.id) === thread.id);
  const requestIds = new Set(requests.map(item => item.id));
  const messages = workspace.messages.filter(item => item.projectId === project.id && requestIds.has(item.requestId));
  const replies = new Map(messages.filter(item => item.role === 'assistant').map(item => [item.requestId, item]));
  const proposals = workspace.proposals.filter(item => item.target.projectId === project.id && requestIds.has(item.requestId));
  const transcript = [
    ...messages.map(item => ({ kind: 'message' as const, item, time: item.createdAt })),
    ...requests.filter(item => item.status !== 'completed').map(item => ({ kind: 'request' as const, item, time: item.createdAt })),
    ...proposals.filter(item => item.change.kind !== 'discussion').map(item => ({
      kind: 'proposal' as const, item, time: replies.get(item.requestId)?.createdAt ?? item.createdAt,
    })),
  ].sort((left, right) => left.time.localeCompare(right.time));
  const empty = !transcript.length && !thread.archived;
  const blocked = submitting || thread.archived || !prompt.trim() || (purpose === 'revise' && !target) || dirty;

  const send = () => {
    if (blocked || !navigation.beginSend(thread.id)) return;
    scroll.jump();
    let tooLarge = false;
    setNotice('Sending request');
    void session.mutate(async expectedRevision => {
      const result = await api.startAssistance({
        expectedRevision, projectId: project.id, threadId: thread.id, pieceId: target?.id ?? null,
        ...(target ? { expectedPieceRevisionId: target.revisionId } : {}),
        sourceIds: project.sourceIds.filter(id => !excludedSources.includes(id)),
        includeBrief, includeBrand, includeHistory, includeReview, includeDrafts, purpose, prompt, channel,
        selection: targeted ? selection : null,
      });
      tooLarge = !result.ok && result.error.code === 'LIMIT_EXCEEDED';
      return result;
    }).then(result => {
      if (result) {
        navigation.clearSentPrompt(thread.id, prompt);
        if (includeDrafts) navigation.updateContext(thread.id, previous => previous === context ? { includeDrafts: false } : {});
        setNotice('');
      } else {
        setNotice(tooLarge && includeDrafts
          ? 'This request exceeds the size limit. Turn off Include all drafts and try again.'
          : 'Request was not acknowledged. Your message is retained. Check the workspace status.');
      }
    }).finally(() => navigation.finishSend(thread.id));
  };
  const proposalContext = {
    briefRevisionId: project.briefRevisionId,
    sourceRevisionIds: project.sourceIds.map(id => workspace.sources.find(source => source.id === id)?.revisionId ?? ''),
  };
  return <section className="chat-panel" data-empty={empty} aria-label={fullPage ? thread.name : 'Assistant'}>
    {!fullPage && <>
      <header className="chat-heading">
        <div><h2>Assistant</h2><small>{project.name}</small></div>
        <button onClick={() => navigation.openFullChat(project.id)}>Open full chat</button>
      </header>
      <ThreadPicker workspace={workspace} projectId={project.id} />
    </>}
    <Transcript scroll={scroll}>
      {transcript.map(({ kind, item }) => {
        if (kind === 'message') return <ChatMessage key={item.id} message={item} />;
        if (kind === 'request') return <div className="request-row" data-status={item.status} key={item.id}>
          <div role="status"><strong>{item.purpose}</strong> · {item.status}{item.error && <p>{item.error}</p>}</div>
          {(item.status === 'pending' || item.status === 'running') && <button onClick={() => void session.mutate(expectedRevision => api.stopAssistance({ expectedRevision, requestId: item.id }))}>Stop</button>}
          {!thread.archived && (item.status === 'failed' || item.status === 'stopped') &&
            <button disabled={submitting || !!(item.target.pieceId && dirtyByPiece[item.target.pieceId])} onClick={() => {
              if (!navigation.beginSend(thread.id)) return;
              scroll.jump();
              void session.mutate(expectedRevision => api.retryAssistance({ expectedRevision, requestId: item.id }))
                .finally(() => navigation.finishSend(thread.id));
            }}>Retry</button>}
        </div>;
        const targetPiece = workspace.pieces.find(value => value.id === item.target.pieceId);
        const stale = !!briefDirty || !!(targetPiece && dirtyByPiece[targetPiece.id]) ||
          !!targetPiece && targetPiece.revisionId !== item.target.revisionId || !sameContext(item.context, proposalContext);
        return <ProposalCard key={item.id} proposal={item} reply={replies.get(item.requestId)?.text} workspace={workspace} project={project} stale={stale} archived={thread.archived} api={api} session={session} />;
      })}
    </Transcript>
    <div className="chat-dock">
      <div className="chat-column">
        {empty && <h3>What are you working on?</h3>}
        {thread.archived ? <p>Restore this thread to send another message.</p> : <form className="chat-composer" onSubmit={event => { event.preventDefault(); send(); }}>
          <textarea aria-label="Message" placeholder="Ask about your project…" ref={input} value={prompt}
            onChange={event => navigation.editPrompt(thread.id, event.target.value)} rows={2} maxLength={48000}
            onKeyDown={event => {
              if (event.key === 'Enter' && event.repeat && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
              } else if (sendKey(event.nativeEvent)) {
                event.preventDefault();
                send();
              }
            }} />
          <details>
            <summary><ChatIcon name="context" />Context for this request</summary>
            <div className="chat-context">
              <p>Project: {project.name}<br />Piece: {target?.name ?? 'None selected'}</p>
              <label className="check"><input type="checkbox" checked={includeBrief} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeBrief: checked })); }} /> Brief</label>
              <label className="check"><input type="checkbox" checked={includeBrand} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeBrand: checked })); }} /> Brand</label>
              <label className="check"><input type="checkbox" checked={includeHistory} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeHistory: checked })); }} /> Recent conversation and proposals</label>
              <label className="check"><input type="checkbox" checked={includeReview} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeReview: checked })); }} /> Review state</label>
              <label className="check"><input type="checkbox" checked={includeDrafts} onChange={event => { const checked = event.target.checked; navigation.updateContext(thread.id, () => ({ includeDrafts: checked })); }} /> Include all drafts ({pieces.length})</label>
              {project.sourceIds.map(id => {
                const source = workspace.sources.find(item => item.id === id);
                const sourceRevision = workspace.sourceRevisions.find(item => item.id === source?.revisionId);
                return <label className="check" key={id}><input type="checkbox" checked={!excludedSources.includes(id)} onChange={event => {
                  const checked = event.target.checked;
                  navigation.updateContext(thread.id, ({ excludedSources: previous }) => ({
                    excludedSources: checked ? previous.filter(value => value !== id) : [...previous, id],
                  }));
                }} />{sourceRevision?.title}</label>;
              })}
            </div>
          </details>
          {targeted && <p className="preserve">Selected passage: {selection.text}</p>}
          {dirty && <p>Save your draft before requesting assistance on it.</p>}
          {purpose === 'revise' && !target && <p>Select a draft to revise.</p>}
          <div className="chat-composer-options">
            <label><span>Request type</span><select value={purpose} onChange={event => {
              const value = event.target.value;
              navigation.updateContext(thread.id, () => ({ purpose: value === 'angles' || value === 'draft' || value === 'revise' ? value : 'chat' }));
            }}><option value="chat">Discuss</option><option value="angles">Find angles</option><option value="draft">Draft</option><option value="revise" disabled={!target}>Revise</option></select></label>
            {fullPage ? <label><span>Draft target</span><select value={targetId} onChange={event => {
              const id = event.target.value;
              navigation.updateContext(thread.id, () => ({ targetId: id }));
            }}>
              <option value="">Whole project</option>{pieces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label> : target && <small>Draft target: {target.name}</small>}
            <label><span>Writing channel</span><select value={revision ? '' : channelOverride ?? ''} disabled={!!revision} onChange={event => {
              const value = event.target.value;
              navigation.updateContext(thread.id, () => ({ channelOverride: value === 'x' || value === 'linkedin' ? value : null }));
            }}>
              <option value="">{revision ? channel === 'x' ? 'X' : 'LinkedIn' : `Default · ${defaultChannel === 'x' ? 'X' : 'LinkedIn'}`}</option><option value="linkedin">LinkedIn</option><option value="x">X</option>
            </select></label>
            <button className="chat-send" type="submit" disabled={blocked} aria-label="Send request" title="Send request (Enter)">
              <ChatIcon name="send" />
            </button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </form>}
        {!thread.archived && <small className="chat-shortcuts">Enter to send · Shift+Enter for a new line</small>}
        {empty && !prompt && <div className="chat-suggestions">
          {suggestions.map(suggestion => <button type="button" key={suggestion.purpose} onClick={() => {
            navigation.updateContext(thread.id, () => ({ purpose: suggestion.purpose }));
            navigation.editPrompt(thread.id, suggestion.text);
            input.current?.focus();
          }}><ChatIcon name={suggestion.icon} />{suggestion.label}</button>)}
        </div>}
      </div>
    </div>
  </section>;
}
