import { useState } from 'react';
import type { Desktop } from '../../../shared/types/desktop.generated';
import { useSession } from './session';
import type { Session } from './session';
import { Studio } from './studio';
import { Library } from './library';
import { Settings } from './settings';
import { Ready } from './ready';
import { Account } from './account';
import { projectNextAction } from './overview';
import './style.css';

export default function Feature({ api }: { api: Desktop['content'] }) {
  const session = useSession(api);
  return <ContentWorkspace key={session.accountEpoch ?? 'loading'} api={api} session={session} />;
}
function ContentWorkspace({ api, session }: { api: Desktop['content']; session: Session }) {
  const [page, setPage] = useState('Projects'); const [visited, setVisited] = useState<string[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState('');
  const workspace = session.workspace;
  const openProject = (id: string) => { setVisited(previous => previous.includes(id) ? previous : [...previous, id]); setProjectId(id); setPage('Projects'); };
  return <div className="content-app">
    <aside className="content-sidebar"><div className="content-wordmark"><span>C</span><strong>Content</strong></div><p className="content-side-label">Workspace</p>
      {['Projects', 'Sources', 'Ready to share', 'Brand & account'].map(item => <button className={page === item ? 'nav active' : 'nav'} key={item} onClick={() => setPage(item)}>{item}</button>)}
      <div className="content-sidebar-bottom"><span className="status-dot" /> {session.status}</div>
    </aside>
    <main className="content-main"><header className="content-top"><span>Your editorial workspace</span><span aria-live="polite">{session.status}</span></header>
      {!workspace ? <div className="content-page narrow"><h1>{session.account?.mode === 'signedOut' ? 'Access your workspace' : 'Opening your workspace'}</h1><p role="status">{session.status}</p><Account api={api} session={session} /><button onClick={() => void session.refresh()}>Try workspace again</button></div> : <><div hidden={page !== 'Sources'}><Library workspace={workspace} api={api} session={session} projectId={projectId} /></div><div hidden={page !== 'Brand & account'}><Settings workspace={workspace} api={api} session={session} /></div><div hidden={page !== 'Ready to share'}><Ready workspace={workspace} api={api} onOpen={openProject} /></div><div hidden={page !== 'Projects'}>{workspace.projects.filter(item => visited.includes(item.id)).map(project => <div key={project.id} hidden={projectId !== project.id}><Studio workspace={workspace} project={project} api={api} session={session} onBack={() => setProjectId(null)} /></div>)}<div hidden={projectId !== null}><div className="content-page"><div className="content-heading"><div><p className="content-kicker">Your work</p><h1>Projects</h1><p>Turn your original material into something worth sharing.</p></div></div>
        <form className="content-create" onSubmit={event => { event.preventDefault(); if (name.trim()) void session.mutate(expectedRevision => api.createProject({ expectedRevision, name: name.trim() })).then(result => { if (result?.id) { openProject(result.id); setName(''); } }); }}><label>Project name<input value={name} onChange={event => setName(event.target.value)} placeholder="What are you working on?" /></label><button className="primary" type="submit">New project</button></form>
        <div className="content-toolbar"><label className="search-label">Search projects<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by name" /></label><label className="check"><input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)} /> Show archived</label></div>
        <div className="project-list">{workspace.projects.filter(item => item.archived === archived && item.name.toLowerCase().includes(query.toLowerCase())).slice().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).map(item => <button className="project-row" key={item.id} onClick={() => openProject(item.id)}><span><strong>{item.name}</strong><small>{projectNextAction(workspace, item).status} · Updated {new Date(item.updatedAt).toLocaleDateString()}</small></span><span>{projectNextAction(workspace, item).action} ↗</span></button>)}</div>
        {workspace.projects.filter(item => item.archived === archived && item.name.toLowerCase().includes(query.toLowerCase())).length === 0 && <div className="content-empty"><h2>{archived ? 'No archived projects' : 'Make space for your next idea'}</h2><p>Create a project to bring your sources, direction, and writing together.</p></div>}
      </div></div></div></>}
    </main>
  </div>;
}
