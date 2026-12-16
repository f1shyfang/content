import { ValueFields } from './repurpose-fields';
import { useEffect, useRef, useState } from 'react';
import { isWire } from '../../../shared/contracts/wire';
import type {
  Body,
  RepurposeAttempt,
  RepurposeBatch,
  RepurposeSet,
  RepurposeValue,
  Workspace,
} from '../../../shared/schemas/content';
import { repurposeDuplicates, repurposeOriginal, repurposeStale } from '../../../shared/schemas/content';
import { EvidenceList, ReviewedSupport, OriginEvidence } from './repurpose-evidence';
import type { ContentApi, Session } from './session';
import type { TargetChannel, Treatment } from './repurpose-model';
import {
  AttemptMemory,
  RepurposeMemoryControl,
  RetryMemory,
  emptyRetryMemory,
  memoryContextKey,
  wordingMemory,
} from './writing-memory-repurpose';
import type { RepurposeMemoryChoice, RetryMemoryState } from './writing-memory-repurpose';
import {
  blankBody,
  bodyBlockers,
  bodySummary,
  bodyWarnings,
  convertBody,
  currentRevisionId,
  describeOrigin,
  directionLimit,
  duplicateLabels,
  length,
  nameLimit,
  rangeSummary,
  segmentStorageLimit,
  treatmentCopy,
  treatmentOrder,
} from './repurpose-model';
import './repurpose-batch.css';

type MutationResult = Awaited<ReturnType<ContentApi['saveRepurposeOutput']>>;
type Write = () => Promise<MutationResult>;

type Phase = 'editable' | 'running' | 'compare' | 'failed' | 'stale' | 'created' | 'dismissed';
type Draft = {
  baseVersion: number;
  name: string;
  treatment: Treatment;
  direction: string;
  body: Body;
  dirty: boolean;
  previousBody: Body | null;
};
type RowInfo = {
  row: RepurposeSet;
  phase: Phase;
  stale: string;
  active: RepurposeAttempt | undefined;
  ready: RepurposeAttempt | undefined;
  candidate: RepurposeAttempt | undefined;
  terminal: RepurposeAttempt | undefined;
};
type EvidenceItem = {
  sourceId: string;
  revisionId: string;
  range: { segment: number; start: number; end: number } | null;
};
type AddState = {
  mode: 'manual' | 'assisted';
  channel: TargetChannel;
  name: string;
  treatment: Treatment;
  direction: string;
};

const attempted = (row: RepurposeSet): RepurposeAttempt[] => row.attempts ?? [];
const activeAttempt = (row: RepurposeSet) =>
  attempted(row)
    .slice()
    .reverse()
    .find((item) => item.status === 'queued' || item.status === 'running');
const readyAttempt = (row: RepurposeSet) =>
  attempted(row)
    .slice()
    .reverse()
    .find((item) => item.status === 'ready' && item.suggestion !== null);
const candidateAttempt = (row: RepurposeSet) =>
  row.assistance?.candidateId ? attempted(row).find((item) => item.id === row.assistance?.candidateId) : undefined;
const terminalAttempt = (row: RepurposeSet) => attempted(row).at(-1);
const phaseOf = (workspace: Workspace, row: RepurposeSet): Phase => {
  if (row.receipt) return 'created';
  if (row.dismissed) return 'dismissed';
  if (repurposeStale(workspace, row)) return 'stale';
  if (activeAttempt(row)) return 'running';
  if (row.assistance?.pendingId) return 'compare';
  if (terminalAttempt(row) && terminalAttempt(row)?.status !== 'ready') return 'failed';
  return 'editable';
};
const infoOf = (workspace: Workspace, row: RepurposeSet): RowInfo => ({
  row,
  phase: phaseOf(workspace, row),
  stale: repurposeStale(workspace, row),
  active: activeAttempt(row),
  ready: readyAttempt(row),
  candidate: candidateAttempt(row),
  terminal: terminalAttempt(row),
});
const phaseLabel = (info: RowInfo): string => {
  if (info.phase === 'running') return info.active?.status === 'queued' ? 'Queued' : 'Running';
  if (info.phase === 'compare') return 'Ready to compare';
  if (info.phase === 'failed') return 'Needs attention';
  if (info.phase === 'stale') return 'Stale';
  if (info.phase === 'created') return 'Created';
  if (info.phase === 'dismissed') return 'Dismissed';
  return info.row.mode === 'assisted' ? 'Editable · assisted' : 'Editable';
};
const channelLabel = (body: Body) => (body.channel === 'x' ? 'X thread' : 'LinkedIn post');
const draftOf = (row: RepurposeSet): Draft => ({
  baseVersion: row.version,
  name: row.value.name,
  treatment: row.value.treatment,
  direction: row.value.direction,
  body: { channel: row.value.body.channel, segments: [...row.value.body.segments] },
  dirty: false,
  previousBody: null,
});
const initialDrafts = (rows: RepurposeSet[]): Record<string, Draft> => {
  const drafts: Record<string, Draft> = {};
  for (const row of rows) drafts[row.id] = draftOf(row);
  return drafts;
};
const draftValue = (draft: Draft): RepurposeValue => ({
  name: draft.name.trim(),
  body: draft.body,
  treatment: draft.treatment,
  direction: draft.direction.trim(),
});
const batchRows = (workspace: Workspace, batch: RepurposeBatch): RepurposeSet[] => {
  const sets = workspace.repurposeSets ?? [];
  return batch.rowIds
    .map((id) => sets.find((item) => item.id === id && item.batchId === batch.id))
    .filter((item): item is RepurposeSet => item !== undefined);
};
const ackKey = (row: RepurposeSet, duplicates: string[]) =>
  row.id + '@' + row.version + ':' + duplicates.join(',');
const consentKey = (infos: RowInfo[]) => infos.map((info) => info.row.id + ':' + info.row.version).join('|');
const failureCopy = (failure: RepurposeAttempt['failure']) =>
  failure === 'unavailable'
    ? 'The provider was unavailable.'
    : failure === 'timeout'
      ? 'The request timed out.'
      : failure === 'grounding'
        ? 'Review rejected the candidate.'
        : failure === 'limit'
          ? 'The result exceeded a storage or length limit.'
          : 'No candidate was kept.';

function blockReason(info: RowInfo, draft: Draft | undefined, acknowledged: boolean): string {
  if (!draft) return 'The wording is still loading.';
  if (info.row.receipt) return 'A draft already exists for this output.';
  if (info.row.dismissed) return 'This output is dismissed.';
  if (info.stale) return info.stale;
  if (info.active)
    return info.active.status === 'queued'
      ? 'This output is queued for generation.'
      : 'This output is generating.';
  if (info.phase === 'compare') return 'Choose between the saved wording and the reviewed suggestion first.';
  if (draft.dirty) return 'Save your wording before creating a draft.';
  if (draft.baseVersion !== info.row.version)
    return 'The saved wording changed elsewhere. Review the conflict and save again.';
  if (!draft.name.trim()) return 'Give this output a working name.';
  const blockers = bodyBlockers(draft.body);
  if (blockers.length > 0) return blockers[0] ?? 'The wording is not valid.';
  if (!acknowledged) return 'Confirm the exact duplicate to keep it on purpose.';
  return '';
}

