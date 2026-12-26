import { useRef } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import { projectNextAction } from './overview';
import type { Suggestion } from './overview';
import './project-row.css';

type Props = {
  project: Workspace['projects'][number];
  workspace: Workspace;
  openProject:(id:string) => void;
  follow:(id:string, suggestion:Suggestion) => void;
};

export function ProjectRow({ project, workspace, openProject, follow }: Props) {
  const suggestion = projectNextAction(workspace, project);
  // A background refresh between pressing and releasing the button must not redirect the click.
  const pressed = useRef<Suggestion | null>(null);
  return <div className="project-entry" role="group" aria-label={project.name}>
    <button className="project-row" onClick={() => openProject(project.id)}>
      <span><strong>{project.name}</strong><small>{suggestion.status} · Updated {new Date(project.updatedAt).toLocaleDateString()}</small></span>
    </button>
    <button className="project-suggestion"
      onPointerDown={() => { pressed.current = suggestion; }}
      onPointerCancel={() => { pressed.current = null; }}
      onBlur={() => { pressed.current = null; }}
      onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') pressed.current = suggestion; }}
      onClick={() => { follow(project.id, pressed.current ?? suggestion); pressed.current = null; }}>
      {suggestion.action} <span aria-hidden="true">↗</span>
    </button>
  </div>;
}
