import { useCallback, useEffect, useRef, useState } from 'react';
import type { Desktop } from '../../../shared/types/desktop.generated';
import type { Workspace } from '../../../shared/schemas/content';
import type { Result } from '../../../shared/types/ipc';
import { acceptsSnapshot, nextEpoch } from './model';

type Api = Desktop['content'];
type Mutation = { revision: number; id: string | null };
export function useSession(api: Api) {
  const adaptationDirty = useRef(false);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [status, setStatus] = useState('Loading workspace');
  const [accountEpoch, setAccountEpoch] = useState<number | null>(null);
  const [account, setAccount] = useState<Extract<Awaited<ReturnType<Api['getAccount']>>, { ok: true }>['value'] | null>(null);
  const revision = useRef(0); const epoch = useRef<number | null>(null); const generation = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve()); const uncertain = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null); const dirty = useRef(false); const active = useRef(true);
  const changeEpoch = useCallback((incoming: number) => {
    const next = nextEpoch(epoch.current, incoming);
    if (next !== epoch.current) {
      adaptationDirty.current = false; epoch.current = next; generation.current++; revision.current = 0; uncertain.current = true;
      if (active.current) { setWorkspace(null); setAccount(null); setAccountEpoch(next); }
    }
  }, []);
  const refresh = useCallback((): Promise<void> => {
    dirty.current = true;
    if (inFlight.current) return inFlight.current;
    const run = async () => {
      while (dirty.current && active.current) {
        dirty.current = false;
        const start = generation.current;
        try {
          const account = await api.getAccount();
          if (!active.current) return;
          if (start !== generation.current) { dirty.current = true; continue; }
          if (!account.ok) { setStatus(`Account unavailable: ${account.error.message}`); continue; }
          changeEpoch(account.value.epoch);
          if (epoch.current !== account.value.epoch) { setStatus('Account state is updating. Try again.'); continue; }
          setAccount(account.value);
          if (account.value.configured && account.value.mode === 'signedOut') { setWorkspace(null); uncertain.current = true; setStatus('Sign in to open your workspace.'); continue; }
          const readEpoch = account.value.epoch; const readGeneration = generation.current;
          const result = await api.readWorkspace();
          if (!active.current) return;
          if (readGeneration !== generation.current) { dirty.current = true; continue; }
          if (!result.ok) { setStatus(`Unable to load workspace: ${result.error.message}`); continue; }
          if (acceptsSnapshot(epoch.current, readEpoch, revision.current, result.value.revision)) {
            revision.current = result.value.revision; uncertain.current = false;
            setWorkspace(result.value); setStatus('Saved');
          }
        } catch { if (active.current) setStatus('Workspace unavailable. Try again.'); }
      }
    };
    const pending = run().finally(() => { inFlight.current = null; if (dirty.current && active.current) void refresh(); });
    inFlight.current = pending;
    return pending;
  }, [api, changeEpoch]);
  useEffect(() => {
    active.current = true;
    let unsubscribe = () => {};
    try { unsubscribe = api.onChanged(value => {
      if (epoch.current !== null && value.accountEpoch < epoch.current) return;
      changeEpoch(value.accountEpoch); revision.current = Math.max(revision.current, value.revision); void refresh();
    }); } catch { setStatus('Live updates unavailable'); }
    void refresh();
    const focus = () => { void refresh(); };
    window.addEventListener('focus', focus);
    return () => { active.current = false; generation.current++; unsubscribe(); window.removeEventListener('focus', focus); };
  }, [api, changeEpoch, refresh]);
  const mutate = useCallback(<T extends Mutation>(action: (expectedRevision: number) => Promise<Result<T>>, checking?: string): Promise<T | null> => {
    let finish: (result: T | null) => void = () => {};
    const answer = new Promise<T | null>(resolve => { finish = resolve; });
    const mutationEpoch = epoch.current;
    queue.current = queue.current.then(async () => {
      if (mutationEpoch === null || mutationEpoch !== epoch.current || uncertain.current) { finish(null); return; }
      setStatus('Saving');
      try {
        const result = await action(revision.current);
        if (mutationEpoch !== epoch.current || !active.current) { finish(null); return; }
        if (!result.ok) {
          const unknown = ['TIMEOUT', 'UNAVAILABLE', 'INTERNAL', 'STORE_UNAVAILABLE'].includes(result.error.code);
          if (unknown || result.error.code === 'CONFLICT') {
            uncertain.current = true;
            if (unknown && checking) setStatus(checking);
            await refresh();
          }
          setStatus(result.error.code === 'CONFLICT' ? 'Conflict. Your draft is retained; review and save again.' : `Unable to save: ${result.error.message}`);
          finish(null); return;
        }
        revision.current = Math.max(revision.current, result.value.revision);
        await refresh(); finish(result.value);
      } catch { uncertain.current = true; if (checking) setStatus(checking); await refresh(); if (active.current) setStatus('Save outcome unknown. Your draft is retained; review the latest workspace before trying again.'); finish(null); }
    });
    return answer;
  }, [refresh]);
  const clearPrivateView = useCallback(() => { generation.current++; revision.current = 0; uncertain.current = true; setWorkspace(null); }, []);
  return { adaptationDirty, workspace, status, refresh, mutate, accountEpoch, account, clearPrivateView };
}
export type Session = ReturnType<typeof useSession>;
export type ContentApi = Api;
