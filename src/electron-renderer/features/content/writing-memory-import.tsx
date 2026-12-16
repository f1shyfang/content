import { useEffect, useId, useState } from 'react';
import type { Workspace, WritingPreference } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { accountReadOnly, categoryLabels, scopeLabels } from './writing-context';
import './writing-memory.css';

type Project = Workspace['projects'][number];
type Scope = WritingPreference['scope'];
type Selected = { id: string; version: number };

const scopes: Scope[] = ['linkedin', 'x', 'both'];

/**
 * Import one preference into the destination project. Only the exact
 * instruction text and its category travel; the copy starts paused.
 */
export function ImportWritingPreference({
  workspace,
  project,
  api,
  session,
}: {
  workspace: Workspace;
  project: Project;
  api: ContentApi;
  session: Session;
}) {
  const readOnly = accountReadOnly(session);
  const [open, setOpen] = useState(false);
  const [sourceProjectId, setSourceProjectId] = useState('');
  const [selected, setSelected] = useState<Selected | null>(null);
  const [scope, setScope] = useState<Scope | ''>('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const scopeHelp = useId();
  const projects = workspace.projects.filter((item) => item.id !== project.id && !item.archived);
  const sourcePreferences = (workspace.writingPreferences ?? [])
    .filter((item) => item.projectId === sourceProjectId)
    .slice()
    .sort((left, right) => Number(right.active) - Number(left.active));
  const sourceProject = projects.find((item) => item.id === sourceProjectId);
  const source =
    selected === null
      ? undefined
      : (workspace.writingPreferences ?? []).find(
          (item) => item.id === selected.id && item.projectId === sourceProjectId,
        );
  const fresh = !!sourceProject && selected !== null && source !== undefined && source.version === selected.version;
  useEffect(() => {
    setOpen(false);
    setSourceProjectId('');
    setSelected(null);
    setScope('');
    setNotice('');
    setBusy(false);
  }, [session.accountEpoch, project.id]);
  useEffect(() => {
    if (selected === null) return;
    if (fresh) return;
    setSelected(null);
    setNotice('The source preference changed or was removed. Review the saved preferences and choose again.');
  }, [workspace.revision, selected, fresh]);
  const reset = () => {
    setSourceProjectId('');
    setSelected(null);
    setScope('');
  };
  const submit = () => {
    const epoch = session.accountEpoch;
    if (readOnly || project.archived || epoch === null || busy || !fresh || selected === null || !sourceProject || scope === '') return;
    setBusy(true);
    setNotice('');
    void session
      .mutate((expectedRevision) =>
        api.importWritingPreference({
          expectedAccountEpoch: epoch,
          expectedRevision,
          projectId: project.id,
          sourceProjectId,
          preference: { id: selected.id, version: selected.version },
          scope,
        }),
      )
      .then((result) => {
        setBusy(false);
        if (result) {
          setOpen(false);
          reset();
          setNotice(
            `Imported into ${project.name}. The copy is paused. Resume it here when you want to use it. The original is unchanged.`,
          );
          return;
        }
        setNotice('The import was not acknowledged. Review the saved preferences before choosing again.');
      });
  };
  if (!open)
    return (
      <div className="writing-memory-import">
        <button type="button" disabled={readOnly || project.archived} onClick={() => setOpen(true)}>
          Import preference
        </button>
        <p className="writing-memory-help">
          Copy one instruction from another project in this workspace. The copy starts paused and keeps no link to the
          original.
        </p>
        <p role="status">{notice}</p>
      </div>
    );
  return (
    <form
      className="writing-memory-form writing-memory-import"
      aria-label={'Import a writing preference into ' + project.name}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p className="writing-memory-meta">Destination · {project.name}</p>
      <label>
        Source project
        <select
          value={sourceProjectId}
          disabled={busy}
          onChange={(event) => {
            setSourceProjectId(event.target.value);
            setSelected(null);
            setScope('');
            setNotice('');
          }}
        >
          <option value="">Choose a project</option>
          {projects.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      {sourceProjectId !== '' && sourcePreferences.length === 0 && (
        <p className="writing-memory-help">That project has no saved preference to copy.</p>
      )}
      {sourceProject && sourcePreferences.length > 0 && (
        <fieldset disabled={busy}>
          <legend>Choose one instruction</legend>
          {sourcePreferences.map((item) => (
            <label className="check" key={item.id}>
              <input
                type="radio"
                name="import-preference"
                checked={selected?.id === item.id}
                onChange={() => {
                  setSelected({ id: item.id, version: item.version });
                  setScope('');
                  setNotice('');
                }}
              />{' '}
              <span>{item.instruction}
              <small>
                {categoryLabels[item.category]} · {scopeLabels[item.scope]} · {item.active ? 'Active' : 'Paused'}
              </small></span>
            </label>
          ))}
        </fieldset>
      )}
      {fresh && source && (
        <>
          <div className="writing-memory-exact">
            <strong>Future {project.name} requests may send exactly</strong>
            <p className="writing-instruction">{source.instruction}</p>
            <p>
              {categoryLabels[source.category]} ·{' '}
              {scope === '' ? 'Choose the scope for this copy.' : `New scope · ${scopeLabels[scope]}`} · saved paused
            </p>
          </div>
          <label>
            Scope in {project.name}
            <select
              value={scope}
              disabled={busy}
              aria-describedby={scopeHelp}
              onChange={(event) => {
                const next = event.target.value;
                setScope(next === 'linkedin' || next === 'x' || next === 'both' ? next : '');
              }}
            >
              <option value="">Choose a channel</option>
              {scopes.map((item) => (
                <option key={item} value={item}>
                  {scopeLabels[item]}
                </option>
              ))}
            </select>
          </label>
          <p className="writing-memory-help" id={scopeHelp}>
            Only the exact instruction and its category are copied. Source passages, example identities, project
            names, chat links and publication history stay in {sourceProject?.name ?? 'the source project'}.
          </p>
          <p className="writing-memory-help">
            The copy is independent. Editing or forgetting the original leaves this one unchanged, and projects that
            share a brand do not share memory automatically.
          </p>
        </>
      )}
      <div className="button-row">
        <button
          className="primary"
          type="submit"
          disabled={busy || readOnly || !fresh || scope === '' || sourceProject === undefined}
        >
          Import preference
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            reset();
            setNotice('');
          }}
        >
          Cancel
        </button>
      </div>
      <p role="status">{notice}</p>
    </form>
  );
}
