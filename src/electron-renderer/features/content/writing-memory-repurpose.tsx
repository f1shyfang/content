import { useEffect, useRef, useState } from 'react';
import type { RepurposeAttempt, RepurposeSet, Workspace, WritingPreference, WritingSelection } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { accountReadOnly, categoryLabels, scopeLabels, useWritingPreview } from './writing-context';
import './writing-memory.css';

export type RepurposeMemoryChoice = {
  optIn: boolean;
  selection: WritingSelection | null;
  blocked: string;
};
export const emptyMemoryChoice: RepurposeMemoryChoice = { optIn: false, selection: null, blocked: '' };
export const emptyRetryMemory = emptyMemoryChoice;
export type RetryMemoryState = RepurposeMemoryChoice;

export function memoryContextKey(workspace: Workspace, projectId: string) {
  return workspace.writingSettings?.find(item => item.projectId === projectId)?.version ?? 0;
}

type ControlProps = {
  api: ContentApi;
  session: Session;
  projectId: string;
  channel: WritingSelection['channel'];
  contextKey: number;
  label: string;
  disabled: boolean;
  onChange: (choice: RepurposeMemoryChoice) => void;
};

// Keep only the reviewed identity list in the parent. An unrelated settings
// edit refreshes the preview version without resetting this row's consent.
export function RepurposeMemoryControl({
  api, session, projectId, channel, contextKey, label, disabled, onChange,
}: ControlProps) {
  const [optIn, setOptIn] = useState(false);
  const [excluded, setExcluded] = useState<WritingPreference['category'][]>([]);
  const [reviewed, setReviewed] = useState('');
  const enabled = optIn && !accountReadOnly(session);
  const { preview, state, refresh } = useWritingPreview({
    api, session, projectId, purpose: enabled ? 'draft' : null, channel, excluded, revision: contextKey,
  });
  const signature = preview?.enabled ? JSON.stringify([projectId, session.accountEpoch, channel, preview.selected]) : '';
  const confirmed = signature !== '' && reviewed === signature;
  const selection: WritingSelection | null = enabled && confirmed && preview ? {
    purpose: 'draft', channel, projectId, settingsVersion: preview.settingsVersion, refs: preview.selected,
  } : null;
  const blocked = !enabled || selection ? '' : state === 'loading' ? 'Checking writing preferences.'
    : 'Review the instructions or turn off writing memory for this output.';
  const notify = useRef(onChange);
  notify.current = onChange;
  const choiceKey = JSON.stringify([enabled, selection, blocked]);
  useEffect(() => {
    notify.current({ optIn: enabled, selection, blocked });
  }, [choiceKey]);
  useEffect(() => {
    if (preview && !confirmed) setReviewed('');
  }, [signature, confirmed, preview]);
  return <div className="repurpose-memory">
    <label className="check"><input type="checkbox" checked={enabled} disabled={disabled || accountReadOnly(session)}
      onChange={event => { setOptIn(event.currentTarget.checked); setReviewed(''); setExcluded([]); }} />
      Use writing memory for {label}</label>
    {enabled && <>
      {state === 'loading' && <p role="status">Checking writing preferences…</p>}
      {state === 'error' && <button type="button" onClick={refresh}>Check writing memory again</button>}
      {preview && !preview.enabled && <p role="status">Writing memory is off for this project. Uncheck this option to continue without it.</p>}
      {preview?.enabled && <>
        <p>Style guidance for {scopeLabels[channel]} only. Excluding a preference also excludes its broader fallback.</p>
        <ol className="writing-memory-list">
          {preview.effective.map(item => <li key={item.id}>
            <p className="writing-instruction">{item.instruction}</p>
            <small>{categoryLabels[item.category]} · {scopeLabels[item.scope]}</small>
            <label className="check"><input type="checkbox" disabled={disabled} checked={excluded.includes(item.category)}
              onChange={event => {
                setReviewed('');
                setExcluded(event.currentTarget.checked
                  ? [...excluded, item.category]
                  : excluded.filter(category => category !== item.category));
              }} />Exclude for this output</label>
          </li>)}
        </ol>
        {!!preview.overridden.length && <details><summary>Overridden preferences</summary>
          {preview.overridden.map(item => <p key={item.id}>{item.instruction}</p>)}
        </details>}
        <p role="status">{preview.selected.length} selected for {scopeLabels[channel]}.</p>
        <label className="check"><input type="checkbox" checked={confirmed} disabled={disabled}
          onChange={event => setReviewed(event.currentTarget.checked ? signature : '')} />
          I reviewed these exact instructions for {label}</label>
      </>}
    </>}
  </div>;
}

