import { useCallback, useEffect, useRef, useState } from 'react';
import type { Desktop } from '../../../shared/types/desktop.generated';
import type { Workspace, CopyReceipt } from '../../../shared/schemas/content';
import type { Result } from '../../../shared/types/ipc';
import { acceptsSnapshot, nextEpoch } from './model';
import { classify } from './session-outcome';
import type { Mutation, Outcome } from './session-outcome';
import { useCopyDelivery } from './useCopyDelivery';

type Api = Desktop['content'];
export type MutationOutcome = Outcome<Mutation>;
type Action<T> = (expectedRevision: number) => Promise<Result<T>>;

export function useSession(api: Pick<Api, 'getAccount' | 'readWorkspace' | 'onChanged' | 'copyDelivery'>) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [status, setStatus] = useState('Loading workspace');
  const [accountEpoch, setAccountEpoch] = useState<number | null>(null);
  const [account, setAccount] = useState<Extract<Awaited<ReturnType<Api['getAccount']>>, { ok: true }>['value'] | null>(null);
  const [blocked, setBlocked] = useState(true);
  const [acceptedRead, setAcceptedRead] = useState(0);
  const [observedRevision, setObservedRevision] = useState(0);
  const revision = useRef(0); const epoch = useRef<number | null>(null); const generation = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve()); const uncertain = useRef(true);
  const inFlight = useRef<Promise<void> | null>(null); const dirty = useRef(false); const active = useRef(true);
  const started = useRef(0); const requiredRead = useRef(0);

  const copy = useCopyDelivery(input => submit(() => api.copyDelivery(input)));
  const resetCopy = copy.reset;
  const observe = useCallback((value: number) => {
    revision.current = Math.max(revision.current, value);
    setObservedRevision(revision.current);
  }, []);
  const clearPrivateView = useCallback(() => {
    generation.current++;
    revision.current = 0;
    uncertain.current = true;
    setBlocked(true);
    setObservedRevision(0);
    setWorkspace(null);
    resetCopy();
  }, [resetCopy]);
  const changeEpoch = useCallback((incoming: number) => {
    const next = nextEpoch(epoch.current, incoming);
    if (next !== epoch.current) {
      epoch.current = next;
      clearPrivateView();
      setAccount(null);
      setAccountEpoch(next);
    }
  }, [clearPrivateView]);

  const refresh = useCallback((): Promise<void> => {
    dirty.current = true;
    if (inFlight.current) return inFlight.current;
    const run = async () => {
      while (dirty.current && active.current) {
        dirty.current = false;
        const start = generation.current;
        const read = ++started.current;
        try {
          const account = await api.getAccount();
          if (!active.current) return;
          if (start !== generation.current || read < requiredRead.current) continue;
          if (!account.ok) { setStatus(`Account unavailable: ${account.error.message}`); continue; }
          changeEpoch(account.value.epoch);
          if (epoch.current !== account.value.epoch) { setStatus('Account state is updating. Try again.'); continue; }
          setAccount(account.value);
          if (account.value.configured && account.value.mode === 'signedOut') {
            clearPrivateView();
            setStatus('Sign in to open your workspace.');
            continue;
          }
          const readEpoch = account.value.epoch; const readGeneration = generation.current;
          const result = await api.readWorkspace();
          if (!active.current) return;
          if (readGeneration !== generation.current || read < requiredRead.current) continue;
          if (!result.ok) { setStatus(`Unable to load workspace: ${result.error.message}`); continue; }
          if (acceptsSnapshot(epoch.current, readEpoch, revision.current, result.value.revision)) {
            observe(result.value.revision);
            requiredRead.current = 0;
            uncertain.current = false;
            setAcceptedRead(read);
            setBlocked(false);
            setWorkspace(result.value);
            setStatus('Saved');
          } else setStatus('Waiting for the latest workspace. Try again.');
        } catch {
          if (active.current && start === generation.current && read >= requiredRead.current) setStatus('Workspace unavailable. Try again.');
        }
      }
    };
    const pending = run().finally(() => {
      inFlight.current = null;
      if (dirty.current && active.current) return refresh();
    });
    inFlight.current = pending;
    return pending;
  }, [api, changeEpoch, clearPrivateView, observe]);

  useEffect(() => {
    active.current = true;
    let unsubscribe = () => {};
    try { unsubscribe = api.onChanged(value => {
      if (!active.current || (epoch.current !== null && value.accountEpoch < epoch.current)) return;
      changeEpoch(value.accountEpoch);
      observe(value.revision);
      void refresh();
    }); } catch { setStatus('Live updates unavailable'); }
    void refresh();
    const focus = () => { void refresh(); };
    window.addEventListener('focus', focus);
    return () => { active.current = false; generation.current++; unsubscribe(); window.removeEventListener('focus', focus); };
  }, [api, changeEpoch, observe, refresh]);

  const refreshAfterAction = useCallback((block: boolean) => {
    // A read already in flight cannot reconcile an action that just finished.
    requiredRead.current = started.current + 1;
    if (block) {
      uncertain.current = true;
      setBlocked(true);
    }
    return refresh();
  }, [refresh]);

  const reconcileConflict = useCallback(() => {
    if (!active.current || accountEpoch === null || accountEpoch !== epoch.current) return;
    void refreshAfterAction(true);
  }, [accountEpoch, refreshAfterAction]);

  const submit = useCallback(<T extends Mutation | CopyReceipt>(action: Action<T>): Promise<Outcome<T>> => {
    const owner = generation.current;
    const authorized = () => active.current && accountEpoch !== null && accountEpoch === epoch.current && generation.current === owner;
    const refused = (): Outcome<T> => ({ kind: 'blocked', message: 'Read the latest workspace before trying again.', afterRead: started.current });
    if (!authorized() || uncertain.current) return Promise.resolve(refused());
    const answer = queue.current.then(async (): Promise<Outcome<T>> => {
      if (!authorized() || uncertain.current) return refused();
      setStatus('Saving');
      let result: Result<T> | undefined;
      try { result = await action(revision.current); }
      catch { result = undefined; }
      if (!authorized()) return refused();
      const outcome = classify(result, started.current);
      if (outcome.kind === 'rejected') {
        setStatus(`Unable to save: ${outcome.message}`);
        return outcome;
      }
      if (outcome.kind === 'acknowledged') {
        const receipt = outcome.receipt;
        if ('revision' in receipt) observe(receipt.revision);
        else if (receipt.outcome === 'empty' || receipt.outcome === 'cancelled') {
          setStatus('Saved');
          return outcome;
        }
      }
      // A routine acknowledgement may still accept queued saves. They cannot dispatch
      // until this task completes, and must recheck the lock when they reach the front.
      await refreshAfterAction(outcome.kind !== 'acknowledged' ||
        ('outcome' in outcome.receipt && outcome.receipt.outcome === 'historyUnconfirmed'));
      if (!authorized()) return refused();
      if (requiredRead.current !== 0) {
        uncertain.current = true;
        setBlocked(true);
      } else if (outcome.kind !== 'acknowledged') setStatus(outcome.message);
      return outcome;
    });
    queue.current = answer.then(() => {});
    return answer;
  }, [accountEpoch, observe, refreshAfterAction]);
  const mutateDetailed = useCallback((action: Action<Mutation>): Promise<MutationOutcome> => submit(action), [submit]);
  const mutate = useCallback(async (action: Action<Mutation>): Promise<Mutation | null> => {
    const result = await mutateDetailed(action);
    return result.kind === 'acknowledged' ? result.receipt : null;
  }, [mutateDetailed]);
  return { workspace, status, refresh, reconcileConflict, mutate, mutateDetailed, blocked, acceptedRead, observedRevision, copy, accountEpoch, account, clearPrivateView };
}
export type Session = ReturnType<typeof useSession>;
export type ContentApi = Api;
