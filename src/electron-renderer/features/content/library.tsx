import { adaptationsForSource, adaptationStatus } from './repurpose-model';
import { Research } from './research';
import { useChatNavigation } from './chat-navigation';
import { WebCapture } from './web-capture';
import { WebAttribution, WebEvidence } from './web-evidence';
import { ImportPanel, ImportedSourceInspector } from './imports';
import { useEffect, useRef, useState } from 'react';
import type { Workspace, RepurposeOrigin } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { acknowledgeDraft, editDraft, readyPieces } from './model';
import type { Draft } from './model';
type Kind = Workspace['sourceRevisions'][number]['kind'];
type SourceForm = { title: string; text: string; kind: Kind; reference: string; tags: string; baseRevision: string | null };
const blank: SourceForm = { title:'', text:'', kind:'notes', reference:'', tags:'', baseRevision:null };
export function Library({ workspace, api, session, projectId, onSaved, openedSource, onRepurpose, onOpenRepurposeSet }: { workspace: Workspace; api: ContentApi; session: Session; projectId: string | null; openedSource?: { id: string } | null; onSaved?: (id: string) => void; onRepurpose?: (origin: RepurposeOrigin) => void; onOpenRepurposeSet?: (setId: string, ownerId: string) => void }) {
  const [webRequest, requestWeb] = useState(0);
  const [research, setResearch] = useState(false);
  const navigation = useChatNavigation();
  const openResearchChat = (project: string, thread: string | null, sourceIds: string[]) => {
    const threadId = thread ?? navigation.threadFor(workspace, project).id;
    navigation.select(project, threadId);
    navigation.updateContext(threadId, () => ({
      researchSources: sourceIds, purpose: 'chat', memory: { writingExcluded: [], excludeMemory: true }, excludedSources: [], includeBrief: false, includeBrand: false,
      includeHistory: false, includeReview: false, includeDrafts: false,
    }));
    navigation.openFullChat(project);
  };
  const [id, setId] = useState<string | null>(null); const key = id ?? 'new'; const selected = useRef(key); selected.current = key;
  const [drafts, setDrafts] = useState<Record<string, Draft<SourceForm>>>({ new: { value: blank, dirty: false, saving: false } });
  const latest = useRef(drafts); latest.current = drafts;
  useEffect(() => { setDrafts(previous => { const next = { ...previous }; let changed = false; for (const source of workspace.sources) { const draft = next[source.id]; const saved = workspace.sourceRevisions.find(item => item.id === source.revisionId); if (draft && draft.dirty && saved && (saved.imported || saved.web) && draft.value.text !== saved.text) { next[source.id] = { ...draft, value: { ...draft.value, text:saved.text } }; changed = true; } else if (draft && !draft.dirty && !draft.saving && saved && (saved.imported || saved.web) && draft.value.baseRevision !== saved.id) { next[source.id] = { ...draft, value: { title:saved.title, text:saved.text, kind:saved.kind, reference:saved.reference, tags:saved.tags.join(', '), baseRevision:saved.id } }; changed = true; } else if (draft && !draft.dirty && !draft.saving && saved && draft.value.baseRevision !== saved.id && draft.value.title === saved.title && draft.value.text === saved.text && draft.value.kind === saved.kind && draft.value.reference === saved.reference && draft.value.tags === saved.tags.join(', ')) { next[source.id] = { ...draft, value: { ...draft.value, baseRevision: saved.id } }; changed = true; } } return changed ? next : previous; }); }, [workspace]);
  const [notice, setNotice] = useState(''); const [query, setQuery] = useState(''); const [filter, setFilter] = useState('all');
  const draft = drafts[key] ?? { value: blank, dirty: false, saving: false }; const value = draft.value;
  const update = (next: SourceForm) => setDrafts(previous => ({ ...previous, [key]: editDraft(previous[key] ?? draft, next) }));
  const select = (sourceId: string | null) => {
    const sourceKey = sourceId ?? 'new';
    const source = workspace.sources.find(item => item.id === sourceId);
    const saved = workspace.sourceRevisions.find(item => item.id === source?.revisionId);
    setDrafts(previous => previous[sourceKey] ? previous : { ...previous, [sourceKey]: { value: saved ? { title:saved.title, text:saved.text, kind:saved.kind, reference:saved.reference, tags:saved.tags.join(', '), baseRevision:saved.id } : blank, dirty:false, saving:false } });
    setId(sourceId); setNotice('');
  };
  const current = workspace.sourceRevisions.find(item => item.id === workspace.sources.find(source => source.id === id)?.revisionId);
  const [requested, requestOpen] = useState<string | null>(null);
  useEffect(() => { if (openedSource) { setResearch(false); requestOpen(openedSource.id); } }, [openedSource]);
  useEffect(() => {
    if (requested && workspace.sources.some(item => item.id === requested)) { select(requested); requestOpen(null); }
  }, [requested, workspace]);
  const save = (force = false) => {
    const current = workspace.sources.find(source => source.id === id);
    const currentRevision = workspace.sourceRevisions.find(item => item.id === current?.revisionId);
    if (id && current?.revisionId !== value.baseRevision && !force) { setNotice('This source changed elsewhere. Your draft is retained. Choose Save my version to replace it.'); return; }
    const submitted = value;
    setDrafts(previous => ({ ...previous, [key]: { ...draft, saving: true } }));
    void session.mutate(expectedRevision => api.saveSource({ expectedRevision, sourceId: id, title:submitted.title, kind:submitted.kind, text:currentRevision?.imported ? currentRevision.text : submitted.text, reference:submitted.reference, tags:submitted.tags.split(',').map(tag => tag.trim()).filter(Boolean) })).then(result => {
      setDrafts(previous => {
        const currentDraft = previous[key] ?? draft;
        if (!result) return { ...previous, [key]: { ...currentDraft, saving:false } };
        const updated = acknowledgeDraft(currentDraft, submitted);
        const savedKey = result.id ?? key;
        const next = { ...previous, [savedKey]: updated };
        if (key === 'new' && result.id) delete next.new;
        return next;
      });
      if (result?.id) { onSaved?.(result.id); if (selected.current === key) setId(result.id); setNotice('Source saved.'); } else if (!result) setNotice('Source was not acknowledged. Your draft is retained.');
    });
  };
  return <><div hidden={!research} className="content-page">
    <button onClick={() => setResearch(false)}>Back to source library</button>
    <Research workspace={workspace} api={api} session={session} onWeb={() => { requestWeb(count => count + 1); setResearch(false); }} onChat={openResearchChat} />
  </div><div hidden={research}>
  <div className="content-page"><div className="content-heading"><div><p className="content-kicker">Original material</p><h1>Source library</h1><p>Keep the material behind your ideas close at hand.</p></div><button onClick={() => setResearch(true)}>Research</button><button onClick={() => select(null)}>New source</button></div>
    <WebCapture openRequest={webRequest} workspace={workspace} api={api} session={session} projectId={null} current={current} onOpen={requestOpen} />
    <ImportPanel workspace={workspace} api={api} session={session} projectId={null} /><div className="content-columns"><section><div className="content-toolbar"><label>Search sources<input value={query} onChange={event => setQuery(event.target.value)} /></label><label>Type<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All types</option>{['notes','transcript','question','research','draft'].map(item => <option key={item}>{item}</option>)}</select></label></div>
      {workspace.sources.map(source => workspace.sourceRevisions.find(item => item.id === source.revisionId)).filter(item => item && (filter === 'all' || item.kind === filter) && `${item.title} ${item.text}`.toLowerCase().includes(query.toLowerCase())).map(item => item && <button className="source-row" key={item.id} onClick={() => select(item.sourceId)}><strong>{item.title}</strong><small>{item.kind} · {item.tags.join(', ') || 'No tags'}{item.provenance ? ' · Idea snapshot' : ''}{drafts[item.sourceId]?.dirty ? ' · Unsaved' : ''}</small></button>)}
    </section><section className="content-panel"><h2>{id ? 'Edit source' : 'Capture a source'}</h2><p>Reference links are saved for your reference. Their contents are not retrieved.</p><label>Source title<input value={value.title} onChange={event => update({ ...value, title:event.target.value })} /></label><label>Type<select disabled={!!(current?.web || current?.excerptOf)} value={value.kind} onChange={event => update({ ...value, kind:event.target.value === 'transcript' || event.target.value === 'question' || event.target.value === 'research' || event.target.value === 'draft' ? event.target.value : 'notes' })}>{['notes','transcript','question','research','draft'].map(item => <option key={item}>{item}</option>)}</select></label><label>Source text<textarea rows={10} readOnly={!!(current?.imported || current?.web || current?.excerptOf)} value={value.text} onChange={event => update({ ...value, text:event.target.value })} /></label><label>Reference URL<input readOnly={!!(current?.web || current?.excerptOf)} value={value.reference} onChange={event => update({ ...value, reference:event.target.value })} /></label><label>Tags, separated by commas<input value={value.tags} onChange={event => update({ ...value, tags:event.target.value })} /></label><div className="button-row"><button className="primary" disabled={draft.saving} onClick={() => save()}>Save source</button>{notice.startsWith('This source changed') && <button onClick={() => save(true)}>Save my version</button>}{id && projectId && <button onClick={() => void session.mutate(expectedRevision => api.linkSource({ expectedRevision, projectId, sourceId:id, linked:true }))}>Add to current project</button>}{id && projectId && current && onRepurpose && workspace.projects.some(p => p.id === projectId && !p.archived && p.sourceIds.includes(id)) && <button disabled={draft.dirty || draft.saving || !current.text.trim()} onClick={() => onRepurpose({ kind: 'source', sourceId: id, revisionId: current.id, range: null })}>Repurpose this source</button>}<span>{draft.saving ? 'Saving' : draft.dirty ? 'Unsaved source' : 'Saved source'}</span></div><p role="status">{notice}</p>
      {current?.web && <><WebEvidence key={current.id} revision={current} />
        <button onClick={() => {
          if (drafts.new?.dirty && !window.confirm('Replace your unsaved new source with a notes copy?')) return;
          setDrafts(previous => ({ ...previous, new: { value: { ...blank, title: current.title, text: current.text, reference: current.reference }, dirty: true, saving: false } }));
          setId(null); setNotice('Editable notes copy. Save it as a separate source.');
        }}>Create editable notes copy</button></>}
      {id && workspace.sourceRevisions.find(revision => revision.id === workspace.sources.find(source => source.id === id)?.revisionId)?.imported && (() => { const source = workspace.sources.find(item => item.id === id); const revision = workspace.sourceRevisions.find(item => item.id === source?.revisionId); return source && revision ? <ImportedSourceInspector source={source} revision={revision} workspace={workspace} api={api} session={session} /> : null; })()}{id && <><h3>History</h3>{workspace.sourceRevisions.filter(item => item.sourceId === id).slice().reverse().map(item => <details className="history-row" key={item.id}><summary>{new Date(item.createdAt).toLocaleString()} · {item.title}</summary><WebAttribution revision={item} /><p className="preserve">{item.text}</p>{item.provenance && <p>Snapshot from an idea. Original source revision {item.provenance.sourceRevisionId}.{item.provenance.excerpt ? ' Only the selected excerpt was carried forward.' : ' The full selected source was carried forward.'}</p>}{item.reference && <p>Reference: {item.reference}</p>}<button onClick={() => { if (draft.dirty && !window.confirm('Restore this source and discard the unsaved source draft?')) return; const before = latest.current[key]; void session.mutate(expectedRevision => api.restoreSource({ expectedRevision, sourceId:id, revisionId:item.id })).then(result => { if (result && latest.current[key] === before) setDrafts(previous => ({ ...previous, [key]: { value:{ title:item.title, text:item.text, kind:item.kind, reference:item.reference, tags:item.tags.join(', '), baseRevision:result.id }, dirty:false, saving:false } })); }); }}>Restore</button></details>)}<h3>Repurposed into</h3>{adaptationsForSource(workspace, id ?? '').map(item => <p key={item.id}><strong>{item.value.name}</strong> · {item.value.body.channel === 'x' ? 'X thread' : 'LinkedIn post'} · {adaptationStatus(workspace, item)} {onOpenRepurposeSet && <button onClick={() => onOpenRepurposeSet(item.id, item.projectId)}>Open</button>}</p>)}{adaptationsForSource(workspace, id ?? '').length === 0 && <p>No adaptations of this source yet.</p>}<h3>Dependent work</h3><p>Used in {workspace.projects.filter(project => project.sourceIds.includes(id)).map(project => project.name).join(', ') || 'no projects yet'}.</p>{workspace.pieces.filter(piece => { const project = workspace.projects.find(item => item.id === piece.projectId); const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId); return project?.sourceIds.includes(id) || workspace.sourceRevisions.some(source => source.sourceId === id && revision?.context.sourceRevisionIds.includes(source.id)); }).map(piece => { const project = workspace.projects.find(item => item.id === piece.projectId); const current = readyPieces(workspace).some(item => item.id === piece.id); const published = workspace.publications.some(item => item.pieceId === piece.id && item.revisionId === piece.revisionId); return <p key={piece.id}><strong>{piece.name}</strong> in {project?.name} · {published ? 'Recorded as published' : current ? 'Ready to share' : 'Review needed or not yet approved'}</p>; })}</>}
    </section></div></div></div></>;
}
