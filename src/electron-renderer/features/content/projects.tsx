import { useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { projectNextAction } from './overview';

type Props = {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  openProject: (id: string) => void;
  proposedDate: string | null;
  cancelDate: () => void;
  captureIdea: () => void;
};

export function Projects({ workspace, api, session, openProject, proposedDate, cancelDate, captureIdea }: Props) {
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const search = query.trim().toLowerCase();
  const projects = workspace.projects
    .filter(item => item.archived === archived && item.name.toLowerCase().includes(search))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  const create = async () => {
    if (creating || !name.trim()) return;
    setCreating(true);
    const result = await session.mutate(expectedRevision => api.createProject({ expectedRevision, name: name.trim() }));
    setCreating(false);
    if (result?.id) {
      setName('');
      openProject(result.id);
    }
  };

  return <div className="content-page projects-page">
    <div className="content-heading">
      <h1>Projects</h1>
      <button onClick={captureIdea}>Capture idea</button>
    </div>
    {proposedDate && <p className="date-handoff">
      Creating content for {proposedDate}. Choose or create a project, then add an output. <button onClick={cancelDate}>Cancel</button>
    </p>}
    <form className="content-create" onSubmit={event => { event.preventDefault(); void create(); }}>
      <label>Project name
        <input value={name} readOnly={creating} onChange={event => setName(event.target.value)} placeholder="What are you working on?" />
      </label>
      <button className="primary" type="submit" disabled={creating || !name.trim()}>
        <span aria-hidden="true">＋</span> New project
      </button>
    </form>
    <div className="content-toolbar">
      <label className="search-label">Search projects
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by name" />
      </label>
      <label className="check">
        <input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)} /> Show archived
      </label>
    </div>
    <div className="project-list">
      {projects.map(item => {
        const { status, action } = projectNextAction(workspace, item);
        return <button className="project-row" key={item.id} onClick={() => openProject(item.id)}>
          <span><strong>{item.name}</strong><small>{status} · Updated {new Date(item.updatedAt).toLocaleDateString()}</small></span>
          <span>{action} ↗</span>
        </button>;
      })}
    </div>
    {!projects.length && <div className="content-empty">
      {search ? <>
        <h2>{archived ? 'No archived projects match your search' : 'No active projects match your search'}</h2>
        <button onClick={() => setQuery('')}>Clear search</button>
      </> : archived ? <>
        <h2>No archived projects</h2>
        <button onClick={() => setArchived(false)}>Show active projects</button>
      </> : <>
        <h2>{workspace.projects.length ? 'No active projects' : 'Make space for your next idea'}</h2>
        <p>Create a project to bring your sources, brief and writing together.</p>
      </>}
    </div>}
  </div>;
}