export function BatchPanel({
  workspace,
  api,
  session,
  batch,
  initialRowId,
  readOnly,
  onOpenPiece,
  onList,
  onStartFresh,
}: {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  batch: RepurposeBatch;
  initialRowId: string | null;
  readOnly: boolean;
  onOpenPiece: (pieceId: string) => void;
  onList: () => void;
  onStartFresh: (value: RepurposeValue) => void;
}) {
  const rows = batchRows(workspace, batch);
  const infos = rows.map((row) => infoOf(workspace, row));
  const rowsKey = rows.map((row) => row.id + ':' + row.version).join('|');
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => initialDrafts(rows));
  const [send, setSend] = useState<string[]>([]);
  const [review, setReview] = useState<Record<string, number>>({});
  const reviewedBatch = useRef(batch.version);
  const selected = Object.keys(review);
  const [ack, setAck] = useState<Record<string, string>>({});
  const [saving, setPending] = useState<string | null>(null);
  const pending = readOnly ? 'read-only' : saving;
  const [notice, setNotice] = useState('');
  const [rowNotice, setRowNotice] = useState<Record<string, string>>({});
  const [opened, setOpened] = useState<string | null>(initialRowId);
  const [compareWith, setCompareWith] = useState<string>('origin');
  const [pane, setPane] = useState<'original' | 'output'>('original');
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [add, setAdd] = useState<AddState>({
    mode: 'manual',
    channel: 'linkedin',
    name: '',
    treatment: 'adapt',
    direction: '',
  });
  const acceptOp = useRef<{ key: string; id: string } | null>(null);
  const generateOp = useRef<{ key: string; id: string } | null>(null);
  const retryOps = useRef<Record<string, string>>({});
  const [memory, setMemory] = useState<Record<string, RepurposeMemoryChoice>>({});
  const [memoryAck, setMemoryAck] = useState<Record<string, string>>({});
  const [retryOpen, setRetryOpen] = useState<string | null>(null);
  const [retryMemory, setRetryMemory] = useState<RetryMemoryState>(emptyRetryMemory);
  const memoryKey = memoryContextKey(workspace, batch.projectId);
  const memoryChoice = (id: string) => memory[id];
  const memorySelection = (id: string) => memory[id]?.selection ?? null;
  const memoryBlocked = (info: RowInfo) => memoryChoice(info.row.id)?.blocked ?? '';
  const memoryNote = (info: RowInfo) => {
    const choice = memoryChoice(info.row.id);
    if (!choice?.optIn) return 'Off for this output.';
    if (choice.selection) return 'Sends the reviewed writing memory selection.';
    return choice.blocked;
  };
  const memoryUnderReview = (info: RowInfo) => {
    const state = wordingMemory(workspace, info.row, batch.projectId);
    return { ...state, key: info.row.id + '@' + info.row.version + ':' + (state.attempt?.id ?? '') };
  };
  const memoryAcknowledged = (info: RowInfo) => {
    const state = memoryUnderReview(info);
    return !state.changed || memoryAck[info.row.id] === state.key;
  };

  useEffect(() => {
    setDrafts((current) => {
      let changed = false;
      const next: Record<string, Draft> = {};
      for (const row of rows) {
        const existing = current[row.id];
        if (!existing) {
          next[row.id] = draftOf(row);
          changed = true;
          continue;
        }
        if (existing.dirty || existing.baseVersion === row.version) {
          next[row.id] = existing;
          continue;
        }
        next[row.id] = draftOf(row);
        changed = true;
      }
      if (Object.keys(current).length !== Object.keys(next).length) changed = true;
      return changed ? next : current;
    });
  }, [rowsKey]);

  const first = rows[0];
  const openInfo = infos.find((info) => info.row.id === opened) ?? infos[0];
  const completed = rows.length > 0 && rows.every((row) => row.receipt !== null || row.dismissed);
  const dirty = Object.values(drafts).some((item) => item.dirty);
  useEffect(() => {
    session.adaptationDirty.current = dirty || saving !== null || (addOpen && !!(add.name || add.direction));
    return () => {
      session.adaptationDirty.current = false;
    };
  }, [dirty, saving, addOpen, add]);

  const duplicatesOf = (row: RepurposeSet) =>
    repurposeDuplicates(
      workspace,
      row,
      rows.filter((item) => selected.includes(item.id)),
    );
  const acknowledged = (info: RowInfo) => {
    const duplicates = duplicatesOf(info.row);
    return duplicates.length === 0 || ack[info.row.id] === ackKey(info.row, duplicates);
  };
  const canAccept = (info: RowInfo) =>
    reviewedBatch.current === batch.version &&
    review[info.row.id] === info.row.version &&
    blockReason(info, drafts[info.row.id], acknowledged(info)) === '' &&
    memoryAcknowledged(info);
  const picked = infos.filter((info) => selected.includes(info.row.id));
  const assistedTargets = infos.filter(
    (info) =>
      send.includes(info.row.id) &&
      !info.row.attempts?.length &&
      info.row.mode === 'assisted' &&
      !info.active &&
      !info.stale &&
      (info.phase === 'editable' || info.phase === 'failed') &&
      !drafts[info.row.id]?.dirty,
  );
  const generating = infos.some((info) => info.active);
  const memoryPending = assistedTargets.some((info) => memoryBlocked(info) !== '');
  const consent =
    assistedTargets.length > 0 &&
    assistedTargets.length === send.length &&
    !generating &&
    session.account?.aiAvailable
      ? batch.version +
        ':' +
        consentKey(assistedTargets) +
        ':' +
        assistedTargets.map((info) => JSON.stringify(memorySelection(info.row.id)?.refs)).join('|')
      : '';
  useEffect(() => {
    setRetryOpen(null);
    setSend((current) =>
      current.filter((id) =>
        rows.some((row) => row.id === id && !row.dismissed && !row.attempts?.length && !row.receipt),
      ),
    );
    if (
      picked.length &&
      (reviewedBatch.current !== batch.version || picked.some((info) => review[info.row.id] !== info.row.version))
    ) {
      setReview({});
      setAck({});
      if (pending !== 'accept')
        setNotice('A selected output changed. Review the saved versions and select your outputs again.');
    }
  }, [rowsKey, batch.version]);
  useEffect(() => {
    setConfirmed(null);
  }, [consent]);

  const compareRowId =
    compareWith !== openInfo?.row.id && compareWith !== 'origin' && rows.some((row) => row.id === compareWith)
      ? compareWith
      : 'origin';
  const compareRow = compareRowId === 'origin' ? null : (rows.find((row) => row.id === compareRowId) ?? null);
  const openDraft = openInfo ? drafts[openInfo.row.id] : undefined;
  const openOriginal = openInfo ? repurposeOriginal(workspace, openInfo.row.origin) : null;
  const openHead = openInfo ? currentRevisionId(workspace, openInfo.row.origin) : null;
  const headDiffers = !!openInfo && !!openHead && openHead !== openInfo.row.origin.revisionId;
  const brief = workspace.briefs.find((item) => item.id === first?.context.briefRevisionId);
  const evidence: EvidenceItem[] = batch.evidence;

  const setRowMessage = (id: string, message: string) =>
    setRowNotice((current) => ({ ...current, [id]: message }));
  const setDraft = (id: string, next: Draft) => setDrafts((current) => ({ ...current, [id]: next }));
  const editDraft = (
    info: RowInfo,
    change: { name?: string; treatment?: Treatment; direction?: string; body?: Body },
  ) => {
    const draft = drafts[info.row.id];
    if (!draft) return;
    setDraft(info.row.id, { ...draft, ...change, dirty: true });
  };
  const write = (label: string, input: unknown, action: Write, done: (id: string | null) => void) => {
    if (readOnly) {
      setNotice('This account is read-only for repurposing.');
      return;
    }
    if (pending !== null) return;
    if (!isWire(input)) {
      setNotice('This change is too large for one request. Shorten the wording and try again.');
      return;
    }
    setPending(label);
    setNotice('');
    void session.mutate(action).then((result) => {
      setPending(null);
      done(result?.id ?? null);
    });
  };
  const epochNow = () => session.accountEpoch;

  const toggle = (row: RepurposeSet) => {
    reviewedBatch.current = batch.version;
    const next = { ...review };
    if (row.id in next) delete next[row.id];
    else next[row.id] = row.version;
    setReview(next);
    setAck({});
  };
  const saveBlocked = (row: RepurposeSet, draft: Draft) =>
    !draft.name.trim() ||
    (bodyBlockers(draft.body).length > 0 &&
      !(
        row.mode === 'assisted' &&
        !row.attempts?.length &&
        draft.body.segments.length === 1 &&
        draft.body.segments[0] === ''
      ));

  const saveRow = (info: RowInfo) => {
    const draft = drafts[info.row.id];
    const epoch = epochNow();
    if (!draft || epoch === null || pending !== null) return;
    if (info.stale || info.active || info.row.receipt || info.row.dismissed) return;
    if (saveBlocked(info.row, draft)) return;
    if (
      draft.dirty &&
      draft.baseVersion !== info.row.version &&
      !window.confirm('The saved wording changed elsewhere. Replace it with your local wording?')
    )
      return;
    const submitted = info.row.version;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      setId: info.row.id,
      expectedVersion: info.row.version,
      expectedBatchVersion: batch.version,
      action: { kind: 'edit' as const, value: draftValue(draft) },
    };
    write(
      'save:' + info.row.id,
      input,
      () => api.saveRepurposeOutput(input),
      (id) => {
        if (!id) {
          setRowMessage(
            info.row.id,
            'Not acknowledged. Your wording is retained; review the workspace before saving again.',
          );
          return;
        }
        setDrafts((current) => {
          const existing = current[info.row.id];
          if (!existing) return current;
          return { ...current, [info.row.id]: { ...existing, dirty: false, baseVersion: submitted + 1 } };
        });
        setRowMessage(info.row.id, 'Wording saved.');
      },
    );
  };

  const dismissRow = (info: RowInfo) => {
    const epoch = epochNow();
    if (epoch === null || pending !== null || info.row.receipt || info.row.dismissed) return;
    const draft = drafts[info.row.id];
    const message = draft?.dirty
      ? `Discard unsaved changes to “${draft.name.trim() || info.row.value.name}” and dismiss this output? Only the last saved version will remain for inspection. Cancel to keep editing.`
      : 'Dismiss this output? It stays in the batch for inspection and can no longer be edited or accepted.';
    if (!window.confirm(message)) return;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      setId: info.row.id,
      expectedVersion: info.row.version,
      expectedBatchVersion: batch.version,
      action: { kind: 'dismiss' as const },
    };
    write(
      'dismiss:' + info.row.id,
      input,
      () => api.saveRepurposeOutput(input),
      (id) => {
        if (id) setDraft(info.row.id, draftOf(info.row));
        setRowMessage(
          info.row.id,
          id
            ? 'Output dismissed. The closed row stays in this batch.'
            : 'The dismissal was not acknowledged. Review the workspace before trying again.',
        );
      },
    );
  };

  const chooseWording = (info: RowInfo, attemptId: string, useSuggestion: boolean) => {
    const draft = drafts[info.row.id];
    const epoch = epochNow();
    if (!draft || epoch === null || pending !== null) return;
    const suggestion = attempted(info.row).find((item) => item.id === attemptId)?.suggestion ?? null;
    if (useSuggestion) {
      if (!suggestion) return;
      if (bodyBlockers(suggestion).length > 0) {
        setRowMessage(info.row.id, 'The suggestion does not pass the format checks and cannot be selected.');
        return;
      }
      if (bodyWarnings(suggestion).length > 0) {
        setRowMessage(
          info.row.id,
          'The suggestion is over the app length check and cannot be selected. Retry it or edit your own wording.',
        );
        return;
      }
    }
    if (
      useSuggestion &&
      draft.body.segments.some(Boolean) &&
      !window.confirm('Replace your wording with this reviewed suggestion?')
    )
      return;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      setId: info.row.id,
      expectedVersion: info.row.version,
      expectedBatchVersion: batch.version,
      action: { kind: 'choose' as const, attemptId, useSuggestion },
    };
    write(
      'choose:' + info.row.id,
      input,
      () => api.saveRepurposeOutput(input),
      (id) => {
        if (!id) {
          setRowMessage(
            info.row.id,
            'Not acknowledged. Your wording is retained; review the workspace before choosing again.',
          );
          return;
        }
        setDraft(info.row.id, {
          ...draftOf(info.row),
          baseVersion: info.row.version + 1,
          body: useSuggestion && suggestion ? suggestion : info.row.value.body,
        });
        setRowMessage(
          info.row.id,
          useSuggestion ? 'Suggestion kept as the saved wording.' : 'Saved wording kept.',
        );
      },
    );
  };

  const stopRow = (info: RowInfo) => {
    const active = info.active;
    const epoch = epochNow();
    if (!active || epoch === null || pending !== null) return;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      setId: info.row.id,
      expectedVersion: info.row.version,
      expectedBatchVersion: batch.version,
      attemptId: active.id,
    };
    write(
      'stop:' + info.row.id,
      input,
      () => api.stopRepurposeGeneration(input),
      (id) => {
        setRowMessage(
          info.row.id,
          id
            ? 'Stop saved. The previous wording stays available and a late result cannot replace it.'
            : 'The stop was not acknowledged. Review the workspace before trying again.',
        );
      },
    );
  };

  const retryRow = (info: RowInfo, memoryRetry: RetryMemoryState) => {
    const terminal = info.terminal;
    const epoch = epochNow();
    if (generating || !session.account?.aiAvailable || !terminal || epoch === null || pending !== null) return;
    if (memoryRetry.blocked) return;
    const key = batch.version + ':' + info.row.version + ':' + info.row.id + ':' + terminal.id + ':' + JSON.stringify(memoryRetry.selection);
    const operationId = retryOps.current[key] ?? crypto.randomUUID();
    retryOps.current = { ...retryOps.current, [key]: operationId };
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      setId: info.row.id,
      expectedVersion: info.row.version,
      expectedBatchVersion: batch.version,
      attemptId: terminal.id,
      operationId,
      ...(memoryRetry.selection ? { writingSelection: memoryRetry.selection } : {}),
      confirmed: true as const,
    };
    write(
      'retry:' + info.row.id,
      input,
      () => api.retryRepurposeOutput(input),
      (id) => {
        if (!id) {
          setRowMessage(
            info.row.id,
            'The retry was not acknowledged. Review the workspace before trying again; no automatic retry was sent.',
          );
          return;
        }
        retryOps.current = Object.fromEntries(
          Object.entries(retryOps.current).filter(([stored]) => stored !== key),
        );
        setRetryOpen(null);
        setRetryMemory(emptyRetryMemory);
        setRowMessage(
          info.row.id,
          memoryRetry.selection ? 'One new attempt queued with the reviewed selection.' : 'One new attempt queued without writing memory.',
        );
      },
    );
  };

  const generate = () => {
    const epoch = epochNow();
    if (epoch === null || pending !== null) return;
    if (memoryPending || assistedTargets.length === 0 || confirmed !== consent || !consent) return;
    if (evidence.length === 0) {
      setNotice('Assisted generation needs at least one current source in this batch.');
      return;
    }
    if (!generateOp.current || generateOp.current.key !== consent)
      generateOp.current = { key: consent, id: crypto.randomUUID() };
    const operationId = generateOp.current.id;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      batchId: batch.id,
      expectedBatchVersion: batch.version,
      operationId,
      confirmed: true as const,
      rows: assistedTargets.map((info) => {
        const selection = memorySelection(info.row.id);
        return {
          id: info.row.id,
          version: info.row.version,
          ...(selection ? { writingSelection: selection } : {}),
        };
      }),
    };
    write(
      'generate',
      input,
      () => api.generateRepurposeBatch(input),
      (id) => {
        if (!id) {
          setNotice(
            'The generation request was not acknowledged. Review the workspace before trying again; no retry was sent.',
          );
          return;
        }
        generateOp.current = null;
        setConfirmed(null);
        setNotice(
          'Queued ' +
            assistedTargets.length +
            ' output' +
            (assistedTargets.length === 1 ? '' : 's') +
            '. Rows generate one at a time.',
        );
      },
    );
  };

  const accept = () => {
    const epoch = epochNow();
    if (epoch === null || pending !== null || picked.length === 0 || picked.some((info) => !canAccept(info)))
      return;
    const key =
      batch.id +
      '@' +
      batch.version +
      ':' +
      picked
        .map(
          (info) =>
            info.row.id +
            ':' +
            info.row.version +
            ':' +
            duplicatesOf(info.row).join(',') +
            ':' +
            (memoryUnderReview(info).changed ? memoryUnderReview(info).key : ''),
        )
        .join('|');
    if (!acceptOp.current || acceptOp.current.key !== key) acceptOp.current = { key, id: crypto.randomUUID() };
    const operationId = acceptOp.current.id;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      batchId: batch.id,
      expectedBatchVersion: batch.version,
      operationId,
      rows: picked.map((info) => ({
        id: info.row.id,
        version: info.row.version,
        duplicateIds: duplicatesOf(info.row),
        ...(memoryUnderReview(info).changed ? { acknowledgeWritingChange: true } : {}),
      })),
    };
    write(
      'accept',
      input,
      () => api.acceptRepurposeBatch(input),
      (id) => {
        if (!id) {
          setNotice('The acceptance was not acknowledged. Review the latest workspace before selecting again.');
          return;
        }
        acceptOp.current = null;
        setReview({});
        setNotice(
          'Created ' +
            picked.length +
            ' draft' +
            (picked.length === 1 ? '' : 's') +
            '. The original is unchanged.',
        );
      },
    );
  };

  const moveRow = (info: RowInfo, offset: number) => {
    const epoch = epochNow();
    const index = batch.rowIds.indexOf(info.row.id);
    if (epoch === null || pending !== null || index < 0) return;
    const ids = [...batch.rowIds];
    const current = ids[index];
    const other = ids[index + offset];
    if (current === undefined || other === undefined) return;
    ids[index] = other;
    ids[index + offset] = current;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      batchId: batch.id,
      expectedBatchVersion: batch.version,
      action: { kind: 'order' as const, ids },
    };
    write(
      'order',
      input,
      () => api.changeRepurposeBatch(input),
      (id) => {
        setNotice(
          id
            ? 'Output order saved. Row versions are unchanged.'
            : 'The order was not acknowledged. Review the workspace before reordering again.',
        );
      },
    );
  };

  const addRow = () => {
    const epoch = epochNow();
    if (epoch === null || pending !== null || !add.name.trim()) return;
    const input = {
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: batch.projectId,
      batchId: batch.id,
      expectedBatchVersion: batch.version,
      action: {
        kind: 'add' as const,
        output: {
          mode: add.mode,
          value: {
            name: add.name.trim(),
            body: blankBody(add.channel),
            treatment: add.treatment,
            direction: add.direction.trim(),
          },
        },
      },
    };
    write(
      'add',
      input,
      () => api.changeRepurposeBatch(input),
      (id) => {
        if (!id) {
          setNotice(
            'The new output was not acknowledged. Your definitions are retained; review the workspace before adding again.',
          );
          return;
        }
        setAddOpen(false);
        setAdd({ mode: add.mode, channel: add.channel, name: '', treatment: add.treatment, direction: '' });
        setNotice('Output added to the batch.');
      },
    );
  };

  const changeChannel = (info: RowInfo, draft: Draft, channel: TargetChannel) => {
    if (channel === draft.body.channel) return;
    const edited = draft.body.segments.some((segment) => segment.length > 0) || draft.body.segments.length > 1;
    if (
      edited &&
      !window.confirm(
        'Rebuild this output for the other format? Your current text stays available as the previous version.',
      )
    )
      return;
    const converted = convertBody(draft.body, channel);
    if (converted.segments.some((text) => text.length > segmentStorageLimit)) {
      setRowMessage(info.row.id, 'The joined text exceeds 16,000 characters. Shorten it before switching format.');
      return;
    }
    setDraft(info.row.id, { ...draft, previousBody: edited ? draft.body : null, body: converted, dirty: true });
  };

  const useOriginalWording = (info: RowInfo, draft: Draft, original: Body | null) => {
    if (!original || info.row.origin.kind === 'source') return;
    if (
      draft.body.segments.some((segment) => segment.trim()) &&
      !window.confirm('Replace your wording with the original version converted to this format?')
    )
      return;
    const converted = convertBody(original, draft.body.channel);
    if (converted.segments.some((text) => text.length > segmentStorageLimit)) {
      setRowMessage(
        info.row.id,
        'Choose a smaller selection in a new batch. The joined text exceeds 16,000 characters.',
      );
      return;
    }
    setDraft(info.row.id, { ...draft, previousBody: draft.body, body: converted, dirty: true });
  };

  const statusLine = (info: RowInfo) => {
    const draft = drafts[info.row.id];
    if (info.row.receipt) return 'Draft created · revision ' + info.row.receipt.revisionId.slice(0, 8);
    if (info.row.dismissed) return 'Closed row';
    if (info.active) return info.active.status === 'queued' ? 'Queued for generation' : 'Generating';
    if (info.phase === 'compare') return 'A reviewed suggestion is waiting for your choice';
    if (info.terminal?.status === 'stopped') return 'Stopped. Retry when ready.';
    if (info.terminal?.status === 'interrupted') return 'Interrupted. Review before retrying.';
    if (info.terminal?.status === 'failed') return failureCopy(info.terminal.failure);
    if (draft?.dirty) return 'Unsaved wording';
    return 'Saved version ' + info.row.version;
  };

  return (
    <>
      <button className="text-button" onClick={onList}>
        ← All sets
      </button>
      <div className="content-heading">
        <div>
          <p className="content-kicker">
            Repurpose · {rows.length} of 4 outputs{completed ? ' · complete' : ''}
          </p>
          <h1>{openDraft?.name.trim() || first?.value.name || 'Repurpose batch'}</h1>
          <p>
            {first
              ? describeOrigin(workspace, first.origin).kindLabel +
                ' · ' +
                describeOrigin(workspace, first.origin).title
              : 'No rows are available in this batch.'}
          </p>
        </div>
        <div className="button-row">
          {first && (
            <button disabled={pending !== null} onClick={() => onStartFresh(openInfo?.row.value ?? first.value)}>
              Start with current material
            </button>
          )}
        </div>
      </div>
      <p className="inline-note batch-notice" role="status">
        {notice}
      </p>
      {notice && <button onClick={() => void session.refresh()}>Check saved workspace</button>}
      {infos.some((info) => info.stale && !info.row.receipt && !info.row.dismissed) && (
        <div className="content-panel" role="alert">
          <h2>This batch is stale</h2>
          <p>
            At least one output can no longer be generated or accepted from the saved basis. Previous wording stays
            available for reference.
          </p>
          <ul className="batch-list">
            {infos
              .filter((info) => info.stale)
              .map((info) => (
                <li key={info.row.id}>
                  {info.row.value.name || 'Untitled output'} · {info.stale}
                </li>
              ))}
          </ul>
          {first && (
            <button onClick={() => onStartFresh(openInfo?.row.value ?? first.value)}>
              Start a new batch from current material
            </button>
          )}
        </div>
      )}

      <section className="content-panel batch-basis" aria-labelledby="batch-basis-heading">
        <h2 id="batch-basis-heading">Starting material</h2>
        <p>
          Every output uses this one starting version, evidence selection and editorial context. Use a new batch to
          change the material.
        </p>
        {first && (
          <>
            <p>
              {rangeSummary(first.origin.range, first.origin.kind)} · revision{' '}
              {first.origin.revisionId.slice(0, 8)}
              {headDiffers ? ' · a newer version exists' : ''}
            </p>
            {openOriginal && (
              <details>
                <summary>Writing to adapt</summary>
                <ReadOnlyBody body={openOriginal} />
              </details>
            )}
            <OriginEvidence workspace={workspace} origin={first.origin} />
          </>
        )}
        <EvidenceList workspace={workspace} evidence={batch.evidence} heading="Sources supporting facts" />
        {batch.includeBrief && brief && (
          <details>
            <summary>Included brief</summary>
            {Object.entries(brief.value).map(([key, value]) => (
              <p key={key}>
                {key} · {value}
              </p>
            ))}
          </details>
        )}
        {batch.brand && (
          <details>
            <summary>Included brand</summary>
            {Object.entries(batch.brand).map(([key, value]) => (
              <p key={key}>
                {key} · {value}
              </p>
            ))}
          </details>
        )}
      </section>

      {infos.some(
        (info) =>
          info.row.mode === 'assisted' && !info.row.attempts?.length && !info.row.dismissed && !info.row.receipt,
      ) && (
        <section className="content-panel batch-generate" aria-labelledby="batch-generate-heading">
          <h2 id="batch-generate-heading">Generate selected</h2>
          {!session.account?.aiAvailable && <p>Assistance is unavailable. You can still write and save drafts.</p>}
          <p>
            Each selected output can use up to four calls within 60 seconds. Four outputs can use up to 16 calls.
          </p>
          <p>
            {assistedTargets.length === 0
              ? 'Select assisted rows below to generate them. Rows you write yourself need no provider call.'
              : assistedTargets.length +
                ' assisted output' +
                (assistedTargets.length === 1 ? '' : 's') +
                ' selected. Generation, review and one possible correction use up to ' +
                assistedTargets.length * 4 +
                ' provider calls within a 60-second deadline per output, one row at a time.'}
          </p>
          {assistedTargets.length > 0 && (
            <ol>
              {assistedTargets.map((info) => (
                <li key={info.row.id}>
                  <strong>{info.row.value.name}</strong> · {channelLabel(info.row.value.body)} ·{' '}
                  {treatmentCopy[info.row.value.treatment].label}
                  {info.row.value.direction && <p className="preserve">{info.row.value.direction}</p>}
                  <p className="writing-memory-help">Writing memory: {memoryNote(info)}</p>
                </li>
              ))}
            </ol>
          )}
          {evidence.length === 0 && (
            <p role="alert">This batch has no sources. Start a new batch with current sources to generate.</p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={!!consent && confirmed === consent}
              disabled={!consent || pending !== null}
              onChange={(event) => setConfirmed(event.target.checked && consent ? consent : null)}
            />{' '}
            I reviewed the starting version, evidence, editorial context and any writing memory selection above.
          </label>
          <div className="button-row">
            <button
              className="primary"
              disabled={!consent || confirmed !== consent || evidence.length === 0 || pending !== null || memoryPending}
              onClick={generate}
            >
              Generate{' '}
              {assistedTargets.length === 0
                ? 'selected'
                : assistedTargets.length === 1
                  ? 'one output'
                  : assistedTargets.length + ' outputs'}
            </button>
            <span>
              {memoryPending
                ? 'Review the writing memory selection for each selected output, or turn it off for that output.'
                : dirty
                  ? 'Save edited rows before generating them.'
                  : 'Queued rows generate in order. Adding or generating a row never changes saved wording in other rows.'}
            </span>
          </div>
        </section>
      )}

      <h2>Outputs</h2>
      {generating && (
        <p className="inline-note">
          Queued {infos.filter((info) => info.active?.status === 'queued').length} · generating{' '}
          {infos.filter((info) => info.active?.status === 'running').length} · Stop an unresolved output before
          retrying. Provider usage may already have occurred.
        </p>
      )}
      <ol className="batch-rows">
        {infos.map((info, index) => {
          const draft = drafts[info.row.id];
          const duplicates = duplicatesOf(info.row);
          return (
            <li key={info.row.id} className="batch-row" data-phase={info.phase}>
              <div className="batch-select">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.includes(info.row.id)}
                    disabled={
                      pending !== null || (!selected.includes(info.row.id) && !!blockReason(info, draft, true))
                    }
                    onChange={() => toggle(info.row)}
                    aria-label={'Select output ' + (index + 1) + ' for a draft'}
                  />{' '}
                  Keep
                </label>
                {info.row.mode === 'assisted' &&
                  !info.row.attempts?.length &&
                  !info.row.dismissed &&
                  !info.row.receipt && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={send.includes(info.row.id)}
                        disabled={
                          !!info.stale ||
                          pending !== null ||
                          generating ||
                          !!draft?.dirty ||
                          !session.account?.aiAvailable
                        }
                        onChange={() =>
                          setSend((current) =>
                            current.includes(info.row.id)
                              ? current.filter((id) => id !== info.row.id)
                              : [...current, info.row.id],
                          )
                        }
                      />
                      Generate output {index + 1}
                    </label>
                  )}
              </div>
              <button
                className="batch-open"
                aria-current={openInfo?.row.id === info.row.id ? 'true' : undefined}
                onClick={() => setOpened(info.row.id)}
              >
                <strong>{draft?.name.trim() || info.row.value.name || 'Output ' + (index + 1)}</strong>
                <small>
                  {treatmentCopy[info.row.value.treatment].label} ·{' '}
                  {bodySummary(draft?.body ?? info.row.value.body)}
                </small>
                {bodyWarnings(draft?.body ?? info.row.value.body).map((warning) => (
                  <small key={warning}>{warning}</small>
                ))}
                <small>
                  {statusLine(info)}
                  {duplicates.length > 0 && info.phase !== 'created' && info.phase !== 'dismissed'
                    ? ' · exact duplicate of ' + duplicateLabels(workspace, duplicates).join(', ')
                    : ''}
                </small>
              </button>
              <span className="batch-status" role="status" data-phase={info.phase}>
                {phaseLabel(info)}
              </span>
              {info.row.mode === 'assisted' &&
                !info.row.attempts?.length &&
                !info.row.dismissed &&
                !info.row.receipt && (
                  <RepurposeMemoryControl
                    api={api}
                    session={session}
                    projectId={batch.projectId}
                    channel={info.row.value.body.channel}
                    contextKey={memoryKey}
                    label={'output ' + (index + 1) + ' · ' + channelLabel(info.row.value.body)}
                    disabled={pending !== null || generating || !session.account?.aiAvailable}
                    onChange={(choice) => setMemory((current) => ({ ...current, [info.row.id]: choice }))}
                  />
                )}
              <div className="button-row batch-row-actions">
                <button
                  disabled={index === 0 || pending !== null || completed || generating}
                  onClick={() => moveRow(info, -1)}
                  aria-label={'Move output ' + (index + 1) + ' up'}
                >
                  Move up
                </button>
                <button
                  disabled={index === rows.length - 1 || pending !== null || completed || generating}
                  onClick={() => moveRow(info, 1)}
                  aria-label={'Move output ' + (index + 1) + ' down'}
                >
                  Move down
                </button>
                <button
                  onClick={() => {
                    setOpened(info.row.id);
                    setPane('output');
                    document.getElementById('batch-output-heading')?.focus();
                  }}
                >
                  {info.row.receipt || info.row.dismissed || info.stale || info.active ? 'Inspect' : 'Edit'}
                </button>
                {!info.row.receipt && !info.row.dismissed && (
                  <button
                    disabled={pending !== null || picked.length > 0 || !!blockReason(info, draft, true)}
                    onClick={() => {
                      toggle(info.row);
                      document.getElementById('batch-accept-heading')?.focus();
                    }}
                  >
                    Create draft…
                  </button>
                )}
                {info.active && (
                  <button disabled={pending !== null} onClick={() => stopRow(info)}>
                    {info.active.status === 'queued' ? 'Stop queued row' : 'Stop generation'}
                  </button>
                )}
                {(info.phase === 'failed' || (info.phase === 'editable' && info.terminal)) && (
                  <button
                    disabled={pending !== null || generating || !!draft?.dirty || !session.account?.aiAvailable}
                    onClick={() => {
                      setOpened(info.row.id);
                      setRetryMemory(emptyRetryMemory);
                      setRetryOpen(info.row.id);
                    }}
                  >
                    Try again
                  </button>
                )}
                {!info.active && !info.row.receipt && !info.row.dismissed && (
                  <button disabled={pending !== null} onClick={() => dismissRow(info)}>
                    Dismiss
                  </button>
                )}
              </div>
              <p className="batch-row-status" role="status">
                {rowNotice[info.row.id] ?? ''}
              </p>
            </li>
          );
        })}
      </ol>

      {openInfo && openDraft && (
        <section
          className="batch-detail"
          aria-label={'Output detail: ' + (openDraft.name.trim() || openInfo.row.value.name || 'untitled')}
        >
          <div className="batch-detail-head">
            <div>
              <p className="content-kicker">
                {phaseLabel(openInfo)} · row version {openInfo.row.version}
                {openInfo.active ? ' · attempt ' + openInfo.active.id.slice(0, 8) : ''}
              </p>
              <h2 id="batch-output-heading" tabIndex={-1}>
                {openDraft.name || 'Untitled output'}
              </h2>
              <p>{statusLine(openInfo)}</p>
            </div>
            <div className="button-row">
              <label className="batch-compare-select">
                Compare with
                <select
                  value={compareRowId}
                  onChange={(event) => setCompareWith(event.target.value)}
                  disabled={rows.length < 2}
                >
                  <option value="origin">Original version</option>
                  {rows
                    .filter((row) => row.id !== openInfo.row.id)
                    .map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.value.name || 'Another output'}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </div>

          <div className="repurpose-pair" data-pane={pane}>
            <div className="repurpose-tabs" role="group" aria-label="Compare writing">
              <button aria-pressed={pane === 'original'} onClick={() => setPane('original')}>
                {compareRow ? 'Compare' : 'Original'}
              </button>
              <button aria-pressed={pane === 'output'} onClick={() => setPane('output')}>
                Output
              </button>
            </div>
            <section className="writing-area">
              <h3>{compareRow ? 'Compared output' : 'Writing to adapt'}</h3>
              {compareRow ? (
                <>
                  <p>
                    {compareRow.value.name || 'Another output'} · saved version {compareRow.version} ·{' '}
                    {channelLabel(compareRow.value.body)}
                  </p>
                  <ReadOnlyBody body={compareRow.value.body} />
                </>
              ) : openOriginal ? (
                <>
                  <p>
                    {rangeSummary(openInfo.row.origin.range, openInfo.row.origin.kind)} · revision{' '}
                    {openInfo.row.origin.revisionId.slice(0, 8)}
                    {headDiffers ? ' · a newer version exists' : ''}
                  </p>
                  <ReadOnlyBody body={openOriginal} />
                  <OriginEvidence workspace={workspace} origin={openInfo.row.origin} />
                </>
              ) : (
                <p role="alert">The starting version is no longer available in this workspace.</p>
              )}
            </section>
            <section className="writing-area">
              <h3>Your output</h3>
              {openDraft.dirty &&
                (openInfo.row.receipt ||
                  openInfo.row.dismissed ||
                  openInfo.stale ||
                  openInfo.active ||
                  openInfo.phase === 'compare') && (
                  <div role="alert">
                    <p>This output changed. Your unsaved wording is here to copy before leaving.</p>
                    <ReadOnlyBody body={openDraft.body} />
                  </div>
                )}
              {(openInfo.row.receipt || openInfo.stale || openInfo.active) && (
                <ReadOnlyBody body={openInfo.row.value.body} />
              )}
              {openInfo.row.receipt && (
                <div className="content-panel">
                  <p>
                    This output produced one new piece. The original keeps its own wording, date and publication
                    record.
                  </p>
                  <p>Created from version {openInfo.row.receipt.version} of this output.</p>
                  <button className="primary" onClick={() => onOpenPiece(openInfo.row.receipt?.pieceId ?? '')}>
                    Open draft
                  </button>
                </div>
              )}
              {openInfo.row.dismissed && !openInfo.row.receipt && (
                <div className="content-panel">
                  <p className="preserve">{openInfo.row.value.body.segments.join('\n\n')}</p>
                  <button onClick={() => onStartFresh(openInfo.row.value)}>Start with current material</button>
                </div>
              )}
              {!openInfo.row.receipt && !openInfo.row.dismissed && openInfo.stale && (
                <div className="content-panel" role="alert">
                  <p>{openInfo.stale}</p>
                  <p>Previous wording stays here for reference; saving and acceptance are blocked.</p>
                  <button onClick={() => onStartFresh(openInfo.row.value)}>Start with current material</button>
                </div>
              )}
              {openInfo.phase === 'running' && (
                <div className="content-panel" aria-live="polite">
                  <p>
                    {openInfo.active?.status === 'queued'
                      ? 'This output is queued behind earlier rows in the batch.'
                      : 'Generating. Other rows stay editable.'}
                  </p>
                  <button disabled={pending !== null} onClick={() => stopRow(openInfo)}>
                    Stop this generation
                  </button>
                </div>
              )}
              {openInfo.phase === 'compare' && openInfo.ready?.suggestion && (
                <div className="content-panel">
                  <h3>Reviewed suggestion</h3>
                  <div className="batch-compare">
                    <div>
                      <h4>Saved wording</h4>
                      <p className="preserve">{openInfo.row.value.body.segments.join('\n\n')}</p>
                    </div>
                    <div>
                      <h4>Suggestion</h4>
                      <ReviewedSupport workspace={workspace} attempt={openInfo.ready} />
                      <p className="preserve">{openInfo.ready.suggestion.segments.join('\n\n')}</p>
                      {bodyWarnings(openInfo.ready.suggestion).map((item) => (
                        <p className="inline-note" key={item}>
                          {item}
                        </p>
                      ))}
                      {bodyBlockers(openInfo.ready.suggestion).map((item) => (
                        <p role="alert" key={item}>
                          {item}
                        </p>
                      ))}
                      {openInfo.ready.explanation && (
                        <details>
                          <summary>Review explanation</summary>
                          <p>{openInfo.ready.explanation}</p>
                        </details>
                      )}
                    </div>
                  </div>
                  <div className="button-row">
                    <button
                      className="primary"
                      disabled={pending !== null}
                      onClick={() => chooseWording(openInfo, openInfo.ready?.id ?? '', true)}
                    >
                      Use this suggestion
                    </button>
                    <button
                      disabled={pending !== null}
                      onClick={() => chooseWording(openInfo, openInfo.ready?.id ?? '', false)}
                    >
                      Keep saved wording
                    </button>
                    <button disabled={pending !== null} onClick={() => dismissRow(openInfo)}>
                      Dismiss
                    </button>
                  </div>
                  <p className="inline-note">
                    Choosing keeps your edits out of the automated check. Edit the saved wording after choosing it.
                  </p>
                </div>
              )}
              {(openInfo.phase === 'editable' || openInfo.phase === 'failed') && (
                <fieldset disabled={pending !== null} className="batch-fields">
                  {openInfo.phase === 'failed' && (
                    <div role="alert">
                      <p>
                        {openInfo.terminal?.writingRevoked ? 'Writing preferences changed. Review and send again.' : failureCopy(openInfo.terminal?.failure ?? null)} Retry for one new attempt, or edit the
                        wording yourself.
                      </p>
                      <div className="button-row">
                        <button
                          disabled={
                            pending !== null ||
                            generating ||
                            openDraft.dirty ||
                            !session.account?.aiAvailable ||
                            openInfo.terminal === undefined
                          }
                          onClick={() => {
                            setRetryMemory(emptyRetryMemory);
                            setRetryOpen(openInfo.row.id);
                          }}
                        >
                          Review retry options
                        </button>
                        <span>
                          Retrying reuses the captured starting version and evidence. Choose the writing memory
                          selection explicitly.
                        </span>
                      </div>
                    </div>
                  )}
                  <ValueFields
                    fixed={!!openInfo.row.attempts?.length}
                    {...openDraft}
                    target={openDraft.body.channel}
                    onChange={({ target, ...next }) =>
                      target ? changeChannel(openInfo, openDraft, target) : editDraft(openInfo, next)
                    }
                  />
                  {openInfo.candidate && <ReviewedSupport workspace={workspace} attempt={openInfo.candidate} />}
                  {openInfo.candidate?.suggestion &&
                    JSON.stringify(openInfo.candidate.suggestion) !== JSON.stringify(openDraft.body) && (
                      <div className="button-row">
                        <button
                          disabled={pending !== null}
                          onClick={() => chooseWording(openInfo, openInfo.candidate?.id ?? '', true)}
                        >
                          Return to the suggested wording
                        </button>
                        <span className="inline-note">Your wording changed since the automated check.</span>
                      </div>
                    )}
                  <div className="button-row">
                    {openInfo.row.origin.kind !== 'source' && (
                      <button
                        disabled={!openOriginal}
                        onClick={() => useOriginalWording(openInfo, openDraft, openOriginal)}
                      >
                        Use original wording
                      </button>
                    )}
                    {openDraft.previousBody && (
                      <button
                        onClick={() => {
                          setDraft(openInfo.row.id, {
                            ...openDraft,
                            body: openDraft.previousBody ?? openDraft.body,
                            previousBody: null,
                            dirty: true,
                          });
                        }}
                      >
                        Restore previous text
                      </button>
                    )}
                    <button
                      onClick={() => saveRow(openInfo)}
                      disabled={!openDraft.dirty || !!openInfo.stale || saveBlocked(openInfo.row, openDraft)}
                    >
                      Save wording
                    </button>
                    <button onClick={() => dismissRow(openInfo)} disabled={!!openInfo.stale}>
                      Dismiss
                    </button>
                    <span>{openDraft.dirty ? 'Unsaved wording' : 'Saved wording'}</span>
                  </div>
                  {openDraft.dirty && openDraft.baseVersion !== openInfo.row.version && (
                    <p role="alert">
                      The saved wording changed elsewhere. Your text is retained; save again to apply it and keep
                      it in this batch.
                    </p>
                  )}
                  {!openDraft.dirty && duplicatesOf(openInfo.row).length > 0 && (
                    <p className="inline-note">
                      Matches {duplicateLabels(workspace, duplicatesOf(openInfo.row)).join(', ')}. Confirm the
                      duplicate before creating another draft.
                    </p>
                  )}
                </fieldset>
              )}
              {attempted(openInfo.row).length > 0 && (
                <details className="batch-attempts">
                  <summary>Attempts ({attempted(openInfo.row).length})</summary>
                  <ul className="batch-list">
                    {attempted(openInfo.row).map((item) => (
                      <li key={item.id}>
                        <p>
                          <strong>{item.status}</strong> · started {new Date(item.startedAt).toLocaleString()}
                          {item.finishedAt ? ' · finished ' + new Date(item.finishedAt).toLocaleString() : ''}
                          {item.failure ? ' · ' + failureCopy(item.failure) : ''}
                        </p>
                        <AttemptMemory workspace={workspace} attempt={item} projectId={batch.projectId} />
                        {item.suggestion && (
                          <>
                            <ReadOnlyBody body={item.suggestion} />
                            <ReviewedSupport workspace={workspace} attempt={item} />
                            <p>{item.explanation}</p>
                          </>
                        )}
                        <p>Output version {item.version}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <p role="status">{rowNotice[openInfo.row.id] ?? ''}</p>
            </section>
          </div>
          {retryOpen === openInfo.row.id && openInfo.terminal && (
            <div className="content-panel" aria-label="Retry this output">
              <h3>Retry this output</h3>
              <p>
                Send this output and its saved evidence again. This can use up to four calls in 60 seconds and reuse
                the saved wording until you choose a replacement. Provider usage may already have occurred.
              </p>
              <RetryMemory
                key={openInfo.terminal.id}
                workspace={workspace}
                api={api}
                session={session}
                projectId={batch.projectId}
                channel={openInfo.row.value.body.channel}
                contextKey={memoryKey}
                attempt={openInfo.terminal}
                label={'output ' + (infos.indexOf(openInfo) + 1) + ' · ' + channelLabel(openInfo.row.value.body)}
                disabled={pending !== null || generating}
                onChange={setRetryMemory}
              />
              <div className="button-row">
                <button
                  className="primary"
                  disabled={
                    pending !== null ||
                    generating ||
                    !!drafts[openInfo.row.id]?.dirty ||
                    retryMemory.blocked !== ''
                  }
                  onClick={() => retryRow(openInfo, retryMemory)}
                >
                  Confirm retry
                </button>
                <button
                  disabled={pending !== null}
                  onClick={() => {
                    setRetryOpen(null);
                    setRetryMemory(emptyRetryMemory);
                  }}
                >
                  Cancel
                </button>
                <span>
                  {retryMemory.selection
                    ? 'This retry sends the reviewed writing memory selection.'
                    : 'This retry sends no writing preference.'}
                </span>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="content-panel batch-accept" aria-labelledby="batch-accept-heading">
        <h2 id="batch-accept-heading" tabIndex={-1}>
          Create drafts
        </h2>
        <p>
          {picked.length === 0
            ? 'Select the outputs to keep. Nothing is selected by default.'
            : picked.length +
              ' output' +
              (picked.length === 1 ? '' : 's') +
              ' checked. All checked outputs create one draft each, or none do.'}
        </p>
        {picked.map(({ row }) => (
          <p key={row.id}>
            {row.value.name} · saved version {row.version}
          </p>
        ))}
        {infos
          .filter(info => selected.includes(info.row.id) && blockReason(info, drafts[info.row.id], acknowledged(info)))
          .map((info) => (
            <p className="inline-note" key={info.row.id}>
              {info.row.value.name || 'Untitled output'}:{' '}
              {blockReason(info, drafts[info.row.id], acknowledged(info))}
            </p>
          ))}
        {infos
          .filter((info) => selected.includes(info.row.id) && !memoryAcknowledged(info))
          .map((info) => (
            <p className="inline-note" key={'memory-blocked-' + info.row.id}>
              {info.row.value.name || 'Untitled output'}: confirm the changed writing preferences below.
            </p>
          ))}
        {picked.map((info) => {
          const duplicates = duplicatesOf(info.row);
          if (duplicates.length === 0) return null;
          const key = ackKey(info.row, duplicates);
          return (
            <div className="batch-duplicate" key={info.row.id}>
              <p>
                <strong>{drafts[info.row.id]?.name.trim() || info.row.value.name || 'Untitled output'}</strong>{' '}
                matches {duplicateLabels(workspace, duplicates).join(', ')}.
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={ack[info.row.id] === key}
                  onChange={(event) => setAck({ ...ack, [info.row.id]: event.target.checked ? key : '' })}
                />{' '}
                Keep this duplicate on purpose
              </label>
            </div>
          );
        })}
        {picked.map((info) => {
          const state = memoryUnderReview(info);
          const attempt = state.attempt;
          if (!state.changed || !attempt) return null;
          return (
            <div className="batch-duplicate" key={'memory-' + info.row.id}>
              <p>
                <strong>{drafts[info.row.id]?.name.trim() || info.row.value.name || 'Untitled output'}</strong> keeps
                wording produced with writing preferences that changed after that attempt. The saved preferences are
                unchanged and no other output is affected.
              </p>
              <AttemptMemory workspace={workspace} attempt={attempt} projectId={batch.projectId} />
              <label className="check">
                <input
                  type="checkbox"
                  checked={memoryAck[info.row.id] === state.key}
                  onChange={event => {
                    const value = event.currentTarget.checked ? state.key : '';
                    setMemoryAck(current => ({ ...current, [info.row.id]: value }));
                  }}
                />{' '}
                Keep this wording and acknowledge the changed writing preferences
              </label>
            </div>
          );
        })}
        <div className="button-row">
          <button
            className="primary"
            disabled={picked.length === 0 || pending !== null || picked.some((info) => !canAccept(info))}
            onClick={accept}
          >
            Create{' '}
            {picked.length === 0 ? 'selected drafts' : picked.length === 1 ? '1 draft' : picked.length + ' drafts'}
          </button>
          <span>All selected versions are checked together before any draft is created.</span>
        </div>
        {rows.some((row) => row.receipt) && (
          <div className="batch-list">
            {infos
              .filter((info) => info.row.receipt)
              .map((info) => (
                <p key={info.row.id}>
                  <strong>{info.row.value.name || 'Untitled output'}</strong> · revision{' '}
                  {info.row.receipt?.revisionId.slice(0, 8)}{' '}
                  <button onClick={() => onOpenPiece(info.row.receipt?.pieceId ?? '')}>Open draft</button>
                </p>
              ))}
          </div>
        )}
      </section>

      <section className="content-panel batch-add" aria-labelledby="batch-add-heading">
        <h2 id="batch-add-heading">Add another output</h2>
        {completed ? (
          <p>This batch is complete. Inspect it, or start a new batch to keep adapting.</p>
        ) : rows.length >= 4 ? (
          <p>This batch has the maximum of four outputs.</p>
        ) : addOpen ? (
          <fieldset disabled={pending !== null}>
            <label>
              Working name
              <input
                maxLength={nameLimit}
                value={add.name}
                onChange={(event) => setAdd({ ...add, name: event.target.value })}
              />
            </label>
            <label>
              Format
              <select
                value={add.channel}
                onChange={(event) => setAdd({ ...add, channel: event.target.value === 'x' ? 'x' : 'linkedin' })}
              >
                <option value="linkedin">LinkedIn post</option>
                <option value="x">X thread</option>
              </select>
            </label>
            <label>
              Treatment
              <select
                value={add.treatment}
                onChange={(event) => setAdd({ ...add, treatment: event.target.value as Treatment })}
              >
                {treatmentOrder.map((item) => (
                  <option key={item} value={item}>
                    {treatmentCopy[item].label}
                  </option>
                ))}
              </select>
            </label>
            <p>{treatmentCopy[add.treatment].instruction}</p>
            <label>
              Direction for this output
              <textarea
                rows={2}
                maxLength={directionLimit}
                value={add.direction}
                onChange={(event) => setAdd({ ...add, direction: event.target.value })}
              />
            </label>
            <fieldset className="batch-mode">
              <legend>How to write this output</legend>
              <label className="check">
                <input
                  type="radio"
                  name="batch-add-mode"
                  checked={add.mode === 'manual'}
                  onChange={() => setAdd((current) => ({ ...current, mode: 'manual' }))}
                />{' '}
                Write myself
              </label>
              <label className="check">
                <input
                  type="radio"
                  name="batch-add-mode"
                  disabled={!evidence.length}
                  checked={add.mode === 'assisted'}
                  onChange={() => setAdd((current) => ({ ...current, mode: 'assisted' }))}
                />{' '}
                Generate draft
              </label>
            </fieldset>
            <div className="button-row">
              <button disabled={!add.name.trim() || pending !== null} onClick={addRow}>
                Add output
              </button>
              <button onClick={() => setAddOpen(false)}>Cancel</button>
            </div>
          </fieldset>
        ) : (
          <div className="button-row">
            <button disabled={pending !== null || generating} onClick={() => setAddOpen(true)}>
              Add another output
            </button>
            <span>Adding a row never sends data to a provider.</span>
          </div>
        )}
      </section>
    </>
  );
}

function ReadOnlyBody({ body }: { body: Body }) {
  return (
    <div className="batch-readonly">
      {body.segments.map((segment, index) => (
        <div key={index}>
          <p className="inline-note">
            {body.channel === 'x' ? 'Post ' + (index + 1) : 'LinkedIn post'} · {length(segment)} characters
          </p>
          <p className="preserve">{segment}</p>
        </div>
      ))}
    </div>
  );
}
