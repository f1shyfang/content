import { useEffect, useRef, useState } from 'react';
import type { Desktop } from '../../../shared/types/desktop.generated';
import { useSession } from './session';
import type { Session } from './session';
import { Studio } from './studio';
import { Library } from './library';
import { Ideas } from './ideas';
import { Settings } from './settings';
import { Ready } from './ready';
import { Account } from './account';
import { Calendar } from './calendar';
import { ChatPage } from './chat-page';
import { ChatNavigationProvider } from './chat-navigation';
import { Repurpose } from './repurpose';
import type { RepurposeRequest } from './repurpose';
import type { RepurposeOrigin } from '../../../shared/schemas/content';
import { projectNextAction } from './overview';
import { createResume } from './resume';
import type { Cursor } from './resume';
import './style.css';

export default function Feature({ api }: { api: Desktop['content'] }) {
  const session = useSession(api);
  return <ContentWorkspace key={session.accountEpoch ?? 'loading'} api={api} session={session} />;
}
function ContentWorkspace({ api, session }: { api: Desktop['content']; session: Session }) {
  const [page, setPage] = useState('Projects'); const [visited, setVisited] = useState<string[]>([]);
  const [openedSource, setOpenedSource] = useState<{ id: string } | null>(null);
  const [focusCapture, setFocusCapture] = useState(0);
  const [ideaId, setIdeaId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [chatProjectId, setChatProjectId] = useState<string | null>(null);
  const [repurposeProjectId, setRepurposeProjectId] = useState<string | null>(null);
  const [repurposeRequest, setRepurposeRequest] = useState<RepurposeRequest | null>(null);
  const [intent, setIntent] = useState<{ pieceId: string; token: number } | null>(null);
  const [proposedDate, setProposedDate] = useState<string | null>(null);
  const [dirtyPieces, setDirtyPieces] = useState<Record<string, string[]>>({});
  const [dirtyBriefs, setDirtyBriefs] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState('');
  const workspace = session.workspace;
  const workspaceRef = useRef(workspace); workspaceRef.current = workspace;
  const resume = useRef<ReturnType<typeof createResume> | null>(null);
  const userNavigated = useRef(false);
  const [resumeNotice, setResumeNotice] = useState('');
  const [sections, setSections] = useState<Record<string, Cursor['section']>>({});
  useEffect(() => {
    if (!workspace || session.accountEpoch === null) return;
    const controller = createResume(api, session.accountEpoch, cursor => {
      if (!workspaceRef.current?.projects.some(project => project.id === cursor.projectId && !project.archived)) return;
      setSections(previous => ({ ...previous, [cursor.projectId]: cursor.section }));
      setVisited(previous => previous.includes(cursor.projectId) ? previous : [...previous, cursor.projectId]);
      setProjectId(cursor.projectId); setPage('Projects');
    }, setResumeNotice);
    resume.current = controller; if (!userNavigated.current) void controller.restore();
    return () => { controller.dispose(); if (resume.current === controller) resume.current = null; };
  }, [api, session.accountEpoch, !!workspace]);
  const openProject = (id: string) => { window.scrollTo(0, 0); userNavigated.current = true; setVisited(previous => previous.includes(id) ? previous : [...previous, id]); setProjectId(id); setPage('Projects'); if (proposedDate) setSections(previous => ({ ...previous, [id]: 'Write' })); resume.current?.navigate({ projectId: id, section: proposedDate ? 'Write' : sections[id] ?? 'Brief' }); };
  const changePage = (item: string) => { window.scrollTo(0, 0); userNavigated.current = true; setPage(item); resume.current?.navigate(null); };
  const changeSection = (id: string, section: Cursor['section']) => { userNavigated.current = true; setSections(previous => ({ ...previous, [id]: section })); resume.current?.navigate({ projectId: id, section }); };
  const startRepurpose = (targetProjectId: string, origin: RepurposeOrigin | null, setId: string | null = null) => { if (session.adaptationDirty.current && !window.confirm('Discard unsaved adaptation edits and open another version?')) return; window.scrollTo(0, 0); userNavigated.current = true; setRepurposeProjectId(targetProjectId); setRepurposeRequest({ projectId: targetProjectId, origin, setId, token: Date.now() }); setPage('Repurpose'); resume.current?.navigate(null); };
  const openRepurposedPiece = (targetProjectId: string, pieceId: string) => { openProject(targetProjectId); changeSection(targetProjectId, 'Write'); setIntent({ pieceId, token: Date.now() }); };
  const openFullChat = (id: string) => { setChatProjectId(id); changePage('Chat'); };
  return <ChatNavigationProvider openFullChat={openFullChat}><div className="content-app">
    <aside className="content-sidebar"><div className="content-wordmark"><span>C</span><strong>Content</strong></div><p className="content-side-label">Workspace</p>
      {['Projects', 'Chat', 'Ideas', 'Repurpose', 'Editorial calendar', 'Sources', 'Ready to share', 'Brand & account'].map(item => <button className={page === item ? 'nav active' : 'nav'} key={item} onClick={() => changePage(item)}>{item}</button>)}
      <div className="content-sidebar-bottom"><span className="status-dot" /> {session.status}</div>
    </aside>
    <main className="content-main"><header className="content-top"><span>Your editorial workspace</span><span aria-live="polite">{resumeNotice || session.status}</span></header>
      {!workspace ? <div className="content-page narrow"><h1>{session.account?.mode === 'signedOut' ? 'Access your workspace' : 'Opening your workspace'}</h1><p role="status">{session.status}</p><Account api={api} session={session} /><button onClick={() => void session.refresh()}>Try workspace again</button></div> : <>{page === 'Chat' && <ChatPage workspace={workspace} api={api} session={session} projectId={chatProjectId} onSelect={setChatProjectId} onOpenProject={openProject} dirtyPieces={dirtyPieces} dirtyBriefs={dirtyBriefs} />}<div hidden={page !== 'Ideas'}><Ideas workspace={workspace} api={api} session={session} openProject={openProject} selectedId={ideaId} selectIdea={setIdeaId} focusCapture={focusCapture} /></div><div hidden={page !== 'Editorial calendar'}><Calendar workspace={workspace} api={api} session={session} proposedDate={proposedDate} onPlanSaved={date => { if (date) setProposedDate(current => current === date ? null : current); }} dirtyPieces={Object.values(dirtyPieces).flat()} onOpen={(id, pieceId, section) => { openProject(id); changeSection(id, section); setIntent({ pieceId, token: Date.now() }); }} onCreate={date => { setProposedDate(date); setProjectId(null); changePage('Projects'); }} /></div><div hidden={page !== 'Sources'}><Library openedSource={openedSource} workspace={workspace} api={api} session={session} projectId={projectId} onRepurpose={origin => { if (projectId) startRepurpose(projectId, origin); }} onOpenRepurposeSet={(setId, ownerId) => startRepurpose(ownerId, null, setId)} /></div><div hidden={page !== 'Brand & account'}><Settings workspace={workspace} api={api} session={session} /></div><div hidden={page !== 'Ready to share'}><Ready workspace={workspace} api={api} onOpen={openProject} /></div><div hidden={page !== 'Repurpose'}><Repurpose workspace={workspace} api={api} session={session} projectId={repurposeProjectId} dirtyPieces={dirtyPieces} request={repurposeRequest} onProject={setRepurposeProjectId} onConsumeRequest={() => setRepurposeRequest(null)} onOpenPiece={openRepurposedPiece} /></div><div hidden={page !== 'Projects'}>{workspace.projects.filter(item => visited.includes(item.id)).map(project => <div key={project.id} hidden={projectId !== project.id}>{(workspace.ideas ?? []).filter(idea => idea.projectId === project.id).map(idea => <div className="content-page" key={idea.id}><button onClick={() => { setIdeaId(idea.id); changePage('Ideas'); }}>Open original idea</button></div>)}<Studio onOpenSource={id => { setOpenedSource({ id }); changePage('Sources'); }} workspace={workspace} project={project} api={api} session={session} section={sections[project.id] ?? 'Brief'} intent={projectId === project.id ? intent : null} proposedDate={proposedDate} onDirtyPieces={(ids, briefDirty) => { setDirtyPieces(previous => ({ ...previous, [project.id]: ids })); setDirtyBriefs(previous => ({ ...previous, [project.id]: briefDirty })); }} onPlanCreated={() => { setPage('Editorial calendar'); }} onCancelProposed={() => setProposedDate(null)} onSection={section => changeSection(project.id, section)} onRepurpose={origin => startRepurpose(project.id, origin)} onOpenRepurposeSet={setId => startRepurpose(project.id, null, setId)} onBack={() => { userNavigated.current = true; setProjectId(null); resume.current?.navigate(null); }} /></div>)}<div hidden={projectId !== null}><div className="content-page">{proposedDate && <p>Creating content for {proposedDate}. Choose or create a project, then add an output. <button onClick={() => setProposedDate(null)}>Cancel</button></p>}<div className="content-heading"><div><p className="content-kicker">Your work</p><h1>Projects</h1><p>Turn your original material into something worth sharing.</p></div><button onClick={() => { setIdeaId(null); changePage('Ideas'); setFocusCapture(value => value + 1); }}>Capture idea</button></div>
        <form className="content-create" onSubmit={event => { event.preventDefault(); if (name.trim()) void session.mutate(expectedRevision => api.createProject({ expectedRevision, name: name.trim() })).then(result => { if (result?.id) { openProject(result.id); setName(''); } }); }}><label>Project name<input value={name} onChange={event => setName(event.target.value)} placeholder="What are you working on?" /></label><button className="primary" type="submit">New project</button></form>
        <div className="content-toolbar"><label className="search-label">Search projects<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by name" /></label><label className="check"><input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)} /> Show archived</label></div>
        <div className="project-list">{workspace.projects.filter(item => item.archived === archived && item.name.toLowerCase().includes(query.toLowerCase())).slice().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).map(item => <button className="project-row" key={item.id} onClick={() => openProject(item.id)}><span><strong>{item.name}</strong><small>{projectNextAction(workspace, item).status} · Updated {new Date(item.updatedAt).toLocaleDateString()}</small></span><span>{projectNextAction(workspace, item).action} ↗</span></button>)}</div>
        {workspace.projects.filter(item => item.archived === archived && item.name.toLowerCase().includes(query.toLowerCase())).length === 0 && <div className="content-empty"><h2>{archived ? 'No archived projects' : 'Make space for your next idea'}</h2><p>Create a project to bring your sources, direction, and writing together.</p></div>}
      </div></div></div></>}
    </main>
  </div></ChatNavigationProvider>;
}