export function RetryMemory({ workspace, attempt, ...props }: ControlProps & { workspace: Workspace; attempt: RepurposeAttempt }) {
  return <div className="repurpose-retry-memory">
    <AttemptMemory workspace={workspace} attempt={attempt} projectId={props.projectId} />
    <p>Retry without writing memory, or review the current selection for this output.</p>
    <RepurposeMemoryControl {...props} />
  </div>;
}

export type AttemptMemoryRef = {
  id: string;
  version: number;
  state: 'sent' | 'changed' | 'missing';
  preference: WritingPreference | null;
};

/** A historical reference resolves only against an exact current version. */
export function attemptMemoryRefs(
  workspace: Workspace,
  attempt: RepurposeAttempt,
  projectId: string,
): AttemptMemoryRef[] {
  return (attempt.writingRefs ?? []).map((ref) => {
    const preference =
      (workspace.writingPreferences ?? []).find(
        (item) => item.id === ref.id && item.projectId === projectId,
      ) ?? null;
    const state: AttemptMemoryRef['state'] =
      preference === null ? 'missing' : preference.version === ref.version ? 'sent' : 'changed';
    return { id: ref.id, version: ref.version, state, preference };
  });
}

// Use the selected candidate identity. Multiple retries can have identical text.
export function wordingMemory(workspace: Workspace, set: RepurposeSet, projectId: string) {
  const attempt = set.attempts?.find(item => item.id === set.assistance?.candidateId);
  if (!attempt?.suggestion || JSON.stringify(attempt.suggestion.segments) !== JSON.stringify(set.value.body.segments))
    return { attempt: null, changed: false };
  const refs = attemptMemoryRefs(workspace, attempt, projectId);
  const enabled = workspace.writingSettings?.some(item => item.projectId === projectId && item.enabled);
  const changed = refs.length > 0 && (!enabled || refs.some(({ state, preference }) =>
    state !== 'sent' || !preference?.active || (preference.scope === 'both' &&
      workspace.writingPreferences?.some(item => item.projectId === projectId && item.active &&
        item.category === preference.category && item.scope === set.value.body.channel))));
  return { attempt, changed };
}

export function AttemptMemory({
  workspace,
  attempt,
  projectId,
}: {
  workspace: Workspace;
  attempt: RepurposeAttempt;
  projectId: string;
}) {
  const refs = attemptMemoryRefs(workspace, attempt, projectId);
  if (attempt.writingRevoked === true)
    return (
      <p className="writing-memory-note">
        Writing preferences changed. Review and send again. A request already sent cannot be recalled.
      </p>
    );
  if (refs.length === 0) return <p className="writing-memory-help">No writing memory selected.</p>;
  const changed = refs.some((item) => item.state !== 'sent');
  return (
    <div className="writing-memory-used">
      <strong>{attempt.status === 'ready' ? 'Writing memory sent with this draft' : 'Writing memory selected for this attempt'}</strong>
      <ul>
        {refs.map((item) => (
          <li key={item.id}>
            {item.state === 'sent' && item.preference ? (
              <>
                <span className="writing-instruction">{item.preference.instruction}</span>
                <small>
                  {categoryLabels[item.preference.category]} · {scopeLabels[item.preference.scope]}
                </small>
              </>
            ) : (
              <span>{item.state === 'changed' ? 'Changed since request' : 'No longer available'}</span>
            )}
          </li>
        ))}
      </ul>
      {changed && (
        <p role="status">
          Saved preferences changed after this attempt. Today's wording is not shown as historical wording.
        </p>
      )}
    </div>
  );
}
