import { WritingPatterns, type PatternFormRequest } from './writing-patterns';
import { useEffect, useId, useRef, useState } from 'react';
import type { Change, Proposal, Workspace, WritingExample, WritingPreference, WritingPreview } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { accountEpoch, accountReadOnly } from './writing-context';
import { ImportWritingPreference } from './writing-memory-import';
import './writing-memory.css';

type Project = Workspace['projects'][number];
type Piece = Workspace['pieces'][number];
type WritingRef = { id: string; version: number };
type Channel = 'linkedin' | 'x';
type Capture = { example: WritingExample; before: string; after: string };
type FormState = { token: number; preference: WritingPreference | null; capture: Capture | null };

const categories = ['opening', 'structure', 'language', 'formatting', 'ending', 'words'] as const;
const categoryLabels: Record<WritingPreference['category'], string> = {
  opening: 'Opening',
  structure: 'Structure',
  language: 'Language',
  formatting: 'Formatting',
  ending: 'Ending',
  words: 'Words to avoid',
};
const scopes = ['linkedin', 'x', 'both'] as const;
const scopeLabels: Record<WritingPreference['scope'], string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  both: 'Both channels',
};
const channelLabels: Record<Channel, string> = { linkedin: 'LinkedIn', x: 'X' };
const originLabels: Record<WritingPreference['origin'], string> = {
  manual: 'Added manually',
  pattern: 'From a reviewed pattern',
  edit: 'From an edit',
  passage: 'From a saved passage',
};
const maxInstruction = 240;

function preferenceRef(preference: WritingPreference): WritingRef {
  return { id: preference.id, version: preference.version };
}

function toCategory(value: string): WritingPreference['category'] {
  return categories.find(item => item === value) ?? 'opening';
}

function toScope(value: string): WritingPreference['scope'] | '' {
  return value === 'linkedin' || value === 'x' || value === 'both' ? value : '';
}

function toFilter(value: string): 'all' | Channel {
  return value === 'linkedin' || value === 'x' ? value : 'all';
}

function instructionProblem(value: string): string {
  if (!value.trim()) return 'Enter an instruction.';
  if (value !== value.trim()) return 'Remove the leading or trailing spaces.';
  if (value.length > maxInstruction) return `Use ${maxInstruction} characters or fewer.`;
  if (/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u.test(value)) return 'Use one plain-text paragraph without control characters.';
  return '';
}

