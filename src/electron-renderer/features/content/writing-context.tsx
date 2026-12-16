import { useCallback, useEffect, useState } from 'react';
import type { Request as AssistanceRequest, Workspace, WritingPreference, WritingPreview } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import './writing-context.css';

export const categoryLabels: Record<WritingPreference['category'], string> = {
  opening: 'Opening', structure: 'Structure', language: 'Language',
  formatting: 'Formatting', ending: 'Ending', words: 'Words to avoid',
};
export const scopeLabels: Record<WritingPreference['scope'], string> = {
  linkedin: 'LinkedIn', x: 'X', both: 'Both channels',
};

export function accountReadOnly(session: Session): boolean {
  return session.account?.mode === 'account' && session.account.writingAccountEnabled !== true;
}

export function accountEpoch(session: Session): number {
  return session.accountEpoch ?? 0;
}

export type MemoryRefView = { id: string; state: 'sent' | 'changed' | 'missing'; preference: WritingPreference | null };

// Historical references resolve only against an exact current version. A
// missing or edited preference is never shown with today's wording.
export function memoryRefs(workspace: Workspace, request: AssistanceRequest): MemoryRefView[] {
  return (request.writingRefs ?? []).map(ref => {
    const preference = workspace.writingPreferences?.find(item => item.id === ref.id && item.projectId === request.target.projectId) ?? null;
    const state: MemoryRefView['state'] = preference === null ? 'missing' : preference.version === ref.version ? 'sent' : 'changed';
    return { id: ref.id, preference, state };
  });
}

export function memoryOutdated(workspace: Workspace, request: AssistanceRequest): boolean {
  return request.writingRevoked === true || memoryRefs(workspace, request).some(item => item.state !== 'sent');
}

export type WritingPreviewState = 'idle' | 'loading' | 'ready' | 'error';

// Main resolves the selection. The Renderer only displays it and forwards the
// creator's exact choice with the request.
export function useWritingPreview(input: {
  api: ContentApi;
  session: Session;
  projectId: string;
  purpose: 'draft' | 'revise' | null;
  channel: 'linkedin' | 'x';
  excluded: WritingPreference['category'][];
  revision: number;
}): { preview: WritingPreview | null; state: WritingPreviewState; refresh: () => void } {
  const { api, session, projectId, purpose, channel, excluded, revision } = input;
  const excludedKey = excluded.slice().sort().join(',');
  const accountEpoch = session.accountEpoch;
  const key = JSON.stringify([projectId, accountEpoch, purpose, channel, excludedKey, revision]);
  const [resolvedKey, setResolvedKey] = useState('');
  const [preview, setPreview] = useState<WritingPreview | null>(null);
  const [state, setState] = useState<WritingPreviewState>('idle');
  const [refreshToken, setRefreshToken] = useState(0);
  useEffect(() => {
    if (purpose === null || accountEpoch === null) {
      setPreview(null);
      setState('idle');
      return;
    }
    let active = true;
    setPreview(null);
    setState('loading');
    api.previewWritingMemory({ expectedAccountEpoch: accountEpoch, projectId, purpose, channel, excluded: [] })
      .then(result => {
        if (!active) return;
        setResolvedKey(key);
        if (result.ok) {
          // Apply the unsent request's exclusions only to Main's winners. A
          // replacement or channel change must never revive an excluded category.
          const { effective, selected } = result.value;
          const included = selected.filter(ref => effective.some(item =>
            item.id === ref.id && item.version === ref.version && !excluded.includes(item.category)));
          setPreview({ ...result.value, selected: included });
          setState('ready');
        }
        else { setPreview(null); setState('error'); }
      })
      .catch(() => { if (active) { setResolvedKey(key); setPreview(null); setState('error'); } });
    return () => { active = false; };
  }, [api, accountEpoch, projectId, purpose, channel, excludedKey, revision, refreshToken]);
  const refresh = useCallback(() => setRefreshToken(value => value + 1), []);
  return resolvedKey === key ? { preview, state, refresh } : { preview: null, state: purpose ? 'loading' : 'idle', refresh };
}

type ControlProps = {
  excludeAll: boolean;
  onExcludeAll: (value: boolean) => void;
  purpose: 'draft' | 'revise' | null;
  preview: WritingPreview | null;
  state: WritingPreviewState;
  stale: boolean;
  channelAmbiguous: boolean;
  onToggle: (category: WritingPreference['category']) => void;
  onRefresh: () => void;
};

export function WritingMemoryControl({ excludeAll, onExcludeAll, purpose, preview, state, stale, channelAmbiguous, onToggle, onRefresh }: ControlProps) {
  if (purpose === null) return <p className="writing-memory-note">Writing memory is not used for discussion or angle requests. Choose Draft or Revise to use saved writing preferences.</p>;
  if (channelAmbiguous) return <p>Choose a writing channel to use writing memory. Without a channel, no preferences are sent.</p>;
  const selected = excludeAll ? [] : preview?.selected ?? [];
  const excludedCount = (preview?.effective ?? []).filter(item => !selected.some(ref => ref.id === item.id && ref.version === item.version)).length;
  const summary = state === 'loading'
    ? 'Writing memory · checking'
    : `Writing memory · ${selected.length}${excludedCount > 0 ? ` · ${excludedCount} excluded` : ''}`;
  return <details className="writing-memory">
    <summary>{summary}</summary>
    {state === 'error' && <p role="status">Writing preferences are unavailable. <button type="button" onClick={onRefresh}>Check writing memory again</button></p>}
    {state === 'ready' && preview && (preview.enabled ? <>
      <label className="check"><input type="checkbox" checked={excludeAll} onChange={event => onExcludeAll(event.target.checked)} /> Exclude for this request</label>
      <p>Drafts and messages you choose separately may contain similar wording.</p>
      <p>Preferences in send order. Excluding one excludes its category for this request only.</p>
      {preview.effective.length === 0 && <p>No saved preference applies to this channel. This request is sent without writing memory.</p>}
      <ol className="writing-memory-list">
        {preview.effective.map(item => {
          const included = selected.some(ref => ref.id === item.id && ref.version === item.version);
          return <li key={item.id}>
            <label className="check">
              <input type="checkbox" disabled={excludeAll} checked={included} onChange={() => onToggle(item.category)} />
              <span>{item.instruction}</span>
            </label>
            <small>{categoryLabels[item.category]} · {scopeLabels[item.scope]}{included ? '' : ' · Excluded for this request'}</small>
          </li>;
        })}
      </ol>
      {preview.overridden.length > 0 && <details className="writing-memory-overridden">
        <summary>Overridden in this channel · {preview.overridden.length}</summary>
        <ul>{preview.overridden.map(item => <li key={item.id}>
          <span>{item.instruction}</span>
          <small>{categoryLabels[item.category]} · {scopeLabels[item.scope]} · Overridden by a channel-specific preference. Not sent.</small>
        </li>)}</ul>
      </details>}
      {stale && <p role="status">Preferences changed while this request was open. Review the selection and send again.</p>}
    </> : <p>Writing memory is off for this project, so no saved preference is sent. Drafts or earlier messages you select here are independent choices and may still contain similar wording.</p>)}
  </details>;
}
