import { useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { Chat } from './chat';
import { ProjectBrand } from './project-brand';
import { FolderForm, searchHistory, ThreadForm, useChatNavigation } from './chat-navigation';
import { ChatIcon } from './chat-icon';
import './chat.css';

type Props = {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  projectId: string | null;
  onSelect: (projectId: string) => void;
  onOpenProject: (projectId: string) => void;
  dirtyPieces: Record<string, string[]>;
  dirtyBriefs: Record<string, boolean>;
};

export function ChatPage({ workspace, api, session, projectId, onSelect, onOpenProject, dirtyPieces, dirtyBriefs }: Props) {
  const [name, setName] = useState('');
  const [projectFormOpen, setProjectFormOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const navigation = useChatNavigation();
  const projects = workspace.projects.filter(item => !item.archived);
  const [collapsed, setCollapsed] = useState(() => projects.length > 0 && window.innerWidth <= 700);
  const [query, setQuery] = useState('');
  const results = searchHistory(workspace, navigation.threadsFor, query, showArchived);
  const searching = !!query.trim();
  const historyOpen = !collapsed || !projects.length;
  const finishCreation = () => {
    setCreating(false);
    setQuery('');
    if (window.innerWidth <= 700) setCollapsed(true);
  };
  const project = projects.find(item => item.id === projectId) ?? projects[0];
  const thread = project ? navigation.threadFor(workspace, project.id) : null;
  const storedThread = !!workspace.chat?.threads.some(item => item.id === thread?.id);
  const legacyThread = !!thread && !storedThread && workspace.requests.some(item => item.target.projectId === thread.projectId && item.threadId === undefined);
  const controls = project && { workspace, api, session, projectId: project.id };
  const threadButton = (item: ReturnType<typeof navigation.threadsFor>[number]) => <button
    type="button" className="chat-thread-link" key={item.id} aria-current={thread?.id === item.id ? 'true' : undefined}
    onClick={() => {
      onSelect(item.projectId);
      navigation.select(item.projectId, item.id);
      setCreating(false);
      if (window.innerWidth <= 700) setCollapsed(true);
    }}>
    {item.name}{item.archived && <small>Archived</small>}
  </button>;

  return <div className="chat-page" data-history={historyOpen ? 'open' : 'closed'}>
    <nav className="chat-browser" hidden={!historyOpen} aria-label="Chat projects and threads">
      <h1>Chat</h1>
      <div className="chat-search">
        <ChatIcon name="search" />
        <input aria-label="Search chat history" placeholder="Search history" value={query}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Escape') setQuery('');
          }} />
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><ChatIcon name="close" /></button>}
      </div>
      <details open={projects.length === 0 || projectFormOpen} onToggle={event => {
        if (projects.length > 0) setProjectFormOpen(event.currentTarget.open);
      }}>
        <summary>Create project</summary>
        <form className="chat-management" onSubmit={event => {
        event.preventDefault();
        const submitted = name.trim();
        if (submitted) void session.mutate(expectedRevision => api.createProject({ expectedRevision, name: submitted, independentBrand: true }))
          .then(result => { if (result?.id) { onSelect(result.id); setName(''); setProjectFormOpen(false); finishCreation(); } });
      }}>
        <label>Project name<input required maxLength={500} value={name} onChange={event => setName(event.target.value)} /></label>
        <button type="submit">New project</button>
        </form>
      </details>
      <label className="check"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} /> Show archived threads</label>
      {!results.length && searching && <p role="status">No matching conversations</p>}
      {results.map(({ project: item, threads, folders }) => {
        const expanded = searching || item.id === project?.id;
        return <div className="chat-project" key={item.id}>
          <button className="chat-project-link" type="button" aria-current={item.id === project?.id} onClick={() => {
            onSelect(item.id);
            setCreating(false);
          }}>{item.name}</button>
          {expanded && <div className="chat-tree">
            {threads.filter(value => value.folderId === null).map(threadButton)}
            {folders.map(folder => <details key={folder.id} open={searching || folder.id === thread?.folderId || undefined}>
              <summary>{folder.name}</summary>
              {threads.filter(value => value.folderId === folder.id).map(threadButton)}
            </details>)}
          </div>}
        </div>;
      })}
      {controls && <div key={controls.projectId} className="chat-project-actions">
        <details><summary>New folder</summary><FolderForm {...controls} /></details>
        <button type="button" aria-expanded={creating} onClick={() => setCreating(!creating)}><ChatIcon name="plus" />New thread</button>
        {creating && <ThreadForm {...controls} onCreated={finishCreation} />}
      </div>}
    </nav>
    <div className="chat-page-conversation">
      {project && thread && controls ? <>
        <div className="chat-page-actions">
          <button type="button" aria-expanded={historyOpen} aria-label={historyOpen ? 'Hide history' : 'Show history'}
            title={historyOpen ? 'Hide history' : 'Show history'} onClick={() => setCollapsed(historyOpen)}>
            <ChatIcon name="history" />{!historyOpen && 'History'}
          </button>
          <div className="chat-title"><h2 title={thread.name}>{thread.name}</h2><small title={project.name}>{project.name}</small></div>
          <button type="button" onClick={() => onOpenProject(project.id)}>Open in Projects</button>
          <ProjectBrand key={project.id} project={project} workspaceBrand={workspace.brand} api={api} session={session} />
          {(storedThread || legacyThread) && <details key={`manage-${thread.id}`}>
            <summary>Manage thread</summary>
            <ThreadForm {...controls} thread={thread} />
            <button type="button" onClick={() => {
              navigation.select(project.id, thread.id);
              void session.mutate(expectedRevision => api.updateChatThread({
                expectedRevision, threadId: thread.id, archived: !thread.archived,
              }));
            }}>{thread.archived ? 'Restore thread' : 'Archive thread'}</button>
          </details>}
        </div>
        <Chat fullPage workspace={workspace} project={project} api={api} session={session}
          briefDirty={!!dirtyBriefs[project.id]} dirtyByPiece={Object.fromEntries((dirtyPieces[project.id] ?? []).map(id => [id, true]))} />
      </> : <div className="content-empty"><h2>Start a project to chat</h2></div>}
    </div>
  </div>;
}