function privateMaterial(value: string): string[] {
  const found: string[] = [];
  if (/\d/.test(value)) found.push('figures or dates');
  if (/@|:\/\//.test(value)) found.push('links or email addresses');
  if (/["“”‘’]/.test(value)) found.push('quoted wording');
  return found;
}

function trimText(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function changeText(change: Change): string {
  switch (change.kind) {
    case 'piece':
    case 'createPiece':
      return change.body.segments.join('\n\n');
    case 'replaceText':
      return change.after;
    case 'brief':
      return '';
    case 'discussion':
      return change.text;
    case 'angles':
      return '';
  }
}

function locate(segments: string[], position: number): { segment: number; offset: number } | null {
  let cursor = 0;
  for (let index = 0; index < segments.length; index++) {
    const length = (segments[index] ?? '').length;
    if (position <= cursor + length) return { segment: index, offset: position - cursor };
    cursor += length + 2;
  }
  return null;
}

function describeExample(workspace: Workspace, project: Project, example: WritingExample): string {
  const revision = workspace.pieceRevisions.find(item => item.id === example.revisionId && item.pieceId === example.pieceId);
  const name = workspace.pieces.find(item => item.id === example.pieceId && item.projectId === project.id)?.name ?? 'Saved piece';
  if (!revision) return `${name} · the linked revision is no longer in this workspace`;
  if (example.proposalId) return `${name} · accepted edit · revision ${revision.id.slice(0, 8)}`;
  if (example.beforeRevisionId) return `${name} · revision comparison ${example.beforeRevisionId.slice(0, 8)} → ${revision.id.slice(0, 8)}`;
  if (example.range) {
    const text = revision.body.segments[example.range.segment] ?? '';
    const passage = text.slice(example.range.start, example.range.end);
    return `${name} · saved passage${passage ? ` “${trimText(passage, 60)}”` : ''}`;
  }
  return `${name} · revision ${revision.id.slice(0, 8)}`;
}

function SavedExample({ workspace, example }: { workspace: Workspace; example: WritingExample }) {
  const revision = workspace.pieceRevisions.find(item => item.id === example.revisionId && item.pieceId === example.pieceId);
  if (!revision) return <p>Example unavailable</p>;
  const proposal = workspace.proposals.find(item => item.id === example.proposalId);
  if ((example.proposalId && !proposal) || (example.beforeRevisionId && !workspace.pieceRevisions.some(item =>
    item.id === example.beforeRevisionId && item.pieceId === example.pieceId))) return <p>Earlier example unavailable</p>;
  const before = proposal ? changeText(proposal.change) : workspace.pieceRevisions.find(item => item.id === example.beforeRevisionId)?.body.segments.join('\n\n');
  const range = example.range;
  const after = range ? revision.body.segments[range.segment]?.slice(range.start, range.end)
    : proposal?.appliedChange?.kind === 'replaceText' ? proposal.appliedChange.after : revision.body.segments.join('\n\n');
  return <>{before && <p className="preserve writing-example">Before · {before}</p>}
    <p className="preserve writing-example">Saved · {after}</p></>;
}

/** A preference slot is occupied by an active record with the same category and scope. */
function occupiedSlot(preferences: WritingPreference[], category: WritingPreference['category'], scope: WritingPreference['scope'], excludeId: string | null): WritingPreference | undefined {
  return preferences.find(item => item.active && item.category === category && item.scope === scope && item.id !== excludeId);
}

function overriddenBy(preferences: WritingPreference[], preference: WritingPreference, channel: Channel): WritingPreference | undefined {
  if (preference.scope !== 'both' || !preference.active) return undefined;
  return preferences.find(item => item.active && item.scope === channel && item.category === preference.category);
}

export function WritingMemory({ workspace, project, api, session }: {
  workspace: Workspace;
  project: Project;
  api: ContentApi;
  session: Session;
}) {
  const readOnly = accountReadOnly(session);
  const preferences = (workspace.writingPreferences ?? []).filter(item => item.projectId === project.id);
  const settings = (workspace.writingSettings ?? []).find(item => item.projectId === project.id);
  const enabled = settings?.enabled ?? false;
  const [filter, setFilter] = useState<'all' | Channel>('all');
  const [form, setForm] = useState<FormState | null>(null);
  const [showPatterns, setShowPatterns] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<WritingPreview | null>(null);
  const [previewChannel, setPreviewChannel] = useState<Channel>(project.preferredFormat ?? 'linkedin');
  const [previewNotice, setPreviewNotice] = useState('');
  const [resumeConflict, setResumeConflict] = useState<{ preference: WritingPreference; occupied: WritingPreference } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setForm(current => current?.preference && !preferences.some(item => item.id === current.preference?.id) ? null : current);
    setPreview(null);
    setPreviewNotice('');
    setResumeConflict(null);
  }, [workspace.revision]);
  const visible = preferences
    .filter(item => filter === 'all' || item.scope === 'both' || item.scope === filter)
    .slice()
    .sort((left, right) => Number(right.active) - Number(left.active)
      || categories.indexOf(left.category) - categories.indexOf(right.category)
      || left.updatedAt.localeCompare(right.updatedAt));
  const closeForm = () => {
    setForm(null);
    requestAnimationFrame(() => addButton.current?.focus());
  };
  const enable = (next: boolean) => {
    if (busy) return;
    setBusy(true);
    void session.mutate(expectedRevision => api.setWritingMemoryEnabled({
      expectedAccountEpoch: accountEpoch(session), projectId: project.id, expectedRevision,
      enabled: next, settingsVersion: settings?.version ?? 0,
    }), 'Checking saved preferences').then(result => {
      setBusy(false);
      setNotice(result
        ? next ? `Writing memory is on for ${project.name}.` : `Writing memory is off for ${project.name}. Saved preferences are kept.`
        : 'Check the saved preferences before trying again.');
    });
  };
  const setState = (preference: WritingPreference, active: boolean, replace?: WritingRef) => {
    if (busy) return;
    setBusy(true);
    void session.mutate(expectedRevision => api.setWritingPreferenceState({
      expectedAccountEpoch: accountEpoch(session), projectId: project.id, expectedRevision,
      preference: preferenceRef(preference), active,
      ...(replace ? { replace } : {}),
    }), 'Checking saved preferences').then(result => {
      setBusy(false);
      setResumeConflict(null);
      setNotice(result
        ? active ? 'Preference resumed.' : 'Preference paused. It stays visible and reusable.'
        : 'The change was not saved. Review the status and try again.');
    });
  };
  const toggle = (preference: WritingPreference) => {
    if (preference.active) {
      setState(preference, false);
      return;
    }
    const occupied = occupiedSlot(preferences, preference.category, preference.scope, preference.id);
    if (occupied) {
      setResumeConflict({ preference, occupied });
      return;
    }
    setState(preference, true);
  };
  const forget = (preference: WritingPreference) => {
    if (!window.confirm(`Forget “${trimText(preference.instruction, 80)}” in ${project.name}? This removes the instruction and its example link. Existing writing and messages remain. Requests already sent cannot be recalled.`)) return;
    if (busy) return;
    setBusy(true);
    void session.mutate(expectedRevision => api.forgetWritingPreference({
      expectedAccountEpoch: accountEpoch(session), projectId: project.id, expectedRevision,
      preference: preferenceRef(preference),
    }), 'Checking saved preferences').then(result => {
      setBusy(false);
      setNotice(result ? 'Preference forgotten. Open previews for it no longer resolve.' : 'Check the saved preferences before trying again.');
    });
  };
  const clear = () => {
    if (!preferences.length) return;
    if (!window.confirm(`Forget all ${preferences.length} writing preferences in ${project.name} and turn writing memory off for this project? Instructions and example links will be removed. Existing writing and messages remain. Requests already sent cannot be recalled. Other projects and independent copies are not affected.`)) return;
    if (busy) return;
    setBusy(true);
    void session.mutate(expectedRevision => api.clearWritingMemory({
      expectedAccountEpoch: accountEpoch(session), projectId: project.id, expectedRevision,
      settingsVersion: settings?.version ?? 0, count: preferences.length,
    }), 'Checking saved preferences').then(result => {
      setBusy(false);
      setPreview(null);
      setNotice(result ? 'All writing preferences were forgotten for this project.' : 'Check the saved preferences before trying again.');
    });
  };
  const readPreview = (channel: Channel) => {
    setPreviewChannel(channel);
    setPreview(null);
    setPreviewNotice('Reading saved preferences.');
    void api.previewWritingMemory({
      expectedAccountEpoch: accountEpoch(session), projectId: project.id,
      purpose: 'draft', channel, excluded: [],
    }).then(result => {
      if (!result.ok) {
        setPreviewNotice(`Preview unavailable: ${result.error.message}`);
        return;
      }
      setPreview(result.value);
      setPreviewNotice('');
    }).catch(() => setPreviewNotice('Preview unavailable. Try again.'));
  };
  const openNew = () => setForm({ token: Date.now(), preference: null, capture: null });
  const openEdit = (preference: WritingPreference) => setForm({ token: Date.now(), preference, capture: null });
  return <details className="writing-memory" onToggle={event => {
    if (event.target === event.currentTarget) setShowPatterns(event.currentTarget.open);
  }}>
    <summary>Writing memory · {preferences.length}</summary>
    <div className="writing-memory-body">
      <p className="writing-memory-lede">Preferences guide wording and structure for future requests in {project.name}. They never supply facts, clear a review question or authorize an action.</p>
      {readOnly && <p className="writing-memory-note">Account writing memory is not enabled on this build. You can inspect saved preferences; saving, pausing and forgetting are unavailable until account writes are enabled.</p>}
      <label className="check"><input type="checkbox" checked={enabled} disabled={readOnly || busy}
        onChange={event => { const next = event.currentTarget.checked; enable(next); }} /> Use writing memory for this project</label>
      <p className="writing-memory-help">This project setting applies to future eligible requests on all devices using this workspace. It stays off until you turn it on.</p>
      <div className="writing-memory-toolbar">
        <label>Show<select value={filter} disabled={busy} onChange={event => setFilter(toFilter(event.target.value))}>
          <option value="all">All channels</option>
          <option value="linkedin">LinkedIn</option>
          <option value="x">X</option>
        </select></label>
        <div className="button-row writing-memory-preview-buttons">
          <button type="button" onClick={() => readPreview('linkedin')}>Preview LinkedIn</button>
          <button type="button" onClick={() => readPreview('x')}>Preview X</button>
        </div>
      </div>
      {previewNotice && <p role="status">{previewNotice}</p>}
      {preview && preview.settingsVersion === (settings?.version ?? 0) && <div className="writing-memory-preview-result">
        <h3>What a new {channelLabels[previewChannel]} draft may send</h3>
        {!preview.enabled
          ? <p>Writing memory is off for this project, so nothing is sent.</p>
          : preview.effective.length === 0
            ? <p>No active preference applies to {channelLabels[previewChannel]}.</p>
            : <ol>{preview.effective.map(item => <li key={item.id}>
              <p className="writing-memory-meta"><strong>{categoryLabels[item.category]}</strong> · {scopeLabels[item.scope]}</p>
              <p className="writing-instruction">{item.instruction}</p>
            </li>)}</ol>}
        {preview.overridden.length > 0 && <>
          <h4>Overridden for this channel</h4>
          <ul>{preview.overridden.map(item => <li key={item.id}>
            <p className="writing-instruction">{item.instruction}</p>
            <p className="writing-memory-meta">{categoryLabels[item.category]} · {scopeLabels[item.scope]} · a {channelLabels[previewChannel]} preference takes precedence</p>
          </li>)}</ul>
        </>}
        <p className="writing-memory-help">These appear in the order sent. Previewing sends nothing.</p>
      </div>}
      <div className="writing-memory-actions">
        <button ref={addButton} type="button" disabled={readOnly || !!form} onClick={openNew}>Add preference</button>
        {enabled && <button type="button" disabled={readOnly || busy} onClick={() => enable(false)}>Pause all</button>}
        <button type="button" disabled={readOnly || busy || preferences.length === 0} onClick={clear}>Forget all in this project</button>
      </div>
      <ImportWritingPreference workspace={workspace} project={project} api={api} session={session} />
      {resumeConflict && <div className="writing-memory-choice" role="group" aria-label="Occupied preference slot">
        <p><strong>{categoryLabels[resumeConflict.occupied.category]} · {scopeLabels[resumeConflict.occupied.scope]}</strong> already has an active preference:</p>
        <p className="writing-instruction">{resumeConflict.occupied.instruction}</p>
        <div className="button-row">
          <button type="button" disabled={busy} onClick={() => setState(resumeConflict.preference, true, preferenceRef(resumeConflict.occupied))}>Replace it and resume</button>
          <button type="button" disabled={busy} onClick={() => setResumeConflict(null)}>Cancel</button>
        </div>
      </div>}
      {form && <PreferenceForm key={form.token} workspace={workspace} project={project} api={api} session={session}
        preference={form.preference} capture={form.capture}
        onCancel={closeForm}
        onEditExisting={preference => setForm({ token: Date.now(), preference, capture: null })}
        onSaved={message => { setForm(null); setNotice(message); requestAnimationFrame(() => addButton.current?.focus()); }} />}
      {showPatterns && <WritingPatterns key={accountEpoch(session) + ':' + project.id} workspace={workspace} project={project} api={api} session={session} readOnly={readOnly}
        renderForm={(request, done) => <PreferenceForm
          key={`${request.source.analysisId}:${request.source.kind}:${request.source.index}`}
          workspace={workspace} project={project} api={api} session={session}
          preference={null} capture={null} seed={request}
          onCancel={() => done('')}
          onEditExisting={item => { done(''); openEdit(item); }}
          onSaved={done} />} />}
      {visible.length === 0
        ? <p>No preferences {filter === 'all' ? 'in this project' : `for ${channelLabels[filter]}`} yet.</p>
        : <ul className="writing-memory-list">{visible.map(item => {
          const channel = filter === 'all' ? null : filter;
          const overridden = channel ? overriddenBy(preferences, item, channel) : undefined;
          return <li key={item.id} className={item.active ? 'writing-memory-row' : 'writing-memory-row paused'}>
            <p className="writing-instruction">{item.instruction}</p>
            <p className="writing-memory-meta">{categoryLabels[item.category]} · {scopeLabels[item.scope]} · {item.active ? 'Active' : 'Paused'}{overridden && channel ? ` · Overridden on ${channelLabels[channel]} by a ${channelLabels[channel]} preference` : ''}</p>
            <p className="writing-memory-meta">{originLabels[item.origin]} · last edited {new Date(item.updatedAt).toLocaleString()}</p>
            <details className="writing-memory-why"><summary>Why saved?</summary>
              {item.patternExamples ? <ul>{item.patternExamples.map(pointer => {
                const piece = workspace.pieces.find(row => row.id === pointer.pieceId);
                const revision = workspace.pieceRevisions.find(row => row.id === pointer.revisionId);
                return <li key={pointer.pieceId}>{piece?.name ?? 'Unavailable piece'} · {pointer.proposalId ? 'Accepted edit' : 'Approved writing'} · {revision ? new Date(revision.createdAt).toLocaleString() : 'Revision unavailable'}</li>;
              })}</ul> : <p>{item.example ? describeExample(workspace, project, item.example) : 'Added manually'}</p>}
              {item.example && <SavedExample workspace={workspace} example={item.example} />}
            </details>
            <div className="button-row">
              <button type="button" disabled={readOnly || busy || !!form} onClick={() => openEdit(item)}>Edit</button>
              <button type="button" disabled={readOnly || busy} onClick={() => toggle(item)}>{item.active ? 'Pause' : 'Resume'}</button>
              <button type="button" disabled={readOnly || busy} onClick={() => forget(item)}>Forget</button>
            </div>
          </li>;
        })}</ul>}
      <p role="status">{notice}</p>
    </div>
  </details>;
}

/** Capture a preference from an applied proposal. Renders nothing for ambiguous or non-writing applications. */
function EnableAfterCapture({ workspace, project, session, api }: {
  workspace: Workspace; project: Project; session: Session; api: ContentApi;
}) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const setting = workspace.writingSettings?.find(item => item.projectId === project.id);
  if (!setting || setting.enabled || accountReadOnly(session) ||
      !workspace.writingPreferences?.some(item => item.projectId === project.id)) return null;
  const enable = () => {
    setPending(true);
    void session.mutate(expectedRevision => api.setWritingMemoryEnabled({
      projectId: project.id, enabled: true, expectedRevision, settingsVersion: setting.version,
      expectedAccountEpoch: accountEpoch(session),
    }), 'Checking saved preferences').then(result => {
      setPending(false);
      if (!result) setNotice('Check the current project setting before trying again.');
    });
  };
  return <div>
    <button type="button" disabled={pending} onClick={enable}>Use writing memory for this project</button>
    <p>Enable saved preferences for future eligible requests on all devices using this workspace.</p>
    <p role="status">{notice}</p>
  </div>;
}

export function RememberProposal({ workspace, project, api, session, proposal }: {
  workspace: Workspace;
  project: Project;
  api: ContentApi;
  session: Session;
  proposal: Proposal;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WritingPreference | null>(null);
  const [notice, setNotice] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const change = proposal.appliedChange ?? proposal.change;
  if (proposal.status !== 'applied' || !proposal.resultingRevisionId || !proposal.appliedId) return null;
  if (change.kind !== 'piece' && change.kind !== 'createPiece' && change.kind !== 'replaceText') return null;
  const piece = workspace.pieces.find(item => item.id === proposal.appliedId && item.projectId === project.id);
  const revision = workspace.pieceRevisions.find(item => item.id === proposal.resultingRevisionId && item.pieceId === piece?.id);
  if (!piece || !revision) return null;
  const readOnly = accountReadOnly(session);
  const capture: Capture = {
    example: { pieceId: piece.id, revisionId: revision.id, proposalId: proposal.id },
    before: changeText(proposal.change),
    after: change.kind === 'replaceText' ? change.after : revision.body.segments.join('\n\n'),
  };
  return <div className="writing-remember">
    {open
      ? <PreferenceForm key={editing?.id ?? 'new'} workspace={workspace} project={project} api={api} session={session}
        preference={editing} capture={editing ? null : capture}
        onCancel={() => {
          if (editing) {
            setEditing(null);
            return;
          }
          setOpen(false);
          requestAnimationFrame(() => trigger.current?.focus());
        }}
        onEditExisting={setEditing}
        onSaved={message => { setOpen(false); setEditing(null); setNotice(message); requestAnimationFrame(() => trigger.current?.focus()); }} />
      : <button ref={trigger} type="button" disabled={readOnly} onClick={() => setOpen(true)}>Remember this edit</button>}
    {!open && <div className="writing-memory-help">
      <p>Saving a preference never changes the accepted draft.</p>
      <details><summary>See the saved edit</summary>
        <p className="writing-memory-meta">Before</p><p className="preserve writing-example">{capture.before || 'No earlier text'}</p>
        <p className="writing-memory-meta">After</p><p className="preserve writing-example">{capture.after}</p>
      </details>
    </div>}
    {readOnly && !open && <p className="writing-memory-note">Account writing memory is not enabled on this build.</p>}
    <p role="status">{notice}</p>
    {notice && !open && <EnableAfterCapture workspace={workspace} project={project} session={session} api={api} />}
  </div>;
}

/** Capture from your own saved writing: an exact saved passage, or a comparison of two saved revisions. */
export function WritingMemoryCapture({ workspace, project, piece, api, session }: {
  workspace: Workspace;
  project: Project;
  piece: Piece;
  api: ContentApi;
  session: Session;
}) {
  const revisions = workspace.pieceRevisions.filter(item => item.pieceId === piece.id).slice().reverse();
  const [mode, setMode] = useState<'passage' | 'compare'>('passage');
  const [passageId, setPassageId] = useState(piece.revisionId);
  const [selection, setSelection] = useState<{ segment: number; start: number; end: number; text: string } | null>(null);
  const [afterId, setAfterId] = useState(piece.revisionId);
  const [beforeId, setBeforeId] = useState(revisions.find(item => item.id !== piece.revisionId)?.id ?? '');
  const [open, setOpen] = useState(false);
  const [frozen, setFrozen] = useState<Capture | null>(null);
  const [editing, setEditing] = useState<WritingPreference | null>(null);
  const [notice, setNotice] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const passageHelp = useId();
  const readOnly = accountReadOnly(session);
  const passageRevision = revisions.find(item => item.id === passageId) ?? revisions.find(item => item.id === piece.revisionId);
  const segments = passageRevision?.body.segments ?? [];
  const displayed = segments.map(text => text.replace(/\r\n?/g, '\n'));
  const joined = displayed.join('\n\n');
  const after = revisions.find(item => item.id === afterId) ?? passageRevision;
  const earlier = after ? revisions.slice(revisions.indexOf(after) + 1) : [];
  const before = earlier.find(item => item.id === beforeId);
  const passageCapture: Capture | null = selection && passageRevision
    ? { example: { pieceId: piece.id, revisionId: passageRevision.id, range: { segment: selection.segment, start: selection.start, end: selection.end } }, before: '', after: selection.text }
    : null;
  const compareCapture: Capture | null = before && after
    ? { example: { pieceId: piece.id, revisionId: after.id, beforeRevisionId: before.id }, before: before.body.segments.join('\n\n'), after: after.body.segments.join('\n\n') }
    : null;
  const capture = mode === 'passage' ? passageCapture : compareCapture;
  const openForm = () => {
    if (!capture) return;
    setFrozen(capture);
    setEditing(null);
    setOpen(true);
  };
  const closeForm = () => {
    setOpen(false);
    setEditing(null);
    setFrozen(null);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return <div className="writing-memory-capture-panel">
    <div className="writing-memory-capture-tabs" role="group" aria-label="Capture writing memory">
      <button type="button" aria-pressed={mode === 'passage'} disabled={open} onClick={() => setMode('passage')}>Saved passage</button>
      <button type="button" aria-pressed={mode === 'compare'} disabled={open} onClick={() => setMode('compare')}>Compare revisions</button>
    </div>
    {mode === 'passage' ? <>
      <label>Saved revision<select value={passageRevision?.id ?? ''} disabled={open || revisions.length === 0}
        onChange={event => { setPassageId(event.target.value); setSelection(null); setNotice(''); }}>
        {revisions.map(item => <option key={item.id} value={item.id}>{new Date(item.createdAt).toLocaleString()} · revision {item.id.slice(0, 8)}</option>)}
      </select></label>
      <label>Select a passage in the saved revision
        <textarea readOnly rows={8} value={joined} aria-describedby={passageHelp}
          onSelect={event => {
            const input = event.currentTarget;
            const start = input.selectionStart;
            const end = input.selectionEnd;
            if (end <= start) {
              setSelection(null);
              return;
            }
            const from = locate(displayed, start);
            const to = locate(displayed, end);
            if (!from || !to || from.segment !== to.segment || to.offset <= from.offset) {
              setSelection(null);
              setNotice('Select a passage inside one post segment.');
              return;
            }
            const segmentText = segments[from.segment] ?? '';
            const offset = (index: number) => {
              let cursor = 0;
              for (let i = 0; i < index; i++) cursor += segmentText.startsWith('\r\n', cursor) ? 2 : 1;
              return cursor;
            };
            const first = offset(from.offset), last = offset(to.offset);
            setSelection({ segment: from.segment, start: first, end: last, text: segmentText.slice(first, last) });
            setNotice('');
          }} />
      </label>
      <p id={passageHelp} className="writing-memory-help">Selection only. Unsaved typing cannot be remembered; save the draft first.</p>
      {selection && <p className="writing-captured">Selected: “{trimText(selection.text, 120)}”</p>}
    </> : <>
      <label>Later revision<select value={after?.id ?? ''} disabled={open || revisions.length === 0}
        onChange={event => { setAfterId(event.target.value); setNotice(''); }}>
        {revisions.map(item => <option key={item.id} value={item.id}>{new Date(item.createdAt).toLocaleString()} · revision {item.id.slice(0, 8)}</option>)}
      </select></label>
      <label>Earlier revision<select value={before?.id ?? ''} disabled={open}
        onChange={event => { setBeforeId(event.target.value); setNotice(''); }}>
        <option value="">Choose an earlier revision</option>
        {earlier.map(item => <option key={item.id} value={item.id}>{new Date(item.createdAt).toLocaleString()} · revision {item.id.slice(0, 8)}</option>)}
      </select></label>
      {before && after && <div className="writing-memory-pair">
        <div><p className="writing-memory-meta">Before · {new Date(before.createdAt).toLocaleString()}</p><p className="preserve writing-example">{before.body.segments.join('\n\n')}</p></div>
        <div><p className="writing-memory-meta">After · {new Date(after.createdAt).toLocaleString()}</p><p className="preserve writing-example">{after.body.segments.join('\n\n')}</p></div>
      </div>}
      {!before && <p className="writing-memory-help">Choose two saved revisions to compare before saving a preference.</p>}
    </>}
    <div className="button-row">
      <button ref={trigger} type="button" disabled={readOnly || !capture || open} onClick={openForm}>
        {mode === 'passage' ? 'Remember this passage' : 'Remember this edit'}
      </button>
    </div>
    <p role="status">{notice}</p>
    {readOnly && <p className="writing-memory-note">Account writing memory is not enabled on this build.</p>}
    {notice.startsWith('Saved for ') && !open && <EnableAfterCapture workspace={workspace} project={project} session={session} api={api} />}
    {open && frozen && <PreferenceForm key={editing?.id ?? 'new'} workspace={workspace} project={project} api={api} session={session}
      preference={editing} capture={editing ? null : frozen}
      onCancel={() => {
        if (editing) {
          setEditing(null);
          return;
        }
        closeForm();
      }}
      onEditExisting={setEditing}
      onSaved={message => { setOpen(false); setEditing(null); setFrozen(null); setNotice(message); requestAnimationFrame(() => trigger.current?.focus()); }} />}
  </div>;
}

function PreferenceForm({ workspace, project, preference, capture, seed, api, session, onCancel, onEditExisting, onSaved }: {
  seed?: PatternFormRequest;
  workspace: Workspace;
  project: Project;
  preference: WritingPreference | null;
  capture: Capture | null;
  api: ContentApi;
  session: Session;
  onCancel: () => void;
  onEditExisting: (preference: WritingPreference) => void;
  onSaved: (message: string) => void;
}) {
  const preferences = (workspace.writingPreferences ?? []).filter(item => item.projectId === project.id);
  const memoryEnabled = (workspace.writingSettings ?? []).some(item => item.projectId === project.id && item.enabled);
  const [instruction, setInstruction] = useState(preference?.instruction ?? seed?.instruction ?? '');
  const [category, setCategory] = useState<WritingPreference['category']>(preference?.category ?? seed?.category ?? 'opening');
  const [scope, setScope] = useState<WritingPreference['scope'] | ''>(preference?.scope ?? seed?.channel ?? workspace.pieceRevisions.find(item => item.id === capture?.example.revisionId)?.body.channel ?? project.preferredFormat ?? '');
  const [choice, setChoice] = useState<WritingPreference | null>(null);
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const helpId = useId();
  useEffect(() => { field.current?.focus(); }, []);
  const current = preferences.find(item => item.id === preference?.id);
  const [reviewedVersion, setReviewedVersion] = useState(preference?.version);
  const stale = preference && current?.version !== reviewedVersion;
  const example = capture?.example ?? null;
  const occupant = current?.active === false || scope === '' ? undefined : occupiedSlot(preferences, category, scope, preference?.id ?? null);
  useEffect(() => { setChoice(null); }, [category, scope, workspace.revision]);
  const material = privateMaterial(instruction);
  const submit = (replace?: WritingRef) => {
    if (busy || stale) return;
    const problem = instructionProblem(instruction);
    if (problem) {
      setAlert(problem);
      return;
    }
    if (scope === '') {
      setAlert('Choose the channel this preference applies to.');
      return;
    }
    if (occupant && !replace) {
      setChoice(occupant);
      setAlert('');
      return;
    }
    setAlert('');
    setBusy(true);
    const appliedScope = scope;
    void session.mutate(expectedRevision => api.saveWritingPreference({
      expectedAccountEpoch: accountEpoch(session), projectId: project.id, expectedRevision,
      category, scope: appliedScope, instruction: instruction.trim(),
      existing: current ? preferenceRef(current) : null,
      ...(replace ? { replace } : {}),
      ...(example ? { example } : {}),
      ...(seed ? { pattern: seed.source } : {}),
    }), 'Checking saved preferences').then(result => {
      setBusy(false);
      if (result) {
        onSaved(memoryEnabled
          ? `Saved for ${project.name}. Future eligible requests can use it.`
          : `Saved for ${project.name}. Turn on “Use writing memory for this project” to include it in future requests.`);
        return;
      }
      setAlert('Check the saved preferences. Your instruction is retained.');
    });
  };
  if (preference && !current) return <div role="status">This preference is no longer available. <button type="button" onClick={onCancel}>Close</button></div>;
  return <form className="writing-memory-form" aria-label={preference ? 'Edit writing preference' : 'New writing preference'}
    onSubmit={event => { event.preventDefault(); submit(); }}>
    <p className="writing-memory-meta">Project {project.name}</p>
    {stale && current && <div role="alert">
      <p>This preference changed. Your edits are still here. The saved version is {scopeLabels[current.scope]} · {categoryLabels[current.category]} · {current.instruction}</p>
      <button type="button" onClick={() => setReviewedVersion(current.version)}>Keep editing against this version</button>
    </div>}
    <label>What should Content do next time?
      <textarea ref={field} rows={3} maxLength={maxInstruction} value={instruction} aria-describedby={helpId}
        disabled={busy} onChange={event => setInstruction(event.target.value)} />
    </label>
    <p id={helpId} className="writing-memory-help">{instruction.trim().length} / {maxInstruction} characters. Use one short instruction. Remove private names, client details and figures.</p>
    <label>Category<select disabled={busy} value={category} onChange={event => setCategory(toCategory(event.target.value))}>
      {categories.map(item => <option key={item} value={item}>{categoryLabels[item]}</option>)}
    </select></label>
    <label>Applies to<select disabled={busy} value={scope} onChange={event => setScope(toScope(event.target.value))}>
      <option value="">Choose a channel</option>
      {scopes.map(item => <option key={item} value={item}>{scopeLabels[item]}</option>)}
    </select></label>
    <div className="writing-memory-exact">
      <strong>Future requests for {project.name} may send</strong>
      <p className="writing-instruction">{instruction.trim() || 'No instruction yet'}</p>
      {scope && preferences.filter(item => item.id !== preference?.id && item.active && item.category === category &&
        (item.scope === scope || item.scope === 'both' || scope === 'both')).map(item =>
        <p key={item.id}>{scopeLabels[item.scope]} · {item.instruction} {item.scope === scope ? 'This slot is occupied.' : 'The channel-specific preference takes priority.'}</p>)}
      {material.length > 0 && <p>Review before saving: this instruction contains {material.join(', ')}. Remove private names, client details and figures you do not want reused.</p>}
    </div>
    {capture && <div className="writing-memory-capture">
      <h3>{capture.example.proposalId ? 'Accepted edit' : capture.example.beforeRevisionId ? 'Revision comparison' : 'Saved passage'}</h3>
      {capture.before && <><p className="writing-memory-meta">Before</p><p className="preserve writing-example">{capture.before}</p></>}
      {capture.after && <><p className="writing-memory-meta">After</p><p className="preserve writing-example">{capture.after}</p></>}
      <p className="writing-memory-help">The example stays visible during setup and is never part of the instruction. It is linked by identity, not copied.</p>
    </div>}
    {choice && <div className="writing-memory-choice" role="group" aria-label="Occupied preference slot">
      <p><strong>{categoryLabels[choice.category]} · {scopeLabels[choice.scope]}</strong> already has an active preference:</p>
      <p className="writing-instruction">{choice.instruction}</p>
      <div className="button-row">
        <button type="button" disabled={busy} onClick={() => { const occupied = choice; setChoice(null); submit(preferenceRef(occupied)); }}>Replace it</button>
        <button type="button" disabled={busy} onClick={() => { const occupied = choice; setChoice(null); onEditExisting(occupied); }}>Edit existing</button>
        <button type="button" disabled={busy} onClick={() => setChoice(null)}>Cancel</button>
      </div>
      <p className="writing-memory-help">Paused preferences do not occupy a slot. Replacing an occupied slot saves in one change and never rewrites existing writing.</p>
    </div>}
    {alert && <p role="alert">{alert}</p>}
    <div className="button-row">
      <button className="primary" type="submit" disabled={busy || !!stale}>{preference ? 'Save changes' : 'Save preference'}</button>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
