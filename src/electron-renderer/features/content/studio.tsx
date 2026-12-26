import { ImportPanel, ImportedSourceInspector } from './imports';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Workspace, BriefValue, Body } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { projectNextAction } from './overview';
import { Chat } from './chat';
import type { Cursor } from './resume';
import { ReviewPanel, DeliveryPanel } from './workflow';
import type { Intent } from './project-navigation';
import { available } from './project-navigation';

function focusTarget(studio:HTMLElement, target:Intent['target']) {
  const find = (selector:string) => studio.querySelector<HTMLElement>(selector);
  switch (target.focus) {
    case 'history': {
      const details = studio.querySelector<HTMLDetailsElement>(`[data-publication-id="${target.publicationId}"]`);
      if (details) details.open = true;
      return details?.querySelector('summary');
    }
    case 'calendar': return find(target.section === 'Delivery' ? '[data-publication-heading]' : '.segment textarea');
    case 'publication': return find('[data-publication-heading]');
    case 'blocker':
    case 'evidence':
    case 'review':
      return find(`[data-review-piece="${target.pieceId}"] [data-review-focus="${target.focus}"]`)
        ?? find(`[data-review-piece="${target.pieceId}"] [data-review-focus="review"]`);
    case 'draft': return find('.segment textarea');
    case 'source': return find('.source-choice input[type="checkbox"]') ?? find('.import-panel input[type="file"]');
    default: return find(`[data-step="${target.focus}"]`);
  }
}

type Project = Workspace['projects'][number];
export function Studio({ workspace, project, api, session, onBack, section, onSection, intent, onPieceChange, proposedDate, onPlanCreated, onDirtyPieces, onCancelProposed }: { onCancelProposed: () => void; workspace: Workspace; project: Project; api: ContentApi; session: Session; onBack: () => void; section: Cursor['section']; onSection: (section: Cursor['section']) => void; intent: Intent | null; onPieceChange: () => void; proposedDate: string | null; onPlanCreated: () => void; onDirtyPieces: (ids: string[], briefDirty: boolean) => void }) {
  const [selection, setSelection] = useState<{ segment: number; start: number; end: number; text: string } | null>(null); const [pieceName, setPieceName] = useState('');
  const tab = section; const [pieceId, setPieceId] = useState<string | null>(null); const selectedPiece = useRef(pieceId); selectedPiece.current = pieceId; const [chat, setChat] = useState(false); const [name, setName] = useState(project.name);
  const currentBrief = workspace.briefs.find(item => item.id === project.briefRevisionId);
  const [brief, setBrief] = useState<BriefValue | null>(currentBrief?.value ?? null); const [briefDirty, setBriefDirty] = useState(false);
  const [saveCycle, setSaveCycle] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Body>>({}); const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const latestDrafts = useRef(drafts); const latestBrief = useRef(brief); const saving = useRef(new Set<string>()); const basePieces = useRef<Record<string, string>>({}); const baseBrief = useRef(project.briefRevisionId); const [conflict, setConflict] = useState(''); latestDrafts.current = drafts; latestBrief.current = brief;
  const pieces = workspace.pieces.filter(item => item.projectId === project.id); const piece = pieces.find(item => item.id === pieceId); const pieceRevision = workspace.pieceRevisions.find(item => item.id === piece?.revisionId); const body = piece ? (dirty[piece.id] ? drafts[piece.id] : undefined) ?? pieceRevision?.body : undefined;
  useEffect(() => { if (!briefDirty && currentBrief) setBrief(currentBrief.value); }, [currentBrief, briefDirty]);
  const saveBrief = (force = false) => { if (briefDirty && baseBrief.current !== project.briefRevisionId && !force) { setConflict('The brief changed elsewhere. Your draft is retained. Save brief again to apply your version.'); return; } if (force) baseBrief.current = project.briefRevisionId; if (brief && !saving.current.has('brief')) { const value = brief; saving.current.add('brief'); void session.mutate(expectedRevision => api.saveBrief({ expectedRevision, projectId: project.id, value })).then(result => { saving.current.delete('brief'); if (result && JSON.stringify(latestBrief.current) === JSON.stringify(value)) { setBriefDirty(false); setConflict(''); } else if (result) { baseBrief.current = result.id ?? baseBrief.current; setSaveCycle(cycle => cycle + 1); } }); } };
  const savePiece = (id: string, value: Body, force = false) => { const current = workspace.pieces.find(item => item.id === id); if (!force && basePieces.current[id] && current?.revisionId !== basePieces.current[id]) { setConflict('This piece changed elsewhere. Your draft is retained. Save draft again to apply your version.'); return; } if (force && current) basePieces.current[id] = current.revisionId; if (saving.current.has(id)) return; saving.current.add(id); void session.mutate(expectedRevision => api.savePiece({ expectedRevision, pieceId: id, body: value })).then(result => { saving.current.delete(id); if (result && JSON.stringify(latestDrafts.current[id]) === JSON.stringify(value)) { setDirty(previous => ({ ...previous, [id]: false })); delete basePieces.current[id]; setConflict(''); } else if (result && result.id) { basePieces.current[id] = result.id; setSaveCycle(cycle => cycle + 1); } }); };
  const changeBody = (value: Body) => { if (piece) { setSelection(null); if (!dirty[piece.id]) basePieces.current[piece.id] = piece.revisionId; setDrafts(previous => ({ ...previous, [piece.id]: value })); setDirty(previous => ({ ...previous, [piece.id]: true })); } };
  useEffect(() => { if (!briefDirty) return; const timer = window.setTimeout(saveBrief, 1200); return () => window.clearTimeout(timer); }, [brief, briefDirty, saveCycle]);
  useEffect(() => { const timers = Object.entries(dirty).filter(([, value]) => value).map(([id]) => window.setTimeout(() => { const value = latestDrafts.current[id]; if (value) savePiece(id, value); }, 1200)); return () => timers.forEach(timer => window.clearTimeout(timer)); }, [drafts, dirty, saveCycle]);
  const studio = useRef<HTMLDivElement>(null);
  const consumed = useRef(0);
  const selectionVersion = useRef(0);
  const target = intent?.target;
  const deliveryTarget = intent && target?.focus === 'publication' && piece?.id === target.pieceId
    ? { pieceId:target.pieceId, revisionId:target.revisionId, token:intent.token } : null;

  // Wait for the selected panel to commit. Subsequent snapshot updates must never take focus.
  useLayoutEffect(() => {
    const root = studio.current;
    if (!intent || intent.token <= consumed.current || !root || root.closest('[hidden]')) return;
    const { target } = intent;
    if (project.id !== intent.projectId || tab !== target.section || !available(workspace, intent)) return;
    selectionVersion.current++;
    setSelection(null);
    if ('pieceId' in target && pieceId !== target.pieceId) {
      setPieceId(target.pieceId);
      return;
    }
    const element = focusTarget(root, target);
    if (element && !element.closest('[hidden]')) {
      consumed.current = intent.token;
      element.focus();
    }
  }, [intent, pieceId, project.id, tab, workspace]);

  const addPiece = (channel:'linkedin' | 'x') => {
    const version = ++selectionVersion.current;
    const defaultName = channel === 'x' ? 'X thread' : 'LinkedIn post';
    void session.mutate(expectedRevision => api.createPiece({
      expectedRevision, projectId:project.id, name:pieceName.trim() || defaultName, channel,
    })).then(result => {
      if (result?.id && selectionVersion.current === version) { setSelection(null); setPieceId(result.id); }
    });
  };
  useEffect(() => { onDirtyPieces(briefDirty ? pieces.map(item => item.id) : Object.keys(dirty).filter(id => dirty[id]), briefDirty); }, [dirty, briefDirty, workspace.pieces]);
  const linked = workspace.sources.filter(source => project.sourceIds.includes(source.id) || workspace.sourceRevisions.some(item => item.sourceId === source.id && pieceRevision?.context.sourceRevisionIds.includes(item.id)));
  const overview = projectNextAction(workspace, project);
  return <div ref={studio} className={chat ? 'studio-layout chat-open' : 'studio-layout'}><div className="studio-content"><div className="content-page"><button className="text-button" onClick={onBack}>{intent?.origin === 'ready' ? '← Back to Ready' : '← All projects'}</button><div className="content-heading"><div><h1>{project.name}</h1>
      <p className="project-summary"><strong>{overview.status}</strong> · {overview.action}</p>
      <small>{project.sourceIds.length} linked sources · {pieces.length} pieces · Updated {new Date(project.updatedAt).toLocaleDateString()}</small>
    </div><button aria-expanded={chat} onClick={() => setChat(!chat)}>{chat ? 'Close chat' : 'Open chat'}</button></div>
    <div className="project-actions"><label>Project name<input value={name} onChange={event => setName(event.target.value)} /></label><button onClick={() => void session.mutate(expectedRevision => api.renameProject({ expectedRevision, projectId: project.id, name }))}>Rename</button><button data-step="restore" onClick={() => void session.mutate(expectedRevision => project.archived ? api.restoreProject({ expectedRevision, projectId: project.id }) : api.archiveProject({ expectedRevision, projectId: project.id }))}>{project.archived ? 'Restore project' : 'Archive project'}</button></div>
    {conflict && <p role="alert">{conflict}</p>}<nav className="content-tabs" aria-label="Project sections">{(['Brief','Sources','Write','Review','Delivery'] as const).map(value => <button key={value} aria-current={tab === value ? 'page' : undefined} className={tab === value ? 'selected' : ''} onClick={() => onSection(value)}>{value}</button>)}</nav>
    {tab === 'Brief' && brief && <section className="writing-area"><div className="section-heading"><div><h2>Creative brief</h2><p>Give the writing a clear direction. The excerpt stays separate from your interpretation.</p></div><button onClick={() => { if (!briefDirty || window.confirm('Adopting brand defaults changes the saved brief. Continue with your unsaved brief retained?')) void session.mutate(expectedRevision => api.adoptBrand({ expectedRevision, projectId: project.id })); }}>Adopt brand defaults</button></div><div className="brief-fields">{(['audience','purpose','takeaway','angle','tone','supportingMaterial','desiredAction','excerpt','interpretation','payoff'] as const).map(field => <label key={field}>{({audience:'Audience',purpose:'Purpose',takeaway:'Main takeaway',angle:'Angle',tone:'Tone',supportingMaterial:'Supporting material',desiredAction:'Desired action',excerpt:'Source excerpt',interpretation:'Your interpretation',payoff:'Audience payoff'})[field]}<textarea data-step={field} rows={['angle','supportingMaterial','excerpt','interpretation'].includes(field) ? 3 : 2} value={brief[field]} onChange={event => { if (!briefDirty) baseBrief.current = project.briefRevisionId; setBrief({ ...brief, [field]: event.target.value }); setBriefDirty(true); }} /></label>)}</div><button className="primary" onClick={() => saveBrief(true)}>Save brief</button>{briefDirty && <span className="inline-note"> Unsaved brief</span>}<h3>Brief history</h3>{workspace.briefs.filter(item => item.projectId === project.id).slice().reverse().map(item => <button className="history-row" key={item.id} onClick={() => { if (briefDirty && !window.confirm('Replace the unsaved brief with this history version?')) return; baseBrief.current = project.briefRevisionId; setBrief(item.value); setBriefDirty(true); }}>{new Date(item.createdAt).toLocaleString()} · Load as draft</button>)}</section>}
    {tab === 'Sources' && <section className="writing-area"><h2>Project sources</h2><ImportPanel workspace={workspace} api={api} session={session} projectId={project.id} /><p>Choose material from your library. Links are references and are not fetched.</p>{workspace.sources.map(source => { const value = workspace.sourceRevisions.find(item => item.id === source.revisionId); return value && <div className="source-choice" key={source.id}><label className="check"><input type="checkbox" checked={project.sourceIds.includes(source.id)} onChange={event => { const linked = event.currentTarget.checked; void session.mutate(expectedRevision => api.linkSource({ expectedRevision, projectId: project.id, sourceId: source.id, linked })); }} /><strong>{value.title}</strong> <span>{value.kind}</span></label><details><summary>Inspect source</summary><p className="preserve">{value.text}</p><p>{value.reference}</p>{value.provenance && <p>Snapshot from the original idea. Source revision {value.provenance.sourceRevisionId}.{value.provenance.excerpt ? ' Only the selected excerpt was carried forward.' : ' The full selected source was carried forward.'}</p>}{value.imported && <ImportedSourceInspector source={source} revision={value} workspace={workspace} api={api} session={session} onExcerpt={(text, reference) => { if (brief) { if (!briefDirty) baseBrief.current = project.briefRevisionId; setBrief({ ...brief, excerpt:text, supportingMaterial:[brief.supportingMaterial, reference].filter(Boolean).join('\n') }); setBriefDirty(true); } }} />}</details></div>; })}<p>Add or edit material in the Source library.</p></section>}
    <div hidden={tab !== 'Write' && tab !== 'Review' && tab !== 'Delivery'}>{proposedDate && <p className="date-handoff">Proposed calendar date {proposedDate}. Create or select an output, then return to the calendar to plan it. <button onClick={onPlanCreated}>Return to calendar</button> <button onClick={onCancelProposed}>Cancel proposed date</button></p>}<div className="piece-selector">{project.preferredFormat && <p>Preferred format from the idea: {project.preferredFormat === 'x' ? 'X' : 'LinkedIn'}. Choose a piece to create.</p>}<label>New piece name<input value={pieceName} onChange={event => setPieceName(event.target.value)} placeholder="Optional name" /></label><label>Selected piece<select value={pieceId ?? ''} onChange={event => { selectionVersion.current++; onPieceChange(); setSelection(null); setPieceId(event.target.value || null); }}><option value="">Choose a piece</option>{pieces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button data-step="add" onClick={() => addPiece('linkedin')}>Add LinkedIn post</button><button onClick={() => addPiece('x')}>Add X thread</button></div>
      {tab === 'Write' && piece && body && <div className="editor-grid"><section className="writing-area"><h2>{piece.name}</h2><p>{body.channel === 'x' ? 'Write each post as a separate segment. Suggested limit: 280 characters per segment.' : 'A LinkedIn post is one editable piece. Suggested limit: 3,000 characters.'}</p>{body.segments.map((segment, index) => <div className="segment" key={index}><div className="segment-heading"><strong>{body.channel === 'x' ? `Post ${index + 1}` : 'Post'}</strong><span>{[...segment].length} / {body.channel === 'x' ? 280 : 3000}</span></div><textarea aria-label={body.channel === 'x' ? `X segment ${index + 1}` : 'LinkedIn draft'} rows={body.channel === 'x' ? 5 : 14} value={segment} onSelect={event => { const input = event.currentTarget; setSelection(input.selectionEnd > input.selectionStart ? { segment: index, start: input.selectionStart, end: input.selectionEnd, text: input.value.slice(input.selectionStart, input.selectionEnd) } : null); }} onChange={event => changeBody({ ...body, segments: body.segments.map((item, i) => i === index ? event.target.value : item) })} />{body.channel === 'x' && <div className="button-row"><button disabled={index === 0} onClick={() => { const segments = [...body.segments]; const previous = segments[index - 1]; if (previous !== undefined) { segments[index - 1] = segment; segments[index] = previous; changeBody({ ...body, segments }); } }}>Move up</button><button disabled={index === body.segments.length - 1} onClick={() => { const segments = [...body.segments]; const next = segments[index + 1]; if (next !== undefined) { segments[index + 1] = segment; segments[index] = next; changeBody({ ...body, segments }); } }}>Move down</button><button disabled={body.segments.length === 1} onClick={() => changeBody({ ...body, segments: body.segments.filter((_, i) => i !== index) })}>Remove</button></div>}</div>)}<div className="button-row">{body.channel === 'x' && <button onClick={() => changeBody({ ...body, segments: [...body.segments, ''] })}>Add segment</button>}<button className="primary" onClick={() => savePiece(piece.id, body, true)}>Save draft</button><span>{dirty[piece.id] ? 'Unsaved draft' : 'Saved draft'}</span></div><h3>Revision history</h3>{workspace.pieceRevisions.filter(item => item.pieceId === piece.id).slice().reverse().map(item => <details className="history-row" key={item.id}><summary>{new Date(item.createdAt).toLocaleString()}</summary><p className="preserve">{item.body.segments.join('\n\n')}</p><button onClick={() => { if (dirty[piece.id] && !window.confirm('Restore this revision and discard the unsaved draft?')) return; const before = latestDrafts.current[piece.id]; void session.mutate(expectedRevision => api.restorePiece({ expectedRevision, pieceId: piece.id, revisionId: item.id })).then(result => { if (result && selectedPiece.current === piece.id) setSelection(null); if (result && latestDrafts.current[piece.id] === before) { setDrafts(previous => { const next = { ...previous }; delete next[piece.id]; return next; }); setDirty(previous => ({ ...previous, [piece.id]: false })); } }); }}>Restore as new revision</button></details>)}</section><aside className="context-panel"><h3>Writing context</h3><p>Compare the sources used for this revision with the latest material.</p>{linked.map(source => { const latest = workspace.sourceRevisions.find(item => item.id === source.revisionId); const used = workspace.sourceRevisions.find(item => pieceRevision?.context.sourceRevisionIds.includes(item.id) && item.sourceId === source.id); return <details key={source.id} open><summary>{latest?.title} {used?.id !== latest?.id ? '· Updated' : ''}</summary><p className="preserve">{used?.text ?? 'Not used in this revision'}</p>{latest?.imported && <ImportedSourceInspector source={source} revision={latest} workspace={workspace} api={api} session={session} onExcerpt={(text, reference) => { if (brief) { if (!briefDirty) baseBrief.current = project.briefRevisionId; setBrief({ ...brief, excerpt:text, supportingMaterial:[brief.supportingMaterial, reference].filter(Boolean).join('\n') }); setBriefDirty(true); } }} />}{used?.id !== latest?.id && <><strong>Latest source</strong><p className="preserve">{latest?.text}</p></>}</details>; })}</aside></div>}
      {pieces.map(item => <div data-review-piece={item.id} key={item.id} hidden={tab !== 'Review' || piece?.id !== item.id}><ReviewPanel workspace={workspace} piece={item} api={api} session={session} dirty={briefDirty || !!dirty[item.id]} /></div>)}
      <div hidden={tab !== 'Delivery'}><DeliveryPanel deliveryTarget={deliveryTarget} workspace={workspace} project={project} piece={piece} api={api} session={session} /></div>
      {!piece && tab !== 'Delivery' && <div className="content-empty"><h2>Choose a piece to continue</h2><p>Add a LinkedIn post or X thread to begin writing.</p></div>}</div>
  </div></div><div hidden={!chat}><Chat workspace={workspace} project={project} piece={piece} selection={selection} dirtyByPiece={dirty} briefDirty={briefDirty} api={api} session={session} /></div></div>;
}
